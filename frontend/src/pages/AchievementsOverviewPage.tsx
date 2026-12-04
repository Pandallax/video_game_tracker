import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { listGames, type Game } from '../api/games'
import { getMythicStatusBulk, type AchievementBatchResult, type MythicStatus } from '../api/achievements'
import { listCopies } from '../api/copies'
import { AddAchievementsDialog } from '../components/AddAchievementsDialog'
import { Cover } from '../components/Cover'
import { MythicIcon } from '../components/MythicIcon'

interface Row {
  game: Game
  status: MythicStatus
}

const OWNED_STATUSES = new Set(['Collection', 'For Sale'])

/** Achievements → overview: every game with at least one achievement recorded,
 * its unlock progress and Mythic status, linking through to that game's
 * Achievements page (Game List → Achievements) to record more. Also a
 * "pick a game for Mythic" roulette over owned games that aren't there yet. */
export function AchievementsOverviewPage() {
  const [games, setGames] = useState<Game[]>([])
  const [statuses, setStatuses] = useState<MythicStatus[]>([])
  const [ownedGameIds, setOwnedGameIds] = useState<Set<number>>(new Set())
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [picked, setPicked] = useState<Game | null>(null)
  const [adding, setAdding] = useState(false)
  const [addedMessage, setAddedMessage] = useState<{ game: Game; text: string } | null>(null)

  useEffect(() => {
    setLoading(true)
    Promise.all([listGames(), getMythicStatusBulk(), listCopies()])
      .then(([g, s, copies]) => {
        setGames(g)
        setStatuses(s)
        setOwnedGameIds(
          new Set(
            copies
              .filter((c) => c.status && OWNED_STATUSES.has(c.status) && c.game_id != null)
              .map((c) => c.game_id as number),
          ),
        )
      })
      .finally(() => setLoading(false))
  }, [])

  const handleAdded = (game: Game, result: AchievementBatchResult) => {
    setAdding(false)
    const n = result.created.length
    const skipped = result.skipped_existing.length
    setAddedMessage({
      game,
      text:
        (n ? `Added ${n} achievement${n === 1 ? '' : 's'} to ${game.title}` : `Nothing new added to ${game.title}`) +
        (skipped ? ` (${skipped} already there, skipped: ${result.skipped_existing.join(', ')})` : '') +
        '.',
    })
    getMythicStatusBulk().then(setStatuses)
    // A game added here might not be in the list we loaded (e.g. created since).
    if (!games.some((g) => g.id === game.id)) setGames((gs) => [...gs, game])
  }

  const gameById = useMemo(() => new Map(games.map((g) => [g.id, g])), [games])

  const achievedIds = useMemo(
    () => new Set(statuses.filter((s) => s.achieved).map((s) => s.game_id)),
    [statuses],
  )

  const mythicPool = useMemo(
    () =>
      [...ownedGameIds]
        .filter((id) => !achievedIds.has(id))
        .map((id) => gameById.get(id))
        .filter((g): g is Game => !!g)
        .sort((a, b) => a.title.localeCompare(b.title)),
    [ownedGameIds, achievedIds, gameById],
  )

  const pickRandom = () => {
    if (mythicPool.length === 0) return
    setPicked(mythicPool[Math.floor(Math.random() * mythicPool.length)])
  }

  const rows: Row[] = useMemo(
    () =>
      statuses
        .map((status) => {
          const game = gameById.get(status.game_id)
          return game ? { game, status } : null
        })
        .filter((r): r is Row => r !== null)
        .sort((a, b) => a.game.title.localeCompare(b.game.title)),
    [statuses, gameById],
  )

  const search_ = search.trim().toLowerCase()
  const shown = rows.filter(
    (r) =>
      !search_ ||
      r.game.title.toLowerCase().includes(search_) ||
      (r.game.platform ?? '').toLowerCase().includes(search_),
  )

  const totals = rows.reduce(
    (acc, r) => ({
      unlocked: acc.unlocked + r.status.unlocked,
      total: acc.total + r.status.total,
      mythicAchieved: acc.mythicAchieved + (r.status.achieved ? 1 : 0),
      mythicTracked: acc.mythicTracked + (r.status.required_total > 0 ? 1 : 0),
    }),
    { unlocked: 0, total: 0, mythicAchieved: 0, mythicTracked: 0 },
  )
  const overallPct = totals.total > 0 ? Math.round((totals.unlocked / totals.total) * 100) : 0

  return (
    <div>
      <div className="page-header">
        <h2>Achievements</h2>
        <button onClick={() => setAdding(true)}>+ Add achievements</button>
      </div>
      {addedMessage && (
        <p className="muted">
          {addedMessage.text} <Link to={`/games/${addedMessage.game.id}/achievements`}>Open its achievements →</Link>
        </p>
      )}
      {adding && <AddAchievementsDialog onAdded={handleAdded} onClose={() => setAdding(false)} />}

      <div className="scan-result achievements-summary">
        <div className="stat-block">
          <span className="muted">Achievements unlocked</span>
          <span className="stat-value">
            {totals.unlocked} / {totals.total}{' '}
            <span className="muted" style={{ fontSize: '0.9rem', fontWeight: 400 }}>
              ({overallPct}%)
            </span>
          </span>
        </div>
        <div className="stat-block">
          <span className="muted">Mythic achieved</span>
          <span className="stat-value">
            {totals.mythicAchieved} / {totals.mythicTracked} game{totals.mythicTracked === 1 ? '' : 's'}
          </span>
        </div>
        <div className="stat-block">
          <span className="muted">Games tracked</span>
          <span className="stat-value">{rows.length}</span>
        </div>
      </div>

      {!loading && (
        <div className="scan-result mythic-roulette">
          <h3>🎲 Pick a game for Mythic</h3>
          {mythicPool.length === 0 ? (
            <p className="muted">
              {ownedGameIds.size === 0
                ? 'No owned games yet — add some copies first.'
                : 'Every owned game already has Mythic achieved. Nothing left to pick!'}
            </p>
          ) : (
            <>
              <p className="muted">
                {mythicPool.length} owned game{mythicPool.length === 1 ? '' : 's'} not at Mythic yet
              </p>
              {picked && (
                <div className="mythic-pick-result">
                  <Cover url={picked.cover_url} title={picked.title} size="thumb" />
                  <div className="mythic-pick-info">
                    <div className="game-card-title">{picked.title}</div>
                    <div className="muted">{picked.platform}</div>
                  </div>
                  <Link to={`/games/${picked.id}/achievements`}>
                    <button>Go record achievements</button>
                  </Link>
                </div>
              )}
              <button className={picked ? 'secondary-button' : ''} onClick={pickRandom}>
                {picked ? 'Pick again' : 'Pick a game'}
              </button>
            </>
          )}
        </div>
      )}

      <div className="filter-row">
        <div className="filter-group">
          <input
            type="search"
            className="search-input"
            placeholder="Search games or platform…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setSearch('')}
            aria-label="Search tracked games"
          />
          <span className="muted result-count">
            {shown.length} of {rows.length}
          </span>
        </div>
      </div>

      {loading ? (
        <p>Loading...</p>
      ) : rows.length === 0 ? (
        <p className="muted">
          No achievements recorded yet. Use “+ Add achievements” above, or import a list from Exophase on a game's
          Achievements page (Game List → Achievements).
        </p>
      ) : shown.length === 0 ? (
        <p className="muted">No games match “{search}”.</p>
      ) : (
        <div className="game-card-grid">
          {shown.map(({ game, status }) => {
            const pct = status.total > 0 ? Math.round((status.unlocked / status.total) * 100) : 0
            return (
              <div key={game.id} className="game-card">
                <div className="cover-wrap">
                  <Cover url={game.cover_url} title={game.title} />
                  {status.achieved && (
                    <MythicIcon className="mythic-badge mythic-badge-card" title="Mythic achieved" />
                  )}
                </div>
                <div className="game-card-body">
                  <div className="game-card-title" title={game.title}>
                    {game.title}
                  </div>
                  <div className="game-card-meta">
                    <span>{game.platform}</span>
                  </div>
                  <div className="achievement-progress">
                    <div className="achievement-progress-bar">
                      <div className="achievement-progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                    <span>
                      {status.unlocked} / {status.total} unlocked ({pct}%)
                    </span>
                  </div>
                  <div className={`muted mythic-progress-line${status.achieved ? ' mythic-achieved-line' : ''}`}>
                    {status.required_total === 0
                      ? 'Mythic: not tracked'
                      : status.achieved
                        ? '👑 Mythic achieved'
                        : `Mythic: ${status.required_unlocked} / ${status.required_total} required`}
                  </div>
                  <div className="game-card-actions">
                    <Link to={`/games/${game.id}/achievements`}>
                      <button>Record achievements</button>
                    </Link>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
