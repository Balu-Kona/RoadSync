"""Add trip chat and stop proposals."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql
revision = "0005_collaboration"
down_revision = "0004_firebase_identity"
branch_labels = None
depends_on = None
def upgrade():
    op.create_table("trip_messages", sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True), sa.Column("trip_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("trips.id"), nullable=False), sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False), sa.Column("body", sa.String(1000), nullable=False), sa.Column("created_at", sa.DateTime(timezone=True), nullable=False))
    op.create_table("stop_proposals", sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True), sa.Column("trip_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("trips.id"), nullable=False), sa.Column("proposer_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False), sa.Column("title", sa.String(160), nullable=False), sa.Column("category", sa.String(30), nullable=False), sa.Column("status", sa.String(20), nullable=False), sa.Column("created_at", sa.DateTime(timezone=True), nullable=False))
    op.create_table("stop_votes", sa.Column("proposal_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("stop_proposals.id"), primary_key=True), sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id"), primary_key=True), sa.Column("vote", sa.String(10), nullable=False), sa.UniqueConstraint("proposal_id", "user_id"))
def downgrade():
    op.drop_table("stop_votes"); op.drop_table("stop_proposals"); op.drop_table("trip_messages")
