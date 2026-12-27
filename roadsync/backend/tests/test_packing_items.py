from uuid import uuid4

from app import main
from app.schemas import PackingItemCreate


class PackingDb:
    def __init__(self):
        self.added = []

    def get(self, model, identity):
        return None

    def add(self, value):
        self.added.append(value)

    def commit(self):
        pass


def test_create_packing_item_splits_comma_separated_titles(monkeypatch):
    monkeypatch.setattr(main, "require_member", lambda *args: None)
    db = PackingDb()

    main.create_packing_item(
        trip_id=uuid4(),
        payload=PackingItemCreate(title="Sunscreen, beach towel,  snacks "),
        user_id=uuid4(),
        db=db,
    )

    assert [item.title for item in db.added] == ["Sunscreen", "beach towel", "snacks"]
