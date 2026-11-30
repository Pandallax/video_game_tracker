import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { estimateValue, getGame, listGames, PLATFORMS, type Game, type Platform } from '../api/games'
import { getMythicStatusBulk } from '../api/achievements'
import { Cover } from '../components/Cover'
import { MythicIcon } from '../components/MythicIcon'
import { GamePicker } from '../components/GamePicker'
import { CopyDetailsForm, detailsToValues, emptyDetails, type CopyDetails } from '../components/CopyDetailsForm'
import { EditCopyDialog } from '../components/EditCopyDialog'
import {
  createCopy,
  deleteCopy,
  deleteCopyPhoto,
  listCopies,
  updateCopy,
  uploadCopyPhoto,
  STATUSES,
  type Copy,
  type CopyStatus,
} from '../api/copies'

type Filter = '' | CopyStatus | 'needs'
type ViewMode = 'table' | 'cards'
const VIEW_STORAGE_KEY = 'copies-view'

const loadView = (): ViewMode => {
  try {
    return localStorage.getItem(VIEW_STORAGE_KEY) === 'cards' ? 'cards' : 'table'
  } catch {
    return 'table'
  }
}

export function CopiesPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const preselectGameId = searchParams.get('game')
  const editParam = searchParams.get('edit')

  const [copies, setCopies] = useState<Copy[]>([])
  const [games, setGames] = useState<Game[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<Filter>(searchParams.get('filter') === 'needs' ? 'needs' : '')
  const [searchInput, setSearchInput] = useState('')
  const [consoleFilter, setConsoleFilter] = useState('')
  const [view, setView] = useState<ViewMode>(loadView)
  const [mythicByGame, setMythicByGame] = useState<Map<number, boolean>>(new Map())
  const [uploadingId, setUploadingId] = useState<number | null>(null)
  const [photoError, setPhotoError] = useState('')
  const [editing, setEditing] = useState<Copy | null>(null)

  // Add-a-copy state
  const [platform, setPlatform] = useState<Platform | null>(null)
  const [game, setGame] = useState<Game | null>(null)
  const [details, setDetails] = useState<CopyDetails>(() => emptyDetails())
  const [copyId, setCopyId] = useState('')
  const [status, setStatus] = useState<'' | CopyStatus>('')
  const [adding, setAdding] = useState(false)
  const [addError, setAddError] = useState('')
  const [lastAdded, setLastAdded] = useState<Copy | null>(null)
  const addPanelRef = useRef<HTMLElement>(null)

  const gameById = useMemo(() => new Map(games.map((g) => [g.id, g])), [games])

  const refresh = useCallback(() => listCopies().then(setCopies), [])

  useEffect(() => {
    listGames().then(setGames)
    refresh().finally(() => setLoading(false))
    getMythicStatusBulk()
      .then((statuses) => setMythicByGame(new Map(statuses.map((s) => [s.game_id, s.achieved]))))
      .catch(() => undefined)
  }, [refresh])

  const changeView = (next: ViewMode) => {
    setView(next)
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, next)
    } catch {
      // Storage unavailable (private window etc.): the choice just isn't remembered.
    }
  }

  // Arriving from a UPC scan: start with that game selected.
  useEffect(() => {
    if (!preselectGameId) return
    getGame(Number(preselectGameId))
      .then((g) => {
        if (g.platform) setPlatform(g.platform)
        setGame(g)
        addPanelRef.current?.scrollIntoView({ behavior: 'smooth' })
      })
      .catch(() => undefined)
  }, [preselectGameId])

  // Arriving from the Dashboard's "needs attention" list: open that copy.
  useEffect(() => {
    if (!editParam || loading) return
    const copy = copies.find((c) => c.id === Number(editParam))
    if (copy) setEditing(copy)
  }, [editParam, loading, copies])

  const closeEditor = useCallback(() => {
    setEditing(null)
    if (searchParams.has('edit')) {
      const next = new URLSearchParams(searchParams)
      next.delete('edit')
      setSearchParams(next, { replace: true })
    }
  }, [searchParams, setSearchParams])

  const ownedOfGame = game ? copies.filter((c) => c.game_id === game.id) : []
  const autoStatus: CopyStatus = ownedOfGame.some((c) => c.status === 'Collection') ? 'For Sale' : 'Collection'

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault()
    if (!game) return
    const values = detailsToValues(details)
    if (typeof values === 'string') {
      setAddError(values)
      return
    }
    setAdding(true)
    setAddError('')
    try {
      const created = await createCopy({
        game_id: game.id,
        copy_id: copyId.trim() || undefined,
        status: status || undefined,
        ...values,
        purchased_from: values.purchased_from ?? '',
        location: values.location ?? '',
        notes: values.notes ?? '',
      })
      setLastAdded(created)
      setCopies((prev) => [...prev, created])
      // Ready for the next one: keep platform, date, source and location.
      setGame(null)
      setCopyId('')
      setStatus('')
      setDetails((prev) =>
        emptyDetails({ purchase_date: prev.purchase_date, purchased_from: prev.purchased_from, location: prev.location }),
      )
      if (preselectGameId) {
        const next = new URLSearchParams(searchParams)
        next.delete('game')
        setSearchParams(next, { replace: true })
      }
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Could not add the copy')
    } finally {
      setAdding(false)
    }
  }

  const replaceCopy = (updated: Copy) => setCopies((prev) => prev.map((c) => (c.id === updated.id ? updated : c)))

  const handleStatusChange = async (copy: Copy, next: CopyStatus) => {
    replaceCopy(await updateCopy(copy.id, { status: next }))
  }

  const handlePhotoUpload = async (copy: Copy, file: File | undefined) => {
    if (!file) return
    setPhotoError('')
    setUploadingId(copy.id)
    try {
      replaceCopy(await uploadCopyPhoto(copy.id, file))
    } catch (err) {
      setPhotoError(`${copy.copy_id}: ${err instanceof Error ? err.message : 'upload failed'}`)
    } finally {
      setUploadingId(null)
    }
  }

  const handlePhotoRemove = async (copy: Copy) => {
    if (!window.confirm(`Remove the photo for ${copy.copy_id}?`)) return
    replaceCopy(await deleteCopyPhoto(copy.id))
  }

  const handleDelete = async (copy: Copy) => {
    if (!window.confirm(`Delete ${copy.copy_id} (${copy.game_title})?`)) return
    await deleteCopy(copy.id)
    setCopies((prev) => prev.filter((c) => c.id !== copy.id))
  }

  const formatValue = (copy: Copy) => {
    const g = copy.game_id != null ? gameById.get(copy.game_id) : undefined
    const value = g ? estimateValue(g.prices, copy) : null
    return value != null ? `$${value.toFixed(2)}` : '—'
  }

  const needsCount = copies.filter((c) => c.needs_price || (c.needs_condition && c.status !== 'Sold')).length
  const search = searchInput.trim().toLowerCase()
  const copyConsole = (c: Copy) => (c.game_id != null ? gameById.get(c.game_id)?.platform : null) ?? c.platform
  const consoleCounts = new Map<string, number>()
  for (const c of copies) {
    const p = copyConsole(c)
    if (p) consoleCounts.set(p, (consoleCounts.get(p) ?? 0) + 1)
  }
  const shown = copies
    .filter((c) => !consoleFilter || copyConsole(c) === consoleFilter)
    .filter((c) =>
      filter === 'needs'
        ? c.needs_price || (c.needs_condition && c.status !== 'Sold')
        : filter
          ? c.status === filter
          : true,
    )
    .filter(
      (c) =>
        !search ||
        c.game_title?.toLowerCase().includes(search) ||
        c.copy_id.toLowerCase().includes(search) ||
        c.platform?.toLowerCase().includes(search) ||
        c.location.toLowerCase().includes(search),
    )
    .sort((a, b) => b.id - a.id)

  const mythicAchieved = (c: Copy) => c.game_id != null && mythicByGame.get(c.game_id) === true

  /** Box art (or the copy's own photo) with a Mythic badge overlaid when earned. */
  const copyCover = (c: Copy, size: 'thumb' | 'card', withRemove: boolean) => (
    <div className="cover-wrap">
      <Cover
        url={c.photo_url ?? (c.game_id != null ? gameById.get(c.game_id)?.cover_url : null)}
        title={c.game_title ?? ''}
        size={size}
      />
      {mythicAchieved(c) && <MythicIcon className={`mythic-badge mythic-badge-${size}`} title="Mythic achieved" />}
      {withRemove && c.photo_url && (
        <button className="link-button cover-remove" onClick={() => handlePhotoRemove(c)} title="Remove photo">
          ×
        </button>
      )}
    </div>
  )

  return (
    <div>
      <h2>Owned Copies</h2>

      <section className="add-copy-panel" ref={addPanelRef}>
        <h3>Add a copy</h3>
        <form onSubmit={handleAdd}>
          <GamePicker
            platform={platform}
            onPlatform={setPlatform}
            game={game}
            onGame={(g) => {
              setGame(g)
              setAddError('')
            }}
          />

          {game && (
            <div className="picker-step">
              <span className="step-label">3. Details</span>
              {ownedOfGame.length > 0 && (
                <p className="muted owned-note">
                  You already have {ownedOfGame.length} cop{ownedOfGame.length === 1 ? 'y' : 'ies'} of this game (
                  {ownedOfGame.map((c) => `${c.copy_id}: ${c.status}`).join(', ')}).
                </p>
              )}
              <CopyDetailsForm value={details} onChange={setDetails} cibRequires={game.cib_requires} idPrefix="add" />
              <div className="purchase-grid add-meta">
                <label className="card-field">
                  <span>Status</span>
                  <select className="edit-input" value={status} onChange={(e) => setStatus(e.target.value as '' | CopyStatus)}>
                    <option value="">
                      Auto — {autoStatus}
                      {autoStatus === 'For Sale' ? ' (duplicate)' : ' (first copy)'}
                    </option>
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="card-field">
                  <span>Copy ID</span>
                  <input
                    className="edit-input"
                    placeholder="Automatic"
                    value={copyId}
                    onChange={(e) => setCopyId(e.target.value)}
                  />
                </label>
              </div>
              {addError && <p className="error">{addError}</p>}
              <div className="add-actions">
                <button type="submit" disabled={adding}>
                  {adding ? 'Adding…' : 'Add copy'}
                </button>
                <span className="muted field-hint">Leave price or quality blank to fill in later — they'll show on the Dashboard.</span>
              </div>
            </div>
          )}
          {lastAdded && !game && (
            <p className="add-success" aria-live="polite">
              Added {lastAdded.copy_id} — {lastAdded.game_title} ({lastAdded.status}).{' '}
              <button type="button" className="link-button inline" onClick={() => setEditing(lastAdded)}>
                Edit
              </button>
            </p>
          )}
        </form>
      </section>

      <div className="filter-row">
        <div className="filter-group">
          <input
            type="search"
            className="search-input"
            placeholder="Search game, copy ID or location…"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setSearchInput('')}
            aria-label="Search copies"
          />
          <select value={consoleFilter} onChange={(e) => setConsoleFilter(e.target.value)} aria-label="Filter by console">
            <option value="">All consoles</option>
            {PLATFORMS.map((p) => (
              <option key={p} value={p}>
                {p} ({consoleCounts.get(p) ?? 0})
              </option>
            ))}
          </select>
          <select value={filter} onChange={(e) => setFilter(e.target.value as Filter)} aria-label="Filter copies">
            <option value="">All copies</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
            <option value="needs">Needs price or condition ({needsCount})</option>
          </select>
          <span className="muted result-count">
            {shown.length} cop{shown.length === 1 ? 'y' : 'ies'}
          </span>
        </div>
        <div className="view-toggle" role="group" aria-label="View">
          <button className={view === 'table' ? 'active' : ''} aria-pressed={view === 'table'} onClick={() => changeView('table')}>
            Table
          </button>
          <button className={view === 'cards' ? 'active' : ''} aria-pressed={view === 'cards'} onClick={() => changeView('cards')}>
            Cards
          </button>
        </div>
      </div>

      {photoError && <p className="error">{photoError}</p>}

      {loading ? (
        <p>Loading...</p>
      ) : shown.length === 0 ? (
        <p className="muted">
          {search
            ? `No copies match “${search}”${consoleFilter ? ` on ${consoleFilter}` : ''}.`
            : consoleFilter || filter
              ? 'No copies match these filters.'
              : 'No copies yet.'}
        </p>
      ) : view === 'cards' ? (
        <div className="game-card-grid">
          {shown.map((c) => (
            <div key={c.id} className="game-card">
              <label
                className={`photo-upload${uploadingId === c.id ? ' uploading' : ''}`}
                title={c.photo_url ? 'Replace photo' : 'Upload a photo of this copy'}
              >
                {copyCover(c, 'card', true)}
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  disabled={uploadingId !== null}
                  onChange={(e) => {
                    handlePhotoUpload(c, e.target.files?.[0])
                    e.target.value = ''
                  }}
                />
              </label>
              <div className="game-card-body">
                <div className="game-card-title" title={c.game_title ?? ''}>
                  {c.game_title}
                </div>
                <div className="game-card-meta">
                  <span>{c.platform}</span>
                  <span className="muted">{c.copy_id}</span>
                </div>
                <select
                  className="edit-input"
                  value={c.status ?? ''}
                  onChange={(e) => handleStatusChange(c, e.target.value as CopyStatus)}
                  aria-label="Status"
                >
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <dl className="game-card-prices">
                  <div>
                    <dt>Completeness</dt>
                    <dd>
                      {c.completeness}
                      {c.needs_condition && c.status !== 'Sold' && <span className="needs-pill">No condition</span>}
                    </dd>
                  </div>
                  <div>
                    <dt>Quality</dt>
                    <dd>{c.overall_quality != null ? `${c.overall_quality}/10` : '—'}</dd>
                  </div>
                  <div>
                    <dt>Paid</dt>
                    <dd>
                      {c.purchase_price != null ? (
                        `$${c.purchase_price.toFixed(2)}`
                      ) : (
                        <span className="needs-pill">No price</span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>Est. value</dt>
                    <dd>{formatValue(c)}</dd>
                  </div>
                </dl>
                {c.location && <div className="muted">{c.location}</div>}
                <div className="game-card-actions">
                  <button onClick={() => setEditing(c)}>Edit</button>
                  <button className="secondary-button" onClick={() => handleDelete(c)}>
                    Delete
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th></th>
                <th>Copy ID</th>
                <th>Game</th>
                <th>Status</th>
                <th>Completeness</th>
                <th>Quality</th>
                <th>Purchase price</th>
                <th title="From the game's loose / CIB / sealed / box-only / manual-only prices, based on what this copy includes">
                  Est. value
                </th>
                <th>Location</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => (
                <tr key={c.id}>
                  <td>
                    <div className="photo-cell">
                      <label
                        className={`photo-upload${uploadingId === c.id ? ' uploading' : ''}`}
                        title={c.photo_url ? 'Replace photo' : 'Upload a photo of this copy'}
                      >
                        {copyCover(c, 'thumb', false)}
                        <input
                          type="file"
                          accept="image/*"
                          hidden
                          disabled={uploadingId !== null}
                          onChange={(e) => {
                            handlePhotoUpload(c, e.target.files?.[0])
                            e.target.value = ''
                          }}
                        />
                      </label>
                      {c.photo_url && (
                        <button className="link-button" onClick={() => handlePhotoRemove(c)} title="Remove photo">
                          ×
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="copy-id-cell">{c.copy_id}</td>
                  <td>
                    {c.game_title}
                    {c.platform && <div className="muted cell-sub">{c.platform}</div>}
                  </td>
                  <td>
                    <select value={c.status ?? ''} onChange={(e) => handleStatusChange(c, e.target.value as CopyStatus)}>
                      {STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    {c.completeness}
                    {c.needs_condition && c.status !== 'Sold' && <span className="needs-pill">No condition</span>}
                  </td>
                  <td>{c.overall_quality != null ? `${c.overall_quality}/10` : '—'}</td>
                  <td>
                    {c.purchase_price != null ? `$${c.purchase_price.toFixed(2)}` : <span className="needs-pill">No price</span>}
                  </td>
                  <td>{formatValue(c)}</td>
                  <td>{c.location}</td>
                  <td className="row-actions">
                    <button onClick={() => setEditing(c)}>Edit</button>
                    <button className="secondary-button" onClick={() => handleDelete(c)}>
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <EditCopyDialog
          copy={editing}
          cibRequires={editing.game_id != null ? gameById.get(editing.game_id)?.cib_requires : undefined}
          onClose={closeEditor}
          onSaved={(updated) => {
            replaceCopy(updated)
            if (lastAdded?.id === updated.id) setLastAdded(updated)
            closeEditor()
          }}
        />
      )}
    </div>
  )
}
