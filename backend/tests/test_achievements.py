import os

os.environ.setdefault("BASEROW_URL", "http://example.invalid")
os.environ.setdefault("BASEROW_API_TOKEN", "test")
os.environ.setdefault("APP_USERNAME", "test")
os.environ.setdefault("APP_PASSWORD", "test")
os.environ.setdefault("SESSION_SECRET", "test")

import asyncio

from app.baserow import field_ids as f
from app.routes.achievements import get_mythic_status_bulk
from app.schemas import AchievementOut, mythic_status


def make(unlocked, required):
    return AchievementOut(id=1, name="x", game_id=1, unlocked=unlocked, required_for_mythic=required, notes="")


def test_mythic_achieved_when_all_required_unlocked():
    status = mythic_status(1, [make(True, True), make(True, True), make(False, False)])
    assert status.achieved is True
    assert status.required_total == 2
    assert status.required_unlocked == 2
    assert status.total == 3
    assert status.unlocked == 2


def test_mythic_not_achieved_with_locked_required():
    status = mythic_status(1, [make(True, True), make(False, True)])
    assert status.achieved is False
    assert status.required_unlocked == 1


def test_mythic_not_achieved_with_no_required_achievements():
    status = mythic_status(1, [make(True, False), make(False, False)])
    assert status.achieved is False
    assert status.required_total == 0


def test_mythic_with_no_achievements():
    status = mythic_status(1, [])
    assert status.achieved is False
    assert status.total == 0


def row(game_id, unlocked, required):
    return {"id": 1, f.A_NAME: "x", f.A_GAME: [{"id": game_id}], f.A_UNLOCKED: unlocked,
            f.A_REQUIRED_FOR_MYTHIC: required, f.A_NOTES: ""}


def test_bulk_status_groups_by_game_and_skips_gameless_rows(monkeypatch):
    rows = [
        row(1, True, True),
        row(1, True, True),
        row(2, False, True),
        {"id": 2, f.A_NAME: "orphan", f.A_GAME: [], f.A_UNLOCKED: True, f.A_REQUIRED_FOR_MYTHIC: True, f.A_NOTES: ""},
    ]

    async def fake_list_rows(table_id):
        return rows

    monkeypatch.setattr("app.routes.achievements.baserow_client.list_rows", fake_list_rows)

    result = asyncio.run(get_mythic_status_bulk())
    by_game = {s.game_id: s for s in result}
    assert set(by_game) == {1, 2}
    assert by_game[1].achieved is True
    assert by_game[2].achieved is False
