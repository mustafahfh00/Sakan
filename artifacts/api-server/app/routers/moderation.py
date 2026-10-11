"""Reports from users, the admin moderation queue, and app feedback.

For everyone:
    POST /api/reports   → report a listing, a person or a message
    POST /api/feedback  → rate the app (1-5 stars) + comment
Admins only (everyone else gets 403 "Only administrators can do this."):
    GET  /api/admin/reports                → reports to review
    POST /api/admin/reports/{id}/resolve   → decide: dismiss / remove listing / delete message / ban
    POST /api/admin/users/{id}/ban         → ban or unban a user
    GET  /api/admin/feedback               → read feedback
    GET  /api/admin/stats                  → numbers for the admin panel
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import delete, func, select, update

from .. import models as m
from ..dependencies import CurrentUserId, SessionDep
from ..errors import ApiError, error_responses
from ..profiles import active_user
from ..schemas import (
    AdminReport,
    AdminReportParams,
    AdminStats,
    BanInput,
    Feedback,
    FeedbackInput,
    Report,
    ReportInput,
    ResolveReport,
    UserRef,
)

router = APIRouter(tags=["moderation"])

# Some actions only make sense for one kind of report (you can't "remove a listing" for a message report).
ACTION_TARGETS = {"remove_listing": "listing", "delete_message": "message"}


# Converts a report row to the answer shape.
def _report_out(report: m.Report) -> Report:
    return Report(
        id=report.id, targetType=report.target_type, targetId=report.target_id, reason=report.reason,  # type: ignore[arg-type]
        details=report.details, status=report.status, createdAt=report.created_at,  # type: ignore[arg-type]
    )


async def _target_owner(session: SessionDep, target_type: str, target_id: uuid.UUID) -> uuid.UUID | None:
    """Who is responsible for the target: the user, the listing's owner, or the message's sender."""
    if target_type == "user":
        return target_id if await session.get(m.User, target_id) else None
    if target_type == "listing":
        listing = await session.get(m.Listing, target_id)
        return listing.owner_id if listing else None
    message = await session.get(m.Message, target_id)
    return message.sender_id if message else None


# REPORT SOMETHING. Rules: it must exist, you can't report yourself, and you can only report
# a message from a chat you are in. Reporting the same thing twice doesn't create a duplicate.
@router.post("/reports", operation_id="createReport", summary="Report a listing, a person or a message",
             status_code=201, responses=error_responses(400, 401, 404))
async def create_report(body: ReportInput, user_id: CurrentUserId, session: SessionDep) -> Report:
    viewer = await active_user(session, user_id)
    owner = await _target_owner(session, body.targetType, body.targetId)
    if owner is None:
        raise ApiError(404, "REPORT_TARGET_NOT_FOUND", "What you're reporting no longer exists.")
    if owner == viewer.id:
        raise ApiError(400, "CANNOT_REPORT_SELF", "You can't report yourself or your own listing.")
    if body.targetType == "message":
        message = await session.get(m.Message, body.targetId)
        member = await session.scalar(
            select(m.ConversationParticipant.user_id).where(
                m.ConversationParticipant.conversation_id == message.conversation_id,  # type: ignore[union-attr]
                m.ConversationParticipant.user_id == viewer.id,
            )
        )
        if member is None:
            raise ApiError(404, "REPORT_TARGET_NOT_FOUND", "What you're reporting no longer exists.")

    # One open report per person per target: a second tap doesn't create duplicates.
    existing = await session.scalar(
        select(m.Report).where(
            m.Report.reporter_id == viewer.id, m.Report.target_type == body.targetType,
            m.Report.target_id == body.targetId, m.Report.status == "open",
        )
    )
    if existing:
        return _report_out(existing)
    report = m.Report(
        reporter_id=viewer.id, target_type=body.targetType, target_id=body.targetId,
        reason=body.reason, details=body.details or None,
    )
    session.add(report)
    await session.commit()
    await session.refresh(report)
    return _report_out(report)


# SEND FEEDBACK about the app.
@router.post("/feedback", operation_id="sendFeedback", summary="Rate the app and tell us what to improve",
             status_code=201, response_class=Response, responses=error_responses(400, 401))
async def send_feedback(body: FeedbackInput, user_id: CurrentUserId, session: SessionDep) -> Response:
    viewer = await active_user(session, user_id)
    session.add(m.Feedback(user_id=viewer.id, rating=body.rating, text=body.text))
    await session.commit()
    return Response(status_code=201)


# ---------------------------------------------------------------- admin
# The admin check: logged in AND role == "admin", otherwise 403.
async def require_admin(user_id: CurrentUserId, session: SessionDep):  # type: ignore[no-untyped-def]
    viewer = await active_user(session, user_id)
    if viewer.role != "admin":
        raise ApiError(403, "ADMIN_ONLY", "Only administrators can do this.")
    return viewer


# Shortcut: an endpoint with `admin: Admin` only works for admins.
Admin = Annotated[object, Depends(require_admin)]


# A short human description of what was reported (listing title, person's name, or the message text).
async def _label(session: SessionDep, target_type: str, target_id: uuid.UUID) -> str:
    if target_type == "listing":
        listing = await session.get(m.Listing, target_id)
        return f"{listing.title} ({listing.status})" if listing else "Deleted listing"
    if target_type == "user":
        user = await session.get(m.User, target_id)
        return user.full_name if user else "Deleted user"
    message = await session.get(m.Message, target_id)
    if message is None:
        return "Deleted message"
    return f"“{message.body[:120]}{'…' if len(message.body) > 120 else ''}”"


# ADMIN: list reports (open ones by default), newest first, with who reported and who is responsible.
@router.get("/admin/reports", operation_id="getAdminReports", summary="Reports to review (admins)",
            responses=error_responses(401, 403))
async def get_admin_reports(params: Annotated[AdminReportParams, Query()], admin: Admin, session: SessionDep) -> list[AdminReport]:
    rows = (
        await session.execute(
            select(m.Report, m.User.full_name, m.User.role)
            .join(m.User, m.User.id == m.Report.reporter_id)
            .where(m.Report.status == params.status)
            .order_by(m.Report.created_at.desc())
            .limit(200)
        )
    ).all()
    result = []
    for row in rows:
        report: m.Report = row.Report
        owner_id = await _target_owner(session, report.target_type, report.target_id)
        owner = await session.get(m.User, owner_id) if owner_id else None
        result.append(
            AdminReport(
                **_report_out(report).model_dump(),
                reporter=UserRef(id=report.reporter_id, fullName=row.full_name, role=row.role),
                targetLabel=await _label(session, report.target_type, report.target_id),
                targetOwnerId=owner_id,
                targetOwnerName=owner.full_name if owner else None,
                targetOwnerBanned=bool(owner and owner.is_banned),
                resolvedAt=report.resolved_at,
            )
        )
    return result


# ADMIN: decide on a report.
#   dismiss        → nothing wrong, close it
#   remove_listing → the listing's status becomes "removed"
#   delete_message → the message is deleted
#   ban_user       → the responsible user is banned (admins can't be banned)
# Every open report about the same thing is closed too, and the decision is logged (admin_actions).
@router.post("/admin/reports/{reportId}/resolve", operation_id="resolveReport",
             summary="Act on a report (admins)", responses=error_responses(400, 401, 403, 404, 409))
async def resolve_report(reportId: int, body: ResolveReport, admin: Admin, session: SessionDep) -> Report:
    report = await session.get(m.Report, reportId)
    if report is None:
        raise ApiError(404, "REPORT_NOT_FOUND", "This report does not exist.")
    if report.status != "open":
        raise ApiError(409, "REPORT_CLOSED", "This report was already handled.")
    needed = ACTION_TARGETS.get(body.action)
    if needed and needed != report.target_type:
        raise ApiError(400, "INVALID_ACTION", f"That action only applies to a reported {needed}.")

    if body.action == "remove_listing":
        await session.execute(update(m.Listing).where(m.Listing.id == report.target_id).values(status="removed"))
    elif body.action == "delete_message":
        await session.execute(delete(m.Message).where(m.Message.id == report.target_id))
    elif body.action == "ban_user":
        owner_id = await _target_owner(session, report.target_type, report.target_id)
        owner = await session.get(m.User, owner_id) if owner_id else None
        if owner is None:
            raise ApiError(404, "USER_NOT_FOUND", "There's no one to ban for this report.")
        if owner.role == "admin":
            raise ApiError(400, "CANNOT_BAN_ADMIN", "Administrators can't be banned.")
        owner.is_banned = True

    # The same decision closes every open report about this target.
    status = "dismissed" if body.action == "dismiss" else "resolved"
    await session.execute(
        update(m.Report)
        .where(m.Report.target_type == report.target_type, m.Report.target_id == report.target_id, m.Report.status == "open")
        .values(status=status, resolved_by=admin.id, resolved_at=func.now())  # type: ignore[attr-defined]
    )
    session.add(m.AdminAction(admin_id=admin.id, action=body.action, target_type=report.target_type,  # type: ignore[attr-defined]
                              target_id=report.target_id, note=body.note))
    await session.commit()
    await session.refresh(report)
    return _report_out(report)


# ADMIN: ban or unban a user directly. A banned user can't log in or use the app,
# and their listings are hidden. Logged in admin_actions.
@router.post("/admin/users/{userId}/ban", operation_id="setUserBanned", summary="Ban or unban a user (admins)",
             status_code=204, response_class=Response, responses=error_responses(400, 401, 403, 404))
async def set_user_banned(userId: uuid.UUID, body: BanInput, admin: Admin, session: SessionDep) -> Response:
    user = await session.get(m.User, userId)
    if user is None:
        raise ApiError(404, "USER_NOT_FOUND", "This person is not available.")
    if user.role == "admin":
        raise ApiError(400, "CANNOT_BAN_ADMIN", "Administrators can't be banned.")
    user.is_banned = body.banned
    session.add(m.AdminAction(admin_id=admin.id, action="ban_user" if body.banned else "unban_user",  # type: ignore[attr-defined]
                              target_type="user", target_id=userId, note=body.note))
    await session.commit()
    return Response(status_code=204)


# ADMIN: read the latest 200 feedback entries.
@router.get("/admin/feedback", operation_id="getAdminFeedback", summary="Feedback from users (admins)",
            responses=error_responses(401, 403))
async def get_admin_feedback(admin: Admin, session: SessionDep) -> list[Feedback]:
    rows = (
        await session.execute(
            select(m.Feedback, m.User.full_name, m.User.role)
            .join(m.User, m.User.id == m.Feedback.user_id)
            .order_by(m.Feedback.created_at.desc())
            .limit(200)
        )
    ).all()
    return [
        Feedback(id=r.Feedback.id, rating=r.Feedback.rating, text=r.Feedback.text, createdAt=r.Feedback.created_at,
                 user=UserRef(id=r.Feedback.user_id, fullName=r.full_name, role=r.role))
        for r in rows
    ]


# ADMIN: platform numbers — each one is a SQL COUNT (students, owners, listings, reports...).
@router.get("/admin/stats", operation_id="getAdminStats", summary="Platform numbers (admins)",
            responses=error_responses(401, 403))
async def get_admin_stats(admin: Admin, session: SessionDep) -> AdminStats:
    async def count(query) -> int:  # type: ignore[no-untyped-def]
        return int(await session.scalar(query) or 0)

    users = select(func.count()).select_from(m.User)
    return AdminStats(
        students=await count(users.where(m.User.role == "student")),
        owners=await count(users.where(m.User.role == "owner")),
        bannedUsers=await count(users.where(m.User.is_banned.is_(True))),
        activeListings=await count(select(func.count()).select_from(m.Listing).where(m.Listing.status == "active")),
        openReports=await count(select(func.count()).select_from(m.Report).where(m.Report.status == "open")),
        conversations=await count(select(func.count()).select_from(m.Conversation)),
        messages=await count(select(func.count()).select_from(m.Message)),
        feedbackCount=await count(select(func.count()).select_from(m.Feedback)),
        averageRating=await session.scalar(select(func.round(func.avg(m.Feedback.rating), 1))),
        assistantQueries=await count(select(func.count()).select_from(m.AiQuery)),
    )
