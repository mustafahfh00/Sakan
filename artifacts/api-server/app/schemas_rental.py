"""Request and response shapes for the rental journey:
scheduling (routers/scheduling.py) and applications -> offers -> agreements -> payments -> reviews (routers/rental.py).

They mirror the same names in lib/api-spec/openapi.yaml.
"""

import datetime as dt
import uuid
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints, model_validator

from .schemas import Currency, JsDateTime, ListingRef, LooseUuid, RequestModel, UserRef

LooseDate = Annotated[dt.date, Field(strict=False)]  # JSON sends dates as "YYYY-MM-DD"
LooseDateTime = Annotated[dt.datetime, Field(strict=False)]  # ...and date-times as ISO strings
ShortText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]
LongText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)]

ViewingMode = Literal["in_person", "video"]
ViewingStatus = Literal["pending", "confirmed", "reschedule_requested", "declined", "cancelled", "completed", "no_show"]
ApplicationStatus = Literal[
    "submitted", "under_review", "clarification_requested", "offer_received", "declined", "withdrawn", "expired", "converted"
]
OfferStatus = Literal["pending", "accepted", "declined", "expired", "withdrawn", "superseded", "changes_requested"]
PaymentFrequency = Literal["monthly", "quarterly"]
ClockTime = Annotated[str, StringConstraints(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")]  # "HH:MM", Asia/Baghdad wall clock
ContractStatus = Literal["pending_signature", "active", "cancelled", "ended"]
PaymentKind = Literal["deposit", "rent", "other"]
PaymentStatus = Literal["due", "reported", "paid"]
PaymentMethod = Literal["cash", "bank_transfer", "mobile_wallet", "other"]


# ---------------------------------------------------------------- availability and slots
class AvailabilityRuleIn(RequestModel):
    kind: Literal["available", "busy"] = "available"  # owners use "available"; students use "busy" (classes) and/or "available"
    weekday: Annotated[int, Field(ge=0, le=6)]  # 0 = Monday ... 6 = Sunday
    startTime: ClockTime
    endTime: ClockTime
    listingId: LooseUuid | None = None  # owners: only for this home (default: all my homes)
    label: Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)] | None = None

    @model_validator(mode="after")
    def _ordered(self) -> "AvailabilityRuleIn":
        if self.startTime >= self.endTime:
            raise ValueError("The end time must be after the start time.")
        return self


class AvailabilityRule(BaseModel):
    id: uuid.UUID
    kind: Literal["available", "busy"]
    weekday: int
    startTime: str
    endTime: str
    listingId: uuid.UUID | None
    label: str | None


class AvailabilityRulesReplace(RequestModel):
    rules: Annotated[list[AvailabilityRuleIn], Field(max_length=60)]


class AvailabilityExceptionCreate(RequestModel):
    day: LooseDate
    startTime: ClockTime | None = None  # both empty = the whole day is blocked
    endTime: ClockTime | None = None
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] | None = None

    @model_validator(mode="after")
    def _both_or_none(self) -> "AvailabilityExceptionCreate":
        if (self.startTime is None) != (self.endTime is None):
            raise ValueError("Give both a start and an end time, or neither for the whole day.")
        if self.startTime and self.endTime and self.startTime >= self.endTime:
            raise ValueError("The end time must be after the start time.")
        return self


class AvailabilityException(BaseModel):
    id: uuid.UUID
    day: dt.date
    startTime: str | None
    endTime: str | None
    note: str | None


class ViewingSettings(BaseModel):
    slotMinutes: int
    bufferMinutes: int
    autoConfirm: bool
    minNoticeHours: int
    horizonDays: int


class ViewingSettingsUpdate(RequestModel):
    slotMinutes: Annotated[int, Field(ge=15, le=180)]
    bufferMinutes: Annotated[int, Field(ge=0, le=120)] = 0
    autoConfirm: bool = False
    minNoticeHours: Annotated[int, Field(ge=0, le=168)] = 2
    horizonDays: Annotated[int, Field(ge=1, le=60)] = 21


class MyAvailability(BaseModel):
    rules: list[AvailabilityRule]
    exceptions: list[AvailabilityException]
    settings: ViewingSettings


class Slot(BaseModel):
    startsAt: JsDateTime
    endsAt: JsDateTime


class SlotList(BaseModel):
    slots: list[Slot]
    ownerHasAvailability: bool  # false = the owner has not set viewing hours yet
    studentScheduleUsed: bool  # true = these slots already respect MY classes / busy times
    slotMinutes: int
    autoConfirm: bool
    timezone: str


# ---------------------------------------------------------------- viewings
class ViewingCreate(RequestModel):
    listingId: LooseUuid
    scheduledAt: LooseDateTime
    mode: ViewingMode = "in_person"
    note: ShortText | None = None


class ViewingRespond(RequestModel):
    action: Literal["confirm", "decline"]
    note: ShortText | None = None


class ViewingReschedule(RequestModel):
    scheduledAt: LooseDateTime
    note: ShortText | None = None


class ViewingRescheduleRespond(RequestModel):
    accept: bool


class Viewing(BaseModel):
    id: uuid.UUID
    listing: ListingRef
    student: UserRef
    owner: UserRef
    scheduledAt: JsDateTime
    endsAt: JsDateTime
    proposedAt: JsDateTime | None
    proposedById: uuid.UUID | None
    mode: ViewingMode
    note: str | None
    ownerNote: str | None
    status: ViewingStatus
    createdAt: JsDateTime


# ---------------------------------------------------------------- applications
class ApplicationCreate(RequestModel):
    listingId: LooseUuid
    moveInDate: LooseDate
    leaseMonths: Annotated[int, Field(ge=1, le=36)]
    occupants: Annotated[int, Field(ge=1, le=10)] = 1
    budgetMonthly: Annotated[int, Field(ge=0, le=1_000_000_000)] | None = None
    livingWithRoommates: bool = False
    requirements: ShortText | None = None
    message: LongText | None = None


class ApplicationReview(RequestModel):
    action: Literal["under_review", "decline", "request_clarification"]
    note: ShortText | None = None  # required to ask a question

    @model_validator(mode="after")
    def _question_needs_text(self) -> "ApplicationReview":
        if self.action == "request_clarification" and not self.note:
            raise ValueError("Write the question you want the student to answer.")
        return self


class ApplicationClarify(RequestModel):
    reply: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class Charge(BaseModel):
    label: str
    amount: int


class ChargeIn(RequestModel):
    label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    amount: Annotated[int, Field(ge=0, le=1_000_000_000)]


class OfferCreate(RequestModel):
    rentAmount: Annotated[int, Field(ge=1, le=1_000_000_000)]
    currency: Currency
    depositAmount: Annotated[int, Field(ge=0, le=1_000_000_000)] = 0
    startDate: LooseDate
    leaseMonths: Annotated[int, Field(ge=1, le=60)]
    includedUtilities: Annotated[list[str], Field(max_length=10)] = []
    additionalCharges: Annotated[list[ChargeIn], Field(max_length=10)] = []
    occupants: Annotated[int, Field(ge=1, le=10)] = 1
    paymentFrequency: PaymentFrequency = "monthly"
    rentDueDay: Annotated[int, Field(ge=1, le=28)] = 1
    rules: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)] | None = None
    conditions: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)] | None = None
    validDays: Annotated[int, Field(ge=1, le=30)] = 7  # the offer expires this many days from now


class OfferRespond(RequestModel):
    action: Literal["accept", "decline", "request_changes"]
    note: ShortText | None = None

    @model_validator(mode="after")
    def _changes_need_text(self) -> "OfferRespond":
        if self.action == "request_changes" and not self.note:
            raise ValueError("Tell the owner what you would like to change.")
        return self


class Offer(BaseModel):
    id: uuid.UUID
    applicationId: uuid.UUID
    version: int
    rentAmount: int
    currency: Currency
    depositAmount: int
    startDate: dt.date
    endDate: dt.date
    leaseMonths: int
    includedUtilities: list[str]
    additionalCharges: list[Charge]
    occupants: int
    paymentFrequency: PaymentFrequency
    rentDueDay: int
    rules: str | None
    conditions: str | None
    expiresAt: JsDateTime
    status: OfferStatus
    studentNote: str | None
    contractId: uuid.UUID | None
    createdAt: JsDateTime
    respondedAt: JsDateTime | None


class ActivityItem(BaseModel):
    id: uuid.UUID
    kind: str
    text: str
    subjectType: str
    subjectId: uuid.UUID
    listing: ListingRef | None
    createdAt: JsDateTime


class Application(BaseModel):
    id: uuid.UUID
    listing: ListingRef
    student: UserRef
    owner: UserRef
    moveInDate: dt.date
    leaseMonths: int
    occupants: int
    budgetMonthly: int | None
    livingWithRoommates: bool
    requirements: str | None
    message: str | None
    clarificationNote: str | None
    clarificationReply: str | None
    status: ApplicationStatus
    expiresAt: JsDateTime
    contractId: uuid.UUID | None
    offers: list[Offer]  # every version, newest first
    history: list[ActivityItem]  # only filled by GET /applications/{id}
    createdAt: JsDateTime


# ---------------------------------------------------------------- agreements (stored as "contracts")
class SignContract(RequestModel):
    signatureName: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=120)]
    version: Annotated[int, Field(ge=1)]  # the version of the terms you read; refused if the terms changed since


class ContractRevise(RequestModel):
    rentAmount: Annotated[int, Field(ge=1, le=1_000_000_000)] | None = None
    depositAmount: Annotated[int, Field(ge=0, le=1_000_000_000)] | None = None
    startDate: LooseDate | None = None
    leaseMonths: Annotated[int, Field(ge=1, le=60)] | None = None
    rules: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)] | None = None
    conditions: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)] | None = None


class Acknowledgment(BaseModel):
    userId: uuid.UUID
    version: int
    acknowledgedAt: JsDateTime


class Contract(BaseModel):
    id: uuid.UUID
    applicationId: uuid.UUID
    offerId: uuid.UUID | None
    referenceNo: str | None
    version: int
    listing: ListingRef
    owner: UserRef
    student: UserRef
    rentAmount: int
    currency: Currency
    depositAmount: int
    startDate: dt.date
    endDate: dt.date
    leaseMonths: int
    rentDueDay: int
    occupants: int
    paymentFrequency: PaymentFrequency
    terms: str
    status: ContractStatus
    ownerSignature: str | None
    ownerSignedAt: JsDateTime | None
    studentSignature: str | None
    studentSignedAt: JsDateTime | None
    acknowledgments: list[Acknowledgment]  # who acknowledged which version, oldest first
    createdAt: JsDateTime


class MoveInItem(BaseModel):
    id: uuid.UUID
    key: str
    label: str
    responsible: Literal["student", "owner", "either"]
    done: bool
    doneAt: JsDateTime | None
    doneByName: str | None


# ---------------------------------------------------------------- payments
class PaymentReport(RequestModel):
    method: PaymentMethod
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] | None = None


class PaymentCreate(RequestModel):
    kind: Literal["deposit", "rent", "other"] = "other"
    label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    amount: Annotated[int, Field(ge=1, le=1_000_000_000)]
    dueDate: LooseDate


class Payment(BaseModel):
    id: uuid.UUID
    contractId: uuid.UUID
    kind: PaymentKind
    label: str
    amount: int
    currency: Currency
    dueDate: dt.date
    status: PaymentStatus
    overdue: bool
    method: PaymentMethod | None
    note: str | None
    reportedAt: JsDateTime | None
    paidAt: JsDateTime | None
    receiptNo: str | None


# ---------------------------------------------------------------- reviews
class ReviewCreate(RequestModel):
    contractId: LooseUuid
    rating: Annotated[int, Field(ge=1, le=5)]
    comment: LongText | None = None


class Review(BaseModel):
    id: uuid.UUID
    contractId: uuid.UUID
    listingId: uuid.UUID
    author: UserRef
    targetId: uuid.UUID
    rating: int
    comment: str | None
    createdAt: JsDateTime


class ReviewSummary(BaseModel):
    average: float | None
    count: int
    items: list[Review]


# Number of things waiting for ME: viewings to answer, applications/offers to act on, agreements to acknowledge, payments.
class RentalCounts(BaseModel):
    viewings: int
    applications: int
    contracts: int
    payments: int
    maintenance: int
    total: int
