"""Add lightweight reactions to trip photos."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "0012_trip_photo_reactions"
down_revision = "0011_trip_albums"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "trip_photo_reactions",
        sa.Column("photo_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("trip_photos.id"), primary_key=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("emoji", sa.String(20), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade():
    op.drop_table("trip_photo_reactions")
