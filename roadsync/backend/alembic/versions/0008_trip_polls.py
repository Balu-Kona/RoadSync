"""Add group trip polls."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "0008_trip_polls"
down_revision = "0007_trip_preferences"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "trip_polls",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("trip_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("trips.id"), nullable=False),
        sa.Column("creator_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("question", sa.String(180), nullable=False),
        sa.Column("category", sa.String(30), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "trip_poll_options",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("poll_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("trip_polls.id"), nullable=False),
        sa.Column("label", sa.String(100), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
    )
    op.create_table(
        "trip_poll_responses",
        sa.Column("poll_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("trip_polls.id"), primary_key=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("option_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("trip_poll_options.id"), nullable=False),
    )


def downgrade():
    op.drop_table("trip_poll_responses")
    op.drop_table("trip_poll_options")
    op.drop_table("trip_polls")
