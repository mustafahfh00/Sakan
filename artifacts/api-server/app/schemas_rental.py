"""Request and response shapes for the rental journey:
viewings -> applications -> contracts -> payments -> reviews (routers/rental.py).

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
ViewingStatus = Literal["pending", "confirmed", "declined", "cancelled", "completed"]
ApplicationStatus = Literal["pending", "accepted", "rejected", "withdrawn", "contracted"]
ContractStatus = Literal["pending_signature", "active", "cancelled", "ended"]
PaymentKind = Literal["deposit", "rent"]
PaymentStatus = Literal["due", "reported", "paid"]
PaymentMethod = Literal["cash", "bank_transfer", "mobile_wallet", "other"]


# ---------------------------------------------------------------- viewings
class ViewingCreate(RequestModel):
    listingId: LooseUuid
    scheduledAt: LooseDateTime
    mode: ViewingMode = "in_person"
    note: ShortText | None = None


class ViewingRespond(RequestModel):
    action: Literal["confirm", "decline", "reschedule"]
    scheduledAt: LooseDateTime | None = None  # required for "reschedule"
    note: ShortText | None = None

    @model_validator(mode="after")
    def _reschedule_needs_time(self) -> "ViewingRespond":
        if self.action == "reschedule" and self.scheduledAt is None:
            raise ValueError("Choose the new time for the viewing.")
        return self


class Viewing(BaseModel):
    id: uuid.UUID
    listing: ListingRef
    student: UserRef
    owner: UserRef
    scheduledAt: JsDateTime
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
    message: LongText | None = None


class ApplicationDecision(RequestModel):
    action: Literal["accept", "reject"]


class Application(BaseModel):
    id: uuid.UUID
    listing: ListingRef
    student: UserRef
    owner: UserRef
    moveInDate: dt.date
    leaseMonths: int
    occupants: int
    message: str | None
    status: ApplicationStatus
    contractId: uuid.UUID | None
    createdAt: JsDateTime


# ---------------------------------------------------------------- contracts
class ContractCreate(RequestModel):
    applicationId: LooseUuid
    startDate: LooseDate | None = None  # default: the applicant's move-in date
    leaseMonths: Annotated[int, Field(ge=1, le=36)] | None = None  # default: the application's
    depositAmount: Annotated[int, Field(ge=0, le=1_000_000_000)] | None = None  # default: the listing's deposit
    rentDueDay: Annotated[int, Field(ge=1, le=28)] = 1
    extraTerms: LongText | None = None


class SignContract(RequestModel):
    signatureName: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=120)]


class Contract(BaseModel):
    id: uuid.UUID
    applicationId: uuid.UUID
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
    terms: str
    status: ContractStatus
    ownerSignature: str | None
    ownerSignedAt: JsDateTime | None
    studentSignature: str | None
    studentSignedAt: JsDateTime | None
    createdAt: JsDateTime


# ---------------------------------------------------------------- payments
class PaymentReport(RequestModel):
    method: PaymentMethod
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] | None = None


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


# Number of things waiting for ME: pending viewings/applications to answer, contracts to sign, payments to confirm/pay.
class RentalCounts(BaseModel):
    viewings: int
    applications: int
    contracts: int
    payments: int
    maintenance: int
    total: int
