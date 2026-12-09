"""Maintenance requests: a tenant reports a problem, the owner tracks it until it is fixed.

    POST /api/maintenance              → tenant: report a problem (needs an active contract)
    GET  /api/maintenance              → requests I sent or received
    POST /api/maintenance/{id}/status  → owner: seen / in progress / fixed (the tenant gets a chat message)
"""

import datetime as dt
import uuid

from fastapi import APIRouter
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from .. import models as m
from ..dependencies import CurrentUserId, SessionDep
from ..errors import ApiError, error_responses
from ..listings import listing_refs
from ..profiles import active_user
from ..schemas import UserRef
from ..schemas_trust import MaintenanceCreate, MaintenanceRequest, MaintenanceUpdate
from ..notifications import push

router = APIRouter(tags=["maintenance"])

LABELS = {"seen": "seen by the owner", "in_progress": "being fixed", "fixed": "fixed ✅"}


async def _out(session: AsyncSession, rows: list[m.MaintenanceRequest]) -> list[MaintenanceRequest]:
    listings = await listing_refs(session, {r.listing_id for r in rows})
    ids = {r.author_id for r in rows} | {r.owner_id for r in rows}
    users = {
        r.id: UserRef(id=r.id, fullName=r.full_name, role=r.role)
        for r in (await session.execute(select(m.User.id, m.User.full_name, m.User.role).where(m.User.id.in_(ids)))).all()
    } if ids else {}
    return [
        MaintenanceRequest(
            id=r.id, contractId=r.contract_id, listing=listings[r.listing_id], author=users[r.author_id],
            owner=users[r.owner_id], category=r.category, title=r.title, description=r.description,
            photoUrl=r.photo_url, status=r.status, ownerNote=r.owner_note, createdAt=r.created_at, updatedAt=r.updated_at,
        )
        for r in rows
        if r.listing_id in listings
    ]


@router.post("/maintenance", operation_id="createMaintenanceRequest", summary="Report a problem in your rented home",
             status_code=201, responses=error_responses(400, 401, 403, 404))
async def create_request(body: MaintenanceCreate, user_id: CurrentUserId, session: SessionDep) -> MaintenanceRequest:
    viewer = await active_user(session, user_id)
    contract = await session.get(m.Contract, body.contractId)
    if contract is None or contract.student_id != viewer.id:
        raise ApiError(404, "NOT_FOUND", "We couldn't find that.")
    if contract.status != "active":
        raise ApiError(400, "NOT_ACTIVE", "You can report problems while your lease is active.")
    if body.photoUrl is not None:
        photo = uuid.UUID(body.photoUrl.rsplit("/", 1)[1])
        if await session.scalar(select(m.PrivateDocument.id).where(m.PrivateDocument.id == photo, m.PrivateDocument.owner_id == viewer.id,
                                                         m.PrivateDocument.purpose == "maintenance")) is None:
            raise ApiError(400, "INVALID_PHOTO", "One of the photos could not be found. Upload it again.")
    row = m.MaintenanceRequest(
        id=uuid.uuid4(), contract_id=contract.id, listing_id=contract.listing_id, author_id=viewer.id,
        owner_id=contract.owner_id, category=body.category, title=body.title, description=body.description or None,
        photo_url=body.photoUrl,
    )
    session.add(row)
    await push(session, contract.owner_id, "maintenance_requested", "New maintenance request", body.title, f"/contracts/{contract.id}")
    await session.commit()
    await session.refresh(row)
    return (await _out(session, [row]))[0]


@router.get("/maintenance", operation_id="getMaintenanceRequests", summary="Maintenance requests you sent or received",
            responses=error_responses(401))
async def get_requests(user_id: CurrentUserId, session: SessionDep) -> list[MaintenanceRequest]:
    viewer = await active_user(session, user_id)
    rows = (
        await session.execute(
            select(m.MaintenanceRequest)
            .where(or_(m.MaintenanceRequest.author_id == viewer.id, m.MaintenanceRequest.owner_id == viewer.id))
            .order_by(m.MaintenanceRequest.created_at.desc())
        )
    ).scalars().all()
    return await _out(session, list(rows))


@router.post("/maintenance/{requestId}/status", operation_id="updateMaintenanceStatus",
             summary="Owner: mark a request seen, in progress or fixed", responses=error_responses(400, 401, 403, 404))
async def update_status(requestId: uuid.UUID, body: MaintenanceUpdate, user_id: CurrentUserId, session: SessionDep) -> MaintenanceRequest:
    viewer = await active_user(session, user_id)
    row = await session.get(m.MaintenanceRequest, requestId)
    if row is None or viewer.id not in (row.owner_id, row.author_id):
        raise ApiError(404, "NOT_FOUND", "We couldn't find that.")
    if row.owner_id != viewer.id:
        raise ApiError(403, "FORBIDDEN", "You can't do that.")
    if row.status == "fixed":
        raise ApiError(400, "ALREADY_FIXED", "This request is already fixed.")
    row.status, row.owner_note, row.updated_at = body.status, body.note or row.owner_note, dt.datetime.now(dt.timezone.utc)
    await push(session, row.author_id, "maintenance_updated", f"Maintenance: {LABELS[body.status]}", row.title, f"/contracts/{row.contract_id}")
    await session.commit()
    return (await _out(session, [row]))[0]
