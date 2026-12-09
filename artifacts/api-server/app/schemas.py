"""Request and response bodies (Pydantic models): the SHAPE of the data going in and out.

- "...Input" / "...Request" classes = what the app SENDS. FastAPI checks them automatically:
  wrong type, missing field, too long, unknown extra field → 400 error with a friendly
  message (errors.py), and the endpoint code never even runs.
- The other classes = what the server ANSWERS (the JSON the app receives).

Example: RegisterRequest says a password must be 8-72 characters and a phone must look
like +964 7XX XXX XXXX.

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


# Validators: small functions that check one value and raise an error with a friendly message.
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


# Reusable field types with their rules, e.g. FullName = text, spaces trimmed, 2-120 characters.
FullName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=120)]
Email = Annotated[str, StringConstraints(strip_whitespace=True), AfterValidator(_check_email)]
Phone = Annotated[str, StringConstraints(strip_whitespace=True), AfterValidator(_check_phone)]
UniversityId = Annotated[int, Field(gt=0)]
Bio = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]
JsDateTime = Annotated[dt.datetime, PlainSerializer(_js_iso, return_type=str)]

Role = Literal["student", "owner"]
Gender = Literal["male", "female"]
Language = Literal["en", "ckb", "ar"]


# Parent of every INPUT model: rejects unknown fields and wrong types (strict checking).
class RequestModel(BaseModel):
    # extra="forbid" matches Zod's .strict(); strict=True stops "5" being accepted as 5.
    model_config = ConfigDict(extra="forbid", strict=True)


# ---------------------------------------------------------------- accounts
# POST /api/auth/register — a new account. Students must also choose a university.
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


# POST /api/auth/login — email + password.
class LoginRequest(RequestModel):
    email: Email
    password: Annotated[str, StringConstraints(min_length=1, max_length=72)]


# PATCH /api/me — change some profile fields (only the ones sent are changed).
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


# Answer of GET /api/healthz: {"status": "ok"}.
class HealthStatus(BaseModel):
    status: str


# A user's profile as the app receives it (never includes the password hash).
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


# Answer of login/register: the login token + the user's profile.
class AuthResponse(BaseModel):
    accessToken: str
    user: UserProfile


# One university, as shown in dropdowns and on the map.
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

# What an uploaded photo address looks like: /api/photos/<id>.
UPLOADED_PHOTO_RE = re.compile(r"^/api/photos/[0-9a-f-]{36}$")


# A photo must be uploaded through the app, or be a secure https:// link.
def _check_photo_url(value: str) -> str:
    if not (value.startswith("https://") or UPLOADED_PHOTO_RE.match(value)):
        raise ValueError("Photos must be uploaded through the app or use an https:// link.")
    return value


# Removes duplicates from a list, keeping the order.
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
MinMonths = Annotated[int, Field(ge=1, le=60)]
Utilities = Annotated[int, Field(ge=0, le=100_000_000)]
Rules = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]
ElectricityKind = Literal["grid_24h", "grid_and_generator", "limited"]
WaterKind = Literal["always", "scheduled", "tank"]


# POST /api/listings — everything needed to post a new listing (with the limits for each field).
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
    minRentalMonths: MinMonths | None = None
    estimatedUtilities: Utilities | None = None
    rules: Rules | None = None
    electricity: ElectricityKind | None = None
    water: WaterKind | None = None
    internetAvailable: bool | None = None

    @model_validator(mode="after")
    def _coordinates_together(self) -> "ListingInput":
        if (self.lat is None) != (self.lng is None):
            raise ValueError("Set both latitude and longitude, or neither.")
        return self


# PATCH /api/listings/{id} — edit a listing: every field is optional, only sent ones change.
# The owner can also change the status (active / rented / hidden).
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
    minRentalMonths: MinMonths | None = None
    estimatedUtilities: Utilities | None = None
    rules: Rules | None = None
    electricity: ElectricityKind | None = None
    water: WaterKind | None = None
    internetAvailable: bool | None = None

    NULLABLE: ClassVar[frozenset[str]] = frozenset(
        {"deposit", "floor", "lat", "lng", "minRentalMonths", "estimatedUtilities", "rules", "electricity", "water", "internetAvailable"}
    )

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


# Where to show the listing on the map. approximate=True → only the neighborhood (privacy).
class ListingLocation(BaseModel):
    lat: float
    lng: float
    approximate: bool


# The owner as shown on a listing page.
class ListingOwner(BaseModel):
    id: uuid.UUID
    fullName: str
    role: Literal["student", "owner", "admin"]
    phone: str | None  # only when the owner chose to show it


class ListingPhoto(BaseModel):
    id: int
    url: str


# A listing CARD (in lists and search results): the main facts only.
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
    location: ListingLocation
    availableFrom: dt.date
    status: ListingStatus
    lastConfirmedAt: JsDateTime
    createdAt: JsDateTime


# The full listing PAGE = the card + description, photos, owner, views, etc.
class ListingDetail(ListingSummary):
    description: str
    billsIncluded: list[str]
    deposit: int | None
    floor: int | None
    amenities: list[str]
    addressText: str
    showExactLocation: bool
    minRentalMonths: int | None
    estimatedUtilities: int | None  # per month, in the same currency as the rent. Stated by the owner, not verified.
    rules: str | None
    electricity: ElectricityKind | None
    water: WaterKind | None
    internetAvailable: bool | None
    ownerVerified: bool  # true only if the platform checked this owner's document (everything else is owner-stated)
    photos: list[ListingPhoto]
    owner: ListingOwner
    viewCount: int
    isMine: bool


# One page of search results (the app loads more pages while scrolling).
class ListingPage(BaseModel):
    items: list[ListingSummary]
    total: int
    limit: int
    offset: int


# Answer after uploading a photo: its address, e.g. /api/photos/<id>.
class PhotoUploadResult(BaseModel):
    url: str


SortOrder = Literal["newest", "price_asc", "price_desc", "distance", "recently_confirmed"]


# GET /api/listings?... — all the search filters (all optional). Also checks that a
# distance filter comes with a university, and min rent ≤ max rent.
class ListingSearchParams(BaseModel):
    """Query string of GET /listings. Not strict: query values always arrive as text."""

    q: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)] | None = None
    type: ListingType | None = None
    minRent: Annotated[int, Field(ge=0)] | None = None
    maxRent: Annotated[int, Field(ge=0)] | None = None
    currency: Currency | None = None
    minBedrooms: Annotated[int, Field(ge=0, le=20)] | None = None
    minOccupants: Annotated[int, Field(ge=1, le=20)] | None = None
    furnished: Furnished | None = None
    forGender: Gender | None = None
    neighborhoodId: NeighborhoodId | None = None
    universityId: UniversityId | None = None
    maxDistanceKm: Annotated[float, Field(gt=0, le=50)] | None = None
    availableBy: dt.date | None = None
    # ?amenities=AC&amenities=parking → only listings that have ALL of them.
    amenities: Annotated[list[Amenity], Field(max_length=9)] | None = None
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


# GET /api/listings/recommended?... — what the recommendations are based on.
#   basedOn=profile (default): the roommate profile's budget/areas and the student's own university.
#   basedOn=answers: ONLY the answers given in the "Homes picked for you" questions (missing = no
#   preference). The answers are never saved to the profile.
class RecommendationParams(BaseModel):
    basedOn: Literal["profile", "answers"] = "profile"
    budgetMin: Annotated[int, Field(ge=0, le=100_000_000)] | None = None
    budgetMax: Annotated[int, Field(ge=0, le=100_000_000)] | None = None
    areaIds: Annotated[list[NeighborhoodId], Field(max_length=10)] | None = None
    universityId: UniversityId | None = None
    groupSize: Annotated[int, Field(ge=1, le=10)] | None = None
    type: ListingType | None = None
    limit: Annotated[int, Field(ge=1, le=30)] = 10

    @model_validator(mode="after")
    def _budget_order(self) -> "RecommendationParams":
        if self.budgetMin is not None and self.budgetMax is not None and self.budgetMax < self.budgetMin:
            raise ValueError("Maximum budget can't be less than minimum budget.")
        return self


# One "Recommended for you" item: the listing + why it was recommended.
class RecommendedListing(BaseModel):
    listing: ListingSummary
    reasons: list[Literal["budget", "area", "near_university", "fresh", "fits_group"]]


# ---------------------------------------------------------------- shared refs
LooseUuid = Annotated[uuid.UUID, Field(strict=False)]  # JSON sends UUIDs as strings


# Short versions of a user and a listing, used inside chats and reports.
class UserRef(BaseModel):
    id: uuid.UUID
    fullName: str
    role: Literal["student", "owner", "admin"]


class ListingRef(BaseModel):
    id: uuid.UUID
    title: str
    coverPhotoUrl: str | None
    rentAmount: int
    currency: Currency
    status: ListingStatus


# ---------------------------------------------------------------- roommates
Situation = Literal["have_place", "need_place"]
SleepSchedule = Literal["early", "late", "flexible"]
Smoking = Literal["no", "outside", "yes"]
GuestFrequency = Literal["rarely", "sometimes", "often"]
StudyNoise = Literal["quiet", "dont_mind"]
CookingFrequency = Literal["often", "sometimes", "rarely"]
Pets = Literal["no", "ok"]
MatchReason = Literal[
    "budget", "area", "situation", "moveIn", "sleep", "cleanliness", "smoking",
    "guests", "studyNoise", "cooking", "pets", "interests", "university",
]
Budget = Annotated[int, Field(ge=0, le=100_000_000)]
Interest = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=30)]


# Removes duplicates ignoring upper/lower case ("Music" and "music" count once).
def _unique_ignore_case(values: list[str]) -> list[str]:
    seen: dict[str, str] = {}
    for value in values:
        seen.setdefault(value.lower(), value)
    return list(seen.values())


# PUT /api/me/roommate-profile — create or update my roommate profile (habits, budget, areas).
class RoommateProfileInput(RequestModel):
    isActive: bool = True
    situation: Situation
    budgetMin: Budget
    budgetMax: Budget
    preferredNeighborhoodIds: Annotated[list[NeighborhoodId], Field(max_length=10), AfterValidator(_unique)] = []
    moveInDate: AvailableFrom
    roommatesWanted: Annotated[int, Field(ge=1, le=5)] = 1
    sleepSchedule: SleepSchedule
    cleanliness: Annotated[int, Field(ge=1, le=5)]
    smoking: Smoking
    guests: GuestFrequency
    studyNoise: StudyNoise
    cooking: CookingFrequency
    pets: Pets
    interests: Annotated[list[Interest], Field(max_length=10), AfterValidator(_unique_ignore_case)] = []
    bio: Annotated[str, StringConstraints(strip_whitespace=True, min_length=10, max_length=500)]
    linkedListingId: LooseUuid | None = None

    @model_validator(mode="after")
    def _budget_order(self) -> "RoommateProfileInput":
        if self.budgetMax < self.budgetMin:
            raise ValueError("Maximum budget can't be less than minimum budget.")
        return self


# A roommate profile as the app receives it.
class RoommateProfile(BaseModel):
    isActive: bool
    situation: Situation
    budgetMin: int
    budgetMax: int
    preferredNeighborhoods: list[NeighborhoodRef]
    moveInDate: dt.date
    roommatesWanted: int
    sleepSchedule: SleepSchedule
    cleanliness: int
    smoking: Smoking
    guests: GuestFrequency
    studyNoise: StudyNoise
    cooking: CookingFrequency
    pets: Pets
    interests: list[str]
    bio: str
    linkedListingId: uuid.UUID | None
    updatedAt: JsDateTime


class RoommatePerson(BaseModel):
    id: uuid.UUID
    fullName: str
    gender: Gender
    universityId: int | None
    universityName: str | None
    avatarUrl: str | None


# One result in the Roommates tab: the person, their profile, the score and the reasons.
class RoommateMatch(BaseModel):
    user: RoommatePerson
    profile: RoommateProfile
    score: int  # 0-100
    highlights: list[MatchReason]
    conflicts: list[MatchReason]
    sharedInterests: list[str]


class RoommatePage(BaseModel):
    items: list[RoommateMatch]
    total: int
    limit: int
    offset: int


# The criteria of ONE roommate search (all optional). They are never saved: the same student can
# search with a different budget or area tomorrow without touching their roommate profile.
#   - mySituation, budgetMin/budgetMax, areaIds replace the matching values of my profile for this
#     search only (they change the score, not the profile).
#   - the "wanted" traits (sleepSchedule ... noPets) describe what I want in a roommate: people who
#     clearly clash with them are hidden, and these traits count double in the score.
class RoommateCriteria(BaseModel):
    mySituation: Situation | None = None
    budgetMin: Budget | None = None
    budgetMax: Budget | None = None
    areaIds: Annotated[list[NeighborhoodId], Field(max_length=10)] | None = None
    sameUniversity: bool = False
    sleepSchedule: Literal["early", "late"] | None = None
    minCleanliness: Annotated[int, Field(ge=1, le=5)] | None = None
    smoking: Literal["no", "outside"] | None = None  # the most smoking I accept
    guests: Literal["rarely", "sometimes"] | None = None  # the most guests I accept
    quietStudy: bool = False
    noPets: bool = False

    @model_validator(mode="after")
    def _budget_order(self) -> "RoommateCriteria":
        if self.budgetMin is not None and self.budgetMax is not None and self.budgetMax < self.budgetMin:
            raise ValueError("Maximum budget can't be less than minimum budget.")
        return self


# GET /api/roommates?... — optional filters for the roommate search + this search's criteria.
class RoommateSearchParams(RoommateCriteria):
    situation: Situation | None = None  # only show people in this situation
    neighborhoodId: NeighborhoodId | None = None
    minScore: Annotated[int, Field(ge=0, le=100)] | None = None
    limit: Annotated[int, Field(ge=1, le=50)] = 20
    offset: Annotated[int, Field(ge=0, le=10_000)] = 0


# GET /api/roommates/preview?... — PUBLIC counts for guests and students without a profile.
# Only numbers come back, never names or profiles.
class RoommatePreviewParams(BaseModel):
    situation: Situation | None = None
    budgetMin: Budget | None = None
    budgetMax: Budget | None = None
    areaIds: Annotated[list[NeighborhoodId], Field(max_length=10)] | None = None
    universityId: UniversityId | None = None
    # The same "wanted" traits as RoommateCriteria: people who'd be hidden as dealbreakers aren't counted.
    sleepSchedule: Literal["early", "late"] | None = None
    minCleanliness: Annotated[int, Field(ge=1, le=5)] | None = None
    smoking: Literal["no", "outside"] | None = None
    guests: Literal["rarely", "sometimes"] | None = None
    noPets: bool = False


class RoommatePreview(BaseModel):
    activeStudents: int  # students with an active roommate profile
    matching: int  # how many of them fit the criteria


# ---------------------------------------------------------------- messaging
MessageBody = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]


# POST /api/conversations — open a chat with someone (optionally about a listing).
class StartConversation(RequestModel):
    userId: LooseUuid
    listingId: LooseUuid | None = None


# POST /api/conversations/{id}/messages — the text of a new message (1-2000 characters).
class SendMessage(RequestModel):
    body: MessageBody
    sharedListingId: LooseUuid | None = None


class Message(BaseModel):
    id: uuid.UUID
    conversationId: uuid.UUID
    senderId: uuid.UUID
    body: str
    sharedListing: ListingRef | None
    createdAt: JsDateTime
    isMine: bool


# One chat in the Chat tab: the other person, last message, unread count, blocked or not.
class Conversation(BaseModel):
    id: uuid.UUID
    otherUser: UserRef
    listing: ListingRef | None
    lastMessage: Message | None
    unreadCount: int
    lastMessageAt: JsDateTime | None
    blockedByMe: bool
    canMessage: bool


class MessagePage(BaseModel):
    items: list[Message]  # newest first
    hasMore: bool


class MessagePageParams(BaseModel):
    before: dt.datetime | None = None
    limit: Annotated[int, Field(ge=1, le=100)] = 50


class UnreadCount(BaseModel):
    count: int


class BlockInput(RequestModel):
    userId: LooseUuid


class BlockedUser(BaseModel):
    user: UserRef
    createdAt: JsDateTime


# ---------------------------------------------------------------- reports, admin, feedback
ReportTargetType = Literal["listing", "user", "message"]
ReportReason = Literal["fake_scam", "already_rented", "wrong_price_info", "inappropriate_content", "harassment", "other"]
ReportStatus = Literal["open", "resolved", "dismissed"]
OptionalNote = Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] | None


# POST /api/reports — report a listing, user or message, with a reason.
class ReportInput(RequestModel):
    targetType: ReportTargetType
    targetId: LooseUuid
    reason: ReportReason
    details: OptionalNote = None


class Report(BaseModel):
    id: int
    targetType: ReportTargetType
    targetId: uuid.UUID
    reason: ReportReason
    details: str | None
    status: ReportStatus
    createdAt: JsDateTime


# A report as the ADMIN sees it: plus who reported, what it's about, and its owner.
class AdminReport(Report):
    reporter: UserRef
    targetLabel: str
    targetOwnerId: uuid.UUID | None
    targetOwnerName: str | None
    targetOwnerBanned: bool
    resolvedAt: JsDateTime | None


class AdminReportParams(BaseModel):
    status: ReportStatus = "open"


# The admin's decision on a report: dismiss it, remove the listing, delete the message, or ban.
class ResolveReport(RequestModel):
    action: Literal["dismiss", "remove_listing", "delete_message", "ban_user"]
    note: OptionalNote = None


class BanInput(RequestModel):
    banned: bool
    note: OptionalNote = None


# POST /api/feedback — rating 1-5 + text.
class FeedbackInput(RequestModel):
    rating: Annotated[int, Field(ge=1, le=5)]
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=2000)]


class Feedback(BaseModel):
    id: int
    rating: int
    text: str
    createdAt: JsDateTime
    user: UserRef


# The numbers on the admin panel.
class AdminStats(BaseModel):
    students: int
    owners: int
    bannedUsers: int
    activeListings: int
    openReports: int
    conversations: int
    messages: int
    feedbackCount: int
    averageRating: float | None
    assistantQueries: int


# ---------------------------------------------------------------- AI assistant
# POST /api/assistant/search — the student's sentence.
class AssistantQuery(RequestModel):
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=500)]


# The filters the assistant understood from the sentence (same names as the normal search).
class AssistantFilters(BaseModel):
    type: ListingType | None = None
    minRent: int | None = None
    maxRent: int | None = None
    currency: Currency | None = None
    minBedrooms: int | None = None
    minOccupants: int | None = None
    furnished: Furnished | None = None
    forGender: Gender | None = None
    neighborhoodId: int | None = None
    universityId: int | None = None
    maxDistanceKm: float | None = None
    sort: SortOrder = "newest"


# The assistant's answer: a sentence, the filters, the listings found, and "openai" or "rules".
class AssistantReply(BaseModel):
    reply: str
    filters: AssistantFilters
    relaxed: list[str]  # filters dropped because nothing matched them
    listings: list[ListingSummary]
    total: int
    source: Literal["openai", "rules"]


# The standard error shape: {"error": {"code", "message"}} (see errors.py).
class ErrorBody(BaseModel):
    code: str
    message: str


class ErrorEnvelope(BaseModel):
    error: ErrorBody
