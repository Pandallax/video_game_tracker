from fastapi import APIRouter, Depends, HTTPException

from app.achievement_import import fetch_achievements
from app.auth.deps import require_auth
from app.baserow import field_ids as f
from app.baserow.client import BaserowError, baserow_client
from app.schemas import (
    AchievementBatchCreate,
    AchievementBatchResult,
    AchievementCreate,
    AchievementImportResult,
    AchievementOut,
    AchievementUpdate,
    MythicStatus,
    achievement_row_to_out,
    mythic_status,
)

router = APIRouter(prefix="/api/achievements", tags=["achievements"], dependencies=[Depends(require_auth)])

BATCH_SIZE = 100  # Baserow's batch-create endpoint caps a single call at 200 rows


async def _rows_for_game(game_id: int) -> list[dict]:
    rows = await baserow_client.list_rows(f.TABLE_ACHIEVEMENTS)
    return [row for row in rows if any(g.get("id") == game_id for g in (row.get(f.A_GAME) or []))]


@router.get("", response_model=list[AchievementOut])
async def list_achievements(game_id: int):
    rows = await _rows_for_game(game_id)
    return [achievement_row_to_out(row) for row in rows]


@router.get("/mythic-status", response_model=MythicStatus)
async def get_mythic_status(game_id: int):
    rows = await _rows_for_game(game_id)
    achievements = [achievement_row_to_out(row) for row in rows]
    return mythic_status(game_id, achievements)


@router.get("/mythic-status/bulk", response_model=list[MythicStatus])
async def get_mythic_status_bulk():
    """Mythic status for every game with at least one achievement recorded
    (a game with none can never be Mythic, so it's left out)."""
    rows = await baserow_client.list_rows(f.TABLE_ACHIEVEMENTS)
    by_game: dict[int, list[AchievementOut]] = {}
    for row in rows:
        out = achievement_row_to_out(row)
        if out.game_id is not None:
            by_game.setdefault(out.game_id, []).append(out)
    return [mythic_status(game_id, achievements) for game_id, achievements in by_game.items()]


@router.post("/import", response_model=AchievementImportResult, status_code=201)
async def import_achievements(game_id: int):
    """Pre-fill this game's achievement list from Exophase. Entries whose name
    already matches an existing achievement for this game are skipped (not
    overwritten) rather than creating a duplicate. Required for Mythic
    defaults to on for base-game achievements and off for DLC/expansion ones
    (see app/achievement_import.py)."""
    game = await baserow_client.get_row(f.TABLE_GAMES, game_id)
    if game is None:
        raise HTTPException(status_code=404, detail="Game not found")
    title = game.get(f.G_TITLE) or ""
    platform = (game.get(f.G_PLATFORM) or {}).get("value")
    if not platform:
        raise HTTPException(status_code=400, detail="Game has no platform set")

    try:
        entries, source_url = await fetch_achievements(title, platform)
    except (LookupError, ValueError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    existing_names = {a.name.strip().lower() for a in [achievement_row_to_out(r) for r in await _rows_for_game(game_id)]}
    to_create = [e for e in entries if e.name.strip().lower() not in existing_names]

    items = []
    for e in to_create:
        notes = e.description
        if e.rarity_label:
            notes = f"{notes} ({e.rarity_label}, {e.rarity_pct:.1f}%)" if notes else f"{e.rarity_label}, {e.rarity_pct:.1f}%"
        items.append({
            f.A_NAME: e.name,
            f.A_GAME: [game_id],
            f.A_UNLOCKED: False,
            f.A_REQUIRED_FOR_MYTHIC: e.base_game,
            f.A_NOTES: notes,
        })
    created_rows = []
    for i in range(0, len(items), BATCH_SIZE):
        created_rows.extend(await baserow_client.batch_create_rows(f.TABLE_ACHIEVEMENTS, items[i : i + BATCH_SIZE]))

    return AchievementImportResult(
        source_url=source_url,
        created=[achievement_row_to_out(r) for r in created_rows],
        skipped_existing=len(entries) - len(to_create),
    )


@router.post("/batch", response_model=AchievementBatchResult, status_code=201)
async def create_achievements_batch(body: AchievementBatchCreate):
    """Add several achievements to one game at once (the "Add achievements"
    dialog). Blank names are ignored; a name that already exists for this
    game -- or repeats earlier in the same batch -- is skipped (case- and
    whitespace-insensitive) rather than creating a duplicate."""
    game = await baserow_client.get_row(f.TABLE_GAMES, body.game_id)
    if game is None:
        raise HTTPException(status_code=404, detail="Game not found")

    seen = {a.name.strip().lower() for a in [achievement_row_to_out(r) for r in await _rows_for_game(body.game_id)]}
    items: list[dict] = []
    skipped: list[str] = []
    for a in body.achievements:
        name = a.name.strip()
        if not name:
            continue
        key = name.lower()
        if key in seen:
            skipped.append(name)
            continue
        seen.add(key)
        items.append({
            f.A_NAME: name,
            f.A_GAME: [body.game_id],
            f.A_UNLOCKED: a.unlocked,
            f.A_REQUIRED_FOR_MYTHIC: a.required_for_mythic,
            f.A_NOTES: a.notes.strip(),
        })

    created_rows = []
    for i in range(0, len(items), BATCH_SIZE):
        created_rows.extend(await baserow_client.batch_create_rows(f.TABLE_ACHIEVEMENTS, items[i : i + BATCH_SIZE]))
    return AchievementBatchResult(
        created=[achievement_row_to_out(r) for r in created_rows],
        skipped_existing=skipped,
    )


@router.post("", response_model=AchievementOut, status_code=201)
async def create_achievement(body: AchievementCreate):
    values = {
        f.A_NAME: body.name,
        f.A_GAME: [body.game_id],
        f.A_UNLOCKED: body.unlocked,
        f.A_REQUIRED_FOR_MYTHIC: body.required_for_mythic,
        f.A_NOTES: body.notes,
    }
    row = await baserow_client.create_row(f.TABLE_ACHIEVEMENTS, values)
    return achievement_row_to_out(row)


@router.patch("/{achievement_id}", response_model=AchievementOut)
async def update_achievement(achievement_id: int, body: AchievementUpdate):
    values: dict = {}
    if body.name is not None:
        values[f.A_NAME] = body.name
    if body.unlocked is not None:
        values[f.A_UNLOCKED] = body.unlocked
    if body.required_for_mythic is not None:
        values[f.A_REQUIRED_FOR_MYTHIC] = body.required_for_mythic
    if body.notes is not None:
        values[f.A_NOTES] = body.notes

    try:
        row = await baserow_client.update_row(f.TABLE_ACHIEVEMENTS, achievement_id, values)
    except BaserowError as exc:
        if exc.status_code == 404:
            raise HTTPException(status_code=404, detail="Achievement not found") from exc
        raise
    return achievement_row_to_out(row)


@router.delete("/{achievement_id}", status_code=204)
async def delete_achievement(achievement_id: int):
    try:
        await baserow_client.delete_row(f.TABLE_ACHIEVEMENTS, achievement_id)
    except BaserowError as exc:
        if exc.status_code == 404:
            raise HTTPException(status_code=404, detail="Achievement not found") from exc
        raise
