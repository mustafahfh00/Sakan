"""Request and response shapes for verification, trust profiles and maintenance requests."""

import datetime as dt
import uuid
from typing import Annotated, Literal

from pydantic import BaseModel, StringConstraints

from .schemas import JsDateTime, ListingRef, LooseUuid, RequestModel, UserRef

VerificationKind = Literal["owner", "student"]
VerificationStatus = Literal["pending", "approved", "rejected"]
MaintenanceCategory = Literal["plumbing", "electric", "appliance", "internet", "other"]
MaintenanceStatus = Literal["open", "seen", "in_progress", "fixed"]
Note = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]


# ---------------------------------------------------------------- verification
class VerificationInput(RequestModel):
    documentUrl: Annotated[str, StringConstraints(pattern=r"^/api/documents/[0-9a-f-]{36}$")]  # an uploaded photo
    note: Note | None = None


class Verification(BaseModel):
    id: uuid.UUID
    user: UserRef
    kind: VerificationKind
    documentUrl: str
    note: str | None
    status: VerificationStatus
    adminNote: str | None
    createdAt: JsDateTime
    reviewedAt: JsDateTime | None


class MyVerification(BaseModel):
    verified: bool
    request: Verification | None  # my latest request, if any


class VerificationDecision(RequestModel):
    action: Literal["approve", "reject"]
    note: Note | None = None


class TrustProfile(BaseModel):
    userId: uuid.UUID
    fullName: str
    role: Literal["student", "owner", "admin"]
    verified: bool
    memberSince: JsDateTime
    rentalsCompleted: int  # signed contracts
    reviewAverage: float | None
    reviewCount: int


# ---------------------------------------------------------------- maintenance
class MaintenanceCreate(RequestModel):
    contractId: LooseUuid
    category: MaintenanceCategory = "other"
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=120)]
    description: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] | None = None
    photoUrl: Annotated[str, StringConstraints(pattern=r"^/api/documents/[0-9a-f-]{36}$")] | None = None


class MaintenanceUpdate(RequestModel):
    status: Literal["seen", "in_progress", "fixed"]
    note: Note | None = None


class MaintenanceRequest(BaseModel):
    id: uuid.UUID
    contractId: uuid.UUID
    listing: ListingRef
    author: UserRef
    owner: UserRef
    category: MaintenanceCategory
    title: str
    description: str | None
    photoUrl: str | None
    status: MaintenanceStatus
    ownerNote: str | None
    createdAt: JsDateTime
    updatedAt: JsDateTime
