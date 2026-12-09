"""Viewing appointments, driven by real availability.

    Owner / student calendars  GET|PUT /me/availability · POST|DELETE /me/availability/exceptions · PUT /me/viewing-settings
    Suggested times            GET /listings/{id}/viewing-slots
    Viewings                   POST /viewings · GET /viewings · POST /viewings/{id}/respond|cancel|complete|no-show
    Rescheduling               POST /viewings/{id}/reschedule · POST /viewings/{id}/reschedule/respond
    Calendar export            GET /viewings/{id}/calendar.ics

Rules enforced here (not in the app): no double-booking of the owner or the student, no past or unavailable times,
no inactive listings, only the two people involved can touch a viewing, and a new time never replaces a confirmed
one until the other person accepts it. See app/scheduling.py for how slots are matched.
"""

import datetime as dt
import uuid

from fastapi import APIRouter, Response
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from .. import models as m
from ..dependencies import CurrentUserId, SessionDep
from ..errors import ApiError, error_responses
from ..listings import listing_refs
from ..notifications import push, record
from ..profiles import active_user
from ..rental_common import (
    FORBIDDEN, NOT_FOUND, OPEN_VIEWING, assert_not_blocked, aware, require_role, user_refs, utcnow, when_local,
)
from ..scheduling import TZ, Availability, DayBlock, Window
from ..schemas_rental import (
    AvailabilityException, AvailabilityExceptionCreate, AvailabilityRule, AvailabilityRulesReplace, MyAvailability,
    Slot, SlotList, Viewing, ViewingCreate, ViewingReschedule, ViewingRescheduleRespond, ViewingRespond,
    ViewingSettings, ViewingSettingsUpdate,
)

router = APIRouter(tags=["scheduling"])

DEFAULTS = dict(slot_minutes=30, buffer_minutes=0, auto_confirm=False, min_notice_hours=2, horizon_days=21)
SLOT_TAKEN = ApiError(409, "SLOT_TAKEN", "That time is no longer available. Please pick another time.")


def _hhmm(value: dt.time) -> str:
    return value.strftime("%H:%M")


def _t(value: str) -> dt.time:
    return dt.time.fromisoformat(value)


# ================================================================ availability
async def _settings(session: AsyncSession, owner_id: uuid.UUID) -> m.ViewingSettings:
    row = await session.get(m.ViewingSettings, owner_id)
    return row if row is not None else m.ViewingSettings(user_id=owner_id, **DEFAULTS)


def _settings_out(row: m.ViewingSettings) -> ViewingSettings:
    return ViewingSettings(
        slotMinutes=row.slot_minutes, bufferMinutes=row.buffer_minutes, autoConfirm=row.auto_confirm,
        minNoticeHours=row.min_notice_hours, horizonDays=row.horizon_days,
    )


@router.get("/me/availability", operation_id="getMyAvailability",
            summary="My weekly availability (owner viewing hours, or student classes), blocked dates and settings",
            responses=error_responses(401))
async def get_my_availability(user_id: CurrentUserId, session: SessionDep) -> MyAvailability:
    viewer = await active_user(session, user_id)
    rules = (
        await session.execute(
            select(m.AvailabilityRule).where(m.AvailabilityRule.user_id == viewer.id)
            .order_by(m.AvailabilityRule.weekday, m.AvailabilityRule.start_time)
        )
    ).scalars().all()
    exceptions = (
        await session.execute(
            select(m.AvailabilityException)
            .where(m.AvailabilityException.user_id == viewer.id, m.AvailabilityException.day >= dt.datetime.now(TZ).date())
            .order_by(m.AvailabilityException.day)
        )
    ).scalars().all()
    return MyAvailability(
        rules=[
            AvailabilityRule(id=r.id, kind=r.kind, weekday=r.weekday, startTime=_hhmm(r.start_time), endTime=_hhmm(r.end_time),
                             listingId=r.listing_id, label=r.label)
            for r in rules
        ],
        exceptions=[
            AvailabilityException(id=e.id, day=e.day, startTime=_hhmm(e.start_time) if e.start_time else None,
                                  endTime=_hhmm(e.end_time) if e.end_time else None, note=e.note)
            for e in exceptions
        ],
        settings=_settings_out(await _settings(session, viewer.id)),
    )


@router.put("/me/availability", operation_id="replaceMyAvailability",
            summary="Replace my weekly availability with this list", responses=error_responses(400, 401, 403))
async def replace_my_availability(body: AvailabilityRulesReplace, user_id: CurrentUserId, session: SessionDep) -> MyAvailability:
    viewer = await active_user(session, user_id)
    mine = set((await session.execute(select(m.Listing.id).where(m.Listing.owner_id == viewer.id))).scalars().all())
    for rule in body.rules:
        if viewer.role == "owner" and rule.kind != "available":
            raise ApiError(400, "OWNER_BUSY_RULE", "Owners list the hours they can show a home.")
        if rule.listingId is not None and (viewer.role != "owner" or rule.listingId not in mine):
            raise ApiError(403, "NOT_YOUR_LISTING", "You can only set hours for your own homes.")
    await session.execute(delete(m.AvailabilityRule).where(m.AvailabilityRule.user_id == viewer.id))
    for rule in body.rules:
        session.add(m.AvailabilityRule(
            id=uuid.uuid4(), user_id=viewer.id, listing_id=rule.listingId if viewer.role == "owner" else None, kind=rule.kind,
            weekday=rule.weekday, start_time=_t(rule.startTime), end_time=_t(rule.endTime), label=rule.label or None,
        ))
    await session.commit()
    return await get_my_availability(user_id, session)


@router.post("/me/availability/exceptions", operation_id="addAvailabilityException", status_code=201,
             summary="Block a date (or part of a date)", responses=error_responses(400, 401))
async def add_availability_exception(body: AvailabilityExceptionCreate, user_id: CurrentUserId, session: SessionDep) -> MyAvailability:
    viewer = await active_user(session, user_id)
    if body.day < dt.datetime.now(TZ).date():
        raise ApiError(400, "PAST_DATE", "Choose a date that is today or later.")
    session.add(m.AvailabilityException(
        id=uuid.uuid4(), user_id=viewer.id, day=body.day, note=body.note or None,
        start_time=_t(body.startTime) if body.startTime else None, end_time=_t(body.endTime) if body.endTime else None,
    ))
    await session.commit()
    return await get_my_availability(user_id, session)


@router.delete("/me/availability/exceptions/{exceptionId}", operation_id="deleteAvailabilityException",
               summary="Remove a blocked date", responses=error_responses(401, 404))
async def delete_availability_exception(exceptionId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> MyAvailability:
    viewer = await active_user(session, user_id)
    row = await session.get(m.AvailabilityException, exceptionId)
    if row is None or row.user_id != viewer.id:
        raise NOT_FOUND
    await session.delete(row)
    await session.commit()
    return await get_my_availability(user_id, session)


@router.put("/me/viewing-settings", operation_id="updateViewingSettings",
            summary="Owner: slot length, buffer, notice and whether bookings need approval",
            responses=error_responses(400, 401, 403))
async def update_viewing_settings(body: ViewingSettingsUpdate, user_id: CurrentUserId, session: SessionDep) -> ViewingSettings:
    viewer = await active_user(session, user_id)
    require_role(viewer, "owner", "Only property owners set viewing rules.")
    row = await session.get(m.ViewingSettings, viewer.id)
    if row is None:
        row = m.ViewingSettings(user_id=viewer.id)
        session.add(row)
    row.slot_minutes, row.buffer_minutes, row.auto_confirm = body.slotMinutes, body.bufferMinutes, body.autoConfirm
    row.min_notice_hours, row.horizon_days = body.minNoticeHours, body.horizonDays
    await session.commit()
    return _settings_out(row)


# ================================================================ matching
async def _availability_for(
    session: AsyncSession, listing: m.Listing, student_id: uuid.UUID, exclude: uuid.UUID | None = None
) -> tuple[Availability, m.ViewingSettings, bool]:
    """Load both people's calendars and their other viewings. Only the AVAILABLE TIMES leave this function:
    the owner never sees the student's classes, and the student never sees the owner's other bookings."""
    owner_id = listing.owner_id
    settings = await _settings(session, owner_id)
    rules = (await session.execute(select(m.AvailabilityRule).where(m.AvailabilityRule.user_id == owner_id))).scalars().all()
    specific = [r for r in rules if r.listing_id == listing.id]
    owner_rules = specific or [r for r in rules if r.listing_id is None]
    s_rules = (await session.execute(select(m.AvailabilityRule).where(m.AvailabilityRule.user_id == student_id))).scalars().all()
    blocks = (
        await session.execute(
            select(m.AvailabilityException).where(m.AvailabilityException.user_id.in_([owner_id, student_id]))
        )
    ).scalars().all()

    def block(e: m.AvailabilityException) -> DayBlock:
        return DayBlock(day=e.day, start=e.start_time, end=e.end_time)

    open_viewings = (
        await session.execute(
            select(m.Viewing).where(
                m.Viewing.status.in_(OPEN_VIEWING), m.Viewing.ends_at > utcnow(),
                (m.Viewing.owner_id == owner_id) | (m.Viewing.student_id == student_id),
            )
        )
    ).scalars().all()
    skip = lambda v: exclude is not None and v.id == exclude  # noqa: E731
    availability = Availability(
        duration=dt.timedelta(minutes=settings.slot_minutes),
        buffer=dt.timedelta(minutes=settings.buffer_minutes),
        min_notice=dt.timedelta(hours=settings.min_notice_hours),
        owner_windows=[Window(r.weekday, r.start_time, r.end_time) for r in owner_rules if r.kind == "available"],
        owner_blocks=[block(e) for e in blocks if e.user_id == owner_id],
        owner_busy=[(v.scheduled_at, v.ends_at) for v in open_viewings if v.owner_id == owner_id and not skip(v)],
        student_busy_windows=[Window(r.weekday, r.start_time, r.end_time) for r in s_rules if r.kind == "busy"],
        student_free_windows=[Window(r.weekday, r.start_time, r.end_time) for r in s_rules if r.kind == "available"],
        student_blocks=[block(e) for e in blocks if e.user_id == student_id],
        student_busy=[(v.scheduled_at, v.ends_at) for v in open_viewings if v.student_id == student_id and not skip(v)],
    )
    return availability, settings, bool(availability.owner_windows)


async def _lock_owner(session: AsyncSession, owner_id: uuid.UUID) -> None:
    """Serialise bookings for one owner: two people booking at the same moment queue up here."""
    await session.execute(select(m.User.id).where(m.User.id == owner_id).with_for_update())


def _check_time(when: dt.datetime, availability: Availability, settings: m.ViewingSettings) -> None:
    now = utcnow()
    if when <= now:
        raise ApiError(400, "PAST_TIME", "Choose a time in the future.")
    if when.astimezone(TZ).date() > now.astimezone(TZ).date() + dt.timedelta(days=settings.horizon_days):
        raise ApiError(400, "TOO_FAR", f"Viewings can be booked up to {settings.horizon_days} days ahead.")
    if not availability.is_free(when, now):
        raise SLOT_TAKEN


async def _active_listing(session: AsyncSession, listing_id: uuid.UUID) -> m.Listing:
    listing = await session.get(m.Listing, listing_id)
    if listing is None or listing.status != "active":
        raise ApiError(400, "LISTING_UNAVAILABLE", "This home is not available for viewings.")
    return listing


@router.get("/listings/{listingId}/viewing-slots", operation_id="getViewingSlots",
            summary="Times when this home can be viewed (matched with my own schedule if I set one)",
            responses=error_responses(400, 401, 403, 404))
async def get_viewing_slots(listingId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> SlotList:
    viewer = await active_user(session, user_id)
    require_role(viewer, "student", "Only students book viewings.")
    listing = await session.get(m.Listing, listingId)
    if listing is None:
        raise NOT_FOUND
    if listing.status != "active":
        raise ApiError(400, "LISTING_UNAVAILABLE", "This home is not available for viewings.")
    if listing.owner_id == viewer.id:
        raise ApiError(400, "OWN_LISTING", "You can't book a viewing of your own listing.")
    availability, settings, has_hours = await _availability_for(session, listing, viewer.id)
    now = utcnow()
    slots = availability.slots(now.astimezone(TZ).date(), settings.horizon_days + 1, now) if has_hours else []
    return SlotList(
        slots=[Slot(startsAt=a, endsAt=b) for a, b in slots], ownerHasAvailability=has_hours,
        studentScheduleUsed=availability.student_schedule_used, slotMinutes=settings.slot_minutes,
        autoConfirm=settings.auto_confirm, timezone="Asia/Baghdad",
    )


# ================================================================ viewings
async def _viewings_out(session: AsyncSession, rows: list[m.Viewing]) -> list[Viewing]:
    listings = await listing_refs(session, {r.listing_id for r in rows})
    users = await user_refs(session, {r.student_id for r in rows} | {r.owner_id for r in rows})
    return [
        Viewing(
            id=r.id, listing=listings[r.listing_id], student=users[r.student_id], owner=users[r.owner_id],
            scheduledAt=r.scheduled_at, endsAt=r.ends_at, proposedAt=r.proposed_at, proposedById=r.proposed_by,
            mode=r.mode, note=r.note, ownerNote=r.owner_note, status=r.status, createdAt=r.created_at,
        )
        for r in rows
        if r.listing_id in listings
    ]


async def _my_viewing(session: AsyncSession, viewing_id: uuid.UUID, me: uuid.UUID, lock: bool = False) -> m.Viewing:
    query = select(m.Viewing).where(m.Viewing.id == viewing_id)
    if lock:
        query = query.with_for_update()
    row = (await session.execute(query)).scalar_one_or_none()
    if row is None or me not in (row.student_id, row.owner_id):
        raise NOT_FOUND
    return row


def _other(row: m.Viewing, me: uuid.UUID) -> uuid.UUID:
    return row.owner_id if me == row.student_id else row.student_id


async def _log(session: AsyncSession, row: m.Viewing, kind: str, line: str) -> None:
    await record(session, listing_id=row.listing_id, student_id=row.student_id, owner_id=row.owner_id,
                 subject_type="viewing", subject_id=row.id, kind=kind, line=line)


@router.post("/viewings", operation_id="requestViewing", summary="Book a viewing at one of the offered times",
             status_code=201, responses=error_responses(400, 401, 403, 404, 409))
async def request_viewing(body: ViewingCreate, user_id: CurrentUserId, session: SessionDep) -> Viewing:
    viewer = await active_user(session, user_id)
    require_role(viewer, "student", "Only students can request a viewing.")
    listing = await _active_listing(session, body.listingId)
    if listing.owner_id == viewer.id:
        raise ApiError(400, "OWN_LISTING", "You can't book a viewing of your own listing.")
    await assert_not_blocked(session, viewer.id, listing.owner_id)
    when = aware(body.scheduledAt)
    await _lock_owner(session, listing.owner_id)
    mine = await session.scalar(
        select(m.Viewing.id).where(m.Viewing.listing_id == listing.id, m.Viewing.student_id == viewer.id,
                                   m.Viewing.status.in_(OPEN_VIEWING))
    )
    if mine is not None:
        raise ApiError(409, "VIEWING_EXISTS", "You already have a viewing for this home. Cancel it to pick a new time.")
    availability, settings, has_hours = await _availability_for(session, listing, viewer.id)
    if not has_hours:
        raise ApiError(400, "NO_AVAILABILITY", "The owner has not set viewing hours yet. Send them a message instead.")
    _check_time(when, availability, settings)
    row = m.Viewing(
        id=uuid.uuid4(), listing_id=listing.id, student_id=viewer.id, owner_id=listing.owner_id, scheduled_at=when,
        ends_at=when + dt.timedelta(minutes=settings.slot_minutes), mode=body.mode, note=body.note or None,
        status="confirmed" if settings.auto_confirm else "pending",
    )
    session.add(row)
    try:
        await session.flush()
    except IntegrityError:  # the database's own double-booking guard
        await session.rollback()
        raise SLOT_TAKEN from None
    stamp = when_local(when)
    if settings.auto_confirm:
        await _log(session, row, "viewing_confirmed", f"Viewing booked and confirmed for {stamp}")
        await push(session, viewer.id, "viewing_confirmed", "Viewing confirmed", f"{listing.title} · {stamp}", "/rentals?tab=viewings")
        await push(session, listing.owner_id, "viewing_confirmed", "New viewing booked", f"{listing.title} · {stamp}", "/rentals?tab=viewings")
    else:
        await _log(session, row, "viewing_requested", f"Viewing requested for {stamp}")
        await push(session, listing.owner_id, "viewing_requested", "New viewing request", f"{listing.title} · {stamp}", "/rentals?tab=viewings")
    await session.commit()
    return (await _viewings_out(session, [row]))[0]


@router.get("/viewings", operation_id="getViewings", summary="Viewings you requested or received, soonest first",
            responses=error_responses(401))
async def get_viewings(user_id: CurrentUserId, session: SessionDep) -> list[Viewing]:
    from ..sweeps import run_sweeps  # local import: sweeps also uses this module's models only

    viewer = await active_user(session, user_id)
    await run_sweeps(session, viewer.id)
    rows = (
        await session.execute(
            select(m.Viewing).where((m.Viewing.student_id == viewer.id) | (m.Viewing.owner_id == viewer.id))
            .order_by(m.Viewing.scheduled_at.desc())
        )
    ).scalars().all()
    return await _viewings_out(session, list(rows))


@router.post("/viewings/{viewingId}/respond", operation_id="respondToViewing",
             summary="Owner: confirm or decline a viewing request", responses=error_responses(400, 401, 403, 404))
async def respond_to_viewing(viewingId: uuid.UUID, body: ViewingRespond, user_id: CurrentUserId, session: SessionDep) -> Viewing:
    viewer = await active_user(session, user_id)
    row = await _my_viewing(session, viewingId, viewer.id, lock=True)
    if row.owner_id != viewer.id:
        raise FORBIDDEN
    if row.status != "pending":
        raise ApiError(400, "NOT_PENDING", "This request has already been answered.")
    if row.scheduled_at <= utcnow():
        raise ApiError(400, "PAST_TIME", "That time has already passed.")
    stamp = when_local(row.scheduled_at)
    if body.action == "decline":
        row.status = "declined"
        await _log(session, row, "viewing_declined", f"Viewing for {stamp} declined")
        await push(session, row.student_id, "viewing_declined", "Viewing declined", body.note or stamp, "/rentals?tab=viewings")
    else:
        row.status = "confirmed"
        await _log(session, row, "viewing_confirmed", f"Viewing confirmed for {stamp}")
        await push(session, row.student_id, "viewing_confirmed", "Viewing confirmed", stamp, "/rentals?tab=viewings")
    row.owner_note, row.updated_at = body.note or None, utcnow()
    await session.commit()
    return (await _viewings_out(session, [row]))[0]


@router.post("/viewings/{viewingId}/cancel", operation_id="cancelViewing", summary="Cancel a viewing",
             responses=error_responses(400, 401, 404))
async def cancel_viewing(viewingId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> Viewing:
    viewer = await active_user(session, user_id)
    row = await _my_viewing(session, viewingId, viewer.id, lock=True)
    if row.status not in OPEN_VIEWING:
        raise ApiError(400, "NOT_OPEN", "This viewing can't be cancelled anymore.")
    row.status, row.proposed_at, row.proposed_by, row.updated_at = "cancelled", None, None, utcnow()
    stamp = when_local(row.scheduled_at)
    await _log(session, row, "viewing_cancelled", f"Viewing for {stamp} cancelled")
    await push(session, _other(row, viewer.id), "viewing_cancelled", "Viewing cancelled", stamp, "/rentals?tab=viewings")
    await session.commit()
    return (await _viewings_out(session, [row]))[0]


@router.get("/viewings/{viewingId}/reschedule-slots", operation_id="getRescheduleSlots",
            summary="Times that work for BOTH people if this viewing is moved", responses=error_responses(400, 401, 404))
async def get_reschedule_slots(viewingId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> SlotList:
    viewer = await active_user(session, user_id)
    row = await _my_viewing(session, viewingId, viewer.id)
    if row.status != "confirmed":
        raise ApiError(400, "NOT_CONFIRMED", "Only a confirmed viewing can be rescheduled.")
    listing = await _active_listing(session, row.listing_id)
    availability, settings, has_hours = await _availability_for(session, listing, row.student_id, exclude=row.id)
    now = utcnow()
    found = availability.slots(now.astimezone(TZ).date(), settings.horizon_days + 1, now) if has_hours else []
    return SlotList(slots=[Slot(startsAt=a, endsAt=b) for a, b in found], ownerHasAvailability=has_hours,
                    studentScheduleUsed=availability.student_schedule_used, slotMinutes=settings.slot_minutes,
                    autoConfirm=settings.auto_confirm, timezone="Asia/Baghdad")


@router.post("/viewings/{viewingId}/reschedule", operation_id="requestViewingReschedule",
             summary="Ask to move a confirmed viewing (the other person must accept)",
             responses=error_responses(400, 401, 404, 409))
async def request_reschedule(viewingId: uuid.UUID, body: ViewingReschedule, user_id: CurrentUserId, session: SessionDep) -> Viewing:
    viewer = await active_user(session, user_id)
    row = await _my_viewing(session, viewingId, viewer.id, lock=True)
    if row.status != "confirmed":
        raise ApiError(400, "NOT_CONFIRMED", "Only a confirmed viewing can be rescheduled.")
    listing = await _active_listing(session, row.listing_id)
    when = aware(body.scheduledAt)
    await _lock_owner(session, row.owner_id)
    availability, settings, _ = await _availability_for(session, listing, row.student_id, exclude=row.id)
    _check_time(when, availability, settings)
    row.proposed_at, row.proposed_by, row.status, row.updated_at = when, viewer.id, "reschedule_requested", utcnow()
    stamp = when_local(when)
    await _log(session, row, "viewing_reschedule_requested", f"New time proposed for the viewing: {stamp}")
    await push(session, _other(row, viewer.id), "viewing_reschedule_requested", "New time proposed", f"{listing.title} · {stamp}",
               "/rentals?tab=viewings")
    await session.commit()
    return (await _viewings_out(session, [row]))[0]


@router.post("/viewings/{viewingId}/reschedule/respond", operation_id="respondToViewingReschedule",
             summary="Accept or decline the other person's proposed new time", responses=error_responses(400, 401, 403, 404, 409))
async def respond_to_reschedule(
    viewingId: uuid.UUID, body: ViewingRescheduleRespond, user_id: CurrentUserId, session: SessionDep
) -> Viewing:
    viewer = await active_user(session, user_id)
    row = await _my_viewing(session, viewingId, viewer.id, lock=True)
    if row.status != "reschedule_requested" or row.proposed_at is None:
        raise ApiError(400, "NOT_RESCHEDULING", "There is no new time waiting for an answer.")
    if row.proposed_by == viewer.id:
        raise FORBIDDEN  # you can't accept your own proposal
    other = _other(row, viewer.id)
    if body.accept:
        listing = await _active_listing(session, row.listing_id)
        await _lock_owner(session, row.owner_id)
        availability, settings, _ = await _availability_for(session, listing, row.student_id, exclude=row.id)
        _check_time(row.proposed_at, availability, settings)  # it may have been taken meanwhile
        length = row.ends_at - row.scheduled_at
        row.scheduled_at, row.ends_at = row.proposed_at, row.proposed_at + length
        stamp = when_local(row.scheduled_at)
        await _log(session, row, "viewing_rescheduled", f"Viewing moved to {stamp}")
        await push(session, other, "viewing_rescheduled", "New time accepted", stamp, "/rentals?tab=viewings")
    else:
        await _log(session, row, "viewing_reschedule_declined", "Proposed new time declined; the original time stays")
        await push(session, other, "viewing_reschedule_declined", "New time declined", "The original time stays.", "/rentals?tab=viewings")
    row.status, row.proposed_at, row.proposed_by, row.updated_at = "confirmed", None, None, utcnow()
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        raise SLOT_TAKEN from None
    return (await _viewings_out(session, [row]))[0]


@router.post("/viewings/{viewingId}/complete", operation_id="completeViewing", summary="Owner: mark a viewing as done",
             responses=error_responses(400, 401, 403, 404))
async def complete_viewing(viewingId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> Viewing:
    viewer = await active_user(session, user_id)
    row = await _my_viewing(session, viewingId, viewer.id, lock=True)
    if row.owner_id != viewer.id:
        raise FORBIDDEN
    if row.status != "confirmed":
        raise ApiError(400, "NOT_CONFIRMED", "Only a confirmed viewing can be completed.")
    row.status, row.updated_at = "completed", utcnow()
    await _log(session, row, "viewing_completed", "Property viewed")
    await push(session, row.student_id, "viewing_completed", "Viewing completed",
               "You can now apply to rent this home.", f"/listings/{row.listing_id}")
    await session.commit()
    return (await _viewings_out(session, [row]))[0]


@router.post("/viewings/{viewingId}/no-show", operation_id="markViewingNoShow",
             summary="Owner: the student did not come to a confirmed viewing", responses=error_responses(400, 401, 403, 404))
async def mark_no_show(viewingId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> Viewing:
    viewer = await active_user(session, user_id)
    row = await _my_viewing(session, viewingId, viewer.id, lock=True)
    if row.owner_id != viewer.id:
        raise FORBIDDEN
    if row.status != "confirmed":
        raise ApiError(400, "NOT_CONFIRMED", "Only a confirmed viewing can be marked as a no-show.")
    if row.scheduled_at > utcnow():
        raise ApiError(400, "NOT_STARTED", "The viewing has not started yet.")
    row.status, row.updated_at = "no_show", utcnow()
    await _log(session, row, "viewing_no_show", "Student did not attend the viewing")
    await push(session, row.student_id, "viewing_no_show", "Viewing missed", "The owner marked this viewing as missed.", "/rentals?tab=viewings")
    await session.commit()
    return (await _viewings_out(session, [row]))[0]


def _ics_escape(value: str) -> str:
    return value.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


@router.get("/viewings/{viewingId}/calendar.ics", operation_id="getViewingCalendar",
            summary="A confirmed viewing as a calendar file (.ics)", responses=error_responses(400, 401, 404),
            response_class=Response, response_model=None)
async def get_viewing_calendar(viewingId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> Response:
    viewer = await active_user(session, user_id)
    row = await _my_viewing(session, viewingId, viewer.id)
    if row.status not in ("confirmed", "reschedule_requested"):
        raise ApiError(400, "NOT_CONFIRMED", "Only a confirmed viewing can be added to a calendar.")
    listing = await session.get(m.Listing, row.listing_id)
    stamp = lambda v: v.astimezone(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")  # noqa: E731
    lines = [
        "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Sakan//Viewing//EN", "BEGIN:VEVENT", f"UID:{row.id}@sakan.app",
        f"DTSTAMP:{stamp(utcnow())}", f"DTSTART:{stamp(row.scheduled_at)}", f"DTEND:{stamp(row.ends_at)}",
        f"SUMMARY:{_ics_escape('Viewing: ' + (listing.title if listing else 'Sakan home'))}",
        f"LOCATION:{_ics_escape(listing.address_text if listing else '')}", "END:VEVENT", "END:VCALENDAR",
    ]
    return Response("\r\n".join(lines) + "\r\n", media_type="text/calendar",
                    headers={"Content-Disposition": 'attachment; filename="sakan-viewing.ics"'})
