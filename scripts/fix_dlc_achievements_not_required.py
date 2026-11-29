"""One-off correction: flip Required for Mythic to off for DLC/expansion
achievements that were imported before backend/app/achievement_import.py
learned to tell base-game achievements apart from DLC ones using Exophase's
per-group page structure (each game's achievements page lists the base game
as the first <ul class="achievement"> group, with each DLC pack as its own
later group -- see that module's docstring for how this was confirmed).

Re-fetches each already-imported game's Exophase page and, for every existing
achievement whose name matches a non-base-game entry there, flips Required
for Mythic to false if it's currently true. Achievements Exophase doesn't
have anymore (hand-added ones, or games whose page can no longer be found)
are left alone rather than guessed at.

Usage (on the VM, where .env has the real Baserow token):
    cd backend && ./.venv/bin/python ../scripts/fix_dlc_achievements_not_required.py [--dry-run]
"""
import asyncio
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from app.achievement_import import fetch_achievements  # noqa: E402
from app.baserow import field_ids as f  # noqa: E402
from app.baserow.client import baserow_client  # noqa: E402

REQUEST_DELAY_SECONDS = 1.0
BATCH_SIZE = 100


async def main() -> int:
    dry_run = "--dry-run" in sys.argv

    games = await baserow_client.list_rows(f.TABLE_GAMES)
    games_by_id = {g["id"]: g for g in games}
    achievement_rows = await baserow_client.list_rows(f.TABLE_ACHIEVEMENTS)

    by_game: dict[int, list[dict]] = {}
    for row in achievement_rows:
        for link in row.get(f.A_GAME) or []:
            by_game.setdefault(link["id"], []).append(row)

    print(f"{len(by_game)} games have achievements recorded")

    to_flip: list[dict] = []
    not_found = []
    for i, (game_id, rows) in enumerate(sorted(by_game.items())):
        game = games_by_id.get(game_id)
        if not game:
            continue
        title = game.get(f.G_TITLE) or ""
        platform = (game.get(f.G_PLATFORM) or {}).get("value")
        try:
            entries, _ = await fetch_achievements(title, platform)
        except (LookupError, ValueError) as exc:
            not_found.append(title)
            print(f"[{i + 1}/{len(by_game)}] {title}: skipped -- {exc}")
            time.sleep(REQUEST_DELAY_SECONDS)
            continue

        base_by_name = {e.name.strip().lower(): e.base_game for e in entries}
        flips = 0
        for row in rows:
            name = (row.get(f.A_NAME) or "").strip().lower()
            is_base = base_by_name.get(name)
            if is_base is False and row.get(f.A_REQUIRED_FOR_MYTHIC):
                to_flip.append({"id": row["id"], f.A_REQUIRED_FOR_MYTHIC: False})
                flips += 1
        print(f"[{i + 1}/{len(by_game)}] {title}: {flips} DLC achievement(s) to un-flag")
        time.sleep(REQUEST_DELAY_SECONDS)

    print(f"\n{len(to_flip)} achievements to flip to Required for Mythic = false")
    if not_found:
        print(f"{len(not_found)} games couldn't be re-fetched (left untouched): {', '.join(not_found)}")

    if dry_run:
        print("\nDry run, nothing written.")
        return 0
    if not to_flip:
        print("\nNothing to flip.")
        return 0

    for i in range(0, len(to_flip), BATCH_SIZE):
        await baserow_client.batch_update_rows(f.TABLE_ACHIEVEMENTS, to_flip[i : i + BATCH_SIZE])
    print(f"\nDone. Flipped {len(to_flip)} achievements.")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
