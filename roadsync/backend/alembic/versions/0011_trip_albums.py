"""Add shared trip photo albums."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "0011_trip_albums"
down_revision = "0010_trip_photos"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "trip_albums",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("trip_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("trips.id"), nullable=False),
        sa.Column("creator_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("trip_id", "name"),
    )
    op.add_column("trip_photos", sa.Column("album_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("trip_albums.id")))


def downgrade():
    op.drop_column("trip_photos", "album_id")
    op.drop_table("trip_albums")
