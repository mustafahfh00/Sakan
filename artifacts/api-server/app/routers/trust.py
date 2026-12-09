"""Trust: "Verified" badges, public trust profiles.

    POST /api/verifications                    → send a document photo to get verified (owner: ID / ownership, student: student card)
    GET  /api/me/verification                  → am I verified? what happened to my last request?
    GET  /api/admin/verifications              → requests waiting for a decision (admins)
    POST /api/admin/verifications/{id}/decide  → approve or reject (admins)
    GET  /api/users/{id}/trust                 → public: verified?, member since, rentals, rating
"""

import datetime as dt
import uuid
from typing import Annotated

from fastapi import APIRouter, Query
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from .. import models as m
from ..dependencies import CurrentUserId, SessionDep
from ..errors import ApiError, error_responses
from ..profiles import active_user
from ..schemas import UserRef
from ..schemas_trust import (
    MyVerification,
    TrustProfile,
    Verification,
    VerificationDecision,
    VerificationInput,
)
from .moderation import Admin, require_admin

router = APIRouter(tags=["trust"])


async def is_verified(session: AsyncSession, user_id: uuid.UUID) -> bool:
    return bool(
        await session.scalar(
            select(func.count()).select_from(m.Verification).where(
                m.Verification.user_id == user_id, m.Verification.status == "approved"
            )
        )
    )


async def _verifications_out(session: AsyncSession, rows: list[m.Verification]) -> list[Verification]:
    ids = {r.user_id for r in rows}
    users = {
        r.id: UserRef(id=r.id, fullName=r.full_name, role=r.role)
        for r in (await session.execute(select(m.User.id, m.User.full_name, m.User.role).where(m.User.id.in_(ids)))).all()
    } if ids else {}
    return [
        Verification(
            id=r.id, user=users[r.user_id], kind=r.kind, documentUrl=r.document_url, note=r.note, status=r.status,
            adminNote=r.admin_note, createdAt=r.created_at, reviewedAt=r.reviewed_at,
        )
        for r in rows
    ]


@router.post("/verifications", operation_id="requestVerification", summary="Ask to be verified (send a document photo)",
             status_code=201, responses=error_responses(400, 401, 403, 409))
async def request_verification(body: VerificationInput, user_id: CurrentUserId, session: SessionDep) -> Verification:
    viewer = await active_user(session, user_id)
    if viewer.role not in ("owner", "student"):
        raise ApiError(403, "WRONG_ROLE", "Only students and owners can be verified.")
    photo_id = uuid.UUID(body.documentUrl.rsplit("/", 1)[1])
    mine = await session.scalar(
        select(m.PrivateDocument.id).where(m.PrivateDocument.id == photo_id, m.PrivateDocument.owner_id == viewer.id,
                                           m.PrivateDocument.purpose == "verification")
    )
    if mine is None:
        raise ApiError(400, "INVALID_PHOTO", "Upload the document first, then send it.")
    if await is_verified(session, viewer.id):
        raise ApiError(409, "ALREADY_VERIFIED", "You are already verified.")
    pending = await session.scalar(
        select(m.Verification.id).where(m.Verification.user_id == viewer.id, m.Verification.status == "pending")
    )
    if pending is not None:
        raise ApiError(409, "VERIFICATION_PENDING", "Your request is already waiting for review.")
    row = m.Verification(
        id=uuid.uuid4(), user_id=viewer.id, kind=viewer.role, document_url=body.documentUrl, note=body.note or None
    )
    session.add(row)
    await session.commit()
    await session.refresh(row)
    return (await _verifications_out(session, [row]))[0]


@router.get("/me/verification", operation_id="getMyVerification", summary="Your verification status",
            responses=error_responses(401))
async def get_my_verification(user_id: CurrentUserId, session: SessionDep) -> MyVerification:
    viewer = await active_user(session, user_id)
    latest = (
        await session.execute(
            select(m.Verification).where(m.Verification.user_id == viewer.id).order_by(m.Verification.created_at.desc()).limit(1)
        )
    ).scalar_one_or_none()
    return MyVerification(
        verified=await is_verified(session, viewer.id),
        request=(await _verifications_out(session, [latest]))[0] if latest else None,
    )


@router.get("/admin/verifications", operation_id="getAdminVerifications",
            summary="Verification requests to review (admins)", responses=error_responses(401, 403))
async def get_admin_verifications(
    admin: Admin, session: SessionDep, status: Annotated[str, Query(pattern="^(pending|approved|rejected)$")] = "pending"
) -> list[Verification]:
    rows = (
        await session.execute(
            select(m.Verification).where(m.Verification.status == status).order_by(m.Verification.created_at).limit(100)
        )
    ).scalars().all()
    return await _verifications_out(session, list(rows))


@router.post("/admin/verifications/{verificationId}/decide", operation_id="decideVerification",
             summary="Approve or reject a verification request (admins)", responses=error_responses(400, 401, 403, 404))
async def decide_verification(
    verificationId: uuid.UUID, body: VerificationDecision, user_id: CurrentUserId, session: SessionDep
) -> Verification:
    admin = await require_admin(user_id, session)
    row = await session.get(m.Verification, verificationId)
    if row is None:
        raise ApiError(404, "NOT_FOUND", "We couldn't find that.")
    if row.status != "pending":
        raise ApiError(400, "NOT_PENDING", "This request was already reviewed.")
    row.status = "approved" if body.action == "approve" else "rejected"
    row.admin_note, row.reviewed_by, row.reviewed_at = body.note or None, admin.id, dt.datetime.now(dt.timezone.utc)
    session.add(m.AdminAction(admin_id=admin.id, action=f"verification_{row.status}", target_type="user", target_id=row.user_id))
    await session.commit()
    return (await _verifications_out(session, [row]))[0]


@router.get("/users/{userId}/trust", operation_id="getUserTrust",
            summary="Public trust profile: verified badge, rentals, rating", responses=error_responses(404))
async def get_user_trust(userId: uuid.UUID, session: SessionDep) -> TrustProfile:
    user = (
        await session.execute(select(m.User.id, m.User.full_name, m.User.role, m.User.created_at).where(m.User.id == userId))
    ).one_or_none()
    if user is None:
        raise ApiError(404, "USER_NOT_FOUND", "This person is not available.")
    rentals = await session.scalar(
        select(func.count()).select_from(m.Contract).where(
            or_(m.Contract.owner_id == userId, m.Contract.student_id == userId), m.Contract.status.in_(["active", "ended"])
        )
    )
    count, average = (
        await session.execute(select(func.count(), func.avg(m.Review.rating)).where(m.Review.target_id == userId))
    ).one()
    return TrustProfile(
        userId=user.id, fullName=user.full_name, role=user.role, verified=await is_verified(session, userId),
        memberSince=user.created_at, rentalsCompleted=rentals or 0, reviewCount=count,
        reviewAverage=round(float(average), 2) if average is not None else None,
    )
