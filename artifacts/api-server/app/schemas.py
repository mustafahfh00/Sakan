"""Request and response bodies.

These mirror lib/api-spec/openapi.yaml (the contract the mobile app is generated
from) and the Zod rules in lib/api-zod/src/auth.ts, so the phone and the server
accept and reject the same input.
"""

import datetime as dt
import re
import uuid
from typing import Annotated, ClassVar, Literal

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


# ---------------------------------------------------------------- places
class NeighborhoodRef(BaseModel):
    id: int
    nameEn: str
    nameCkb: str
    nameAr: str


class Neighborhood(NeighborhoodRef):
    lat: float
    lng: float


# ---------------------------------------------------------------- listings
ListingType = Literal["apartment", "private_room", "shared_room"]
Currency = Literal["IQD", "USD"]
Furnished = Literal["yes", "no", "partial"]
GenderPreference = Literal["male", "female", "any"]
ListingStatus = Literal["active", "rented", "hidden", "removed"]
OwnerSettableStatus = Literal["active", "rented", "hidden"]
Bill = Literal["water", "electricity", "generator", "internet", "gas"]
Amenity = Literal[
    "AC", "heating", "washing_machine", "kitchen", "balcony", "parking", "elevator", "security", "internet"
]

UPLOADED_PHOTO_RE = re.compile(r"^/api/photos/[0-9a-f-]{36}$")


def _check_photo_url(value: str) -> str:
    if not (value.startswith("https://") or UPLOADED_PHOTO_RE.match(value)):
        raise ValueError("Photos must be uploaded through the app or use an https:// link.")
    return value


def _unique(values: list[str]) -> list[str]:
    return list(dict.fromkeys(values))


Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=160)]
Description = Annotated[str, StringConstraints(strip_whitespace=True, min_length=20, max_length=3000)]
AddressText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=300)]
PhotoUrl = Annotated[str, StringConstraints(max_length=2048), AfterValidator(_check_photo_url)]
Rent = Annotated[int, Field(gt=0, le=100_000_000)]
Deposit = Annotated[int, Field(ge=0, le=100_000_000)]
Bedrooms = Annotated[int, Field(ge=0, le=20)]
Bathrooms = Annotated[int, Field(ge=0, le=10)]
Floor = Annotated[int, Field(ge=-3, le=60)]
Occupants = Annotated[int, Field(ge=1, le=20)]
NeighborhoodId = Annotated[int, Field(gt=0)]
# Sulaimani governorate, roughly. Catches swapped or mistyped coordinates.
Latitude = Annotated[float, Field(ge=34.5, le=36.6)]
Longitude = Annotated[float, Field(ge=44.5, le=46.4)]
AvailableFrom = Annotated[dt.date, Field(strict=False)]  # JSON sends dates as "YYYY-MM-DD" strings
Bills = Annotated[list[Bill], Field(max_length=5), AfterValidator(_unique)]
Amenities = Annotated[list[Amenity], Field(max_length=9), AfterValidator(_unique)]
Photos = Annotated[list[PhotoUrl], Field(max_length=10), AfterValidator(_unique)]


class ListingInput(RequestModel):
    type: ListingType
    title: Title
    description: Description
    rentAmount: Rent
    currency: Currency = "IQD"
    billsIncluded: Bills = []
    deposit: Deposit | None = None
    bedrooms: Bedrooms
    bathrooms: Bathrooms
    floor: Floor | None = None
    furnished: Furnished
    maxOccupants: Occupants
    genderPreference: GenderPreference = "any"
    neighborhoodId: NeighborhoodId
    addressText: AddressText
    lat: Latitude | None = None
    lng: Longitude | None = None
    showExactLocation: bool = False
    amenities: Amenities = []
    availableFrom: AvailableFrom
    photos: Photos = []

    @model_validator(mode="after")
    def _coordinates_together(self) -> "ListingInput":
        if (self.lat is None) != (self.lng is None):
            raise ValueError("Set both latitude and longitude, or neither.")
        return self


class ListingUpdate(RequestModel):
    type: ListingType | None = None
    title: Title | None = None
    description: Description | None = None
    rentAmount: Rent | None = None
    currency: Currency | None = None
    billsIncluded: Bills | None = None
    deposit: Deposit | None = None
    bedrooms: Bedrooms | None = None
    bathrooms: Bathrooms | None = None
    floor: Floor | None = None
    furnished: Furnished | None = None
    maxOccupants: Occupants | None = None
    genderPreference: GenderPreference | None = None
    neighborhoodId: NeighborhoodId | None = None
    addressText: AddressText | None = None
    lat: Latitude | None = None
    lng: Longitude | None = None
    showExactLocation: bool | None = None
    amenities: Amenities | None = None
    availableFrom: AvailableFrom | None = None
    photos: Photos | None = None
    status: OwnerSettableStatus | None = None

    NULLABLE: ClassVar[frozenset[str]] = frozenset({"deposit", "floor", "lat", "lng"})

    @model_validator(mode="after")
    def _check(self) -> "ListingUpdate":
        if not self.model_fields_set:
            raise ValueError("Provide at least one listing field to update.")
        for field in self.model_fields_set - self.NULLABLE:
            if getattr(self, field) is None:
                raise ValueError(f"{field} cannot be empty.")
        if ("lat" in self.model_fields_set) != ("lng" in self.model_fields_set) or (
            (self.lat is None) != (self.lng is None)
        ):
            raise ValueError("Set both latitude and longitude, or neither.")
        return self


class ListingLocation(BaseModel):
    lat: float
    lng: float
    approximate: bool


class ListingOwner(BaseModel):
    id: uuid.UUID
    fullName: str
    role: Literal["student", "owner", "admin"]
    phone: str | None  # only when the owner chose to show it


class ListingPhoto(BaseModel):
    id: int
    url: str


class ListingSummary(BaseModel):
    id: uuid.UUID
    type: ListingType
    title: str
    rentAmount: int
    currency: Currency
    bedrooms: int
    bathrooms: int
    furnished: Furnished
    maxOccupants: int
    genderPreference: GenderPreference
    neighborhood: NeighborhoodRef
    coverPhotoUrl: str | None
    distanceKm: float | None
    availableFrom: dt.date
    status: ListingStatus
    lastConfirmedAt: JsDateTime
    createdAt: JsDateTime


class ListingDetail(ListingSummary):
    description: str
    billsIncluded: list[str]
    deposit: int | None
    floor: int | None
    amenities: list[str]
    addressText: str
    showExactLocation: bool
    location: ListingLocation
    photos: list[ListingPhoto]
    owner: ListingOwner
    viewCount: int
    isMine: bool


class ListingPage(BaseModel):
    items: list[ListingSummary]
    total: int
    limit: int
    offset: int


class PhotoUploadResult(BaseModel):
    url: str


SortOrder = Literal["newest", "price_asc", "price_desc", "distance", "recently_confirmed"]


class ListingSearchParams(BaseModel):
    """Query string of GET /listings. Not strict: query values always arrive as text."""

    q: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)] | None = None
    type: ListingType | None = None
    minRent: Annotated[int, Field(ge=0)] | None = None
    maxRent: Annotated[int, Field(ge=0)] | None = None
    currency: Currency | None = None
    minBedrooms: Annotated[int, Field(ge=0, le=20)] | None = None
    furnished: Furnished | None = None
    forGender: Gender | None = None
    neighborhoodId: NeighborhoodId | None = None
    universityId: UniversityId | None = None
    maxDistanceKm: Annotated[float, Field(gt=0, le=50)] | None = None
    availableBy: dt.date | None = None
    sort: SortOrder = "newest"
    limit: Annotated[int, Field(ge=1, le=50)] = 20
    offset: Annotated[int, Field(ge=0, le=10_000)] = 0

    @model_validator(mode="after")
    def _check(self) -> "ListingSearchParams":
        if self.minRent is not None and self.maxRent is not None and self.minRent > self.maxRent:
            raise ValueError("Minimum rent can't be more than maximum rent.")
        if (self.maxDistanceKm is not None or self.sort == "distance") and self.universityId is None:
            raise ValueError("Choose a university to search by distance.")
        return self


class ErrorBody(BaseModel):
    code: str
    message: str


class ErrorEnvelope(BaseModel):
    error: ErrorBody
