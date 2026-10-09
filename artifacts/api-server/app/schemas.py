"""Request and response bodies.

These mirror lib/api-spec/openapi.yaml (the contract the mobile app is generated
from) and the Zod rules in lib/api-zod/src/auth.ts, so the phone and the server
accept and reject the same input.
"""

import datetime as dt
import re
import uuid
from typing import Annotated, Literal

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    PlainSerializer,
    StringConstraints,
    model_validator,
)

# Same pattern as iraqiPhoneSchema in lib/api-zod/src/auth.ts.
PHONE_RE = re.compile(r"^\+964\s?7[0-9]{2}\s?[0-9]{3}\s?[0-9]{4}$")
# Same pattern Zod's .email() uses, so both sides agree on what an email is.
EMAIL_RE = re.compile(
    r"^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-\.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$"
)


def _check_phone(value: str) -> str:
    if not PHONE_RE.match(value):
        raise ValueError("Use the format +964 7XX XXX XXXX.")
    return value


def _check_email(value: str) -> str:
    if not EMAIL_RE.match(value):
        raise ValueError("Enter a valid email address.")
    return value.lower()


def _js_iso(value: dt.datetime) -> str:
    """Serialize like JavaScript's Date.toJSON(): UTC, milliseconds, trailing Z."""
    return value.astimezone(dt.timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


FullName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=120)]
Email = Annotated[str, StringConstraints(strip_whitespace=True), AfterValidator(_check_email)]
Phone = Annotated[str, StringConstraints(strip_whitespace=True), AfterValidator(_check_phone)]
UniversityId = Annotated[int, Field(gt=0)]
Bio = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]
JsDateTime = Annotated[dt.datetime, PlainSerializer(_js_iso, return_type=str)]

Role = Literal["student", "owner"]
Gender = Literal["male", "female"]
Language = Literal["en", "ckb", "ar"]


class RequestModel(BaseModel):
    # extra="forbid" matches Zod's .strict(); strict=True stops "5" being accepted as 5.
    model_config = ConfigDict(extra="forbid", strict=True)


class RegisterRequest(RequestModel):
    fullName: FullName
    email: Email
    phone: Phone
    password: Annotated[str, StringConstraints(min_length=8, max_length=72)]
    role: Role
    gender: Gender
    universityId: UniversityId | None = None

    @model_validator(mode="after")
    def _student_needs_university(self) -> "RegisterRequest":
        if self.role == "student" and not self.universityId:
            raise ValueError("Choose your university.")
        return self


class LoginRequest(RequestModel):
    email: Email
    password: Annotated[str, StringConstraints(min_length=1, max_length=72)]


class ProfileUpdate(RequestModel):
    fullName: FullName | None = None
    phone: Phone | None = None
    universityId: UniversityId | None = None
    phoneVisible: bool | None = None
    bio: Bio | None = None
    language: Language | None = None

    @model_validator(mode="after")
    def _not_empty(self) -> "ProfileUpdate":
        if not self.model_fields_set:
            raise ValueError("Provide at least one profile field to update.")
        for field in ("fullName", "phone", "phoneVisible", "language"):
            # Only universityId and bio may be cleared with null, as in the Zod schema.
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be empty.")
        return self


class HealthStatus(BaseModel):
    status: str


class UserProfile(BaseModel):
    id: uuid.UUID
    role: Literal["student", "owner", "admin"]
    fullName: str
    email: str
    phone: str
    phoneVisible: bool
    gender: Gender
    universityId: int | None
    universityName: str | None
    avatarUrl: str | None
    bio: str | None
    language: Language
    isBanned: bool
    createdAt: JsDateTime


class AuthResponse(BaseModel):
    accessToken: str
    user: UserProfile


class University(BaseModel):
    id: int
    nameEn: str
    nameCkb: str
    nameAr: str
    shortName: str
    lat: float
    lng: float


class ErrorBody(BaseModel):
    code: str
    message: str


class ErrorEnvelope(BaseModel):
    error: ErrorBody
