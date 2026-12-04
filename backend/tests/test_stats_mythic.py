import os

os.environ.setdefault("BASEROW_URL", "http://example.invalid")
os.environ.setdefault("BASEROW_API_TOKEN", "test")
os.environ.setdefault("APP_USERNAME", "test")
os.environ.setdefault("APP_PASSWORD", "test")
os.environ.setdefault("SESSION_SECRET", "test")

import asyncio
from types import SimpleNamespace

from app.baserow import field_ids as f
from app.routes import stats


def ach(game_id, unlocked, required):
    return {"id": 1, f.A_NAME: "x", f.A_GAME: [{"id": game_id}], f.A_UNLOCKED: unlocked,
            f.A_REQUIRED_FOR_MYTHIC: required, f.A_NOTES: ""}


def test_mythic_by_platform_counts_owned_targeted_games(monkeypatch):
    games = [
        SimpleNamespace(id=1, platform="Xbox 360", target=True),   # owned, Mythic
        SimpleNamespace(id=2, platform="Xbox 360", target=True),   # owned, in progress
        SimpleNamespace(id=3, platform="Xbox 360", target=True),   # owned, no achievements yet
        SimpleNamespace(id=4, platform="Xbox 360", target=True),   # not owned (Mythic ignored)
        SimpleNamespace(id=5, platform="Xbox 360", target=False),  # owned but not targeted
        SimpleNamespace(id=6, platform="OG Xbox", target=True),    # owned, only optional achievements
    ]
    achievements = [
        ach(1, True, True), ach(1, False, False),
        ach(2, True, True), ach(2, False, True),
        ach(4, True, True),
        ach(5, True, True),
        ach(6, True, False),
    ]

    async def fake_list_rows(table_id):
        return games if table_id == f.TABLE_GAMES else achievements

    async def fake_owned():
        return {1, 2, 3, 5, 6}

    monkeypatch.setattr(stats.baserow_client, "list_rows", fake_list_rows)
    monkeypatch.setattr(stats, "game_row_to_out", lambda g: g)
    monkeypatch.setattr(stats, "_owned_game_ids", fake_owned)

    by_platform = {s.platform: s for s in asyncio.run(stats.mythic_by_platform())}
    assert set(by_platform) == set(f.PLATFORM_OPTIONS)
    x360 = by_platform["Xbox 360"]
    assert (x360.mythic, x360.in_progress, x360.owned) == (1, 1, 3)
    og = by_platform["OG Xbox"]
    assert (og.mythic, og.in_progress, og.owned) == (0, 0, 1)
