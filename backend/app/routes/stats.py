from fastapi import APIRouter, Depends

from app.auth.deps import require_auth
from app.baserow import field_ids as f
from app.baserow.client import baserow_client
from app.schemas import (
    AchievementOut,
    GameOut,
    PlatformMythicStats,
    PlatformStats,
    achievement_row_to_out,
    game_row_to_out,
    mythic_status,
)

router = APIRouter(prefix="/api/stats", tags=["stats"], dependencies=[Depends(require_auth)])


async def _owned_game_ids() -> set[int]:
    """Game ids with at least one Copy row whose Status is Collection."""
    rows = await baserow_client.list_rows(f.TABLE_COPIES)
    owned: set[int] = set()
    for row in rows:
        status = row.get(f.C_STATUS)
        if not status or status["value"] != "Collection":
            continue
        for game in row.get(f.C_GAME) or []:
            owned.add(game["id"])
    return owned


@router.get("/completion", response_model=list[PlatformStats])
async def completion_by_platform():
    rows = await baserow_client.list_rows(f.TABLE_GAMES)
    games = [game_row_to_out(row) for row in rows]
    owned = await _owned_game_ids()

    result = []
    for platform in f.PLATFORM_OPTIONS:
        targeted = [g for g in games if g.platform == platform and g.target]
        owned_count = sum(1 for g in targeted if g.id in owned)
        result.append(PlatformStats(platform=platform, owned=owned_count, total=len(targeted)))
    return result


@router.get("/mythic", response_model=list[PlatformMythicStats])
async def mythic_by_platform():
    """Mythic progress per platform, over the games counted as owned by
    /completion (targeted, with a Collection copy): how many are Mythic and
    how many have required achievements recorded but aren't there yet."""
    rows = await baserow_client.list_rows(f.TABLE_GAMES)
    games = [game_row_to_out(row) for row in rows]
    owned = await _owned_game_ids()

    by_game: dict[int, list[AchievementOut]] = {}
    for row in await baserow_client.list_rows(f.TABLE_ACHIEVEMENTS):
        a = achievement_row_to_out(row)
        if a.game_id is not None:
            by_game.setdefault(a.game_id, []).append(a)

    result = []
    for platform in f.PLATFORM_OPTIONS:
        owned_games = [g for g in games if g.platform == platform and g.target and g.id in owned]
        mythic = in_progress = 0
        for g in owned_games:
            status = mythic_status(g.id, by_game.get(g.id, []))
            if status.achieved:
                mythic += 1
            elif status.required_total > 0:
                in_progress += 1
        result.append(PlatformMythicStats(platform=platform, mythic=mythic, in_progress=in_progress, owned=len(owned_games)))
    return result


@router.get("/missing", response_model=list[GameOut])
async def missing_games(platform: str | None = None):
    """Targeted games with no Collection copy yet."""
    rows = await baserow_client.list_rows(f.TABLE_GAMES)
    games = [game_row_to_out(row) for row in rows]
    owned = await _owned_game_ids()

    missing = [g for g in games if g.target and g.id not in owned]
    if platform:
        missing = [g for g in missing if g.platform == platform]
    return sorted(missing, key=lambda g: g.title.lower())
