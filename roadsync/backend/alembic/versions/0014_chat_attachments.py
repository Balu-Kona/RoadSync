"""Add GIF and meme attachments to trip chat."""

from alembic import op
import sqlalchemy as sa


revision = "0014_chat_attachments"
down_revision = "0013_trip_coordination"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("trip_messages", sa.Column("attachment_path", sa.String(length=500), nullable=True))
    op.add_column("trip_messages", sa.Column("attachment_content_type", sa.String(length=100), nullable=True))


def downgrade():
    op.drop_column("trip_messages", "attachment_content_type")
    op.drop_column("trip_messages", "attachment_path")
