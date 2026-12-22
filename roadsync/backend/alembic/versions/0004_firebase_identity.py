"""Map RoadSync users to Firebase identities."""
from alembic import op
import sqlalchemy as sa

revision = "0004_firebase_identity"
down_revision = "0003_invitation_acceptance"
branch_labels = None
depends_on = None

def upgrade():
    op.add_column("users", sa.Column("firebase_uid", sa.String(128), unique=True))

def downgrade():
    op.drop_column("users", "firebase_uid")
