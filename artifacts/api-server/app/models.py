"""Database tables: each class below = one table in PostgreSQL (17 tables).

How to read a class:
    class Listing(Base):                       → the table
        __tablename__ = "listings"             → its name in the database
        title: Mapped[str] = mapped_column(...) → one column
- nullable=False      → the column is required
- ForeignKey("users.id") → links to another table (e.g. a listing belongs to a user)
- ondelete="CASCADE"  → if the linked row is deleted, delete this row too
- Index(...)          → makes searching on those columns fast

This is SQLAlchemy (the "ORM"): we write Python classes instead of raw SQL.
The real tables are created by the migrations in migrations/versions/.

Constraint and index names match the original Drizzle migration exactly, so a
database created by Drizzle and one created by Alembic are identical.
"""

import datetime as dt
import uuid
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    MetaData,
    Numeric,
    PrimaryKeyConstraint,
    SmallInteger,
    String,
    Text,
    Time,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, ENUM, JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

# Naming rules for keys and indexes, so every database gets the same names.
metadata = MetaData(
    naming_convention={
        "pk": "%(table_name)s_pkey",
        "fk": "%(table_name)s_%(column_0_name)s_%(referred_table_name)s_%(referred_column_0_name)s_fk",
        "uq": "%(table_name)s_%(column_0_name)s_unique",
        "ck": "%(constraint_name)s",
        "ix": "%(column_0_label)s_idx",
    }
)


# Parent class of every table below.
class Base(DeclarativeBase):
    metadata = metadata


# Creates an "enum" type: a column that only accepts a fixed list of values.
def pg_enum(name: str, *values: str) -> ENUM:
    # Types are created explicitly in the migration, not implicitly with each table.
    return ENUM(*values, name=name, create_type=False)


# ---------------------------------------------------------------- enums
# The allowed values for "choice" columns. e.g. a user's role can ONLY be student, owner or admin.
user_role = pg_enum("user_role", "student", "owner", "admin")
gender = pg_enum("gender", "male", "female")
language = pg_enum("language", "en", "ckb", "ar")
listing_type = pg_enum("listing_type", "apartment", "private_room", "shared_room")
currency = pg_enum("currency", "IQD", "USD")
furnished = pg_enum("furnished", "yes", "no", "partial")
gender_preference = pg_enum("gender_preference", "male", "female", "any")
listing_status = pg_enum("listing_status", "active", "rented", "hidden", "removed")
roommate_situation = pg_enum("roommate_situation", "have_place", "need_place")
sleep_schedule = pg_enum("sleep_schedule", "early", "late", "flexible")
smoking = pg_enum("smoking", "no", "outside", "yes")
guest_frequency = pg_enum("guest_frequency", "rarely", "sometimes", "often")
study_noise = pg_enum("study_noise", "quiet", "dont_mind")
cooking_frequency = pg_enum("cooking_frequency", "often", "sometimes", "rarely")
pets = pg_enum("pets", "no", "ok")
report_target_type = pg_enum("report_target_type", "listing", "user", "message")
report_reason = pg_enum(
    "report_reason",
    "fake_scam",
    "already_rented",
    "wrong_price_info",
    "inappropriate_content",
    "harassment",
    "other",
)
report_status = pg_enum("report_status", "open", "resolved", "dismissed")

ALL_ENUMS = [
    cooking_frequency,
    currency,
    furnished,
    gender,
    gender_preference,
    guest_frequency,
    language,
    listing_status,
    listing_type,
    pets,
    report_reason,
    report_status,
    report_target_type,
    roommate_situation,
    sleep_schedule,
    smoking,
    study_noise,
    user_role,
]

# ---------------------------------------------------------------- column helpers
# Small shortcuts so the tables below are shorter to write.
NOW = text("now()")
RANDOM_UUID = text("gen_random_uuid()")
EMPTY_TEXT_ARRAY = text("'{}'::text[]")
EMPTY_INT_ARRAY = text("'{}'::integer[]")


# An id column filled automatically with a random unique id (UUID), e.g. "d69a723e-1aca-...".
def uuid_pk() -> Mapped[uuid.UUID]:
    return mapped_column(UUID(as_uuid=True), primary_key=True, server_default=RANDOM_UUID)


# A date+time column filled automatically with "now" when the row is created.
def timestamp_now() -> Mapped[dt.datetime]:
    return mapped_column(DateTime(timezone=True), nullable=False, server_default=NOW)


# A latitude or longitude (map position) with 7 decimals (~1 cm precision).
def coordinate(nullable: bool = False) -> Mapped[Any]:
    return mapped_column(Numeric(10, 7, asdecimal=False), nullable=nullable)


# A column that points to a user (foreign key to users.id).
def user_fk(column: str, ondelete: str = "CASCADE", nullable: bool = False) -> Mapped[Any]:
    return mapped_column(
        column,
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete=ondelete),
        nullable=nullable,
    )


# A column that points to a listing (foreign key to listings.id).
def listing_fk(column: str, ondelete: str, nullable: bool) -> Mapped[Any]:
    return mapped_column(
        column,
        UUID(as_uuid=True),
        ForeignKey("listings.id", ondelete=ondelete),
        nullable=nullable,
    )


# ---------------------------------------------------------------- places
# Universities in Sulaimani (AUIS, UoS, ...), names in English / Kurdish (ckb) / Arabic,
# plus their map position (used to calculate "distance to university").
class University(Base):
    __tablename__ = "universities"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name_en: Mapped[str] = mapped_column(Text, nullable=False)
    name_ckb: Mapped[str] = mapped_column(Text, nullable=False)
    name_ar: Mapped[str] = mapped_column(Text, nullable=False)
    short_name: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    lat: Mapped[float] = coordinate()
    lng: Mapped[float] = coordinate()


# Areas of Sulaimani (Bakrajo, Salim Street, ...), in 3 languages, with the area's centre point.
class Neighborhood(Base):
    __tablename__ = "neighborhoods"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name_en: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    name_ckb: Mapped[str] = mapped_column(Text, nullable=False)
    name_ar: Mapped[str] = mapped_column(Text, nullable=False)
    lat: Mapped[float] = coordinate()
    lng: Mapped[float] = coordinate()


# ---------------------------------------------------------------- users
# Every account: students, owners and admins. Note: we store password_hash, NEVER the password.
class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = uuid_pk()
    role: Mapped[str] = mapped_column(user_role, nullable=False)  # student / owner / admin
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    email: Mapped[str] = mapped_column(String(320), nullable=False, unique=True)
    phone: Mapped[str] = mapped_column(String(20), nullable=False)
    phone_visible: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    gender: Mapped[str] = mapped_column(gender, nullable=False)
    university_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("universities.id", ondelete="SET NULL"), nullable=True
    )
    avatar_url: Mapped[str | None] = mapped_column(String(2048))
    bio: Mapped[str | None] = mapped_column(String(500))
    language: Mapped[str] = mapped_column(language, nullable=False, server_default=text("'en'"))
    expo_push_token: Mapped[str | None] = mapped_column(String(512))
    is_banned: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))  # set by an admin
    created_at: Mapped[dt.datetime] = timestamp_now()
    updated_at: Mapped[dt.datetime] = timestamp_now()


# ---------------------------------------------------------------- listings
# A housing ad: apartment, private room or shared room, with rent, rooms, location, etc.
class Listing(Base):
    __tablename__ = "listings"
    __table_args__ = (
        Index("listings_status_rent_amount_idx", "status", "rent_amount"),
        Index("listings_neighborhood_id_idx", "neighborhood_id"),
        Index("listings_lat_lng_idx", "lat", "lng"),
        Index("listings_owner_id_idx", "owner_id"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    owner_id: Mapped[uuid.UUID] = user_fk("owner_id")
    type: Mapped[str] = mapped_column(listing_type, nullable=False)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    rent_amount: Mapped[int] = mapped_column(Integer, nullable=False)
    currency: Mapped[str] = mapped_column(currency, nullable=False, server_default=text("'IQD'"))
    bills_included: Mapped[list[str]] = mapped_column(
        ARRAY(Text), nullable=False, server_default=EMPTY_TEXT_ARRAY
    )
    deposit: Mapped[int | None] = mapped_column(Integer)
    bedrooms: Mapped[int] = mapped_column(Integer, nullable=False)
    bathrooms: Mapped[int] = mapped_column(Integer, nullable=False)
    floor: Mapped[int | None] = mapped_column(Integer)
    furnished: Mapped[str] = mapped_column(furnished, nullable=False)
    max_occupants: Mapped[int] = mapped_column(Integer, nullable=False)
    gender_preference: Mapped[str] = mapped_column(
        gender_preference, nullable=False, server_default=text("'any'")
    )
    neighborhood_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("neighborhoods.id"), nullable=False
    )
    address_text: Mapped[str] = mapped_column(Text, nullable=False)
    lat: Mapped[float | None] = coordinate(nullable=True)
    lng: Mapped[float | None] = coordinate(nullable=True)
    show_exact_location: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("false")
    )
    amenities: Mapped[list[str]] = mapped_column(
        ARRAY(Text), nullable=False, server_default=EMPTY_TEXT_ARRAY
    )
    available_from: Mapped[dt.date] = mapped_column(Date, nullable=False)
    status: Mapped[str] = mapped_column(listing_status, nullable=False, server_default=text("'active'"))
    # Last time the owner pressed "still available". Older than 30 days → shown as "maybe outdated".
    min_rental_months: Mapped[int | None] = mapped_column(Integer)
    estimated_utilities: Mapped[int | None] = mapped_column(Integer)  # per month, same currency as the rent
    rules: Mapped[str | None] = mapped_column(Text)
    electricity: Mapped[str | None] = mapped_column(String(24))  # grid_24h / grid_and_generator / limited
    water: Mapped[str | None] = mapped_column(String(24))  # always / scheduled / tank
    internet_available: Mapped[bool | None] = mapped_column(Boolean)
    last_confirmed_at: Mapped[dt.datetime] = timestamp_now()
    view_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("0"))
    created_at: Mapped[dt.datetime] = timestamp_now()
    updated_at: Mapped[dt.datetime] = timestamp_now()


# Which photos belong to which listing, and in which order (sort_order).
class ListingPhoto(Base):
    __tablename__ = "listing_photos"
    __table_args__ = (Index("listing_photos_listing_id_idx", "listing_id", "sort_order"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    listing_id: Mapped[uuid.UUID] = listing_fk("listing_id", ondelete="CASCADE", nullable=False)
    url: Mapped[str] = mapped_column(String(2048), nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("0"))


class UploadedPhoto(Base):
    """Image bytes uploaded from the app, served at /api/photos/{id}.

    Kept in Postgres so the API needs no extra storage service. Listings only
    store the URL, so moving these to object storage later changes nothing else.
    """

    __tablename__ = "uploaded_photos"
    __table_args__ = (
        Index("uploaded_photos_owner_id_idx", "owner_id"),
        Index("uploaded_photos_content_hash_idx", "content_hash"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    owner_id: Mapped[uuid.UUID] = user_fk("owner_id")
    content_type: Mapped[str] = mapped_column(String(32), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    data: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    content_hash: Mapped[str | None] = mapped_column(String(64))  # sha256, to spot the same photo on many listings
    created_at: Mapped[dt.datetime] = timestamp_now()


# Saved listings ("favourites"). The table exists, but no screen uses it yet (planned).
class Favorite(Base):
    __tablename__ = "favorites"
    __table_args__ = (
        PrimaryKeyConstraint("user_id", "listing_id", name="favorites_user_id_listing_id_pk"),
    )

    user_id: Mapped[uuid.UUID] = user_fk("user_id")
    listing_id: Mapped[uuid.UUID] = listing_fk("listing_id", ondelete="CASCADE", nullable=False)
    created_at: Mapped[dt.datetime] = timestamp_now()


# ---------------------------------------------------------------- roommates
# A student's roommate profile: budget, habits (sleep, cleanliness 1-5, smoking...), interests.
# matching.py compares two of these to calculate the compatibility score.
class RoommateProfile(Base):
    __tablename__ = "roommate_profiles"
    __table_args__ = (
        CheckConstraint("cleanliness BETWEEN 1 AND 5", name="roommate_profiles_cleanliness_range_check"),
        CheckConstraint(
            "budget_min >= 0 AND budget_max >= budget_min", name="roommate_profiles_budget_check"
        ),
        Index("roommate_profiles_active_idx", "is_active"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    situation: Mapped[str] = mapped_column(roommate_situation, nullable=False)
    budget_min: Mapped[int] = mapped_column(Integer, nullable=False)
    budget_max: Mapped[int] = mapped_column(Integer, nullable=False)
    preferred_neighborhood_ids: Mapped[list[int]] = mapped_column(
        ARRAY(Integer), nullable=False, server_default=EMPTY_INT_ARRAY
    )
    move_in_date: Mapped[dt.date] = mapped_column(Date, nullable=False)
    roommates_wanted: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("1"))
    sleep_schedule: Mapped[str] = mapped_column(sleep_schedule, nullable=False)
    cleanliness: Mapped[int] = mapped_column(Integer, nullable=False)
    smoking: Mapped[str] = mapped_column(smoking, nullable=False)
    guests: Mapped[str] = mapped_column(guest_frequency, nullable=False)
    study_noise: Mapped[str] = mapped_column(study_noise, nullable=False)
    cooking: Mapped[str] = mapped_column(cooking_frequency, nullable=False)
    pets: Mapped[str] = mapped_column(pets, nullable=False)
    interests: Mapped[list[str]] = mapped_column(
        ARRAY(Text), nullable=False, server_default=EMPTY_TEXT_ARRAY
    )
    bio: Mapped[str] = mapped_column(Text, nullable=False)
    linked_listing_id: Mapped[uuid.UUID | None] = listing_fk(
        "linked_listing_id", ondelete="SET NULL", nullable=True
    )
    updated_at: Mapped[dt.datetime] = timestamp_now()


# ---------------------------------------------------------------- messaging
# One chat between two people, optionally about a listing.
class Conversation(Base):
    __tablename__ = "conversations"

    id: Mapped[uuid.UUID] = uuid_pk()
    listing_id: Mapped[uuid.UUID | None] = listing_fk("listing_id", ondelete="SET NULL", nullable=True)
    created_at: Mapped[dt.datetime] = timestamp_now()
    last_message_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))


# Who is in each chat. last_read_at is used to count unread messages.
class ConversationParticipant(Base):
    __tablename__ = "conversation_participants"
    __table_args__ = (
        PrimaryKeyConstraint(
            "conversation_id", "user_id", name="conversation_participants_conversation_id_user_id_pk"
        ),
        Index("conversation_participants_user_idx", "user_id"),
    )

    conversation_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("conversations.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[uuid.UUID] = user_fk("user_id")
    last_read_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))


# One message in a chat (max 2000 characters).
class Message(Base):
    __tablename__ = "messages"
    __table_args__ = (Index("messages_conversation_created_idx", "conversation_id", "created_at"),)

    id: Mapped[uuid.UUID] = uuid_pk()
    conversation_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("conversations.id", ondelete="CASCADE"), nullable=False
    )
    sender_id: Mapped[uuid.UUID] = user_fk("sender_id")
    body: Mapped[str] = mapped_column(String(2000), nullable=False)
    image_url: Mapped[str | None] = mapped_column(String(2048))
    shared_listing_id: Mapped[uuid.UUID | None] = listing_fk(
        "shared_listing_id", ondelete="SET NULL", nullable=True
    )
    created_at: Mapped[dt.datetime] = timestamp_now()


# "blocker_id blocked blocked_id": the blocked person can no longer message them.
class Block(Base):
    __tablename__ = "blocks"
    __table_args__ = (
        PrimaryKeyConstraint("blocker_id", "blocked_id", name="blocks_blocker_id_blocked_id_pk"),
    )

    blocker_id: Mapped[uuid.UUID] = user_fk("blocker_id")
    blocked_id: Mapped[uuid.UUID] = user_fk("blocked_id")
    created_at: Mapped[dt.datetime] = timestamp_now()


# For a future "forgot password" feature. The table exists, but no screen uses it yet.
class PasswordReset(Base):
    __tablename__ = "password_resets"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[uuid.UUID] = user_fk("user_id")
    code_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    expires_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))


# ---------------------------------------------------------------- moderation
# A user reports a listing, a person or a message (e.g. "fake / scam"). Admins review it.
# status: open → resolved (action taken) or dismissed (nothing wrong).
class Report(Base):
    __tablename__ = "reports"
    __table_args__ = (
        Index("reports_status_created_idx", "status", "created_at"),
        Index("reports_target_idx", "target_type", "target_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    reporter_id: Mapped[uuid.UUID] = user_fk("reporter_id")
    target_type: Mapped[str] = mapped_column(report_target_type, nullable=False)
    target_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    reason: Mapped[str] = mapped_column(report_reason, nullable=False)
    details: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(report_status, nullable=False, server_default=text("'open'"))
    resolved_by: Mapped[uuid.UUID | None] = user_fk("resolved_by", ondelete="SET NULL", nullable=True)
    created_at: Mapped[dt.datetime] = timestamp_now()
    resolved_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))


# A log of every admin decision (who did what, to what, when) — for accountability.
class AdminAction(Base):
    __tablename__ = "admin_actions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    admin_id: Mapped[uuid.UUID] = user_fk("admin_id")
    action: Mapped[str] = mapped_column(String(120), nullable=False)
    target_type: Mapped[str] = mapped_column(report_target_type, nullable=False)
    target_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    note: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[dt.datetime] = timestamp_now()


# App feedback from users: a 1-5 star rating + text.
class Feedback(Base):
    __tablename__ = "feedback"
    __table_args__ = (CheckConstraint("rating BETWEEN 1 AND 5", name="feedback_rating_range_check"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[uuid.UUID] = user_fk("user_id")
    rating: Mapped[int] = mapped_column(Integer, nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[dt.datetime] = timestamp_now()


# A log of every AI assistant question: what was asked, which filters it found, how many results.
class AiQuery(Base):
    __tablename__ = "ai_queries"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[uuid.UUID] = user_fk("user_id")
    query_text: Mapped[str] = mapped_column(Text, nullable=False)
    extracted_filters: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    result_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("0"))
    created_at: Mapped[dt.datetime] = timestamp_now()


# ---------------------------------------------------------------- rental journey
# The steps after "find a home": viewing -> application -> contract -> payments -> reviews.
# Statuses are plain text columns guarded by CHECK constraints (simple to extend).


# A student asks to see a home at a given time; the owner confirms, declines or suggests another time.
class Viewing(Base):
    __tablename__ = "viewings"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending','confirmed','reschedule_requested','declined','cancelled','completed','no_show')",
            name="viewings_status_check",
        ),
        CheckConstraint("mode IN ('in_person','video')", name="viewings_mode_check"),
        Index("viewings_listing_id_idx", "listing_id"),
        Index("viewings_student_id_idx", "student_id"),
        Index("viewings_owner_id_idx", "owner_id"),
        # Hard backstop against double-booking (the API also locks and checks overlaps first).
        Index("viewings_owner_slot_unique", "owner_id", "scheduled_at", unique=True,
              postgresql_where=text("status IN ('pending','confirmed','reschedule_requested')")),
        Index("viewings_student_slot_unique", "student_id", "scheduled_at", unique=True,
              postgresql_where=text("status IN ('pending','confirmed','reschedule_requested')")),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    listing_id: Mapped[uuid.UUID] = listing_fk("listing_id", ondelete="CASCADE", nullable=False)
    student_id: Mapped[uuid.UUID] = user_fk("student_id")
    owner_id: Mapped[uuid.UUID] = user_fk("owner_id")
    scheduled_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ends_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    proposed_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))  # a pending reschedule request
    proposed_by: Mapped[uuid.UUID | None] = user_fk("proposed_by", ondelete="SET NULL", nullable=True)
    mode: Mapped[str] = mapped_column(String(16), nullable=False, server_default=text("'in_person'"))
    note: Mapped[str | None] = mapped_column(String(500))
    owner_note: Mapped[str | None] = mapped_column(String(500))
    status: Mapped[str] = mapped_column(String(24), nullable=False, server_default=text("'pending'"))
    created_at: Mapped[dt.datetime] = timestamp_now()
    updated_at: Mapped[dt.datetime] = timestamp_now()


# A student's request to rent a home (move-in date, lease length, people) that the owner accepts or rejects.
class Application(Base):
    __tablename__ = "applications"
    __table_args__ = (
        CheckConstraint(
            "status IN ('submitted','under_review','clarification_requested','offer_received','declined','withdrawn','expired','converted')",
            name="applications_status_check",
        ),
        Index("applications_listing_id_idx", "listing_id"),
        Index("applications_student_id_idx", "student_id"),
        Index("applications_owner_id_idx", "owner_id"),
        # A student can have only one open application per listing.
        Index(
            "applications_one_open_per_student_listing_idx", "listing_id", "student_id", unique=True,
            postgresql_where=text("status IN ('submitted','under_review','clarification_requested','offer_received','converted')"),
        ),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    listing_id: Mapped[uuid.UUID] = listing_fk("listing_id", ondelete="CASCADE", nullable=False)
    student_id: Mapped[uuid.UUID] = user_fk("student_id")
    owner_id: Mapped[uuid.UUID] = user_fk("owner_id")
    move_in_date: Mapped[dt.date] = mapped_column(Date, nullable=False)
    lease_months: Mapped[int] = mapped_column(Integer, nullable=False)
    occupants: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("1"))
    message: Mapped[str | None] = mapped_column(String(1000))
    budget_monthly: Mapped[int | None] = mapped_column(Integer)
    living_with_roommates: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    requirements: Mapped[str | None] = mapped_column(String(500))
    clarification_note: Mapped[str | None] = mapped_column(String(500))  # the owner's question
    clarification_reply: Mapped[str | None] = mapped_column(String(500))  # the student's answer
    expires_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now() + interval '14 days'")
    )
    status: Mapped[str] = mapped_column(String(24), nullable=False, server_default=text("'submitted'"))
    created_at: Mapped[dt.datetime] = timestamp_now()
    updated_at: Mapped[dt.datetime] = timestamp_now()


# The owner's proposal of rental terms for an application. A change of terms = a NEW version.
class Offer(Base):
    __tablename__ = "offers"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending','accepted','declined','expired','withdrawn','superseded','changes_requested')",
            name="offers_status_check",
        ),
        Index("offers_application_id_idx", "application_id", "version"),
        Index("offers_student_id_idx", "student_id"),
        Index("offers_owner_id_idx", "owner_id"),
        Index("offers_application_version_unique", "application_id", "version", unique=True),
        Index("offers_one_pending_per_application", "application_id", unique=True, postgresql_where=text("status = 'pending'")),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    application_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("applications.id", ondelete="CASCADE"), nullable=False
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("1"))
    listing_id: Mapped[uuid.UUID] = listing_fk("listing_id", ondelete="CASCADE", nullable=False)
    owner_id: Mapped[uuid.UUID] = user_fk("owner_id")
    student_id: Mapped[uuid.UUID] = user_fk("student_id")
    rent_amount: Mapped[int] = mapped_column(Integer, nullable=False)
    currency: Mapped[str] = mapped_column(currency, nullable=False, server_default=text("'IQD'"))
    deposit_amount: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("0"))
    start_date: Mapped[dt.date] = mapped_column(Date, nullable=False)
    lease_months: Mapped[int] = mapped_column(Integer, nullable=False)
    end_date: Mapped[dt.date] = mapped_column(Date, nullable=False)
    included_utilities: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False, server_default=EMPTY_TEXT_ARRAY)
    additional_charges: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, nullable=False, server_default=text("'[]'::jsonb"))
    occupants: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("1"))
    payment_frequency: Mapped[str] = mapped_column(String(16), nullable=False, server_default=text("'monthly'"))
    rent_due_day: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("1"))
    rules: Mapped[str | None] = mapped_column(Text)
    conditions: Mapped[str | None] = mapped_column(Text)
    expires_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, server_default=text("'pending'"))
    student_note: Mapped[str | None] = mapped_column(String(500))  # why the student declined / asked for changes
    created_at: Mapped[dt.datetime] = timestamp_now()
    responded_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))


# The rental agreement created from an accepted application. Both sides sign inside the app.
class Contract(Base):
    __tablename__ = "contracts"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending_signature','active','cancelled','ended')", name="contracts_status_check"
        ),
        Index("contracts_one_live_per_application", "application_id", unique=True,
              postgresql_where=text("status IN ('pending_signature','active')")),
        Index("contracts_student_id_idx", "student_id"),
        Index("contracts_owner_id_idx", "owner_id"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    application_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("applications.id", ondelete="CASCADE"), nullable=False
    )
    listing_id: Mapped[uuid.UUID] = listing_fk("listing_id", ondelete="CASCADE", nullable=False)
    owner_id: Mapped[uuid.UUID] = user_fk("owner_id")
    student_id: Mapped[uuid.UUID] = user_fk("student_id")
    rent_amount: Mapped[int] = mapped_column(Integer, nullable=False)
    currency: Mapped[str] = mapped_column(currency, nullable=False, server_default=text("'IQD'"))
    deposit_amount: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("0"))
    start_date: Mapped[dt.date] = mapped_column(Date, nullable=False)
    end_date: Mapped[dt.date] = mapped_column(Date, nullable=False)
    lease_months: Mapped[int] = mapped_column(Integer, nullable=False)
    rent_due_day: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("1"))
    terms: Mapped[str] = mapped_column(Text, nullable=False)  # the full agreement text
    offer_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("offers.id", ondelete="SET NULL"))
    reference_no: Mapped[str | None] = mapped_column(String(24), unique=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("1"))
    terms_hash: Mapped[str | None] = mapped_column(String(64))  # sha256 of the text both sides acknowledged
    occupants: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("1"))
    payment_frequency: Mapped[str] = mapped_column(String(16), nullable=False, server_default=text("'monthly'"))
    included_utilities: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False, server_default=EMPTY_TEXT_ARRAY)
    additional_charges: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, nullable=False, server_default=text("'[]'::jsonb"))
    rules: Mapped[str | None] = mapped_column(Text)
    conditions: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(24), nullable=False, server_default=text("'pending_signature'"))
    owner_signature: Mapped[str | None] = mapped_column(String(120))  # the name typed as a signature
    owner_signed_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    student_signature: Mapped[str | None] = mapped_column(String(120))
    student_signed_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[dt.datetime] = timestamp_now()
    updated_at: Mapped[dt.datetime] = timestamp_now()


# One amount to pay: the deposit, or the rent of one month. due -> reported (tenant says paid) -> paid (owner confirms).
class Payment(Base):
    __tablename__ = "payments"
    __table_args__ = (
        CheckConstraint("kind IN ('deposit','rent','other')", name="payments_kind_check"),
        CheckConstraint("status IN ('due','reported','paid')", name="payments_status_check"),
        Index("payments_contract_id_idx", "contract_id", "due_date"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    contract_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("contracts.id", ondelete="CASCADE"), nullable=False
    )
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    label: Mapped[str] = mapped_column(String(80), nullable=False)
    amount: Mapped[int] = mapped_column(Integer, nullable=False)
    currency: Mapped[str] = mapped_column(currency, nullable=False, server_default=text("'IQD'"))
    due_date: Mapped[dt.date] = mapped_column(Date, nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default=text("'due'"))
    method: Mapped[str | None] = mapped_column(String(24))  # cash / bank_transfer / mobile_wallet / other
    note: Mapped[str | None] = mapped_column(String(300))
    reported_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    paid_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    receipt_no: Mapped[str | None] = mapped_column(String(32))


# A rating (1-5) and comment about the other person after a rental. One review per person per contract.
class Review(Base):
    __tablename__ = "reviews"
    __table_args__ = (
        CheckConstraint("rating BETWEEN 1 AND 5", name="reviews_rating_check"),
        Index("reviews_contract_author_unique", "contract_id", "author_id", unique=True),
        Index("reviews_target_id_idx", "target_id"),
        Index("reviews_listing_id_idx", "listing_id"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    contract_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("contracts.id", ondelete="CASCADE"), nullable=False
    )
    listing_id: Mapped[uuid.UUID] = listing_fk("listing_id", ondelete="CASCADE", nullable=False)
    author_id: Mapped[uuid.UUID] = user_fk("author_id")
    target_id: Mapped[uuid.UUID] = user_fk("target_id")
    rating: Mapped[int] = mapped_column(Integer, nullable=False)
    comment: Mapped[str | None] = mapped_column(String(1000))
    created_at: Mapped[dt.datetime] = timestamp_now()


# ---------------------------------------------------------------- trust and care
# An owner (or student) sends a photo of an ID / proof of ownership / student card; an admin approves it
# and the person gets a "Verified" badge.
class Verification(Base):
    __tablename__ = "verifications"
    __table_args__ = (
        CheckConstraint("kind IN ('owner','student')", name="verifications_kind_check"),
        CheckConstraint("status IN ('pending','approved','rejected')", name="verifications_status_check"),
        Index("verifications_user_id_idx", "user_id"),
        Index("verifications_status_idx", "status", "created_at"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    user_id: Mapped[uuid.UUID] = user_fk("user_id")
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    document_url: Mapped[str] = mapped_column(String(2048), nullable=False)
    note: Mapped[str | None] = mapped_column(String(500))
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default=text("'pending'"))
    admin_note: Mapped[str | None] = mapped_column(String(500))
    reviewed_by: Mapped[uuid.UUID | None] = user_fk("reviewed_by", ondelete="SET NULL", nullable=True)
    created_at: Mapped[dt.datetime] = timestamp_now()
    reviewed_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))


# A tenant reports a problem in the rented home (leak, broken AC...); the owner tracks it until fixed.
class MaintenanceRequest(Base):
    __tablename__ = "maintenance_requests"
    __table_args__ = (
        CheckConstraint(
            "category IN ('plumbing','electric','appliance','internet','other')", name="maintenance_category_check"
        ),
        CheckConstraint("status IN ('open','seen','in_progress','fixed')", name="maintenance_status_check"),
        Index("maintenance_contract_id_idx", "contract_id"),
        Index("maintenance_owner_id_idx", "owner_id"),
        Index("maintenance_author_id_idx", "author_id"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    contract_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("contracts.id", ondelete="CASCADE"), nullable=False
    )
    listing_id: Mapped[uuid.UUID] = listing_fk("listing_id", ondelete="CASCADE", nullable=False)
    author_id: Mapped[uuid.UUID] = user_fk("author_id")
    owner_id: Mapped[uuid.UUID] = user_fk("owner_id")
    category: Mapped[str] = mapped_column(String(16), nullable=False, server_default=text("'other'"))
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(String(1000))
    photo_url: Mapped[str | None] = mapped_column(String(2048))
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default=text("'open'"))
    owner_note: Mapped[str | None] = mapped_column(String(500))
    created_at: Mapped[dt.datetime] = timestamp_now()
    updated_at: Mapped[dt.datetime] = timestamp_now()


# ---------------------------------------------------------------- rental platform (notifications, scheduling, records)
# In-app notification (replaces chat messages as the way to tell people what happened).
class Notification(Base):
    __tablename__ = "notifications"
    __table_args__ = (
        Index("notifications_user_created_idx", "user_id", "created_at"),
        Index("notifications_dedupe_unique", "user_id", "dedupe_key", unique=True, postgresql_where=text("dedupe_key IS NOT NULL")),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    user_id: Mapped[uuid.UUID] = user_fk("user_id")
    kind: Mapped[str] = mapped_column(String(40), nullable=False)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    body: Mapped[str | None] = mapped_column(String(500))
    link: Mapped[str | None] = mapped_column(String(200))  # the app screen to open
    dedupe_key: Mapped[str | None] = mapped_column(String(120))
    read_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[dt.datetime] = timestamp_now()


# One line of the rental history that both the student and the owner can see ("Viewing confirmed").
class ActivityEvent(Base):
    __tablename__ = "activity_events"
    __table_args__ = (
        Index("activity_student_idx", "student_id", "created_at"),
        Index("activity_owner_idx", "owner_id", "created_at"),
        Index("activity_subject_idx", "subject_type", "subject_id"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    listing_id: Mapped[uuid.UUID | None] = listing_fk("listing_id", ondelete="CASCADE", nullable=True)
    student_id: Mapped[uuid.UUID] = user_fk("student_id")
    owner_id: Mapped[uuid.UUID] = user_fk("owner_id")
    subject_type: Mapped[str] = mapped_column(String(24), nullable=False)  # viewing / application / offer / agreement / payment
    subject_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    kind: Mapped[str] = mapped_column(String(40), nullable=False)
    text: Mapped[str] = mapped_column(String(300), nullable=False)
    created_at: Mapped[dt.datetime] = timestamp_now()


# Documents that only the right people may read (ID photos for verification, maintenance photos).
class PrivateDocument(Base):
    __tablename__ = "private_documents"
    __table_args__ = (Index("private_documents_owner_idx", "owner_id"),)

    id: Mapped[uuid.UUID] = uuid_pk()
    owner_id: Mapped[uuid.UUID] = user_fk("owner_id")
    purpose: Mapped[str] = mapped_column(String(24), nullable=False)  # verification / maintenance
    content_type: Mapped[str] = mapped_column(String(32), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    data: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    created_at: Mapped[dt.datetime] = timestamp_now()


# Weekly rules. Owners: when they can show a home ("available"). Students: classes/busy times ("busy")
# and, optionally, times they prefer ("available"). Times are local wall-clock times in Asia/Baghdad.
class AvailabilityRule(Base):
    __tablename__ = "availability_rules"
    __table_args__ = (
        CheckConstraint("kind IN ('available','busy')", name="availability_kind_check"),
        CheckConstraint("weekday BETWEEN 0 AND 6", name="availability_weekday_check"),
        CheckConstraint("start_time < end_time", name="availability_time_check"),
        Index("availability_rules_user_idx", "user_id"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    user_id: Mapped[uuid.UUID] = user_fk("user_id")
    listing_id: Mapped[uuid.UUID | None] = listing_fk("listing_id", ondelete="CASCADE", nullable=True)  # null = all my homes
    kind: Mapped[str] = mapped_column(String(10), nullable=False, server_default=text("'available'"))
    weekday: Mapped[int] = mapped_column(SmallInteger, nullable=False)  # 0 = Monday ... 6 = Sunday
    start_time: Mapped[dt.time] = mapped_column(Time, nullable=False)
    end_time: Mapped[dt.time] = mapped_column(Time, nullable=False)
    label: Mapped[str | None] = mapped_column(String(80))  # e.g. "Algorithms class"


# A single date that is blocked (whole day, or only between two times).
class AvailabilityException(Base):
    __tablename__ = "availability_exceptions"
    __table_args__ = (Index("availability_exceptions_user_idx", "user_id", "day"),)

    id: Mapped[uuid.UUID] = uuid_pk()
    user_id: Mapped[uuid.UUID] = user_fk("user_id")
    day: Mapped[dt.date] = mapped_column(Date, nullable=False)
    start_time: Mapped[dt.time | None] = mapped_column(Time)  # null = the whole day
    end_time: Mapped[dt.time | None] = mapped_column(Time)
    note: Mapped[str | None] = mapped_column(String(120))


# How an owner runs viewings: slot length, buffer between visits, auto-confirm or approve each request.
class ViewingSettings(Base):
    __tablename__ = "viewing_settings"
    __table_args__ = (
        CheckConstraint("slot_minutes BETWEEN 15 AND 180", name="viewing_settings_slot_check"),
        CheckConstraint("buffer_minutes BETWEEN 0 AND 120", name="viewing_settings_buffer_check"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    slot_minutes: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("30"))
    buffer_minutes: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("0"))
    auto_confirm: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    min_notice_hours: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("2"))
    horizon_days: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("21"))


# One person acknowledging one version of an agreement (kept as the permanent record).
class AgreementAcknowledgment(Base):
    __tablename__ = "agreement_acknowledgments"
    __table_args__ = (Index("agreement_ack_unique", "contract_id", "user_id", "version", unique=True),)

    id: Mapped[uuid.UUID] = uuid_pk()
    contract_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("contracts.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[uuid.UUID] = user_fk("user_id")
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    terms_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    acknowledged_at: Mapped[dt.datetime] = timestamp_now()


# A task of the move-in checklist of a confirmed rental.
class MoveInItem(Base):
    __tablename__ = "movein_items"
    __table_args__ = (
        CheckConstraint("responsible IN ('student','owner','either')", name="movein_responsible_check"),
        Index("movein_contract_key_unique", "contract_id", "key", unique=True),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    contract_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("contracts.id", ondelete="CASCADE"), nullable=False
    )
    key: Mapped[str] = mapped_column(String(32), nullable=False)
    label: Mapped[str] = mapped_column(String(120), nullable=False)
    responsible: Mapped[str] = mapped_column(String(10), nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("0"))
    done_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    done_by: Mapped[uuid.UUID | None] = user_fk("done_by", ondelete="SET NULL", nullable=True)


# A student's PRIVATE inspection checklist and notes for one property.
class ViewingChecklist(Base):
    __tablename__ = "viewing_checklists"
    __table_args__ = (Index("viewing_checklists_unique", "student_id", "listing_id", unique=True),)

    id: Mapped[uuid.UUID] = uuid_pk()
    student_id: Mapped[uuid.UUID] = user_fk("student_id")
    listing_id: Mapped[uuid.UUID] = listing_fk("listing_id", ondelete="CASCADE", nullable=False)
    checked: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False, server_default=EMPTY_TEXT_ARRAY)
    notes: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[dt.datetime] = timestamp_now()
