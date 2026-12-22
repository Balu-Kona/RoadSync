"""Add per-member trip preferences."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "0007_trip_preferences"
down_revision = "0006_trip_planning_and_expenses"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "trip_preferences",
        sa.Column("trip_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("trips.id"), primary_key=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("travel_group", sa.String(30), nullable=False),
        sa.Column("pace", sa.String(30), nullable=False),
        sa.Column("interests", sa.JSON(), nullable=False),
        sa.Column("food_preferences", sa.String(300), nullable=True),
        sa.Column("budget", sa.String(30), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade():
    op.drop_table("trip_preferences")
