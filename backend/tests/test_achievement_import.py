import os

os.environ.setdefault("BASEROW_URL", "http://example.invalid")
os.environ.setdefault("BASEROW_API_TOKEN", "test")
os.environ.setdefault("APP_USERNAME", "test")
os.environ.setdefault("APP_PASSWORD", "test")
os.environ.setdefault("SESSION_SECRET", "test")

import asyncio

from app.achievement_import import game_url, parse_achievements, slugify
from app.baserow import field_ids as f
from app.routes.achievements import import_achievements

SAMPLE_HTML = """
<ul class="achievement">
  <li class="award">
    <div class="award-details">
      <div class="award-title"><a href="/achievement/x">Landfall</a></div>
      <div class="award-description"><p>Completed the first mission.</p></div>
    </div>
    <div class="award-points"><span>20</span></div>
    <div class="award-average"><span data-tippy-content="Common (24.00 EXP)">84.77% (24.00)</span></div>
  </li>
  <li class="award">
    <div class="award-details">
      <div class="award-title"><a href="/achievement/y">Vidmaster Challenge</a></div>
      <div class="award-description"><p>Do the hard thing.</p></div>
    </div>
    <div class="award-points"><span>0</span></div>
    <div class="award-average"><span data-tippy-content="Very Rare (198.00 EXP)">10.28% (198.00)</span></div>
  </li>
</ul>
"""


def test_slugify():
    assert slugify("Halo 3") == "halo-3"
    assert slugify("007: Quantum of Solace!") == "007-quantum-of-solace"


def test_game_url():
    assert game_url("Halo 3", "Xbox 360") == "https://www.exophase.com/game/halo-3-xbox-360/achievements/"


def test_parse_achievements():
    entries = parse_achievements(SAMPLE_HTML)
    assert len(entries) == 2
    assert entries[0].name == "Landfall"
    assert entries[0].description == "Completed the first mission."
    assert entries[0].points == 20
    assert entries[0].rarity_pct == 84.77
    assert entries[0].rarity_label == "Common"
    assert entries[1].rarity_label == "Very Rare"


class FakeBaserow:
    def __init__(self, game_row, achievement_rows=None):
        self.game_row = game_row
        self.achievement_rows = achievement_rows or []
        self.created: list[dict] = []

    async def get_row(self, table_id, row_id):
        return self.game_row if row_id == self.game_row["id"] else None

    async def list_rows(self, table_id):
        return self.achievement_rows

    async def batch_create_rows(self, table_id, items):
        out = []
        for i, item in enumerate(items):
            row = {"id": 900 + i, **item}
            row[f.A_GAME] = [{"id": gid, "value": ""} for gid in item[f.A_GAME]]
            out.append(row)
        self.created.extend(out)
        return out


def test_import_skips_existing_and_creates_the_rest(monkeypatch):
    game_row = {"id": 1, f.G_TITLE: "Halo 3", f.G_PLATFORM: {"value": "Xbox 360"}}
    existing = {"id": 1, f.A_NAME: "Landfall", f.A_GAME: [{"id": 1}], f.A_UNLOCKED: True,
                f.A_REQUIRED_FOR_MYTHIC: True, f.A_NOTES: ""}
    fake = FakeBaserow(game_row, [existing])
    monkeypatch.setattr("app.routes.achievements.baserow_client", fake)

    async def fake_fetch(title, platform):
        assert title == "Halo 3" and platform == "Xbox 360"
        return parse_achievements(SAMPLE_HTML), "https://www.exophase.com/game/halo-3-xbox-360/achievements/"

    monkeypatch.setattr("app.routes.achievements.fetch_achievements", fake_fetch)

    result = asyncio.run(import_achievements(game_id=1))
    assert result.skipped_existing == 1
    assert len(result.created) == 1
    assert result.created[0].name == "Vidmaster Challenge"
    assert "Very Rare" in fake.created[0][f.A_NOTES]


def test_import_404s_when_game_not_found(monkeypatch):
    fake = FakeBaserow({"id": 1, f.G_TITLE: "Halo 3", f.G_PLATFORM: {"value": "Xbox 360"}})
    monkeypatch.setattr("app.routes.achievements.baserow_client", fake)

    from fastapi import HTTPException
    try:
        asyncio.run(import_achievements(game_id=999))
        assert False, "expected HTTPException"
    except HTTPException as exc:
        assert exc.status_code == 404
