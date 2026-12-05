"""trust and care: verifications, maintenance requests, photo hashes

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-06 14:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = '0005'
down_revision: str | None = '0004'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID_PK = dict(server_default=sa.text('gen_random_uuid()'), nullable=False)
NOW = dict(server_default=sa.text('now()'), nullable=False)


def fk(owner: str, column: str, table: str, ondelete: str = 'CASCADE') -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint([column], [f'{table}.id'], name=op.f(f'{owner}_{column}_{table}_id_fk'), ondelete=ondelete)


def upgrade() -> None:
    op.add_column('uploaded_photos', sa.Column('content_hash', sa.String(64)))
    op.create_index('uploaded_photos_content_hash_idx', 'uploaded_photos', ['content_hash'])

    op.create_table('verifications',
        sa.Column('id', sa.UUID(), **UUID_PK),
        sa.Column('user_id', sa.UUID(), nullable=False),
        sa.Column('kind', sa.String(16), nullable=False),
        sa.Column('document_url', sa.String(2048), nullable=False),
        sa.Column('note', sa.String(500)),
        sa.Column('status', sa.String(16), server_default=sa.text("'pending'"), nullable=False),
        sa.Column('admin_note', sa.String(500)),
        sa.Column('reviewed_by', sa.UUID()),
        sa.Column('created_at', sa.DateTime(timezone=True), **NOW),
        sa.Column('reviewed_at', sa.DateTime(timezone=True)),
        fk('verifications', 'user_id', 'users'), fk('verifications', 'reviewed_by', 'users', 'SET NULL'),
        sa.CheckConstraint("kind IN ('owner','student')", name='verifications_kind_check'),
        sa.CheckConstraint("status IN ('pending','approved','rejected')", name='verifications_status_check'),
        sa.PrimaryKeyConstraint('id', name='verifications_pkey'),
    )
    op.create_index('verifications_user_id_idx', 'verifications', ['user_id'])
    op.create_index('verifications_status_idx', 'verifications', ['status', 'created_at'])

    op.create_table('maintenance_requests',
        sa.Column('id', sa.UUID(), **UUID_PK),
        sa.Column('contract_id', sa.UUID(), nullable=False),
        sa.Column('listing_id', sa.UUID(), nullable=False),
        sa.Column('author_id', sa.UUID(), nullable=False),
        sa.Column('owner_id', sa.UUID(), nullable=False),
        sa.Column('category', sa.String(16), server_default=sa.text("'other'"), nullable=False),
        sa.Column('title', sa.String(120), nullable=False),
        sa.Column('description', sa.String(1000)),
        sa.Column('photo_url', sa.String(2048)),
        sa.Column('status', sa.String(16), server_default=sa.text("'open'"), nullable=False),
        sa.Column('owner_note', sa.String(500)),
        sa.Column('created_at', sa.DateTime(timezone=True), **NOW),
        sa.Column('updated_at', sa.DateTime(timezone=True), **NOW),
        fk('maintenance_requests', 'contract_id', 'contracts'), fk('maintenance_requests', 'listing_id', 'listings'),
        fk('maintenance_requests', 'author_id', 'users'), fk('maintenance_requests', 'owner_id', 'users'),
        sa.CheckConstraint("category IN ('plumbing','electric','appliance','internet','other')", name='maintenance_category_check'),
        sa.CheckConstraint("status IN ('open','seen','in_progress','fixed')", name='maintenance_status_check'),
        sa.PrimaryKeyConstraint('id', name='maintenance_requests_pkey'),
    )
    op.create_index('maintenance_contract_id_idx', 'maintenance_requests', ['contract_id'])
    op.create_index('maintenance_owner_id_idx', 'maintenance_requests', ['owner_id'])
    op.create_index('maintenance_author_id_idx', 'maintenance_requests', ['author_id'])


def downgrade() -> None:
    op.drop_table('maintenance_requests')
    op.drop_table('verifications')
    op.drop_index('uploaded_photos_content_hash_idx', table_name='uploaded_photos')
    op.drop_column('uploaded_photos', 'content_hash')
