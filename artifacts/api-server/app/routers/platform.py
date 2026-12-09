"""Cross-cutting screens of the rental platform.

    Notifications   GET /notifications · GET /notifications/unread-count · POST /notifications/{id}/read · POST /notifications/read-all
    Timeline        GET /activity
    Dashboard       GET /me/dashboard   (what is waiting for me + summaries, for students and for owners)
    Saved homes     GET /favorites · PUT|DELETE /favorites/{listingId} · GET /compare?ids=a,b,c
    Checklist       GET|PUT /listings/{id}/checklist   (a student's PRIVATE notes while viewing a home)
"""

import datetime as dt
import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response
from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from .. import listings
from .. import models as m
from ..dependencies import CurrentUserId, SessionDep
from ..errors import ApiError, error_responses
from ..listings import listing_refs
from ..profiles import active_user
from ..rental_common import NOT_FOUND, OPEN_VIEWING, require_role, utcnow
from ..schemas import ListingDetail, ListingSummary
from ..schemas_platform import (
    Dashboard, DashboardCounts, NextAction, Notification, NotificationList, PropertyRow, UnreadCount, ViewingChecklist,
    ViewingChecklistUpdate,
)
from ..schemas_rental import ActivityItem
from ..sweeps import run_sweeps
from .scheduling import _viewings_out

router = APIRouter(tags=["platform"])

CHECKLIST_KEYS = {"water", "electricity", "doors_windows", "furniture", "internet", "utilities", "terms"}


# ================================================================ notifications
def _note_out(n: m.Notification) -> Notification:
    return Notification(id=n.id, kind=n.kind, title=n.title, body=n.body, link=n.link, read=n.read_at is not None, createdAt=n.created_at)


async def _unread(session: AsyncSession, me: uuid.UUID) -> int:
    return await session.scalar(select(func.count()).select_from(m.Notification).where(
        m.Notification.user_id == me, m.Notification.read_at.is_(None))) or 0


@router.get("/notifications", operation_id="getNotifications", summary="My notifications, newest first", responses=error_responses(401))
async def get_notifications(user_id: CurrentUserId, session: SessionDep, limit: Annotated[int, Query(ge=1, le=100)] = 50) -> NotificationList:
    viewer = await active_user(session, user_id)
    await run_sweeps(session, viewer.id)
    rows = (await session.execute(select(m.Notification).where(m.Notification.user_id == viewer.id)
                                  .order_by(m.Notification.created_at.desc()).limit(limit))).scalars().all()
    return NotificationList(items=[_note_out(n) for n in rows], unreadCount=await _unread(session, viewer.id))


@router.get("/notifications/unread-count", operation_id="getUnreadNotificationCount", summary="How many notifications are unread",
            responses=error_responses(401))
async def get_unread_count(user_id: CurrentUserId, session: SessionDep) -> UnreadCount:
    viewer = await active_user(session, user_id)
    return UnreadCount(count=await _unread(session, viewer.id))


@router.post("/notifications/read-all", operation_id="markAllNotificationsRead", summary="Mark every notification as read",
             status_code=204, response_class=Response, responses=error_responses(401))
async def read_all(user_id: CurrentUserId, session: SessionDep) -> Response:
    viewer = await active_user(session, user_id)
    await session.execute(update(m.Notification).where(m.Notification.user_id == viewer.id, m.Notification.read_at.is_(None))
                          .values(read_at=utcnow()))
    await session.commit()
    return Response(status_code=204)


@router.post("/notifications/{notificationId}/read", operation_id="markNotificationRead", summary="Mark one notification as read",
             status_code=204, response_class=Response, responses=error_responses(401, 404))
async def read_one(notificationId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> Response:
    viewer = await active_user(session, user_id)
    row = await session.get(m.Notification, notificationId)
    if row is None or row.user_id != viewer.id:
        raise NOT_FOUND
    if row.read_at is None:
        row.read_at = utcnow()
        await session.commit()
    return Response(status_code=204)


@router.get("/activity", operation_id="getActivity", summary="My rental timeline, newest first", responses=error_responses(401))
async def get_activity(user_id: CurrentUserId, session: SessionDep, limit: Annotated[int, Query(ge=1, le=200)] = 100) -> list[ActivityItem]:
    viewer = await active_user(session, user_id)
    rows = (await session.execute(select(m.ActivityEvent).where(or_(m.ActivityEvent.student_id == viewer.id, m.ActivityEvent.owner_id == viewer.id))
                                  .order_by(m.ActivityEvent.created_at.desc()).limit(limit))).scalars().all()
    refs = await listing_refs(session, {r.listing_id for r in rows if r.listing_id})
    return [ActivityItem(id=r.id, kind=r.kind, text=r.text, subjectType=r.subject_type, subjectId=r.subject_id,
                         listing=refs.get(r.listing_id) if r.listing_id else None, createdAt=r.created_at) for r in rows]


# ================================================================ dashboard
@router.get("/me/dashboard", operation_id="getDashboard", summary="What is waiting for me, plus summaries", responses=error_responses(401))
async def get_dashboard(user_id: CurrentUserId, session: SessionDep) -> Dashboard:
    viewer = await active_user(session, user_id)
    await run_sweeps(session, viewer.id)
    me, now = viewer.id, utcnow()
    is_owner = viewer.role == "owner"
    mine = lambda col_owner, col_student: col_owner == me if is_owner else col_student == me  # noqa: E731
    count = lambda q: session.scalar(q)  # noqa: E731

    upcoming_rows = (await session.execute(select(m.Viewing).where(
        or_(m.Viewing.owner_id == me, m.Viewing.student_id == me), m.Viewing.status.in_(["confirmed", "reschedule_requested"]),
        m.Viewing.scheduled_at > now).order_by(m.Viewing.scheduled_at).limit(5))).scalars().all()
    pending_requests = await count(select(func.count()).select_from(m.Viewing).where(m.Viewing.owner_id == me, m.Viewing.status == "pending")) or 0
    open_apps = await count(select(func.count()).select_from(m.Application).where(
        mine(m.Application.owner_id, m.Application.student_id),
        m.Application.status.in_(["submitted", "under_review", "clarification_requested", "offer_received"]))) or 0
    pending_offers = await count(select(func.count()).select_from(m.Offer).where(
        mine(m.Offer.owner_id, m.Offer.student_id), m.Offer.status == "pending")) or 0
    active_rentals = await count(select(func.count()).select_from(m.Contract).where(
        mine(m.Contract.owner_id, m.Contract.student_id), m.Contract.status == "active")) or 0
    saved = await count(select(func.count()).select_from(m.Favorite).where(m.Favorite.user_id == me)) or 0
    my_listings = (await session.execute(select(m.Listing).where(m.Listing.owner_id == me, m.Listing.status != "removed"))).scalars().all() if is_owner else []
    counts = DashboardCounts(
        pendingViewingRequests=pending_requests, upcomingViewings=len(upcoming_rows), openApplications=open_apps,
        pendingOffers=pending_offers, activeRentals=active_rentals, savedProperties=saved,
        activeListings=sum(1 for l in my_listings if l.status == "active"), rentedListings=sum(1 for l in my_listings if l.status == "rented"),
        unreadNotifications=await _unread(session, me),
    )

    actions: list[NextAction] = []

    def add(kind: str, title: str, subtitle: str | None, link: str) -> None:
        actions.append(NextAction(kind=kind, title=title, subtitle=subtitle, link=link))

    title_of: dict[uuid.UUID, str] = {}

    async def title(listing_id: uuid.UUID) -> str:
        if listing_id not in title_of:
            title_of[listing_id] = await session.scalar(select(m.Listing.title).where(m.Listing.id == listing_id)) or "Home"
        return title_of[listing_id]

    # waiting viewings
    for v in (await session.execute(select(m.Viewing).where(m.Viewing.owner_id == me, m.Viewing.status == "pending", m.Viewing.scheduled_at > now)
                                    .order_by(m.Viewing.scheduled_at).limit(3))).scalars():
        add("viewing_request", "Confirm a viewing request", await title(v.listing_id), "/rentals?tab=viewings")
    for v in (await session.execute(select(m.Viewing).where(
            or_(m.Viewing.owner_id == me, m.Viewing.student_id == me), m.Viewing.status == "reschedule_requested", m.Viewing.proposed_by != me))).scalars():
        add("viewing_reschedule", "Answer a new viewing time", await title(v.listing_id), "/rentals?tab=viewings")
    # applications and offers
    if is_owner:
        for a in (await session.execute(select(m.Application).where(m.Application.owner_id == me, m.Application.status == "submitted")
                                        .order_by(m.Application.created_at).limit(3))).scalars():
            add("review_application", "Review a rental application", await title(a.listing_id), f"/applications/{a.id}")
        for o in (await session.execute(select(m.Offer).where(m.Offer.owner_id == me, m.Offer.status == "changes_requested"))).scalars():
            add("offer_changes", "A student asked for changes", await title(o.listing_id), f"/applications/{o.application_id}")
    else:
        for o in (await session.execute(select(m.Offer).where(m.Offer.student_id == me, m.Offer.status == "pending"))).scalars():
            add("review_offer", "Review a rental offer", await title(o.listing_id), f"/applications/{o.application_id}")
        for a in (await session.execute(select(m.Application).where(m.Application.student_id == me, m.Application.status == "clarification_requested"))).scalars():
            add("answer_question", "The owner has a question", await title(a.listing_id), f"/applications/{a.id}")
        done = (await session.execute(select(m.Viewing).where(m.Viewing.student_id == me, m.Viewing.status == "completed")
                                      .order_by(m.Viewing.scheduled_at.desc()).limit(5))).scalars().all()
        for v in done:
            applied = await session.scalar(select(m.Application.id).where(m.Application.student_id == me, m.Application.listing_id == v.listing_id,
                                                                          m.Application.status.in_(["submitted", "under_review", "clarification_requested", "offer_received", "converted"])))
            if applied is None:
                add("apply", "You visited this home. Ready to apply?", await title(v.listing_id), f"/listings/{v.listing_id}")
    # agreements
    for c in (await session.execute(select(m.Contract).where(m.Contract.status == "pending_signature", or_(
            and_(m.Contract.owner_id == me, m.Contract.owner_signed_at.is_(None)),
            and_(m.Contract.student_id == me, m.Contract.student_signed_at.is_(None)))))).scalars():
        add("acknowledge", "Acknowledge the rental terms", await title(c.listing_id), f"/contracts/{c.id}")
    # payments
    if is_owner:
        for p, c in (await session.execute(select(m.Payment, m.Contract).join(m.Contract, m.Contract.id == m.Payment.contract_id)
                                           .where(m.Contract.owner_id == me, m.Payment.status == "reported").limit(3))).all():
            add("confirm_payment", "Confirm a payment", p.label, f"/contracts/{c.id}")
        open_maint = (await session.execute(select(m.MaintenanceRequest).where(m.MaintenanceRequest.owner_id == me, m.MaintenanceRequest.status == "open").limit(3))).scalars().all()
        for r in open_maint:
            add("maintenance", "A tenant reported a problem", r.title, f"/contracts/{r.contract_id}")
        has_hours = await session.scalar(select(func.count()).select_from(m.AvailabilityRule).where(m.AvailabilityRule.user_id == me))
        if my_listings and not has_hours:
            add("set_hours", "Set your viewing hours", "Students can only book times you offer", "/availability")
    else:
        for p, c in (await session.execute(select(m.Payment, m.Contract).join(m.Contract, m.Contract.id == m.Payment.contract_id)
                                           .where(m.Contract.student_id == me, m.Contract.status == "active", m.Payment.status == "due",
                                                  m.Payment.due_date <= now.date() + dt.timedelta(days=3)).limit(3))).all():
            add("pay", "A payment is due", f"{p.label} · {p.due_date:%d %b}", f"/contracts/{c.id}")

    properties: list[PropertyRow] = []
    if is_owner and my_listings:
        refs = await listing_refs(session, {l.id for l in my_listings})
        today = now.date()
        active = (await session.execute(select(m.Contract).where(m.Contract.owner_id == me, m.Contract.status == "active",
                                                                  m.Contract.start_date <= today, m.Contract.end_date >= today))).scalars().all()
        apps = dict((await session.execute(select(m.Application.listing_id, func.count()).where(
            m.Application.owner_id == me, m.Application.status.in_(["submitted", "under_review", "clarification_requested", "offer_received"]))
            .group_by(m.Application.listing_id))).all())
        views = dict((await session.execute(select(m.Viewing.listing_id, func.count()).where(
            m.Viewing.owner_id == me, m.Viewing.status.in_(OPEN_VIEWING), m.Viewing.scheduled_at > now).group_by(m.Viewing.listing_id))).all())
        for l in my_listings:
            if l.id in refs:
                properties.append(PropertyRow(
                    listing=refs[l.id], occupiedPlaces=sum(c.occupants for c in active if c.listing_id == l.id), capacity=l.max_occupants,
                    openApplications=apps.get(l.id, 0), upcomingViewings=views.get(l.id, 0)))
    return Dashboard(role=viewer.role, counts=counts, nextActions=actions[:12], upcomingViewings=await _viewings_out(session, list(upcoming_rows)),
                     properties=properties)


# ================================================================ saved homes + comparison
@router.get("/favorites", operation_id="getFavorites", summary="My saved homes, newest saved first", responses=error_responses(401))
async def get_favorites(user_id: CurrentUserId, session: SessionDep) -> list[ListingSummary]:
    viewer = await active_user(session, user_id)
    distance = None
    if viewer.university_id is not None:
        distance = listings.distance_km(*await listings.university_coordinates(session, viewer.university_id))
    rows = (await session.execute(
        listings._summary_query(distance).join(m.Favorite, m.Favorite.listing_id == m.Listing.id)
        .where(m.Favorite.user_id == viewer.id, m.Listing.status != "removed", m.User.is_banned.is_(False))
        .order_by(m.Favorite.created_at.desc())
    )).all()
    return [ListingSummary.model_validate(listings._summary_fields(row)) for row in rows]


@router.put("/favorites/{listingId}", operation_id="saveListing", summary="Save a home to my shortlist", status_code=204,
            response_class=Response, responses=error_responses(401, 404))
async def save_listing(listingId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> Response:
    viewer = await active_user(session, user_id)
    listing = await session.get(m.Listing, listingId)
    if listing is None or listing.status in ("removed", "hidden"):
        raise NOT_FOUND
    await session.execute(pg_insert(m.Favorite).values(user_id=viewer.id, listing_id=listingId).on_conflict_do_nothing())
    await session.commit()
    return Response(status_code=204)


@router.delete("/favorites/{listingId}", operation_id="unsaveListing", summary="Remove a home from my shortlist", status_code=204,
               response_class=Response, responses=error_responses(401))
async def unsave_listing(listingId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> Response:
    viewer = await active_user(session, user_id)
    fav = await session.get(m.Favorite, (viewer.id, listingId))
    if fav is not None:
        await session.delete(fav)
        await session.commit()
    return Response(status_code=204)


@router.get("/compare", operation_id="compareListings", summary="Full details of 2 or 3 homes for a side-by-side comparison",
            responses=error_responses(400, 401, 404))
async def compare_listings(ids: Annotated[str, Query(description="Comma-separated listing ids (2 or 3)")],
                           user_id: CurrentUserId, session: SessionDep) -> list[ListingDetail]:
    viewer = await active_user(session, user_id)
    try:
        wanted = list(dict.fromkeys(uuid.UUID(part) for part in ids.split(",") if part))
    except ValueError:
        raise ApiError(400, "INVALID_IDS", "Those homes could not be compared.") from None
    if not 2 <= len(wanted) <= 3:
        raise ApiError(400, "COMPARE_COUNT", "Choose two or three homes to compare.")
    return [await listings.detail(session, lid, viewer, count_view=False) for lid in wanted]


# ================================================================ viewing checklist (private)
@router.get("/listings/{listingId}/checklist", operation_id="getViewingChecklist",
            summary="My private inspection checklist and notes for a home", responses=error_responses(401, 403))
async def get_checklist(listingId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> ViewingChecklist:
    viewer = await active_user(session, user_id)
    require_role(viewer, "student", "Only students keep viewing checklists.")
    row = (await session.execute(select(m.ViewingChecklist).where(m.ViewingChecklist.student_id == viewer.id,
                                                                  m.ViewingChecklist.listing_id == listingId))).scalar_one_or_none()
    return ViewingChecklist(checked=list(row.checked) if row else [], notes=row.notes if row else None)


@router.put("/listings/{listingId}/checklist", operation_id="saveViewingChecklist",
            summary="Save my private inspection checklist and notes", responses=error_responses(400, 401, 403, 404))
async def save_checklist(listingId: uuid.UUID, body: ViewingChecklistUpdate, user_id: CurrentUserId, session: SessionDep) -> ViewingChecklist:
    viewer = await active_user(session, user_id)
    require_role(viewer, "student", "Only students keep viewing checklists.")
    if await session.get(m.Listing, listingId) is None:
        raise NOT_FOUND
    if not set(body.checked) <= CHECKLIST_KEYS:
        raise ApiError(400, "INVALID_ITEM", "Unknown checklist item.")
    values = dict(student_id=viewer.id, listing_id=listingId, checked=sorted(set(body.checked)), notes=body.notes or None, updated_at=utcnow())
    await session.execute(pg_insert(m.ViewingChecklist).values(id=uuid.uuid4(), **values).on_conflict_do_update(
        index_elements=["student_id", "listing_id"], set_={k: v for k, v in values.items() if k not in ("student_id", "listing_id")}))
    await session.commit()
    return ViewingChecklist(checked=values["checked"], notes=values["notes"])
