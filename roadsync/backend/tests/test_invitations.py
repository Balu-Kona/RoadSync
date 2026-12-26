from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4

from app import main
from app.schemas import JoinTrip


class FakeResult:
    def __init__(self, value):
        self.value = value

    def scalar_one_or_none(self):
        return self.value


class InvitationDb:
    def __init__(self, invite):
        self.invite = invite
        self.added = []

    def execute(self, statement):
        return FakeResult(self.invite)

    def get(self, model, identity):
        return None

    def add(self, value):
        self.added.append(value)

    def commit(self):
        pass


def test_reusable_invitation_allows_another_member_to_join():
    trip_id = uuid4()
    second_user_id = uuid4()
    invite = SimpleNamespace(
        trip_id=trip_id,
        expires_at=datetime.now(timezone.utc) + timedelta(days=1),
        accepted_by_user_id=uuid4(),
        accepted_at=datetime.now(timezone.utc),
    )
    db = InvitationDb(invite)

    response = main.join_trip(JoinTrip(invite_code="shared-link"), user_id=second_user_id, db=db)

    assert response == {"trip_id": str(trip_id), "joined": True}
    assert len(db.added) == 1
    assert db.added[0].user_id == second_user_id
