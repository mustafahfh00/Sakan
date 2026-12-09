"""The rental journey after the viewing: application -> offer -> agreement -> rental record.

    Applications  POST /applications · GET /applications · GET /applications/{id}
                  POST /applications/{id}/review|clarify|withdraw
    Offers        POST /applications/{id}/offers · POST /offers/{id}/respond|withdraw
    Agreements    GET /contracts · GET /contracts/{id} · POST /contracts/{id}/sign|revise|cancel|end · GET /contracts/{id}/pdf
    Move-in       GET /contracts/{id}/movein · POST /movein/{id}/toggle
    Payments      GET|POST /contracts/{id}/payments · POST /payments/{id}/report|confirm
    Reviews       POST /reviews · GET /listings/{id}/reviews · GET /users/{id}/reviews
    Badge         GET /me/rental-counts

LIFECYCLES
  Application: submitted -> under_review | clarification_requested -> offer_received -> converted
               (or declined / withdrawn / expired at the right moments)
  Offer:       pending -> accepted | declined | changes_requested | withdrawn | expired | superseded
               Changing terms always creates a NEW version; the old one becomes "superseded".
  Agreement:   pending_signature (terms v1) -> BOTH acknowledge the SAME version -> active -> ended
               Changing terms before both acknowledged bumps the version and clears acknowledgments.
               Once active the terms are locked.
The "agreement" is a documented record with mutual acknowledgment. It is NOT a certified e-signature and is not
claimed to be a legally enforceable contract; legal review is needed for that.
"""

import calendar
import datetime as dt
import hashlib
import uuid

from fastapi import APIRouter, Response
from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from .. import models as m
from ..dependencies import CurrentUserId, SessionDep
from ..errors import ApiError, error_responses
from ..listings import listing_refs
from ..notifications import push, record
from ..profiles import active_user
from ..rental_common import FORBIDDEN, NOT_FOUND, assert_not_blocked, money, require_role, user_refs, utcnow
from ..schemas_rental import (
    Acknowledgment, ActivityItem, Application, ApplicationClarify, ApplicationCreate, ApplicationReview,
    ApplicationStatus, Charge, Contract, ContractRevise, MoveInItem, Offer, OfferCreate, OfferRespond, Payment,
    PaymentCreate, PaymentReport, RentalCounts, Review, ReviewCreate, ReviewSummary, SignContract,
)
from ..sweeps import run_sweeps

router = APIRouter(tags=["rental"])

OPEN_APPLICATION = ("submitted", "under_review", "clarification_requested", "offer_received")


# ---------------------------------------------------------------- helpers
def _add_months(day: dt.date, months: int) -> dt.date:
    index = day.month - 1 + months
    year, month = day.year + index // 12, index % 12 + 1
    return dt.date(year, month, min(day.day, calendar.monthrange(year, month)[1]))


async def _log(session: AsyncSession, *, listing_id: uuid.UUID, student_id: uuid.UUID, owner_id: uuid.UUID,
               subject_type: str, subject_id: uuid.UUID, kind: str, line: str) -> None:
    await record(session, listing_id=listing_id, student_id=student_id, owner_id=owner_id, subject_type=subject_type,
                 subject_id=subject_id, kind=kind, line=line)


# ================================================================ APPLICATIONS
def _offer_out(o: m.Offer, contract_id: uuid.UUID | None) -> Offer:
    return Offer(
        id=o.id, applicationId=o.application_id, version=o.version, rentAmount=o.rent_amount, currency=o.currency,
        depositAmount=o.deposit_amount, startDate=o.start_date, endDate=o.end_date, leaseMonths=o.lease_months,
        includedUtilities=list(o.included_utilities), additionalCharges=[Charge(**c) for c in o.additional_charges],
        occupants=o.occupants, paymentFrequency=o.payment_frequency, rentDueDay=o.rent_due_day, rules=o.rules,
        conditions=o.conditions, expiresAt=o.expires_at, status=o.status, studentNote=o.student_note,
        contractId=contract_id, createdAt=o.created_at, respondedAt=o.responded_at,
    )


async def _applications_out(session: AsyncSession, rows: list[m.Application], with_history: bool = False) -> list[Application]:
    if not rows:
        return []
    ids = [r.id for r in rows]
    listings = await listing_refs(session, {r.listing_id for r in rows})
    users = await user_refs(session, {r.student_id for r in rows} | {r.owner_id for r in rows})
    contracts = (await session.execute(select(m.Contract.id, m.Contract.application_id, m.Contract.offer_id)
                                       .where(m.Contract.application_id.in_(ids)))).all()
    contract_of_app = {c.application_id: c.id for c in contracts}
    contract_of_offer = {c.offer_id: c.id for c in contracts if c.offer_id}
    offers = (await session.execute(select(m.Offer).where(m.Offer.application_id.in_(ids)).order_by(m.Offer.version.desc()))).scalars().all()
    by_app: dict[uuid.UUID, list[Offer]] = {}
    for o in offers:
        by_app.setdefault(o.application_id, []).append(_offer_out(o, contract_of_offer.get(o.id)))
    history: dict[uuid.UUID, list[ActivityItem]] = {}
    if with_history:
        subjects = set(ids) | set(contract_of_app.values())
        events = (await session.execute(select(m.ActivityEvent).where(m.ActivityEvent.subject_id.in_(subjects))
                                        .order_by(m.ActivityEvent.created_at))).scalars().all()
        owner_of = {**{i: i for i in ids}, **{c: a for a, c in contract_of_app.items()}}
        for e in events:
            history.setdefault(owner_of[e.subject_id], []).append(
                ActivityItem(id=e.id, kind=e.kind, text=e.text, subjectType=e.subject_type, subjectId=e.subject_id,
                             listing=listings.get(e.listing_id) if e.listing_id else None, createdAt=e.created_at))
    return [
        Application(
            id=r.id, listing=listings[r.listing_id], student=users[r.student_id], owner=users[r.owner_id],
            moveInDate=r.move_in_date, leaseMonths=r.lease_months, occupants=r.occupants, budgetMonthly=r.budget_monthly,
            livingWithRoommates=r.living_with_roommates, requirements=r.requirements, message=r.message,
            clarificationNote=r.clarification_note, clarificationReply=r.clarification_reply, status=r.status,
            expiresAt=r.expires_at, contractId=contract_of_app.get(r.id), offers=by_app.get(r.id, []),
            history=history.get(r.id, []), createdAt=r.created_at,
        )
        for r in rows
        if r.listing_id in listings
    ]


async def _my_application(session: AsyncSession, application_id: uuid.UUID, me: uuid.UUID, lock: bool = False) -> m.Application:
    query = select(m.Application).where(m.Application.id == application_id)
    if lock:
        query = query.with_for_update()
    row = (await session.execute(query)).scalar_one_or_none()
    if row is None or me not in (row.student_id, row.owner_id):
        raise NOT_FOUND
    return row


@router.post("/applications", operation_id="applyToListing", summary="Apply to rent a home", status_code=201,
             responses=error_responses(400, 401, 403, 409))
async def apply_to_listing(body: ApplicationCreate, user_id: CurrentUserId, session: SessionDep) -> Application:
    viewer = await active_user(session, user_id)
    require_role(viewer, "student", "Only students can apply to rent a home.")
    listing = await session.get(m.Listing, body.listingId)
    if listing is None or listing.status != "active":
        raise ApiError(400, "LISTING_UNAVAILABLE", "This home is no longer available.")
    if listing.owner_id == viewer.id:
        raise ApiError(400, "OWN_LISTING", "You can't apply to your own listing.")
    await assert_not_blocked(session, viewer.id, listing.owner_id)
    if body.occupants > listing.max_occupants:
        raise ApiError(400, "TOO_MANY_OCCUPANTS", f"This home fits at most {listing.max_occupants} people.")
    if body.moveInDate < dt.date.today():
        raise ApiError(400, "PAST_DATE", "Choose a move-in date that is today or later.")
    if listing.min_rental_months and body.leaseMonths < listing.min_rental_months:
        raise ApiError(400, "BELOW_MIN_STAY", f"The owner asks for at least {listing.min_rental_months} month(s).")
    existing = await session.scalar(
        select(m.Application.id).where(m.Application.listing_id == listing.id, m.Application.student_id == viewer.id,
                                       m.Application.status.in_([*OPEN_APPLICATION, "converted"]))
    )
    if existing is not None:
        raise ApiError(409, "APPLICATION_EXISTS", "You already have an application for this home.")
    row = m.Application(
        id=uuid.uuid4(), listing_id=listing.id, student_id=viewer.id, owner_id=listing.owner_id, move_in_date=body.moveInDate,
        lease_months=body.leaseMonths, occupants=body.occupants, message=body.message or None,
        budget_monthly=body.budgetMonthly, living_with_roommates=body.livingWithRoommates, requirements=body.requirements or None,
        expires_at=utcnow() + dt.timedelta(days=14),
    )
    session.add(row)
    try:
        await session.flush()
    except IntegrityError:
        await session.rollback()
        raise ApiError(409, "APPLICATION_EXISTS", "You already have an application for this home.") from None
    await _log(session, listing_id=listing.id, student_id=viewer.id, owner_id=listing.owner_id, subject_type="application",
               subject_id=row.id, kind="application_submitted", line="Rental application submitted")
    await push(session, listing.owner_id, "application_received", "New rental application", listing.title, f"/applications/{row.id}")
    await session.commit()
    await session.refresh(row)
    return (await _applications_out(session, [row]))[0]


@router.get("/applications", operation_id="getApplications", summary="Applications you sent or received, newest first",
            responses=error_responses(401))
async def get_applications(
    user_id: CurrentUserId, session: SessionDep, listingId: uuid.UUID | None = None, status: ApplicationStatus | None = None
) -> list[Application]:
    viewer = await active_user(session, user_id)
    await run_sweeps(session, viewer.id)
    query = select(m.Application).where(or_(m.Application.student_id == viewer.id, m.Application.owner_id == viewer.id))
    if listingId is not None:
        query = query.where(m.Application.listing_id == listingId)
    if status is not None:
        query = query.where(m.Application.status == status)
    rows = (await session.execute(query.order_by(m.Application.created_at.desc()))).scalars().all()
    return await _applications_out(session, list(rows))


@router.get("/applications/{applicationId}", operation_id="getApplication",
            summary="One application with its offers and history", responses=error_responses(401, 404))
async def get_application(applicationId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> Application:
    viewer = await active_user(session, user_id)
    await run_sweeps(session, viewer.id)
    return (await _applications_out(session, [await _my_application(session, applicationId, viewer.id)], with_history=True))[0]


async def _withdraw_open_offers(session: AsyncSession, application_id: uuid.UUID, status: str = "withdrawn") -> None:
    await session.execute(
        update(m.Offer).where(m.Offer.application_id == application_id, m.Offer.status.in_(["pending", "changes_requested"]))
        .values(status=status, responded_at=utcnow())
    )


@router.post("/applications/{applicationId}/review", operation_id="reviewApplication",
             summary="Owner: start reviewing, ask a question, or decline", responses=error_responses(400, 401, 403, 404))
async def review_application(
    applicationId: uuid.UUID, body: ApplicationReview, user_id: CurrentUserId, session: SessionDep
) -> Application:
    viewer = await active_user(session, user_id)
    row = await _my_application(session, applicationId, viewer.id, lock=True)
    if row.owner_id != viewer.id:
        raise FORBIDDEN
    if row.status not in OPEN_APPLICATION:
        raise ApiError(400, "NOT_OPEN", "This application is already closed.")
    if await session.scalar(select(m.Contract.id).where(m.Contract.application_id == row.id, m.Contract.status == "pending_signature")):
        raise ApiError(400, "AGREEMENT_PENDING", "An agreement is waiting for acknowledgment. Cancel it first.")
    listing = await session.get(m.Listing, row.listing_id)
    title = listing.title if listing else "Home"
    link = f"/applications/{row.id}"
    common = dict(listing_id=row.listing_id, student_id=row.student_id, owner_id=row.owner_id, subject_type="application", subject_id=row.id)
    if body.action == "under_review":
        if row.status != "submitted":
            raise ApiError(400, "NOT_SUBMITTED", "This application is already being reviewed.")
        row.status = "under_review"
        await _log(session, **common, kind="application_under_review", line="Application is under review")
        await push(session, row.student_id, "application_status", "Application under review", title, link)
    elif body.action == "request_clarification":
        row.status, row.clarification_note, row.clarification_reply = "clarification_requested", body.note, None
        await _log(session, **common, kind="application_clarification", line="The owner asked a question")
        await push(session, row.student_id, "application_status", "The owner has a question", title, link)
    else:
        row.status = "declined"
        await _withdraw_open_offers(session, row.id)
        await _log(session, **common, kind="application_declined", line="Application declined")
        await push(session, row.student_id, "application_status", "Application declined", body.note or title, link)
    row.updated_at = utcnow()
    await session.commit()
    return (await _applications_out(session, [row], with_history=True))[0]


@router.post("/applications/{applicationId}/clarify", operation_id="clarifyApplication",
             summary="Student: answer the owner's question", responses=error_responses(400, 401, 403, 404))
async def clarify_application(
    applicationId: uuid.UUID, body: ApplicationClarify, user_id: CurrentUserId, session: SessionDep
) -> Application:
    viewer = await active_user(session, user_id)
    row = await _my_application(session, applicationId, viewer.id, lock=True)
    if row.student_id != viewer.id:
        raise FORBIDDEN
    if row.status != "clarification_requested":
        raise ApiError(400, "NO_QUESTION", "The owner has not asked you anything.")
    row.clarification_reply, row.status, row.updated_at = body.reply, "under_review", utcnow()
    await _log(session, listing_id=row.listing_id, student_id=row.student_id, owner_id=row.owner_id, subject_type="application",
               subject_id=row.id, kind="application_clarified", line="The student answered the question")
    await push(session, row.owner_id, "application_status", "The applicant replied", None, f"/applications/{row.id}")
    await session.commit()
    return (await _applications_out(session, [row], with_history=True))[0]


@router.post("/applications/{applicationId}/withdraw", operation_id="withdrawApplication",
             summary="Student: withdraw an application", responses=error_responses(400, 401, 403, 404))
async def withdraw_application(applicationId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> Application:
    viewer = await active_user(session, user_id)
    row = await _my_application(session, applicationId, viewer.id, lock=True)
    if row.student_id != viewer.id:
        raise FORBIDDEN
    if row.status not in OPEN_APPLICATION:
        raise ApiError(400, "NOT_OPEN", "This application can't be withdrawn anymore.")
    if await session.scalar(select(m.Contract.id).where(m.Contract.application_id == row.id, m.Contract.status == "pending_signature")):
        raise ApiError(400, "AGREEMENT_PENDING", "Cancel the agreement first.")
    row.status, row.updated_at = "withdrawn", utcnow()
    await _withdraw_open_offers(session, row.id)
    await _log(session, listing_id=row.listing_id, student_id=row.student_id, owner_id=row.owner_id, subject_type="application",
               subject_id=row.id, kind="application_withdrawn", line="Application withdrawn by the student")
    await push(session, row.owner_id, "application_status", "Application withdrawn", None, f"/applications/{row.id}")
    await session.commit()
    return (await _applications_out(session, [row], with_history=True))[0]


# ================================================================ OFFERS
@router.post("/applications/{applicationId}/offers", operation_id="createOffer", status_code=201,
             summary="Owner: send rental terms (a new version replaces the previous offer)",
             responses=error_responses(400, 401, 403, 404, 409))
async def create_offer(applicationId: uuid.UUID, body: OfferCreate, user_id: CurrentUserId, session: SessionDep) -> Application:
    viewer = await active_user(session, user_id)
    app = await _my_application(session, applicationId, viewer.id, lock=True)
    if app.owner_id != viewer.id:
        raise FORBIDDEN
    if app.status not in OPEN_APPLICATION:
        raise ApiError(400, "NOT_OPEN", "This application is closed.")
    if await session.scalar(select(m.Contract.id).where(m.Contract.application_id == app.id,
                                                        m.Contract.status.in_(["pending_signature", "active"]))):
        raise ApiError(400, "OFFER_ACCEPTED", "The student already accepted an offer. Use the agreement screen.")
    listing = await session.get(m.Listing, app.listing_id)
    if listing is None or listing.status != "active":
        raise ApiError(400, "LISTING_UNAVAILABLE", "This home is no longer available.")
    await assert_not_blocked(session, app.owner_id, app.student_id)
    if body.startDate < dt.date.today():
        raise ApiError(400, "PAST_DATE", "The start date must be today or later.")
    if body.occupants > listing.max_occupants:
        raise ApiError(400, "TOO_MANY_OCCUPANTS", f"This home fits at most {listing.max_occupants} people.")
    version = (await session.scalar(select(func.coalesce(func.max(m.Offer.version), 0)).where(m.Offer.application_id == app.id))) + 1
    await session.execute(
        update(m.Offer).where(m.Offer.application_id == app.id, m.Offer.status.in_(["pending", "changes_requested"]))
        .values(status="superseded", responded_at=utcnow())
    )
    offer = m.Offer(
        id=uuid.uuid4(), application_id=app.id, version=version, listing_id=app.listing_id, owner_id=app.owner_id,
        student_id=app.student_id, rent_amount=body.rentAmount, currency=body.currency, deposit_amount=body.depositAmount,
        start_date=body.startDate, lease_months=body.leaseMonths, end_date=_add_months(body.startDate, body.leaseMonths),
        included_utilities=body.includedUtilities, additional_charges=[c.model_dump() for c in body.additionalCharges],
        occupants=body.occupants, payment_frequency=body.paymentFrequency, rent_due_day=body.rentDueDay,
        rules=body.rules or None, conditions=body.conditions or None,
        expires_at=utcnow() + dt.timedelta(days=body.validDays),
    )
    session.add(offer)
    app.status, app.updated_at = "offer_received", utcnow()
    await session.flush()
    await _log(session, listing_id=app.listing_id, student_id=app.student_id, owner_id=app.owner_id, subject_type="offer",
               subject_id=app.id, kind="offer_sent", line=f"Rental offer v{version} sent: {money(body.rentAmount, body.currency)} / month")
    await push(session, app.student_id, "offer_received", "You received a rental offer" if version == 1 else "Updated rental offer",
               listing.title, f"/applications/{app.id}")
    await session.commit()
    return (await _applications_out(session, [app], with_history=True))[0]


async def _my_offer(session: AsyncSession, offer_id: uuid.UUID, me: uuid.UUID) -> m.Offer:
    row = (await session.execute(select(m.Offer).where(m.Offer.id == offer_id).with_for_update())).scalar_one_or_none()
    if row is None or me not in (row.student_id, row.owner_id):
        raise NOT_FOUND
    return row


@router.post("/offers/{offerId}/respond", operation_id="respondToOffer",
             summary="Student: accept, decline or ask for changes", responses=error_responses(400, 401, 403, 404, 409))
async def respond_to_offer(offerId: uuid.UUID, body: OfferRespond, user_id: CurrentUserId, session: SessionDep) -> Application:
    viewer = await active_user(session, user_id)
    offer = await _my_offer(session, offerId, viewer.id)
    if offer.student_id != viewer.id:
        raise FORBIDDEN
    if offer.status != "pending":
        raise ApiError(400, "NOT_PENDING", "This offer is no longer open.")
    app = await _my_application(session, offer.application_id, viewer.id, lock=True)
    now = utcnow()
    if offer.expires_at < now:
        offer.status, offer.responded_at = "expired", now
        if app.status == "offer_received":
            app.status, app.updated_at = "under_review", now
        await session.commit()
        raise ApiError(400, "OFFER_EXPIRED", "This offer has expired. Ask the owner to send a new one.")
    listing = await session.get(m.Listing, offer.listing_id)
    title = listing.title if listing else "Home"
    link = f"/applications/{app.id}"
    if body.action == "accept":
        if listing is None or listing.status != "active":
            raise ApiError(400, "LISTING_UNAVAILABLE", "This home is no longer available.")
        await _assert_capacity(session, listing, offer.start_date, offer.end_date, offer.occupants, exclude=None)
        offer.status, offer.responded_at = "accepted", now
        owner = await session.get(m.User, offer.owner_id)
        student = await session.get(m.User, offer.student_id)
        assert owner is not None and student is not None
        contract = _new_agreement(listing, owner, student, offer)
        session.add(contract)
        await session.flush()
        await _log(session, listing_id=offer.listing_id, student_id=offer.student_id, owner_id=offer.owner_id, subject_type="offer",
                   subject_id=app.id, kind="offer_accepted", line=f"Offer v{offer.version} accepted")
        await push(session, offer.owner_id, "offer_accepted", "Offer accepted", f"{title} · review and acknowledge the agreement",
                   f"/contracts/{contract.id}")
        await push(session, offer.student_id, "agreement_ready", "Agreement ready", "Read it and acknowledge.", f"/contracts/{contract.id}",
                   dedupe=f"agreement-ready:{contract.id}")
    elif body.action == "decline":
        offer.status, offer.student_note, offer.responded_at = "declined", body.note or None, now
        app.status, app.updated_at = "under_review", now
        await _log(session, listing_id=offer.listing_id, student_id=offer.student_id, owner_id=offer.owner_id, subject_type="offer",
                   subject_id=app.id, kind="offer_declined", line=f"Offer v{offer.version} declined")
        await push(session, offer.owner_id, "offer_declined", "Offer declined", body.note or title, link)
    else:
        offer.status, offer.student_note, offer.responded_at = "changes_requested", body.note, now
        await _log(session, listing_id=offer.listing_id, student_id=offer.student_id, owner_id=offer.owner_id, subject_type="offer",
                   subject_id=app.id, kind="offer_changes_requested", line=f"Changes requested on offer v{offer.version}")
        await push(session, offer.owner_id, "offer_changes", "The student asked for changes", body.note or title, link)
    await session.commit()
    return (await _applications_out(session, [app], with_history=True))[0]


@router.post("/offers/{offerId}/withdraw", operation_id="withdrawOffer", summary="Owner: take back an offer nobody accepted yet",
             responses=error_responses(400, 401, 403, 404))
async def withdraw_offer(offerId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> Application:
    viewer = await active_user(session, user_id)
    offer = await _my_offer(session, offerId, viewer.id)
    if offer.owner_id != viewer.id:
        raise FORBIDDEN
    if offer.status not in ("pending", "changes_requested"):
        raise ApiError(400, "NOT_OPEN", "This offer can't be withdrawn.")
    app = await _my_application(session, offer.application_id, viewer.id, lock=True)
    offer.status, offer.responded_at = "withdrawn", utcnow()
    if app.status == "offer_received":
        app.status, app.updated_at = "under_review", utcnow()
    await _log(session, listing_id=offer.listing_id, student_id=offer.student_id, owner_id=offer.owner_id, subject_type="offer",
               subject_id=app.id, kind="offer_withdrawn", line=f"Offer v{offer.version} withdrawn")
    await push(session, offer.student_id, "offer_withdrawn", "Offer withdrawn", None, f"/applications/{app.id}")
    await session.commit()
    return (await _applications_out(session, [app], with_history=True))[0]


# ================================================================ AGREEMENTS (stored as contracts)
async def _assert_capacity(
    session: AsyncSession, listing: m.Listing, start: dt.date, end: dt.date, occupants: int, exclude: uuid.UUID | None
) -> None:
    """No conflicting confirmed rentals: an entire apartment can be rented once for any date range; a room-type
    listing may hold several tenants up to its maximum occupancy."""
    query = select(m.Contract).where(m.Contract.listing_id == listing.id, m.Contract.status == "active",
                                     m.Contract.start_date <= end, m.Contract.end_date >= start)
    if exclude is not None:
        query = query.where(m.Contract.id != exclude)
    overlapping = (await session.execute(query)).scalars().all()
    if listing.type == "apartment":
        if overlapping:
            raise ApiError(409, "DATES_CONFLICT", "This home is already rented for part of those dates.")
    elif sum(c.occupants for c in overlapping) + occupants > listing.max_occupants:
        raise ApiError(409, "FULL", "There is no room left for that many people on those dates.")


async def _refresh_listing_status(session: AsyncSession, listing: m.Listing) -> None:
    """Rented only when the home (or all its places) is taken; otherwise it stays or becomes visible again."""
    today = dt.date.today()
    current = (await session.execute(select(m.Contract).where(
        m.Contract.listing_id == listing.id, m.Contract.status == "active", m.Contract.end_date >= today))).scalars().all()
    full = bool(current) if listing.type == "apartment" else sum(c.occupants for c in current) >= listing.max_occupants
    if full and listing.status == "active":
        listing.status = "rented"
    elif not full and listing.status == "rented":
        listing.status = "active"


def _terms_text(listing: m.Listing, owner: m.User, student: m.User, c: m.Contract) -> str:
    utilities = ", ".join(c.included_utilities) if c.included_utilities else "none (paid separately by the tenant)"
    freq = "every month" if c.payment_frequency == "monthly" else "every 3 months, in advance"
    lines = [
        "RENTAL RECORD (summary of agreed terms)",
        f"Reference: {c.reference_no}   ·   Version {c.version}",
        "",
        f"Landlord: {owner.full_name} ({owner.phone})",
        f"Tenant: {student.full_name} ({student.phone})",
        f"Property: {listing.title}, {listing.address_text}",
        "",
        f"1. Term. Starts {c.start_date:%d %B %Y}, ends {c.end_date:%d %B %Y} ({c.lease_months} month(s)).",
        f"2. Rent. {money(c.rent_amount, c.currency)} per month, paid {freq}, due on day {c.rent_due_day} of the month.",
        f"3. Security deposit. {money(c.deposit_amount, c.currency)}, paid before moving in and returned at the end of the "
        "lease minus the cost of damage beyond normal wear.",
        f"4. Utilities included in the rent: {utilities}.",
        f"5. Occupancy. {c.occupants} person(s) will live in the property (maximum {listing.max_occupants}).",
    ]
    n = 6
    for charge in c.additional_charges:
        lines.append(f"{n}. Additional charge: {charge['label']}, {money(charge['amount'], c.currency)} (one time).")
        n += 1
    lines.append(f"{n}. Property rules: {c.rules or 'none specified'}.")
    n += 1
    if c.conditions:
        lines.append(f"{n}. Additional conditions: {c.conditions}")
        n += 1
    lines += [
        f"{n}. Payments are recorded in the app. A payment counts as paid when the landlord confirms receipt.",
        "",
        "Both parties acknowledge this version of the terms in the Sakan app.",
        "IMPORTANT: this is a summary record with mutual acknowledgment inside an app prototype. It is not a certified "
        "digital signature and is not claimed to be a legally enforceable contract. If local rules require a written, "
        "notarised or registered lease, sign and register one separately.",
    ]
    return "\n".join(lines)


def _set_terms(listing: m.Listing, owner: m.User, student: m.User, c: m.Contract) -> None:
    c.terms = _terms_text(listing, owner, student, c)
    c.terms_hash = hashlib.sha256(c.terms.encode()).hexdigest()


def _new_agreement(listing: m.Listing, owner: m.User, student: m.User, offer: m.Offer) -> m.Contract:
    c = m.Contract(
        id=uuid.uuid4(), application_id=offer.application_id, offer_id=offer.id, listing_id=listing.id, owner_id=owner.id,
        student_id=student.id, rent_amount=offer.rent_amount, currency=offer.currency, deposit_amount=offer.deposit_amount,
        start_date=offer.start_date, end_date=offer.end_date, lease_months=offer.lease_months, rent_due_day=offer.rent_due_day,
        occupants=offer.occupants, payment_frequency=offer.payment_frequency, included_utilities=list(offer.included_utilities),
        additional_charges=list(offer.additional_charges), rules=offer.rules, conditions=offer.conditions,
        reference_no=f"SKN-{utcnow():%Y%m}-{uuid.uuid4().hex[:6].upper()}", version=1, terms="",
    )
    _set_terms(listing, owner, student, c)
    return c


async def _contracts_out(session: AsyncSession, rows: list[m.Contract]) -> list[Contract]:
    if not rows:
        return []
    listings = await listing_refs(session, {r.listing_id for r in rows})
    users = await user_refs(session, {r.student_id for r in rows} | {r.owner_id for r in rows})
    acks = (await session.execute(select(m.AgreementAcknowledgment).where(
        m.AgreementAcknowledgment.contract_id.in_([r.id for r in rows])).order_by(m.AgreementAcknowledgment.acknowledged_at))).scalars().all()
    by_contract: dict[uuid.UUID, list[Acknowledgment]] = {}
    for a in acks:
        by_contract.setdefault(a.contract_id, []).append(Acknowledgment(userId=a.user_id, version=a.version, acknowledgedAt=a.acknowledged_at))
    return [
        Contract(
            id=r.id, applicationId=r.application_id, offerId=r.offer_id, referenceNo=r.reference_no, version=r.version,
            listing=listings[r.listing_id], owner=users[r.owner_id], student=users[r.student_id], rentAmount=r.rent_amount,
            currency=r.currency, depositAmount=r.deposit_amount, startDate=r.start_date, endDate=r.end_date,
            leaseMonths=r.lease_months, rentDueDay=r.rent_due_day, occupants=r.occupants, paymentFrequency=r.payment_frequency,
            terms=r.terms, status=r.status, ownerSignature=r.owner_signature, ownerSignedAt=r.owner_signed_at,
            studentSignature=r.student_signature, studentSignedAt=r.student_signed_at,
            acknowledgments=by_contract.get(r.id, []), createdAt=r.created_at,
        )
        for r in rows
        if r.listing_id in listings
    ]


async def _my_contract(session: AsyncSession, contract_id: uuid.UUID, me: uuid.UUID, lock: bool = False) -> m.Contract:
    query = select(m.Contract).where(m.Contract.id == contract_id)
    if lock:
        query = query.with_for_update()
    row = (await session.execute(query)).scalar_one_or_none()
    if row is None or me not in (row.student_id, row.owner_id):
        raise NOT_FOUND
    return row


@router.get("/contracts", operation_id="getContracts", summary="Your rental agreements, newest first", responses=error_responses(401))
async def get_contracts(user_id: CurrentUserId, session: SessionDep) -> list[Contract]:
    viewer = await active_user(session, user_id)
    rows = (await session.execute(select(m.Contract).where(or_(m.Contract.student_id == viewer.id, m.Contract.owner_id == viewer.id))
                                  .order_by(m.Contract.created_at.desc()))).scalars().all()
    return await _contracts_out(session, list(rows))


@router.get("/contracts/{contractId}", operation_id="getContract", summary="One rental agreement", responses=error_responses(401, 404))
async def get_contract(contractId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> Contract:
    viewer = await active_user(session, user_id)
    return (await _contracts_out(session, [await _my_contract(session, contractId, viewer.id)]))[0]


MOVE_IN_ITEMS = [
    ("terms", "Rental terms confirmed", "either"),
    ("deposit", "Deposit arrangements confirmed", "either"),
    ("inspection", "Property inspected", "student"),
    ("keys", "Keys handed over", "owner"),
    ("utilities", "Utility arrangements confirmed", "either"),
    ("moved_in", "Move-in completed", "student"),
]


# Both sides acknowledged the same version: the rental becomes real. All of this happens in ONE transaction, with the
# listing row locked, so two agreements can never be confirmed for the same place and dates.
async def _activate(session: AsyncSession, c: m.Contract) -> None:
    listing = (await session.execute(select(m.Listing).where(m.Listing.id == c.listing_id).with_for_update())).scalar_one()
    await _assert_capacity(session, listing, c.start_date, c.end_date, c.occupants, exclude=c.id)
    now = utcnow()
    c.status, c.updated_at = "active", now
    if c.deposit_amount > 0:
        session.add(m.Payment(id=uuid.uuid4(), contract_id=c.id, kind="deposit", label="Security deposit", amount=c.deposit_amount,
                              currency=c.currency, due_date=c.start_date))
    step = 1 if c.payment_frequency == "monthly" else 3
    for i in range(0, c.lease_months, step):
        covered = min(step, c.lease_months - i)
        month_start = _add_months(c.start_date.replace(day=1), i)
        due = c.start_date if i == 0 else month_start.replace(day=c.rent_due_day)
        label = f"Rent {month_start:%B %Y}" if covered == 1 else f"Rent {month_start:%b %Y} ({covered} months)"
        session.add(m.Payment(id=uuid.uuid4(), contract_id=c.id, kind="rent", label=label, amount=c.rent_amount * covered,
                              currency=c.currency, due_date=due))
    for charge in c.additional_charges:
        session.add(m.Payment(id=uuid.uuid4(), contract_id=c.id, kind="other", label=charge["label"][:80], amount=charge["amount"],
                              currency=c.currency, due_date=c.start_date))
    for order, (key, label, who) in enumerate(MOVE_IN_ITEMS):
        session.add(m.MoveInItem(id=uuid.uuid4(), contract_id=c.id, key=key, label=label, responsible=who, sort_order=order,
                                 done_at=now if key == "terms" else None))
    app = await session.get(m.Application, c.application_id)
    if app is not None:
        app.status, app.updated_at = "converted", now
    await session.flush()
    await _refresh_listing_status(session, listing)
    if listing.status == "rented":  # nothing left: politely close every other open application and offer
        others = (await session.execute(select(m.Application).where(
            m.Application.listing_id == c.listing_id, m.Application.id != c.application_id,
            m.Application.status.in_(OPEN_APPLICATION)))).scalars().all()
        for other in others:
            other.status, other.updated_at = "declined", now
            await _withdraw_open_offers(session, other.id)
            await _log(session, listing_id=c.listing_id, student_id=other.student_id, owner_id=other.owner_id,
                       subject_type="application", subject_id=other.id, kind="application_declined", line="Home rented to someone else")
            await push(session, other.student_id, "application_status", "This home was rented", listing.title, f"/applications/{other.id}")
    await _log(session, listing_id=c.listing_id, student_id=c.student_id, owner_id=c.owner_id, subject_type="agreement",
               subject_id=c.id, kind="rental_confirmed", line=f"Rental confirmed ({c.reference_no})")
    for who in (c.student_id, c.owner_id):
        await push(session, who, "rental_confirmed", "Rental confirmed", f"{listing.title} · {c.reference_no}", f"/contracts/{c.id}")


@router.post("/contracts/{contractId}/sign", operation_id="signContract",
             summary="Acknowledge a specific version of the agreed terms", responses=error_responses(400, 401, 404, 409))
async def sign_contract(contractId: uuid.UUID, body: SignContract, user_id: CurrentUserId, session: SessionDep) -> Contract:
    viewer = await active_user(session, user_id)
    c = await _my_contract(session, contractId, viewer.id, lock=True)
    if c.status != "pending_signature":
        raise ApiError(400, "NOT_SIGNABLE", "This agreement can't be acknowledged anymore.")
    if body.version != c.version:
        raise ApiError(409, "VERSION_CHANGED", "The terms changed. Please read the latest version and acknowledge it.")
    now = utcnow()
    if viewer.id == c.owner_id:
        if c.owner_signed_at is not None:
            raise ApiError(400, "ALREADY_SIGNED", "You already acknowledged this version.")
        c.owner_signature, c.owner_signed_at = body.signatureName, now
    else:
        if c.student_signed_at is not None:
            raise ApiError(400, "ALREADY_SIGNED", "You already acknowledged this version.")
        c.student_signature, c.student_signed_at = body.signatureName, now
    session.add(m.AgreementAcknowledgment(id=uuid.uuid4(), contract_id=c.id, user_id=viewer.id, version=c.version,
                                          terms_hash=c.terms_hash or ""))
    c.updated_at = now
    other = c.student_id if viewer.id == c.owner_id else c.owner_id
    await _log(session, listing_id=c.listing_id, student_id=c.student_id, owner_id=c.owner_id, subject_type="agreement",
               subject_id=c.id, kind="agreement_acknowledged", line=f"Terms v{c.version} acknowledged by the "
               f"{'owner' if viewer.id == c.owner_id else 'student'}")
    if c.owner_signed_at and c.student_signed_at:
        await _activate(session, c)
    else:
        await push(session, other, "agreement_awaiting", "Agreement awaiting your acknowledgment", c.reference_no, f"/contracts/{c.id}",
                   dedupe=f"agreement-awaiting:{c.id}:{c.version}:{other}")
    await session.commit()
    return (await _contracts_out(session, [c]))[0]


@router.post("/contracts/{contractId}/revise", operation_id="reviseContract",
             summary="Owner: change the terms before both sides acknowledged (creates a new version)",
             responses=error_responses(400, 401, 403, 404))
async def revise_contract(contractId: uuid.UUID, body: ContractRevise, user_id: CurrentUserId, session: SessionDep) -> Contract:
    viewer = await active_user(session, user_id)
    c = await _my_contract(session, contractId, viewer.id, lock=True)
    if c.owner_id != viewer.id:
        raise FORBIDDEN
    if c.status != "pending_signature":
        raise ApiError(400, "TERMS_LOCKED", "Confirmed terms can't be edited. Agree a new rental instead.")
    changes = body.model_dump(exclude_unset=True)
    if not changes:
        raise ApiError(400, "NO_CHANGES", "Nothing to change.")
    listing, owner, student = await session.get(m.Listing, c.listing_id), await session.get(m.User, c.owner_id), await session.get(m.User, c.student_id)
    assert listing is not None and owner is not None and student is not None
    if "rentAmount" in changes:
        c.rent_amount = changes["rentAmount"]
    if "depositAmount" in changes:
        c.deposit_amount = changes["depositAmount"]
    if "leaseMonths" in changes or "startDate" in changes:
        c.start_date = changes.get("startDate") or c.start_date
        c.lease_months = changes.get("leaseMonths") or c.lease_months
        c.end_date = _add_months(c.start_date, c.lease_months)
        await _assert_capacity(session, listing, c.start_date, c.end_date, c.occupants, exclude=c.id)
    if "rules" in changes:
        c.rules = changes["rules"] or None
    if "conditions" in changes:
        c.conditions = changes["conditions"] or None
    c.version += 1
    c.owner_signature = c.owner_signed_at = c.student_signature = c.student_signed_at = None  # renewed acknowledgment needed
    _set_terms(listing, owner, student, c)
    c.updated_at = utcnow()
    await _log(session, listing_id=c.listing_id, student_id=c.student_id, owner_id=c.owner_id, subject_type="agreement",
               subject_id=c.id, kind="agreement_revised", line=f"Terms updated to version {c.version}; both must acknowledge again")
    await push(session, c.student_id, "agreement_revised", "Agreement terms changed", f"{c.reference_no} · version {c.version}",
               f"/contracts/{c.id}")
    await session.commit()
    return (await _contracts_out(session, [c]))[0]


@router.post("/contracts/{contractId}/cancel", operation_id="cancelContract",
             summary="Cancel an agreement that is not fully acknowledged yet", responses=error_responses(400, 401, 404))
async def cancel_contract(contractId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> Contract:
    viewer = await active_user(session, user_id)
    c = await _my_contract(session, contractId, viewer.id, lock=True)
    if c.status != "pending_signature":
        raise ApiError(400, "NOT_CANCELLABLE", "Only an agreement that is not confirmed yet can be cancelled.")
    c.status, c.updated_at = "cancelled", utcnow()
    app = await session.get(m.Application, c.application_id)
    if app is not None and app.status == "offer_received":
        app.status, app.updated_at = "under_review", utcnow()
    other = c.student_id if viewer.id == c.owner_id else c.owner_id
    await _log(session, listing_id=c.listing_id, student_id=c.student_id, owner_id=c.owner_id, subject_type="agreement",
               subject_id=c.id, kind="agreement_cancelled", line="Agreement cancelled before confirmation")
    await push(session, other, "agreement_cancelled", "Agreement cancelled", c.reference_no, f"/applications/{c.application_id}")
    await session.commit()
    return (await _contracts_out(session, [c]))[0]


@router.post("/contracts/{contractId}/end", operation_id="endContract",
             summary="Owner: end an active rental (the tenant moves out)", responses=error_responses(400, 401, 403, 404))
async def end_contract(contractId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> Contract:
    viewer = await active_user(session, user_id)
    c = await _my_contract(session, contractId, viewer.id, lock=True)
    if c.owner_id != viewer.id:
        raise FORBIDDEN
    if c.status != "active":
        raise ApiError(400, "NOT_ACTIVE", "Only an active rental can be ended.")
    c.status, c.updated_at = "ended", utcnow()
    await session.flush()
    listing = (await session.execute(select(m.Listing).where(m.Listing.id == c.listing_id).with_for_update())).scalar_one()
    await _refresh_listing_status(session, listing)
    await _log(session, listing_id=c.listing_id, student_id=c.student_id, owner_id=c.owner_id, subject_type="agreement",
               subject_id=c.id, kind="rental_ended", line="Rental ended")
    await push(session, c.student_id, "rental_ended", "Your rental has ended", "Please leave a review of your stay.", f"/contracts/{c.id}")
    await session.commit()
    return (await _contracts_out(session, [c]))[0]


# A printable record. Only the two people in the agreement can download it (the file is generated on request, never stored publicly).
@router.get("/contracts/{contractId}/pdf", operation_id="getContractPdf", summary="Download the rental record as a PDF",
            responses=error_responses(401, 404), response_class=Response, response_model=None)
async def get_contract_pdf(contractId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> Response:
    from ..pdf import render_agreement_pdf

    viewer = await active_user(session, user_id)
    c = await _my_contract(session, contractId, viewer.id)
    acks = (await session.execute(select(m.AgreementAcknowledgment).where(m.AgreementAcknowledgment.contract_id == c.id,
                                  m.AgreementAcknowledgment.version == c.version))).scalars().all()
    names = {a.user_id: (c.owner_signature if a.user_id == c.owner_id else c.student_signature) for a in acks}
    data = render_agreement_pdf(c, [(("Owner" if a.user_id == c.owner_id else "Student"), names.get(a.user_id) or "", a.acknowledged_at) for a in acks])
    return Response(data, media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{c.reference_no or "rental-record"}.pdf"'})


# ================================================================ MOVE-IN CHECKLIST
@router.get("/contracts/{contractId}/movein", operation_id="getMoveInChecklist", summary="Move-in tasks of a confirmed rental",
            responses=error_responses(401, 404))
async def get_move_in(contractId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> list[MoveInItem]:
    viewer = await active_user(session, user_id)
    await _my_contract(session, contractId, viewer.id)
    rows = (await session.execute(select(m.MoveInItem).where(m.MoveInItem.contract_id == contractId).order_by(m.MoveInItem.sort_order))).scalars().all()
    names = await user_refs(session, {r.done_by for r in rows if r.done_by})
    return [MoveInItem(id=r.id, key=r.key, label=r.label, responsible=r.responsible, done=r.done_at is not None, doneAt=r.done_at,
                       doneByName=names[r.done_by].fullName if r.done_by in names else None) for r in rows]


@router.post("/movein/{itemId}/toggle", operation_id="toggleMoveInItem", summary="Tick or untick a move-in task",
             responses=error_responses(401, 403, 404))
async def toggle_move_in(itemId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> list[MoveInItem]:
    viewer = await active_user(session, user_id)
    item = await session.get(m.MoveInItem, itemId)
    contract = await session.get(m.Contract, item.contract_id) if item else None
    if item is None or contract is None or viewer.id not in (contract.student_id, contract.owner_id):
        raise NOT_FOUND
    mine = "student" if viewer.id == contract.student_id else "owner"
    if item.responsible not in ("either", mine) or item.key == "terms":
        raise FORBIDDEN
    if contract.status != "active":
        raise ApiError(400, "NOT_ACTIVE", "The rental is not active.")
    item.done_at, item.done_by = (None, None) if item.done_at else (utcnow(), viewer.id)
    await session.commit()
    return await get_move_in(contract.id, user_id, session)


# ================================================================ PAYMENTS
def _payment_out(p: m.Payment) -> Payment:
    return Payment(
        id=p.id, contractId=p.contract_id, kind=p.kind, label=p.label, amount=p.amount, currency=p.currency,
        dueDate=p.due_date, status=p.status, overdue=p.status == "due" and p.due_date < dt.date.today(),
        method=p.method, note=p.note, reportedAt=p.reported_at, paidAt=p.paid_at, receiptNo=p.receipt_no,
    )


@router.get("/contracts/{contractId}/payments", operation_id="getContractPayments",
            summary="The deposit and rent schedule of an agreement", responses=error_responses(401, 404))
async def get_contract_payments(contractId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> list[Payment]:
    viewer = await active_user(session, user_id)
    await _my_contract(session, contractId, viewer.id)
    rows = (await session.execute(select(m.Payment).where(m.Payment.contract_id == contractId)
                                  .order_by(m.Payment.due_date, m.Payment.kind))).scalars().all()
    return [_payment_out(p) for p in rows]


@router.post("/contracts/{contractId}/payments", operation_id="createPayment", status_code=201,
             summary="Owner: add a payment to the schedule (e.g. a repair or a late fee)",
             responses=error_responses(400, 401, 403, 404))
async def create_payment(contractId: uuid.UUID, body: PaymentCreate, user_id: CurrentUserId, session: SessionDep) -> Payment:
    viewer = await active_user(session, user_id)
    c = await _my_contract(session, contractId, viewer.id)
    if c.owner_id != viewer.id:
        raise FORBIDDEN
    if c.status != "active":
        raise ApiError(400, "NOT_ACTIVE", "Payments can be added to an active rental.")
    row = m.Payment(id=uuid.uuid4(), contract_id=c.id, kind=body.kind, label=body.label, amount=body.amount, currency=c.currency,
                    due_date=body.dueDate)
    session.add(row)
    await push(session, c.student_id, "payment_added", "A payment was added", f"{body.label} · {money(body.amount, c.currency)}", f"/contracts/{c.id}")
    await session.commit()
    return _payment_out(row)


async def _my_payment(session: AsyncSession, payment_id: uuid.UUID, me: uuid.UUID) -> tuple[m.Payment, m.Contract]:
    payment = await session.get(m.Payment, payment_id)
    contract = await session.get(m.Contract, payment.contract_id) if payment else None
    if payment is None or contract is None or me not in (contract.student_id, contract.owner_id):
        raise NOT_FOUND
    return payment, contract


@router.post("/payments/{paymentId}/report", operation_id="reportPayment",
             summary="Tenant: say you paid outside Sakan (the owner then confirms)", responses=error_responses(400, 401, 403, 404))
async def report_payment(paymentId: uuid.UUID, body: PaymentReport, user_id: CurrentUserId, session: SessionDep) -> Payment:
    viewer = await active_user(session, user_id)
    payment, contract = await _my_payment(session, paymentId, viewer.id)
    if contract.student_id != viewer.id:
        raise FORBIDDEN
    if payment.status != "due":
        raise ApiError(400, "NOT_DUE", "This payment was already reported or confirmed.")
    payment.status, payment.method, payment.note, payment.reported_at = "reported", body.method, body.note or None, utcnow()
    await _log(session, listing_id=contract.listing_id, student_id=contract.student_id, owner_id=contract.owner_id,
               subject_type="payment", subject_id=payment.id, kind="payment_reported", line=f"Payment reported: {payment.label}")
    await push(session, contract.owner_id, "payment_reported", "A payment is waiting for your confirmation", payment.label, f"/contracts/{contract.id}")
    await session.commit()
    return _payment_out(payment)


@router.post("/payments/{paymentId}/confirm", operation_id="confirmPayment",
             summary="Owner: confirm you received a payment (issues a receipt number)",
             responses=error_responses(400, 401, 403, 404))
async def confirm_payment(paymentId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> Payment:
    viewer = await active_user(session, user_id)
    payment, contract = await _my_payment(session, paymentId, viewer.id)
    if contract.owner_id != viewer.id:
        raise FORBIDDEN
    if payment.status == "paid":
        raise ApiError(400, "ALREADY_PAID", "This payment is already confirmed.")
    now = utcnow()
    payment.status, payment.paid_at = "paid", now
    if payment.method is None:
        payment.method = "cash"  # the owner recorded a payment the tenant never reported
    payment.receipt_no = f"SKN-{now:%Y%m}-{payment.id.hex[:6].upper()}"
    await _log(session, listing_id=contract.listing_id, student_id=contract.student_id, owner_id=contract.owner_id,
               subject_type="payment", subject_id=payment.id, kind="payment_confirmed", line=f"Payment confirmed by the owner: {payment.label}")
    await push(session, contract.student_id, "payment_confirmed", "Payment confirmed", f"{payment.label} · receipt {payment.receipt_no}",
               f"/contracts/{contract.id}")
    await session.commit()
    return _payment_out(payment)


# ================================================================ REVIEWS
async def _reviews_out(session: AsyncSession, rows: list[m.Review]) -> list[Review]:
    users = await user_refs(session, {r.author_id for r in rows})
    return [Review(id=r.id, contractId=r.contract_id, listingId=r.listing_id, author=users[r.author_id], targetId=r.target_id,
                   rating=r.rating, comment=r.comment, createdAt=r.created_at) for r in rows]


async def _summary(session: AsyncSession, *conditions) -> ReviewSummary:  # type: ignore[no-untyped-def]
    rows = (await session.execute(select(m.Review).where(*conditions).order_by(m.Review.created_at.desc()).limit(50))).scalars().all()
    count, average = (await session.execute(select(func.count(), func.avg(m.Review.rating)).where(*conditions))).one()
    return ReviewSummary(average=round(float(average), 2) if average is not None else None, count=count,
                         items=await _reviews_out(session, list(rows)))


@router.post("/reviews", operation_id="createReview", summary="Review the other person after a rental", status_code=201,
             responses=error_responses(400, 401, 404, 409))
async def create_review(body: ReviewCreate, user_id: CurrentUserId, session: SessionDep) -> Review:
    viewer = await active_user(session, user_id)
    c = await _my_contract(session, body.contractId, viewer.id)
    if c.status not in ("active", "ended"):
        raise ApiError(400, "NOT_RENTED", "You can review after the rental is confirmed.")
    if await session.scalar(select(m.Review.id).where(m.Review.contract_id == c.id, m.Review.author_id == viewer.id)) is not None:
        raise ApiError(409, "REVIEW_EXISTS", "You already reviewed this rental.")
    row = m.Review(id=uuid.uuid4(), contract_id=c.id, listing_id=c.listing_id, author_id=viewer.id,
                   target_id=c.owner_id if viewer.id == c.student_id else c.student_id, rating=body.rating, comment=body.comment or None)
    session.add(row)
    await session.commit()
    await session.refresh(row)
    return (await _reviews_out(session, [row]))[0]


# Reviews of a home = what its tenants wrote (not what the owner wrote about tenants).
@router.get("/listings/{listingId}/reviews", operation_id="getListingReviews",
            summary="What past tenants say about a home (public)", responses=error_responses(404))
async def get_listing_reviews(listingId: uuid.UUID, session: SessionDep) -> ReviewSummary:
    return await _summary(
        session, m.Review.listing_id == listingId,
        m.Review.author_id.in_(select(m.Contract.student_id).where(m.Contract.listing_id == listingId)),
        m.Review.target_id.in_(select(m.Contract.owner_id).where(m.Contract.listing_id == listingId)),
    )


@router.get("/users/{userId}/reviews", operation_id="getUserReviews",
            summary="Reviews other people wrote about a person (public)", responses=error_responses(404))
async def get_user_reviews(userId: uuid.UUID, session: SessionDep) -> ReviewSummary:
    return await _summary(session, m.Review.target_id == userId)


# ================================================================ BADGE
@router.get("/me/rental-counts", operation_id="getRentalCounts",
            summary="How many rental steps are waiting for you", responses=error_responses(401))
async def get_rental_counts(user_id: CurrentUserId, session: SessionDep) -> RentalCounts:
    viewer = await active_user(session, user_id)
    await run_sweeps(session, viewer.id)
    me = viewer.id
    count = lambda stmt: session.scalar(stmt)  # noqa: E731
    viewings = await count(select(func.count()).select_from(m.Viewing).where(or_(
        and_(m.Viewing.owner_id == me, m.Viewing.status == "pending"),
        and_(or_(m.Viewing.owner_id == me, m.Viewing.student_id == me), m.Viewing.status == "reschedule_requested", m.Viewing.proposed_by != me)))) or 0
    applications = await count(select(func.count()).select_from(m.Application).where(or_(
        and_(m.Application.owner_id == me, m.Application.status == "submitted"),
        and_(m.Application.student_id == me, m.Application.status == "clarification_requested")))) or 0
    offers = await count(select(func.count()).select_from(m.Offer).where(or_(
        and_(m.Offer.student_id == me, m.Offer.status == "pending"),
        and_(m.Offer.owner_id == me, m.Offer.status == "changes_requested")))) or 0
    contracts = await count(select(func.count()).select_from(m.Contract).where(m.Contract.status == "pending_signature", or_(
        and_(m.Contract.owner_id == me, m.Contract.owner_signed_at.is_(None)),
        and_(m.Contract.student_id == me, m.Contract.student_signed_at.is_(None))))) or 0
    payments = await count(select(func.count()).select_from(m.Payment).join(m.Contract, m.Contract.id == m.Payment.contract_id).where(
        m.Contract.status == "active", or_(
            and_(m.Contract.owner_id == me, m.Payment.status == "reported"),
            and_(m.Contract.student_id == me, m.Payment.status == "due", m.Payment.due_date <= dt.date.today())))) or 0
    maintenance = await count(select(func.count()).select_from(m.MaintenanceRequest).where(
        m.MaintenanceRequest.owner_id == me, m.MaintenanceRequest.status == "open")) or 0
    applications += offers
    return RentalCounts(viewings=viewings, applications=applications, contracts=contracts, payments=payments, maintenance=maintenance,
                        total=viewings + applications + contracts + payments + maintenance)
