"""listing photos and indexes

Revision ID: 0002
Revises: 0001
Create Date: 2026-10-10 02:01:34.579227
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0002'
down_revision: str | None = '0001'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table('uploaded_photos',
    sa.Column('id', sa.UUID(), server_default=sa.text('gen_random_uuid()'), nullable=False),
    sa.Column('owner_id', sa.UUID(), nullable=False),
    sa.Column('content_type', sa.String(length=32), nullable=False),
    sa.Column('size_bytes', sa.Integer(), nullable=False),
    sa.Column('data', sa.LargeBinary(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['owner_id'], ['users.id'], name=op.f('uploaded_photos_owner_id_users_id_fk'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('uploaded_photos_pkey'))
    )
    op.create_index('uploaded_photos_owner_id_idx', 'uploaded_photos', ['owner_id'], unique=False)
    op.create_index('listing_photos_listing_id_idx', 'listing_photos', ['listing_id', 'sort_order'], unique=False)
    op.create_index('listings_owner_id_idx', 'listings', ['owner_id'], unique=False)


def downgrade() -> None:
    op.drop_index('listings_owner_id_idx', table_name='listings')
    op.drop_index('listing_photos_listing_id_idx', table_name='listing_photos')
    op.drop_index('uploaded_photos_owner_id_idx', table_name='uploaded_photos')
    op.drop_table('uploaded_photos')
