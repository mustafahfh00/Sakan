"""moderation and roommate indexes

Revision ID: 0003
Revises: 0002
Create Date: 2026-10-10 02:47:35.111191
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0003'
down_revision: str | None = '0002'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_index('reports_status_created_idx', 'reports', ['status', 'created_at'], unique=False)
    op.create_index('reports_target_idx', 'reports', ['target_type', 'target_id'], unique=False)
    op.create_index('roommate_profiles_active_idx', 'roommate_profiles', ['is_active'], unique=False)


def downgrade() -> None:
    op.drop_index('roommate_profiles_active_idx', table_name='roommate_profiles')
    op.drop_index('reports_target_idx', table_name='reports')
    op.drop_index('reports_status_created_idx', table_name='reports')
