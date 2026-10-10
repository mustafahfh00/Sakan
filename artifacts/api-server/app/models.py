"""Database tables.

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
    String,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, ENUM, JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

metadata = MetaData(
    naming_convention={
        "pk": "%(table_name)s_pkey",
        "fk": "%(table_name)s_%(column_0_name)s_%(referred_table_name)s_%(referred_column_0_name)s_fk",
        "uq": "%(table_name)s_%(column_0_name)s_unique",
        "ck": "%(constraint_name)s",
        "ix": "%(column_0_label)s_idx",
    }
)


class Base(DeclarativeBase):
    metadata = metadata


def pg_enum(name: str, *values: str) -> ENUM:
    # Types are created explicitly in the migration, not implicitly with each table.
    return ENUM(*values, name=name, create_type=False)


# ---------------------------------------------------------------- enums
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
NOW = text("now()")
RANDOM_UUID = text("gen_random_uuid()")
EMPTY_TEXT_ARRAY = text("'{}'::text[]")
EMPTY_INT_ARRAY = text("'{}'::integer[]")


def uuid_pk() -> Mapped[uuid.UUID]:
    return mapped_column(UUID(as_uuid=True), primary_key=True, server_default=RANDOM_UUID)


def timestamp_now() -> Mapped[dt.datetime]:
    return mapped_column(DateTime(timezone=True), nullable=False, server_default=NOW)


def coordinate(nullable: bool = False) -> Mapped[Any]:
    return mapped_column(Numeric(10, 7, asdecimal=False), nullable=nullable)


def user_fk(column: str, ondelete: str = "CASCADE", nullable: bool = False) -> Mapped[Any]:
    return mapped_column(
        column,
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete=ondelete),
        nullable=nullable,
    )


def listing_fk(column: str, ondelete: str, nullable: bool) -> Mapped[Any]:
    return mapped_column(
        column,
        UUID(as_uuid=True),
        ForeignKey("listings.id", ondelete=ondelete),
        nullable=nullable,
    )


# ---------------------------------------------------------------- places
class University(Base):
    __tablename__ = "universities"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name_en: Mapped[str] = mapped_column(Text, nullable=False)
    name_ckb: Mapped[str] = mapped_column(Text, nullable=False)
    name_ar: Mapped[str] = mapped_column(Text, nullable=False)
    short_name: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    lat: Mapped[float] = coordinate()
    lng: Mapped[float] = coordinate()


class Neighborhood(Base):
    __tablename__ = "neighborhoods"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name_en: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    name_ckb: Mapped[str] = mapped_column(Text, nullable=False)
    name_ar: Mapped[str] = mapped_column(Text, nullable=False)
    lat: Mapped[float] = coordinate()
    lng: Mapped[float] = coordinate()


# ---------------------------------------------------------------- users
class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = uuid_pk()
    role: Mapped[str] = mapped_column(user_role, nullable=False)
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
    is_banned: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    created_at: Mapped[dt.datetime] = timestamp_now()
    updated_at: Mapped[dt.datetime] = timestamp_now()


# ---------------------------------------------------------------- listings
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
    last_confirmed_at: Mapped[dt.datetime] = timestamp_now()
    view_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("0"))
    created_at: Mapped[dt.datetime] = timestamp_now()
    updated_at: Mapped[dt.datetime] = timestamp_now()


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
    __table_args__ = (Index("uploaded_photos_owner_id_idx", "owner_id"),)

    id: Mapped[uuid.UUID] = uuid_pk()
    owner_id: Mapped[uuid.UUID] = user_fk("owner_id")
    content_type: Mapped[str] = mapped_column(String(32), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    data: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    created_at: Mapped[dt.datetime] = timestamp_now()


class Favorite(Base):
    __tablename__ = "favorites"
    __table_args__ = (
        PrimaryKeyConstraint("user_id", "listing_id", name="favorites_user_id_listing_id_pk"),
    )

    user_id: Mapped[uuid.UUID] = user_fk("user_id")
    listing_id: Mapped[uuid.UUID] = listing_fk("listing_id", ondelete="CASCADE", nullable=False)
    created_at: Mapped[dt.datetime] = timestamp_now()


# ---------------------------------------------------------------- roommates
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
class Conversation(Base):
    __tablename__ = "conversations"

    id: Mapped[uuid.UUID] = uuid_pk()
    listing_id: Mapped[uuid.UUID | None] = listing_fk("listing_id", ondelete="SET NULL", nullable=True)
    created_at: Mapped[dt.datetime] = timestamp_now()
    last_message_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))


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


class Block(Base):
    __tablename__ = "blocks"
    __table_args__ = (
        PrimaryKeyConstraint("blocker_id", "blocked_id", name="blocks_blocker_id_blocked_id_pk"),
    )

    blocker_id: Mapped[uuid.UUID] = user_fk("blocker_id")
    blocked_id: Mapped[uuid.UUID] = user_fk("blocked_id")
    created_at: Mapped[dt.datetime] = timestamp_now()


class PasswordReset(Base):
    __tablename__ = "password_resets"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[uuid.UUID] = user_fk("user_id")
    code_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    expires_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))


# ---------------------------------------------------------------- moderation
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


class AdminAction(Base):
    __tablename__ = "admin_actions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    admin_id: Mapped[uuid.UUID] = user_fk("admin_id")
    action: Mapped[str] = mapped_column(String(120), nullable=False)
    target_type: Mapped[str] = mapped_column(report_target_type, nullable=False)
    target_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    note: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[dt.datetime] = timestamp_now()


class Feedback(Base):
    __tablename__ = "feedback"
    __table_args__ = (CheckConstraint("rating BETWEEN 1 AND 5", name="feedback_rating_range_check"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[uuid.UUID] = user_fk("user_id")
    rating: Mapped[int] = mapped_column(Integer, nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[dt.datetime] = timestamp_now()


class AiQuery(Base):
    __tablename__ = "ai_queries"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[uuid.UUID] = user_fk("user_id")
    query_text: Mapped[str] = mapped_column(Text, nullable=False)
    extracted_filters: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    result_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("0"))
    created_at: Mapped[dt.datetime] = timestamp_now()
