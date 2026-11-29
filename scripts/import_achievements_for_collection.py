"""Batch-import achievement lists from Exophase (see backend/app/achievement_import.py)
for every game currently in your collection, instead of clicking "Import from
Exophase" on each game's Achievements page one at a time.

"In your collection" means a game with at least one Copy in Collection or
For Sale status (matches the Collection page's own definition -- Sold copies
don't count). Skips:
  - OG Xbox games entirely -- the original Xbox predates Microsoft's
    Achievements/Gamerscore system (introduced with Xbox 360), so there's
    nothing on Exophase to import for that platform.
  - Games that already have at least one achievement recorded, so re-running
    this later only picks up newly-added games.

Games Exophase has no page for (title/slug mismatch) are reported at the end
rather than silently skipped -- add those by hand on the game's Achievements
page, or fix the title and re-run.

Usage (on the VM, where .env has the real Baserow token):
    cd backend && ./.venv/bin/python ../scripts/import_achievements_for_collection.py [--dry-run]
"""
import asyncio
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from fastapi import HTTPException  # noqa: E402

from app.baserow import field_ids as f  # noqa: E402
from app.baserow.client import BaserowError, baserow_client  # noqa: E402
from app.routes.achievements import import_achievements  # noqa: E402

SKIP_PLATFORMS = {"OG Xbox"}
REQUEST_DELAY_SECONDS = 1.0


async def main() -> int:
    dry_run = "--dry-run" in sys.argv

    copies = await baserow_client.list_rows(f.TABLE_COPIES)
    games = await baserow_client.list_rows(f.TABLE_GAMES)
    games_by_id = {g["id"]: g for g in games}

    owned_ids: set[int] = set()
    for c in copies:
        status = (c.get(f.C_STATUS) or {}).get("value")
        if status not in ("Collection", "For Sale"):
            continue
        for link in c.get(f.C_GAME) or []:
            owned_ids.add(link["id"])

    achievement_rows = await baserow_client.list_rows(f.TABLE_ACHIEVEMENTS)
    has_achievements = {link["id"] for a in achievement_rows for link in (a.get(f.A_GAME) or [])}

    targets = []
    skipped_platform = 0
    skipped_has_achievements = 0
    for gid in sorted(owned_ids):
        game = games_by_id.get(gid)
        if not game:
            continue
        platform = (game.get(f.G_PLATFORM) or {}).get("value")
        if platform in SKIP_PLATFORMS:
            skipped_platform += 1
            continue
        if gid in has_achievements:
            skipped_has_achievements += 1
            continue
        targets.append(game)

    print(f"{len(owned_ids)} owned games total")
    print(f"  {skipped_platform} skipped (no Achievements system on that platform)")
    print(f"  {skipped_has_achievements} skipped (already have achievements recorded)")
    print(f"  {len(targets)} to import")

    if dry_run:
        for g in targets:
            print(f"  would import: {g.get(f.G_TITLE)} ({(g.get(f.G_PLATFORM) or {}).get('value')})")
        print("\nDry run, nothing written.")
        return 0

    created_total = 0
    not_found = []
    for i, game in enumerate(targets):
        title = game.get(f.G_TITLE) or ""
        platform = (game.get(f.G_PLATFORM) or {}).get("value")
        try:
            result = await import_achievements(game_id=game["id"])
            created_total += len(result.created)
            print(f"[{i + 1}/{len(targets)}] {title} ({platform}): +{len(result.created)} achievements")
        except HTTPException as exc:
            not_found.append(f"{title} ({platform})")
            print(f"[{i + 1}/{len(targets)}] {title} ({platform}): not found -- {exc.detail}")
        except BaserowError as exc:
            not_found.append(f"{title} ({platform})")
            print(f"[{i + 1}/{len(targets)}] {title} ({platform}): Baserow error, skipped -- {exc}")
        time.sleep(REQUEST_DELAY_SECONDS)

    print(f"\nDone. Created {created_total} achievements across {len(targets) - len(not_found)} games.")
    if not_found:
        print(f"\n{len(not_found)} games Exophase has no page for -- add manually or fix the title and re-run:")
        for t in not_found:
            print(f"  {t}")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
