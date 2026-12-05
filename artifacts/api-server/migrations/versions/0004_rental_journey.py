"""rental journey: viewings, applications, contracts, payments, reviews

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-06 10:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = '0004'
down_revision: str | None = '0003'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID_PK = dict(server_default=sa.text('gen_random_uuid()'), nullable=False)
NOW = dict(server_default=sa.text('now()'), nullable=False)
currency = postgresql.ENUM('IQD', 'USD', name='currency', create_type=False)


def fk(owner: str, column: str, table: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint([column], [f'{table}.id'], name=op.f(f'{owner}_{column}_{table}_id_fk'), ondelete='CASCADE')


def upgrade() -> None:
    op.create_table('viewings',
        sa.Column('id', sa.UUID(), **UUID_PK),
        sa.Column('listing_id', sa.UUID(), nullable=False),
        sa.Column('student_id', sa.UUID(), nullable=False),
        sa.Column('owner_id', sa.UUID(), nullable=False),
        sa.Column('scheduled_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('mode', sa.String(16), server_default=sa.text("'in_person'"), nullable=False),
        sa.Column('note', sa.String(500)),
        sa.Column('owner_note', sa.String(500)),
        sa.Column('status', sa.String(16), server_default=sa.text("'pending'"), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), **NOW),
        sa.Column('updated_at', sa.DateTime(timezone=True), **NOW),
        fk('viewings', 'listing_id', 'listings'), fk('viewings', 'student_id', 'users'), fk('viewings', 'owner_id', 'users'),
        sa.CheckConstraint("status IN ('pending','confirmed','declined','cancelled','completed')", name='viewings_status_check'),
        sa.CheckConstraint("mode IN ('in_person','video')", name='viewings_mode_check'),
        sa.PrimaryKeyConstraint('id', name='viewings_pkey'),
    )
    op.create_index('viewings_listing_id_idx', 'viewings', ['listing_id'])
    op.create_index('viewings_student_id_idx', 'viewings', ['student_id'])
    op.create_index('viewings_owner_id_idx', 'viewings', ['owner_id'])

    op.create_table('applications',
        sa.Column('id', sa.UUID(), **UUID_PK),
        sa.Column('listing_id', sa.UUID(), nullable=False),
        sa.Column('student_id', sa.UUID(), nullable=False),
        sa.Column('owner_id', sa.UUID(), nullable=False),
        sa.Column('move_in_date', sa.Date(), nullable=False),
        sa.Column('lease_months', sa.Integer(), nullable=False),
        sa.Column('occupants', sa.Integer(), server_default=sa.text('1'), nullable=False),
        sa.Column('message', sa.String(1000)),
        sa.Column('status', sa.String(16), server_default=sa.text("'pending'"), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), **NOW),
        sa.Column('updated_at', sa.DateTime(timezone=True), **NOW),
        fk('applications', 'listing_id', 'listings'), fk('applications', 'student_id', 'users'), fk('applications', 'owner_id', 'users'),
        sa.CheckConstraint("status IN ('pending','accepted','rejected','withdrawn','contracted')", name='applications_status_check'),
        sa.PrimaryKeyConstraint('id', name='applications_pkey'),
    )
    op.create_index('applications_listing_id_idx', 'applications', ['listing_id'])
    op.create_index('applications_student_id_idx', 'applications', ['student_id'])
    op.create_index('applications_owner_id_idx', 'applications', ['owner_id'])
    op.create_index('applications_one_open_per_student_listing_idx', 'applications', ['listing_id', 'student_id'],
                    unique=True, postgresql_where=sa.text("status IN ('pending','accepted','contracted')"))

    op.create_table('contracts',
        sa.Column('id', sa.UUID(), **UUID_PK),
        sa.Column('application_id', sa.UUID(), nullable=False),
        sa.Column('listing_id', sa.UUID(), nullable=False),
        sa.Column('owner_id', sa.UUID(), nullable=False),
        sa.Column('student_id', sa.UUID(), nullable=False),
        sa.Column('rent_amount', sa.Integer(), nullable=False),
        sa.Column('currency', currency, server_default=sa.text("'IQD'"), nullable=False),
        sa.Column('deposit_amount', sa.Integer(), server_default=sa.text('0'), nullable=False),
        sa.Column('start_date', sa.Date(), nullable=False),
        sa.Column('end_date', sa.Date(), nullable=False),
        sa.Column('lease_months', sa.Integer(), nullable=False),
        sa.Column('rent_due_day', sa.Integer(), server_default=sa.text('1'), nullable=False),
        sa.Column('terms', sa.Text(), nullable=False),
        sa.Column('status', sa.String(24), server_default=sa.text("'pending_signature'"), nullable=False),
        sa.Column('owner_signature', sa.String(120)),
        sa.Column('owner_signed_at', sa.DateTime(timezone=True)),
        sa.Column('student_signature', sa.String(120)),
        sa.Column('student_signed_at', sa.DateTime(timezone=True)),
        sa.Column('created_at', sa.DateTime(timezone=True), **NOW),
        sa.Column('updated_at', sa.DateTime(timezone=True), **NOW),
        fk('contracts', 'application_id', 'applications'), fk('contracts', 'listing_id', 'listings'), fk('contracts', 'owner_id', 'users'), fk('contracts', 'student_id', 'users'),
        sa.CheckConstraint("status IN ('pending_signature','active','cancelled','ended')", name='contracts_status_check'),
        sa.PrimaryKeyConstraint('id', name='contracts_pkey'),
        sa.UniqueConstraint('application_id', name='contracts_application_id_unique'),
    )
    op.create_index('contracts_student_id_idx', 'contracts', ['student_id'])
    op.create_index('contracts_owner_id_idx', 'contracts', ['owner_id'])

    op.create_table('payments',
        sa.Column('id', sa.UUID(), **UUID_PK),
        sa.Column('contract_id', sa.UUID(), nullable=False),
        sa.Column('kind', sa.String(16), nullable=False),
        sa.Column('label', sa.String(80), nullable=False),
        sa.Column('amount', sa.Integer(), nullable=False),
        sa.Column('currency', currency, server_default=sa.text("'IQD'"), nullable=False),
        sa.Column('due_date', sa.Date(), nullable=False),
        sa.Column('status', sa.String(16), server_default=sa.text("'due'"), nullable=False),
        sa.Column('method', sa.String(24)),
        sa.Column('note', sa.String(300)),
        sa.Column('reported_at', sa.DateTime(timezone=True)),
        sa.Column('paid_at', sa.DateTime(timezone=True)),
        sa.Column('receipt_no', sa.String(32)),
        fk('payments', 'contract_id', 'contracts'),
        sa.CheckConstraint("kind IN ('deposit','rent')", name='payments_kind_check'),
        sa.CheckConstraint("status IN ('due','reported','paid')", name='payments_status_check'),
        sa.PrimaryKeyConstraint('id', name='payments_pkey'),
    )
    op.create_index('payments_contract_id_idx', 'payments', ['contract_id', 'due_date'])

    op.create_table('reviews',
        sa.Column('id', sa.UUID(), **UUID_PK),
        sa.Column('contract_id', sa.UUID(), nullable=False),
        sa.Column('listing_id', sa.UUID(), nullable=False),
        sa.Column('author_id', sa.UUID(), nullable=False),
        sa.Column('target_id', sa.UUID(), nullable=False),
        sa.Column('rating', sa.Integer(), nullable=False),
        sa.Column('comment', sa.String(1000)),
        sa.Column('created_at', sa.DateTime(timezone=True), **NOW),
        fk('reviews', 'contract_id', 'contracts'), fk('reviews', 'listing_id', 'listings'), fk('reviews', 'author_id', 'users'), fk('reviews', 'target_id', 'users'),
        sa.CheckConstraint('rating BETWEEN 1 AND 5', name='reviews_rating_check'),
        sa.PrimaryKeyConstraint('id', name='reviews_pkey'),
    )
    op.create_index('reviews_contract_author_unique', 'reviews', ['contract_id', 'author_id'], unique=True)
    op.create_index('reviews_target_id_idx', 'reviews', ['target_id'])
    op.create_index('reviews_listing_id_idx', 'reviews', ['listing_id'])


def downgrade() -> None:
    for table in ('reviews', 'payments', 'contracts', 'applications', 'viewings'):
        op.drop_table(table)
