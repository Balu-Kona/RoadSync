from types import SimpleNamespace
from uuid import uuid4

from sqlalchemy.exc import IntegrityError

from app import main
from app.schemas import DevUserCreate


class FakeResult:
    def __init__(self, user):
        self.user = user

    def scalar_one_or_none(self):
        return self.user


class RaceDb:
    def __init__(self, existing_user):
        self.existing_user = existing_user
        self.query_count = 0
        self.rollback_called = False

    def execute(self, statement):
        self.query_count += 1
        return FakeResult(None if self.query_count == 1 else self.existing_user)

    def add(self, user):
        self.pending_user = user

    def commit(self):
        raise IntegrityError("insert", {}, Exception("duplicate firebase uid"))

    def rollback(self):
        self.rollback_called = True

    def refresh(self, user):
        raise AssertionError("The competing request already created this user")


def test_firebase_bootstrap_returns_user_created_by_concurrent_request(monkeypatch):
    existing_user = SimpleNamespace(
        id=uuid4(),
        display_name="Nishant",
        email="nishant@example.com",
    )
    db = RaceDb(existing_user)
    monkeypatch.setattr(main, "verify_id_token", lambda token: {"uid": "firebase-user", "email": existing_user.email})

    response = main.firebase_bootstrap(
        payload=DevUserCreate(display_name="VamoMates User"),
        authorization="Bearer signed-token",
        db=db,
    )

    assert response["user_id"] == existing_user.id
    assert response["display_name"] == "Nishant"
    assert db.rollback_called
