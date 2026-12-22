from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import HTTPException

from app import deps


class FakeResult:
    def __init__(self, user):
        self.user = user

    def scalar_one_or_none(self):
        return self.user


class FakeDb:
    def __init__(self, user):
        self.user = user

    def execute(self, statement):
        return FakeResult(self.user)


def test_current_user_id_uses_verified_firebase_identity(monkeypatch):
    user_id = uuid4()
    monkeypatch.setattr(deps, "verify_id_token", lambda token: {"uid": "firebase-user"})

    result = deps.current_user_id(
        authorization="Bearer signed-token",
        db=FakeDb(SimpleNamespace(id=user_id)),
    )

    assert result == user_id


def test_current_user_id_rejects_missing_bearer_token():
    with pytest.raises(HTTPException) as error:
        deps.current_user_id(authorization=None, db=FakeDb(None))

    assert error.value.status_code == 401


def test_current_user_id_rejects_uninitialized_firebase_account(monkeypatch):
    monkeypatch.setattr(deps, "verify_id_token", lambda token: {"uid": "firebase-user"})

    with pytest.raises(HTTPException) as error:
        deps.current_user_id(authorization="Bearer signed-token", db=FakeDb(None))

    assert error.value.status_code == 401
