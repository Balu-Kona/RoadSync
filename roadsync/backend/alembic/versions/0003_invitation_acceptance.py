"""Track invitation acceptance."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0003_invitation_acceptance"
down_revision = "0002_vehicle_locations"
branch_labels = None
depends_on = None

def upgrade():
    op.add_column("invitations", sa.Column("accepted_by_user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id")))
    op.add_column("invitations", sa.Column("accepted_at", sa.DateTime(timezone=True)))

def downgrade():
    op.drop_column("invitations", "accepted_at")
    op.drop_column("invitations", "accepted_by_user_id")
