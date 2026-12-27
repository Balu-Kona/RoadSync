"""Store selected GIF library URLs for trip chat."""

from alembic import op
import sqlalchemy as sa


revision = "0015_chat_external_media"
down_revision = "0014_chat_attachments"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("trip_messages", sa.Column("attachment_external_url", sa.String(length=1000), nullable=True))


def downgrade():
    op.drop_column("trip_messages", "attachment_external_url")
