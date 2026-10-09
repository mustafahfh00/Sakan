"""initial schema

Produces exactly the schema of the original Drizzle migration (0000_calm_clint_barton,
removed when the API moved to FastAPI): same tables, constraint names and indexes.
A database that Drizzle already created only needs `alembic stamp 0001`, not this migration.

Revision ID: 0001
Revises:
Create Date: 2026-10-10 01:33:55.900134
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = '0001'
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ENUMS = {
    "cooking_frequency": ("often", "sometimes", "rarely"),
    "currency": ("IQD", "USD"),
    "furnished": ("yes", "no", "partial"),
    "gender": ("male", "female"),
    "gender_preference": ("male", "female", "any"),
    "guest_frequency": ("rarely", "sometimes", "often"),
    "language": ("en", "ckb", "ar"),
    "listing_status": ("active", "rented", "hidden", "removed"),
    "listing_type": ("apartment", "private_room", "shared_room"),
    "pets": ("no", "ok"),
    "report_reason": (
        "fake_scam",
        "already_rented",
        "wrong_price_info",
        "inappropriate_content",
        "harassment",
        "other",
    ),
    "report_status": ("open", "resolved", "dismissed"),
    "report_target_type": ("listing", "user", "message"),
    "roommate_situation": ("have_place", "need_place"),
    "sleep_schedule": ("early", "late", "flexible"),
    "smoking": ("no", "outside", "yes"),
    "study_noise": ("quiet", "dont_mind"),
    "user_role": ("student", "owner", "admin"),
}


def upgrade() -> None:
    bind = op.get_bind()
    for name, values in ENUMS.items():
        postgresql.ENUM(*values, name=name).create(bind)

    op.create_table('neighborhoods',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('name_en', sa.Text(), nullable=False),
    sa.Column('name_ckb', sa.Text(), nullable=False),
    sa.Column('name_ar', sa.Text(), nullable=False),
    sa.Column('lat', sa.Numeric(precision=10, scale=7, asdecimal=False), nullable=False),
    sa.Column('lng', sa.Numeric(precision=10, scale=7, asdecimal=False), nullable=False),
    sa.PrimaryKeyConstraint('id', name=op.f('neighborhoods_pkey')),
    sa.UniqueConstraint('name_en', name=op.f('neighborhoods_name_en_unique'))
    )
    op.create_table('universities',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('name_en', sa.Text(), nullable=False),
    sa.Column('name_ckb', sa.Text(), nullable=False),
    sa.Column('name_ar', sa.Text(), nullable=False),
    sa.Column('short_name', sa.Text(), nullable=False),
    sa.Column('lat', sa.Numeric(precision=10, scale=7, asdecimal=False), nullable=False),
    sa.Column('lng', sa.Numeric(precision=10, scale=7, asdecimal=False), nullable=False),
    sa.PrimaryKeyConstraint('id', name=op.f('universities_pkey')),
    sa.UniqueConstraint('short_name', name=op.f('universities_short_name_unique'))
    )
    op.create_table('users',
    sa.Column('id', sa.UUID(), server_default=sa.text('gen_random_uuid()'), nullable=False),
    sa.Column('role', postgresql.ENUM('student', 'owner', 'admin', name='user_role', create_type=False), nullable=False),
    sa.Column('full_name', sa.String(length=120), nullable=False),
    sa.Column('email', sa.String(length=320), nullable=False),
    sa.Column('phone', sa.String(length=20), nullable=False),
    sa.Column('phone_visible', sa.Boolean(), server_default=sa.text('false'), nullable=False),
    sa.Column('password_hash', sa.String(length=255), nullable=False),
    sa.Column('gender', postgresql.ENUM('male', 'female', name='gender', create_type=False), nullable=False),
    sa.Column('university_id', sa.Integer(), nullable=True),
    sa.Column('avatar_url', sa.String(length=2048), nullable=True),
    sa.Column('bio', sa.String(length=500), nullable=True),
    sa.Column('language', postgresql.ENUM('en', 'ckb', 'ar', name='language', create_type=False), server_default=sa.text("'en'"), nullable=False),
    sa.Column('expo_push_token', sa.String(length=512), nullable=True),
    sa.Column('is_banned', sa.Boolean(), server_default=sa.text('false'), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['university_id'], ['universities.id'], name=op.f('users_university_id_universities_id_fk'), ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id', name=op.f('users_pkey')),
    sa.UniqueConstraint('email', name=op.f('users_email_unique'))
    )
    op.create_table('admin_actions',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('admin_id', sa.UUID(), nullable=False),
    sa.Column('action', sa.String(length=120), nullable=False),
    sa.Column('target_type', postgresql.ENUM('listing', 'user', 'message', name='report_target_type', create_type=False), nullable=False),
    sa.Column('target_id', sa.UUID(), nullable=False),
    sa.Column('note', sa.Text(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['admin_id'], ['users.id'], name=op.f('admin_actions_admin_id_users_id_fk'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('admin_actions_pkey'))
    )
    op.create_table('ai_queries',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('query_text', sa.Text(), nullable=False),
    sa.Column('extracted_filters', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('result_count', sa.Integer(), server_default=sa.text('0'), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('ai_queries_user_id_users_id_fk'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('ai_queries_pkey'))
    )
    op.create_table('blocks',
    sa.Column('blocker_id', sa.UUID(), nullable=False),
    sa.Column('blocked_id', sa.UUID(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['blocked_id'], ['users.id'], name=op.f('blocks_blocked_id_users_id_fk'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['blocker_id'], ['users.id'], name=op.f('blocks_blocker_id_users_id_fk'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('blocker_id', 'blocked_id', name='blocks_blocker_id_blocked_id_pk')
    )
    op.create_table('feedback',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('rating', sa.Integer(), nullable=False),
    sa.Column('text', sa.Text(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.CheckConstraint('rating BETWEEN 1 AND 5', name=op.f('feedback_rating_range_check')),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('feedback_user_id_users_id_fk'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('feedback_pkey'))
    )
    op.create_table('listings',
    sa.Column('id', sa.UUID(), server_default=sa.text('gen_random_uuid()'), nullable=False),
    sa.Column('owner_id', sa.UUID(), nullable=False),
    sa.Column('type', postgresql.ENUM('apartment', 'private_room', 'shared_room', name='listing_type', create_type=False), nullable=False),
    sa.Column('title', sa.String(length=160), nullable=False),
    sa.Column('description', sa.Text(), nullable=False),
    sa.Column('rent_amount', sa.Integer(), nullable=False),
    sa.Column('currency', postgresql.ENUM('IQD', 'USD', name='currency', create_type=False), server_default=sa.text("'IQD'"), nullable=False),
    sa.Column('bills_included', postgresql.ARRAY(sa.Text()), server_default=sa.text("'{}'::text[]"), nullable=False),
    sa.Column('deposit', sa.Integer(), nullable=True),
    sa.Column('bedrooms', sa.Integer(), nullable=False),
    sa.Column('bathrooms', sa.Integer(), nullable=False),
    sa.Column('floor', sa.Integer(), nullable=True),
    sa.Column('furnished', postgresql.ENUM('yes', 'no', 'partial', name='furnished', create_type=False), nullable=False),
    sa.Column('max_occupants', sa.Integer(), nullable=False),
    sa.Column('gender_preference', postgresql.ENUM('male', 'female', 'any', name='gender_preference', create_type=False), server_default=sa.text("'any'"), nullable=False),
    sa.Column('neighborhood_id', sa.Integer(), nullable=False),
    sa.Column('address_text', sa.Text(), nullable=False),
    sa.Column('lat', sa.Numeric(precision=10, scale=7, asdecimal=False), nullable=True),
    sa.Column('lng', sa.Numeric(precision=10, scale=7, asdecimal=False), nullable=True),
    sa.Column('show_exact_location', sa.Boolean(), server_default=sa.text('false'), nullable=False),
    sa.Column('amenities', postgresql.ARRAY(sa.Text()), server_default=sa.text("'{}'::text[]"), nullable=False),
    sa.Column('available_from', sa.Date(), nullable=False),
    sa.Column('status', postgresql.ENUM('active', 'rented', 'hidden', 'removed', name='listing_status', create_type=False), server_default=sa.text("'active'"), nullable=False),
    sa.Column('last_confirmed_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('view_count', sa.Integer(), server_default=sa.text('0'), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['neighborhood_id'], ['neighborhoods.id'], name=op.f('listings_neighborhood_id_neighborhoods_id_fk')),
    sa.ForeignKeyConstraint(['owner_id'], ['users.id'], name=op.f('listings_owner_id_users_id_fk'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('listings_pkey'))
    )
    op.create_index('listings_lat_lng_idx', 'listings', ['lat', 'lng'], unique=False)
    op.create_index('listings_neighborhood_id_idx', 'listings', ['neighborhood_id'], unique=False)
    op.create_index('listings_status_rent_amount_idx', 'listings', ['status', 'rent_amount'], unique=False)
    op.create_table('password_resets',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('code_hash', sa.String(length=255), nullable=False),
    sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('used', sa.Boolean(), server_default=sa.text('false'), nullable=False),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('password_resets_user_id_users_id_fk'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('password_resets_pkey'))
    )
    op.create_table('reports',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('reporter_id', sa.UUID(), nullable=False),
    sa.Column('target_type', postgresql.ENUM('listing', 'user', 'message', name='report_target_type', create_type=False), nullable=False),
    sa.Column('target_id', sa.UUID(), nullable=False),
    sa.Column('reason', postgresql.ENUM('fake_scam', 'already_rented', 'wrong_price_info', 'inappropriate_content', 'harassment', 'other', name='report_reason', create_type=False), nullable=False),
    sa.Column('details', sa.Text(), nullable=True),
    sa.Column('status', postgresql.ENUM('open', 'resolved', 'dismissed', name='report_status', create_type=False), server_default=sa.text("'open'"), nullable=False),
    sa.Column('resolved_by', sa.UUID(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('resolved_at', sa.DateTime(timezone=True), nullable=True),
    sa.ForeignKeyConstraint(['reporter_id'], ['users.id'], name=op.f('reports_reporter_id_users_id_fk'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['resolved_by'], ['users.id'], name=op.f('reports_resolved_by_users_id_fk'), ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id', name=op.f('reports_pkey'))
    )
    op.create_table('conversations',
    sa.Column('id', sa.UUID(), server_default=sa.text('gen_random_uuid()'), nullable=False),
    sa.Column('listing_id', sa.UUID(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('last_message_at', sa.DateTime(timezone=True), nullable=True),
    sa.ForeignKeyConstraint(['listing_id'], ['listings.id'], name=op.f('conversations_listing_id_listings_id_fk'), ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id', name=op.f('conversations_pkey'))
    )
    op.create_table('favorites',
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('listing_id', sa.UUID(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['listing_id'], ['listings.id'], name=op.f('favorites_listing_id_listings_id_fk'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('favorites_user_id_users_id_fk'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('user_id', 'listing_id', name='favorites_user_id_listing_id_pk')
    )
    op.create_table('listing_photos',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('listing_id', sa.UUID(), nullable=False),
    sa.Column('url', sa.String(length=2048), nullable=False),
    sa.Column('sort_order', sa.Integer(), server_default=sa.text('0'), nullable=False),
    sa.ForeignKeyConstraint(['listing_id'], ['listings.id'], name=op.f('listing_photos_listing_id_listings_id_fk'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('listing_photos_pkey'))
    )
    op.create_table('roommate_profiles',
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('is_active', sa.Boolean(), server_default=sa.text('true'), nullable=False),
    sa.Column('situation', postgresql.ENUM('have_place', 'need_place', name='roommate_situation', create_type=False), nullable=False),
    sa.Column('budget_min', sa.Integer(), nullable=False),
    sa.Column('budget_max', sa.Integer(), nullable=False),
    sa.Column('preferred_neighborhood_ids', postgresql.ARRAY(sa.Integer()), server_default=sa.text("'{}'::integer[]"), nullable=False),
    sa.Column('move_in_date', sa.Date(), nullable=False),
    sa.Column('roommates_wanted', sa.Integer(), server_default=sa.text('1'), nullable=False),
    sa.Column('sleep_schedule', postgresql.ENUM('early', 'late', 'flexible', name='sleep_schedule', create_type=False), nullable=False),
    sa.Column('cleanliness', sa.Integer(), nullable=False),
    sa.Column('smoking', postgresql.ENUM('no', 'outside', 'yes', name='smoking', create_type=False), nullable=False),
    sa.Column('guests', postgresql.ENUM('rarely', 'sometimes', 'often', name='guest_frequency', create_type=False), nullable=False),
    sa.Column('study_noise', postgresql.ENUM('quiet', 'dont_mind', name='study_noise', create_type=False), nullable=False),
    sa.Column('cooking', postgresql.ENUM('often', 'sometimes', 'rarely', name='cooking_frequency', create_type=False), nullable=False),
    sa.Column('pets', postgresql.ENUM('no', 'ok', name='pets', create_type=False), nullable=False),
    sa.Column('interests', postgresql.ARRAY(sa.Text()), server_default=sa.text("'{}'::text[]"), nullable=False),
    sa.Column('bio', sa.Text(), nullable=False),
    sa.Column('linked_listing_id', sa.UUID(), nullable=True),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.CheckConstraint('budget_min >= 0 AND budget_max >= budget_min', name=op.f('roommate_profiles_budget_check')),
    sa.CheckConstraint('cleanliness BETWEEN 1 AND 5', name=op.f('roommate_profiles_cleanliness_range_check')),
    sa.ForeignKeyConstraint(['linked_listing_id'], ['listings.id'], name=op.f('roommate_profiles_linked_listing_id_listings_id_fk'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('roommate_profiles_user_id_users_id_fk'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('user_id', name=op.f('roommate_profiles_pkey'))
    )
    op.create_table('conversation_participants',
    sa.Column('conversation_id', sa.UUID(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('last_read_at', sa.DateTime(timezone=True), nullable=True),
    sa.ForeignKeyConstraint(['conversation_id'], ['conversations.id'], name=op.f('conversation_participants_conversation_id_conversations_id_fk'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('conversation_participants_user_id_users_id_fk'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('conversation_id', 'user_id', name='conversation_participants_conversation_id_user_id_pk')
    )
    op.create_index('conversation_participants_user_idx', 'conversation_participants', ['user_id'], unique=False)
    op.create_table('messages',
    sa.Column('id', sa.UUID(), server_default=sa.text('gen_random_uuid()'), nullable=False),
    sa.Column('conversation_id', sa.UUID(), nullable=False),
    sa.Column('sender_id', sa.UUID(), nullable=False),
    sa.Column('body', sa.String(length=2000), nullable=False),
    sa.Column('image_url', sa.String(length=2048), nullable=True),
    sa.Column('shared_listing_id', sa.UUID(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['conversation_id'], ['conversations.id'], name=op.f('messages_conversation_id_conversations_id_fk'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['sender_id'], ['users.id'], name=op.f('messages_sender_id_users_id_fk'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['shared_listing_id'], ['listings.id'], name=op.f('messages_shared_listing_id_listings_id_fk'), ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id', name=op.f('messages_pkey'))
    )
    op.create_index('messages_conversation_created_idx', 'messages', ['conversation_id', 'created_at'], unique=False)


def downgrade() -> None:
    op.drop_index('messages_conversation_created_idx', table_name='messages')
    op.drop_table('messages')
    op.drop_index('conversation_participants_user_idx', table_name='conversation_participants')
    op.drop_table('conversation_participants')
    op.drop_table('roommate_profiles')
    op.drop_table('listing_photos')
    op.drop_table('favorites')
    op.drop_table('conversations')
    op.drop_table('reports')
    op.drop_table('password_resets')
    op.drop_index('listings_status_rent_amount_idx', table_name='listings')
    op.drop_index('listings_neighborhood_id_idx', table_name='listings')
    op.drop_index('listings_lat_lng_idx', table_name='listings')
    op.drop_table('listings')
    op.drop_table('feedback')
    op.drop_table('blocks')
    op.drop_table('ai_queries')
    op.drop_table('admin_actions')
    op.drop_table('users')
    op.drop_table('universities')
    op.drop_table('neighborhoods')

    bind = op.get_bind()
    for name in ENUMS:
        postgresql.ENUM(name=name).drop(bind)
