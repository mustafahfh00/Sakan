"""The rental journey: everything between "I like this home" and "I live here".

    Viewings      POST /viewings · GET /viewings · POST /viewings/{id}/respond|cancel|complete
    Applications  POST /applications · GET /applications · POST /applications/{id}/decision|withdraw
    Contracts     POST /contracts · GET /contracts · GET /contracts/{id} · POST /contracts/{id}/sign|cancel|end
    Payments      GET /contracts/{id}/payments · POST /payments/{id}/report|confirm
    Reviews       POST /reviews · GET /listings/{id}/reviews · GET /users/{id}/reviews
    Badge         GET /me/rental-counts

Every step also drops a short message into the chat between the student and the owner,
so both sides always see what happened without a separate notification system.
"""

import calendar
import datetime as dt
import uuid

from fastapi import APIRouter
from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from .. import models as m
from ..dependencies import CurrentUserId, SessionDep
from ..errors import ApiError, error_responses
from ..listings import listing_refs
from ..profiles import active_user
from ..schemas import UserRef
from ..schemas_rental import (
    Application,
    ApplicationCreate,
    ApplicationDecision,
    Contract,
    ContractCreate,
    Payment,
    PaymentReport,
    RentalCounts,
    Review,
    ReviewCreate,
    ReviewSummary,
    SignContract,
    Viewing,
    ViewingCreate,
    ViewingRespond,
)

router = APIRouter(tags=["rental"])

NOT_FOUND = ApiError(404, "NOT_FOUND", "We couldn't find that.")
FORBIDDEN = ApiError(403, "FORBIDDEN", "You can't do that.")


# ---------------------------------------------------------------- shared helpers
def _utcnow() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


async def _user_refs(session: AsyncSession, ids: set[uuid.UUID]) -> dict[uuid.UUID, UserRef]:
    rows = (await session.execute(select(m.User.id, m.User.full_name, m.User.role).where(m.User.id.in_(ids)))).all()
    return {r.id: UserRef(id=r.id, fullName=r.full_name, role=r.role) for r in rows}


# Drops a short message into the chat between two people (creating the chat if needed).
# This is how the app "notifies": the other person sees it in Messages with an unread badge.
async def notify(session: AsyncSession, sender: uuid.UUID, recipient: uuid.UUID, listing_id: uuid.UUID, body: str) -> None:
    part = m.ConversationParticipant
    blocked = await session.scalar(
        select(func.count()).select_from(m.Block).where(
            or_(
                and_(m.Block.blocker_id == sender, m.Block.blocked_id == recipient),
                and_(m.Block.blocker_id == recipient, m.Block.blocked_id == sender),
            )
        )
    )
    if blocked:
        return
    conversation_id = await session.scalar(
        select(part.conversation_id)
        .where(part.user_id.in_([sender, recipient]))
        .group_by(part.conversation_id)
        .having(func.count(func.distinct(part.user_id)) == 2)
        .limit(1)
    )
    if conversation_id is None:
        conversation_id = uuid.uuid4()
        session.add(m.Conversation(id=conversation_id, listing_id=listing_id))
        await session.flush()
        session.add_all([part(conversation_id=conversation_id, user_id=sender), part(conversation_id=conversation_id, user_id=recipient)])
    message = m.Message(
        id=uuid.uuid4(), conversation_id=conversation_id, sender_id=sender, body=body[:2000], shared_listing_id=listing_id
    )
    session.add(message)
    await session.flush()
    await session.refresh(message)
    await session.execute(
        update(m.Conversation).where(m.Conversation.id == conversation_id).values(last_message_at=message.created_at)
    )


def _require_role(viewer, role: str, message: str):  # type: ignore[no-untyped-def]
    if viewer.role != role:
        raise ApiError(403, "WRONG_ROLE", message)


def _money(amount: int, currency: str) -> str:
    return f"{amount:,} {currency}"


def _when(value: dt.datetime) -> str:
    return value.astimezone(dt.timezone.utc).strftime("%d %b %Y, %H:%M UTC")


# ================================================================ VIEWINGS
async def _viewings_out(session: AsyncSession, rows: list[m.Viewing]) -> list[Viewing]:
    listings = await listing_refs(session, {r.listing_id for r in rows})
    users = await _user_refs(session, {r.student_id for r in rows} | {r.owner_id for r in rows})
    return [
        Viewing(
            id=r.id, listing=listings[r.listing_id], student=users[r.student_id], owner=users[r.owner_id],
            scheduledAt=r.scheduled_at, mode=r.mode, note=r.note, ownerNote=r.owner_note, status=r.status,
            createdAt=r.created_at,
        )
        for r in rows
        if r.listing_id in listings
    ]


async def _my_viewing(session: AsyncSession, viewing_id: uuid.UUID, me: uuid.UUID) -> m.Viewing:
    row = await session.get(m.Viewing, viewing_id)
    if row is None or me not in (row.student_id, row.owner_id):
        raise NOT_FOUND
    return row


@router.post("/viewings", operation_id="requestViewing", summary="Ask to see a home at a given time", status_code=201,
             responses=error_responses(400, 401, 403, 404, 409))
async def request_viewing(body: ViewingCreate, user_id: CurrentUserId, session: SessionDep) -> Viewing:
    viewer = await active_user(session, user_id)
    _require_role(viewer, "student", "Only students can request a viewing.")
    listing = await session.get(m.Listing, body.listingId)
    if listing is None or listing.status != "active":
        raise ApiError(400, "LISTING_UNAVAILABLE", "This home is not available for viewings.")
    if listing.owner_id == viewer.id:
        raise ApiError(400, "OWN_LISTING", "You can't book a viewing of your own listing.")
    when = body.scheduledAt if body.scheduledAt.tzinfo else body.scheduledAt.replace(tzinfo=dt.timezone.utc)
    if when <= _utcnow():
        raise ApiError(400, "PAST_TIME", "Choose a time in the future.")
    open_viewing = await session.scalar(
        select(m.Viewing.id).where(
            m.Viewing.listing_id == listing.id, m.Viewing.student_id == viewer.id,
            m.Viewing.status.in_(["pending", "confirmed"]),
        )
    )
    if open_viewing is not None:
        raise ApiError(409, "VIEWING_EXISTS", "You already have a viewing request for this home. Cancel it to pick a new time.")
    row = m.Viewing(
        id=uuid.uuid4(), listing_id=listing.id, student_id=viewer.id, owner_id=listing.owner_id,
        scheduled_at=when, mode=body.mode, note=body.note or None,
    )
    session.add(row)
    await notify(
        session, viewer.id, listing.owner_id, listing.id,
        f"📅 Viewing request ({'video call' if body.mode == 'video' else 'in person'}) for {_when(when)}. "
        "Please confirm or suggest another time in Viewings.",
    )
    await session.commit()
    await session.refresh(row)
    return (await _viewings_out(session, [row]))[0]


@router.get("/viewings", operation_id="getViewings", summary="Viewings you requested or received, newest first",
            responses=error_responses(401))
async def get_viewings(user_id: CurrentUserId, session: SessionDep) -> list[Viewing]:
    viewer = await active_user(session, user_id)
    rows = (
        await session.execute(
            select(m.Viewing)
            .where(or_(m.Viewing.student_id == viewer.id, m.Viewing.owner_id == viewer.id))
            .order_by(m.Viewing.scheduled_at.desc())
        )
    ).scalars().all()
    return await _viewings_out(session, list(rows))


@router.post("/viewings/{viewingId}/respond", operation_id="respondToViewing",
             summary="Owner: confirm, decline or reschedule a viewing", responses=error_responses(400, 401, 403, 404))
async def respond_to_viewing(viewingId: uuid.UUID, body: ViewingRespond, user_id: CurrentUserId, session: SessionDep) -> Viewing:
    viewer = await active_user(session, user_id)
    row = await _my_viewing(session, viewingId, viewer.id)
    if row.owner_id != viewer.id:
        raise FORBIDDEN
    if row.status != "pending":
        raise ApiError(400, "NOT_PENDING", "This request has already been answered.")
    if body.action == "decline":
        row.status, row.owner_note = "declined", body.note or None
        text = "❌ Viewing request declined."
    else:
        if body.action == "reschedule":
            when = body.scheduledAt if body.scheduledAt.tzinfo else body.scheduledAt.replace(tzinfo=dt.timezone.utc)  # type: ignore[union-attr]
            if when <= _utcnow():
                raise ApiError(400, "PAST_TIME", "Choose a time in the future.")
            row.scheduled_at = when
        row.status, row.owner_note = "confirmed", body.note or None
        text = f"✅ Viewing confirmed for {_when(row.scheduled_at)}." + (
            " (The owner suggested a new time.)" if body.action == "reschedule" else ""
        )
    if body.note:
        text += f" Note: {body.note}"
    row.updated_at = _utcnow()
    await notify(session, viewer.id, row.student_id, row.listing_id, text)
    await session.commit()
    return (await _viewings_out(session, [row]))[0]


@router.post("/viewings/{viewingId}/cancel", operation_id="cancelViewing", summary="Cancel a viewing",
             responses=error_responses(400, 401, 404))
async def cancel_viewing(viewingId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> Viewing:
    viewer = await active_user(session, user_id)
    row = await _my_viewing(session, viewingId, viewer.id)
    if row.status not in ("pending", "confirmed"):
        raise ApiError(400, "NOT_OPEN", "This viewing can't be cancelled anymore.")
    row.status, row.updated_at = "cancelled", _utcnow()
    other = row.owner_id if viewer.id == row.student_id else row.student_id
    await notify(session, viewer.id, other, row.listing_id, f"🚫 The viewing planned for {_when(row.scheduled_at)} was cancelled.")
    await session.commit()
    return (await _viewings_out(session, [row]))[0]


@router.post("/viewings/{viewingId}/complete", operation_id="completeViewing", summary="Owner: mark a viewing as done",
             responses=error_responses(400, 401, 403, 404))
async def complete_viewing(viewingId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> Viewing:
    viewer = await active_user(session, user_id)
    row = await _my_viewing(session, viewingId, viewer.id)
    if row.owner_id != viewer.id:
        raise FORBIDDEN
    if row.status != "confirmed":
        raise ApiError(400, "NOT_CONFIRMED", "Only a confirmed viewing can be completed.")
    row.status, row.updated_at = "completed", _utcnow()
    await session.commit()
    return (await _viewings_out(session, [row]))[0]


# ================================================================ APPLICATIONS
async def _applications_out(session: AsyncSession, rows: list[m.Application]) -> list[Application]:
    listings = await listing_refs(session, {r.listing_id for r in rows})
    users = await _user_refs(session, {r.student_id for r in rows} | {r.owner_id for r in rows})
    contracts = dict(
        (
            await session.execute(
                select(m.Contract.application_id, m.Contract.id).where(m.Contract.application_id.in_([r.id for r in rows]))
            )
        ).all()
    ) if rows else {}
    return [
        Application(
            id=r.id, listing=listings[r.listing_id], student=users[r.student_id], owner=users[r.owner_id],
            moveInDate=r.move_in_date, leaseMonths=r.lease_months, occupants=r.occupants, message=r.message,
            status=r.status, contractId=contracts.get(r.id), createdAt=r.created_at,
        )
        for r in rows
        if r.listing_id in listings
    ]


@router.post("/applications", operation_id="applyToListing", summary="Apply to rent a home", status_code=201,
             responses=error_responses(400, 401, 403, 409))
async def apply_to_listing(body: ApplicationCreate, user_id: CurrentUserId, session: SessionDep) -> Application:
    viewer = await active_user(session, user_id)
    _require_role(viewer, "student", "Only students can apply to rent a home.")
    listing = await session.get(m.Listing, body.listingId)
    if listing is None or listing.status != "active":
        raise ApiError(400, "LISTING_UNAVAILABLE", "This home is no longer available.")
    if listing.owner_id == viewer.id:
        raise ApiError(400, "OWN_LISTING", "You can't apply to your own listing.")
    if body.occupants > listing.max_occupants:
        raise ApiError(400, "TOO_MANY_OCCUPANTS", f"This home fits at most {listing.max_occupants} people.")
    if body.moveInDate < dt.date.today():
        raise ApiError(400, "PAST_DATE", "Choose a move-in date that is today or later.")
    existing = await session.scalar(
        select(m.Application.id).where(
            m.Application.listing_id == listing.id, m.Application.student_id == viewer.id,
            m.Application.status.in_(["pending", "accepted", "contracted"]),
        )
    )
    if existing is not None:
        raise ApiError(409, "APPLICATION_EXISTS", "You already applied to this home.")
    row = m.Application(
        id=uuid.uuid4(), listing_id=listing.id, student_id=viewer.id, owner_id=listing.owner_id,
        move_in_date=body.moveInDate, lease_months=body.leaseMonths, occupants=body.occupants,
        message=body.message or None,
    )
    session.add(row)
    await notify(
        session, viewer.id, listing.owner_id, listing.id,
        f"📝 New rental application: move in {body.moveInDate:%d %b %Y} for {body.leaseMonths} month(s), "
        f"{body.occupants} person(s). Review it in Applications.",
    )
    await session.commit()
    await session.refresh(row)
    return (await _applications_out(session, [row]))[0]


@router.get("/applications", operation_id="getApplications", summary="Applications you sent or received, newest first",
            responses=error_responses(401))
async def get_applications(user_id: CurrentUserId, session: SessionDep) -> list[Application]:
    viewer = await active_user(session, user_id)
    rows = (
        await session.execute(
            select(m.Application)
            .where(or_(m.Application.student_id == viewer.id, m.Application.owner_id == viewer.id))
            .order_by(m.Application.created_at.desc())
        )
    ).scalars().all()
    return await _applications_out(session, list(rows))


async def _my_application(session: AsyncSession, application_id: uuid.UUID, me: uuid.UUID) -> m.Application:
    row = await session.get(m.Application, application_id)
    if row is None or me not in (row.student_id, row.owner_id):
        raise NOT_FOUND
    return row


@router.post("/applications/{applicationId}/decision", operation_id="decideApplication",
             summary="Owner: accept or reject an application", responses=error_responses(400, 401, 403, 404))
async def decide_application(
    applicationId: uuid.UUID, body: ApplicationDecision, user_id: CurrentUserId, session: SessionDep
) -> Application:
    viewer = await active_user(session, user_id)
    row = await _my_application(session, applicationId, viewer.id)
    if row.owner_id != viewer.id:
        raise FORBIDDEN
    if row.status != "pending":
        raise ApiError(400, "NOT_PENDING", "This application has already been answered.")
    if body.action == "accept":
        listing = await session.get(m.Listing, row.listing_id)
        if listing is None or listing.status != "active":
            raise ApiError(400, "LISTING_UNAVAILABLE", "This home is no longer active.")
        row.status = "accepted"
        text = "🎉 Your application was accepted! The owner will now prepare the rental contract."
    else:
        row.status = "rejected"
        text = "Your application was not accepted this time. You can look at other homes."
    row.updated_at = _utcnow()
    await notify(session, viewer.id, row.student_id, row.listing_id, text)
    await session.commit()
    return (await _applications_out(session, [row]))[0]


@router.post("/applications/{applicationId}/withdraw", operation_id="withdrawApplication",
             summary="Student: withdraw an application", responses=error_responses(400, 401, 403, 404))
async def withdraw_application(applicationId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> Application:
    viewer = await active_user(session, user_id)
    row = await _my_application(session, applicationId, viewer.id)
    if row.student_id != viewer.id:
        raise FORBIDDEN
    if row.status not in ("pending", "accepted"):
        raise ApiError(400, "NOT_OPEN", "This application can't be withdrawn anymore.")
    row.status, row.updated_at = "withdrawn", _utcnow()
    await notify(session, viewer.id, row.owner_id, row.listing_id, "↩️ The applicant withdrew their application.")
    await session.commit()
    return (await _applications_out(session, [row]))[0]


# ================================================================ CONTRACTS
def _add_months(day: dt.date, months: int) -> dt.date:
    index = day.month - 1 + months
    year, month = day.year + index // 12, index % 12 + 1
    return dt.date(year, month, min(day.day, calendar.monthrange(year, month)[1]))


# Writes the agreement text from the listing and the agreed numbers. Both sides read exactly this text before signing.
def _contract_text(listing: m.Listing, owner: m.User, student: m.User, c: m.Contract, extra: str | None) -> str:
    bills = ", ".join(listing.bills_included) if listing.bills_included else "none (paid separately by the tenant)"
    lines = [
        "RESIDENTIAL RENTAL AGREEMENT",
        "",
        f"Landlord: {owner.full_name} ({owner.phone})",
        f"Tenant: {student.full_name} ({student.phone})",
        f"Property: {listing.title}, {listing.address_text}",
        "",
        f"1. Term. The lease starts on {c.start_date:%d %B %Y} and ends on {c.end_date:%d %B %Y} ({c.lease_months} month(s)).",
        f"2. Rent. The tenant pays {_money(c.rent_amount, c.currency)} per month, due on day {c.rent_due_day} of each month.",
        f"3. Security deposit. The tenant pays a deposit of {_money(c.deposit_amount, c.currency)} before moving in. "
        "It is returned at the end of the lease, minus the cost of any damage beyond normal wear.",
        f"4. Bills included in the rent: {bills}.",
        f"5. Occupancy. At most {listing.max_occupants} person(s) may live in the property.",
        "6. Use. The tenant keeps the property clean, respects the neighbours and does not sublet without the landlord's written consent.",
        "7. Repairs. The tenant reports problems promptly; the landlord repairs faults that are not caused by the tenant.",
        "8. Notice. Either side must give 30 days' written notice (in the app chat counts) before ending the lease early.",
        "9. Payments. Payments are recorded in the app. A payment counts as paid when the landlord confirms it and a receipt number is issued.",
    ]
    if extra:
        lines += ["10. Additional terms: " + extra]
    lines += [
        "",
        "By signing, both parties confirm they have read and accept this agreement.",
        "This agreement is a record made in the Sakan app. If your local rules require a notarised or registered lease, "
        "register it officially as well.",
    ]
    return "\n".join(lines)


async def _contracts_out(session: AsyncSession, rows: list[m.Contract]) -> list[Contract]:
    listings = await listing_refs(session, {r.listing_id for r in rows})
    users = await _user_refs(session, {r.student_id for r in rows} | {r.owner_id for r in rows})
    return [
        Contract(
            id=r.id, applicationId=r.application_id, listing=listings[r.listing_id], owner=users[r.owner_id],
            student=users[r.student_id], rentAmount=r.rent_amount, currency=r.currency, depositAmount=r.deposit_amount,
            startDate=r.start_date, endDate=r.end_date, leaseMonths=r.lease_months, rentDueDay=r.rent_due_day,
            terms=r.terms, status=r.status, ownerSignature=r.owner_signature, ownerSignedAt=r.owner_signed_at,
            studentSignature=r.student_signature, studentSignedAt=r.student_signed_at, createdAt=r.created_at,
        )
        for r in rows
        if r.listing_id in listings
    ]


async def _my_contract(session: AsyncSession, contract_id: uuid.UUID, me: uuid.UUID) -> m.Contract:
    row = await session.get(m.Contract, contract_id)
    if row is None or me not in (row.student_id, row.owner_id):
        raise NOT_FOUND
    return row


@router.post("/contracts", operation_id="createContract", summary="Owner: draft a rental contract from an accepted application",
             status_code=201, responses=error_responses(400, 401, 403, 404, 409))
async def create_contract(body: ContractCreate, user_id: CurrentUserId, session: SessionDep) -> Contract:
    viewer = await active_user(session, user_id)
    application = await _my_application(session, body.applicationId, viewer.id)
    if application.owner_id != viewer.id:
        raise FORBIDDEN
    if application.status != "accepted":
        raise ApiError(400, "NOT_ACCEPTED", "Accept the application before creating a contract.")
    if await session.scalar(select(m.Contract.id).where(m.Contract.application_id == application.id)) is not None:
        raise ApiError(409, "CONTRACT_EXISTS", "A contract already exists for this application.")
    listing = await session.get(m.Listing, application.listing_id)
    owner = await session.get(m.User, application.owner_id)
    student = await session.get(m.User, application.student_id)
    if listing is None or listing.status != "active" or owner is None or student is None:
        raise ApiError(400, "LISTING_UNAVAILABLE", "This home is no longer active.")

    months = body.leaseMonths or application.lease_months
    start = body.startDate or application.move_in_date
    contract = m.Contract(
        id=uuid.uuid4(), application_id=application.id, listing_id=listing.id, owner_id=owner.id, student_id=student.id,
        rent_amount=listing.rent_amount, currency=listing.currency,
        deposit_amount=body.depositAmount if body.depositAmount is not None else (listing.deposit or 0),
        start_date=start, end_date=_add_months(start, months), lease_months=months, rent_due_day=body.rentDueDay, terms="",
    )
    contract.terms = _contract_text(listing, owner, student, contract, body.extraTerms)
    application.status, application.updated_at = "contracted", _utcnow()
    session.add(contract)
    await notify(
        session, viewer.id, student.id, listing.id,
        "📄 The rental contract is ready. Open Contracts to read it and sign.",
    )
    await session.commit()
    await session.refresh(contract)
    return (await _contracts_out(session, [contract]))[0]


@router.get("/contracts", operation_id="getContracts", summary="Your contracts, newest first", responses=error_responses(401))
async def get_contracts(user_id: CurrentUserId, session: SessionDep) -> list[Contract]:
    viewer = await active_user(session, user_id)
    rows = (
        await session.execute(
            select(m.Contract)
            .where(or_(m.Contract.student_id == viewer.id, m.Contract.owner_id == viewer.id))
            .order_by(m.Contract.created_at.desc())
        )
    ).scalars().all()
    return await _contracts_out(session, list(rows))


@router.get("/contracts/{contractId}", operation_id="getContract", summary="One contract", responses=error_responses(401, 404))
async def get_contract(contractId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> Contract:
    viewer = await active_user(session, user_id)
    return (await _contracts_out(session, [await _my_contract(session, contractId, viewer.id)]))[0]


# When both sides have signed: the lease starts. We create the payment schedule, mark the home as rented
# and politely reject everybody else who applied for it.
async def _activate(session: AsyncSession, c: m.Contract) -> None:
    c.status = "active"
    if c.deposit_amount > 0:
        session.add(
            m.Payment(
                id=uuid.uuid4(), contract_id=c.id, kind="deposit", label="Security deposit", amount=c.deposit_amount,
                currency=c.currency, due_date=c.start_date,
            )
        )
    for i in range(c.lease_months):
        month_start = _add_months(c.start_date.replace(day=1), i)
        due = c.start_date if i == 0 else month_start.replace(day=c.rent_due_day)
        session.add(
            m.Payment(
                id=uuid.uuid4(), contract_id=c.id, kind="rent", label=f"Rent {month_start:%B %Y}",
                amount=c.rent_amount, currency=c.currency, due_date=due,
            )
        )
    await session.execute(update(m.Listing).where(m.Listing.id == c.listing_id).values(status="rented"))
    others = (
        await session.execute(
            select(m.Application).where(
                m.Application.listing_id == c.listing_id, m.Application.id != c.application_id,
                m.Application.status.in_(["pending", "accepted"]),
            )
        )
    ).scalars().all()
    for other in others:
        other.status, other.updated_at = "rejected", _utcnow()
        await notify(session, c.owner_id, other.student_id, c.listing_id, "This home has just been rented to someone else.")


@router.post("/contracts/{contractId}/sign", operation_id="signContract", summary="Sign a contract with your name",
             responses=error_responses(400, 401, 404))
async def sign_contract(contractId: uuid.UUID, body: SignContract, user_id: CurrentUserId, session: SessionDep) -> Contract:
    viewer = await active_user(session, user_id)
    c = await _my_contract(session, contractId, viewer.id)
    if c.status != "pending_signature":
        raise ApiError(400, "NOT_SIGNABLE", "This contract can't be signed anymore.")
    now = _utcnow()
    if viewer.id == c.owner_id:
        if c.owner_signed_at is not None:
            raise ApiError(400, "ALREADY_SIGNED", "You already signed this contract.")
        c.owner_signature, c.owner_signed_at = body.signatureName, now
    else:
        if c.student_signed_at is not None:
            raise ApiError(400, "ALREADY_SIGNED", "You already signed this contract.")
        c.student_signature, c.student_signed_at = body.signatureName, now
    c.updated_at = now
    other = c.student_id if viewer.id == c.owner_id else c.owner_id
    if c.owner_signed_at and c.student_signed_at:
        await _activate(session, c)
        text = "🏠 Both of you signed. The contract is active and the payment schedule is ready in Contracts."
    else:
        text = "✍️ I signed the contract. Please read it and sign too."
    await notify(session, viewer.id, other, c.listing_id, text)
    await session.commit()
    return (await _contracts_out(session, [c]))[0]


@router.post("/contracts/{contractId}/cancel", operation_id="cancelContract",
             summary="Cancel a contract that nobody has fully signed yet", responses=error_responses(400, 401, 404))
async def cancel_contract(contractId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> Contract:
    viewer = await active_user(session, user_id)
    c = await _my_contract(session, contractId, viewer.id)
    if c.status != "pending_signature":
        raise ApiError(400, "NOT_CANCELLABLE", "Only an unsigned contract can be cancelled.")
    c.status, c.updated_at = "cancelled", _utcnow()
    application = await session.get(m.Application, c.application_id)
    if application is not None:
        application.status, application.updated_at = "withdrawn", _utcnow()
    other = c.student_id if viewer.id == c.owner_id else c.owner_id
    await notify(session, viewer.id, other, c.listing_id, "🚫 The contract was cancelled before it was signed.")
    await session.commit()
    return (await _contracts_out(session, [c]))[0]


@router.post("/contracts/{contractId}/end", operation_id="endContract",
             summary="Owner: end an active lease (the tenant moves out)", responses=error_responses(400, 401, 403, 404))
async def end_contract(contractId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> Contract:
    viewer = await active_user(session, user_id)
    c = await _my_contract(session, contractId, viewer.id)
    if c.owner_id != viewer.id:
        raise FORBIDDEN
    if c.status != "active":
        raise ApiError(400, "NOT_ACTIVE", "Only an active contract can be ended.")
    c.status, c.updated_at = "ended", _utcnow()
    await notify(session, viewer.id, c.student_id, c.listing_id, "🔑 The lease has ended. Please leave a review of your stay.")
    await session.commit()
    return (await _contracts_out(session, [c]))[0]


# ================================================================ PAYMENTS
def _payment_out(p: m.Payment) -> Payment:
    return Payment(
        id=p.id, contractId=p.contract_id, kind=p.kind, label=p.label, amount=p.amount, currency=p.currency,
        dueDate=p.due_date, status=p.status, overdue=p.status == "due" and p.due_date < dt.date.today(),
        method=p.method, note=p.note, reportedAt=p.reported_at, paidAt=p.paid_at, receiptNo=p.receipt_no,
    )


@router.get("/contracts/{contractId}/payments", operation_id="getContractPayments",
            summary="The deposit and monthly rent schedule of a contract", responses=error_responses(401, 404))
async def get_contract_payments(contractId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> list[Payment]:
    viewer = await active_user(session, user_id)
    await _my_contract(session, contractId, viewer.id)
    rows = (
        await session.execute(
            select(m.Payment).where(m.Payment.contract_id == contractId).order_by(m.Payment.due_date, m.Payment.kind)
        )
    ).scalars().all()
    return [_payment_out(p) for p in rows]


async def _my_payment(session: AsyncSession, payment_id: uuid.UUID, me: uuid.UUID) -> tuple[m.Payment, m.Contract]:
    payment = await session.get(m.Payment, payment_id)
    contract = await session.get(m.Contract, payment.contract_id) if payment else None
    if payment is None or contract is None or me not in (contract.student_id, contract.owner_id):
        raise NOT_FOUND
    return payment, contract


@router.post("/payments/{paymentId}/report", operation_id="reportPayment",
             summary="Tenant: say you paid (the owner then confirms)", responses=error_responses(400, 401, 403, 404))
async def report_payment(paymentId: uuid.UUID, body: PaymentReport, user_id: CurrentUserId, session: SessionDep) -> Payment:
    viewer = await active_user(session, user_id)
    payment, contract = await _my_payment(session, paymentId, viewer.id)
    if contract.student_id != viewer.id:
        raise FORBIDDEN
    if payment.status != "due":
        raise ApiError(400, "NOT_DUE", "This payment was already reported or confirmed.")
    payment.status, payment.method, payment.note, payment.reported_at = "reported", body.method, body.note or None, _utcnow()
    await notify(
        session, viewer.id, contract.owner_id, contract.listing_id,
        f"💵 I paid {payment.label} ({_money(payment.amount, payment.currency)}) by {body.method.replace('_', ' ')}. "
        "Please confirm in Contracts.",
    )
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
    now = _utcnow()
    payment.status, payment.paid_at = "paid", now
    if payment.method is None:
        payment.method = "cash"  # the owner recorded a payment the tenant never reported
    payment.receipt_no = f"SKN-{now:%Y%m}-{payment.id.hex[:6].upper()}"
    await notify(
        session, viewer.id, contract.student_id, contract.listing_id,
        f"🧾 Payment confirmed: {payment.label}, {_money(payment.amount, payment.currency)}. Receipt {payment.receipt_no}.",
    )
    await session.commit()
    return _payment_out(payment)


# ================================================================ REVIEWS
async def _reviews_out(session: AsyncSession, rows: list[m.Review]) -> list[Review]:
    users = await _user_refs(session, {r.author_id for r in rows})
    return [
        Review(
            id=r.id, contractId=r.contract_id, listingId=r.listing_id, author=users[r.author_id], targetId=r.target_id,
            rating=r.rating, comment=r.comment, createdAt=r.created_at,
        )
        for r in rows
    ]


async def _summary(session: AsyncSession, *conditions) -> ReviewSummary:  # type: ignore[no-untyped-def]
    rows = (
        await session.execute(select(m.Review).where(*conditions).order_by(m.Review.created_at.desc()).limit(50))
    ).scalars().all()
    count, average = (
        await session.execute(select(func.count(), func.avg(m.Review.rating)).where(*conditions))
    ).one()
    return ReviewSummary(
        average=round(float(average), 2) if average is not None else None, count=count,
        items=await _reviews_out(session, list(rows)),
    )


@router.post("/reviews", operation_id="createReview", summary="Review the other person after a rental", status_code=201,
             responses=error_responses(400, 401, 404, 409))
async def create_review(body: ReviewCreate, user_id: CurrentUserId, session: SessionDep) -> Review:
    viewer = await active_user(session, user_id)
    c = await _my_contract(session, body.contractId, viewer.id)
    if c.status not in ("active", "ended"):
        raise ApiError(400, "NOT_RENTED", "You can review after the contract is signed.")
    if await session.scalar(
        select(m.Review.id).where(m.Review.contract_id == c.id, m.Review.author_id == viewer.id)
    ) is not None:
        raise ApiError(409, "REVIEW_EXISTS", "You already reviewed this rental.")
    row = m.Review(
        id=uuid.uuid4(), contract_id=c.id, listing_id=c.listing_id, author_id=viewer.id,
        target_id=c.owner_id if viewer.id == c.student_id else c.student_id, rating=body.rating,
        comment=body.comment or None,
    )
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
    me = viewer.id
    viewings = await session.scalar(
        select(func.count()).select_from(m.Viewing).where(m.Viewing.owner_id == me, m.Viewing.status == "pending")
    ) or 0
    applications = await session.scalar(
        select(func.count()).select_from(m.Application).where(
            or_(
                and_(m.Application.owner_id == me, m.Application.status == "pending"),
                and_(m.Application.student_id == me, m.Application.status == "accepted"),
            )
        )
    ) or 0
    contracts = await session.scalar(
        select(func.count()).select_from(m.Contract).where(
            m.Contract.status == "pending_signature",
            or_(
                and_(m.Contract.owner_id == me, m.Contract.owner_signed_at.is_(None)),
                and_(m.Contract.student_id == me, m.Contract.student_signed_at.is_(None)),
            ),
        )
    ) or 0
    payments = await session.scalar(
        select(func.count())
        .select_from(m.Payment)
        .join(m.Contract, m.Contract.id == m.Payment.contract_id)
        .where(
            m.Contract.status == "active",
            or_(
                and_(m.Contract.owner_id == me, m.Payment.status == "reported"),
                and_(m.Contract.student_id == me, m.Payment.status == "due", m.Payment.due_date <= dt.date.today()),
            ),
        )
    ) or 0
    maintenance = await session.scalar(
        select(func.count()).select_from(m.MaintenanceRequest).where(
            m.MaintenanceRequest.owner_id == me, m.MaintenanceRequest.status == "open"
        )
    ) or 0
    return RentalCounts(
        viewings=viewings, applications=applications, contracts=contracts, payments=payments, maintenance=maintenance,
        total=viewings + applications + contracts + payments + maintenance,
    )
