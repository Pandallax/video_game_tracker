import { useEffect, useRef, useState } from 'react'
import { createAchievementsBatch, type AchievementBatchResult } from '../api/achievements'
import type { Game, Platform } from '../api/games'
import { GamePicker } from './GamePicker'

interface Draft {
  key: number
  name: string
  unlocked: boolean
  required: boolean
  notes: string
}

interface Props {
  /** Fixed game (a game's own Achievements page). Without it the dialog asks for one first. */
  game?: Game
  onAdded: (game: Game, result: AchievementBatchResult) => void
  onClose: () => void
}

let nextKey = 1
const blank = (required: boolean): Draft => ({ key: nextKey++, name: '', unlocked: false, required, notes: '' })

/** Pop-up for entering a bunch of achievements for one game at once.
 * Enter in a name moves to the next row (adding one at the end); pasting
 * several lines into a name splits them into one row each. */
export function AddAchievementsDialog({ game: fixedGame, onAdded, onClose }: Props) {
  const [platform, setPlatform] = useState<Platform | null>((fixedGame?.platform as Platform | null) ?? null)
  const [pickedGame, setPickedGame] = useState<Game | null>(fixedGame ?? null)
  const game = fixedGame ?? pickedGame
  const [defaultRequired, setDefaultRequired] = useState(true)
  const [rows, setRows] = useState<Draft[]>(() => [blank(true)])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const focusKey = useRef<number | null>(null)
  const nameRefs = useRef(new Map<number, HTMLInputElement>())

  const filled = rows.filter((r) => r.name.trim())

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !saving && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, saving])

  // Focus the first name once a game is chosen, and any row we just moved to.
  useEffect(() => {
    if (game && focusKey.current == null) focusKey.current = rows[0]?.key ?? null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game])
  useEffect(() => {
    if (focusKey.current == null) return
    const el = nameRefs.current.get(focusKey.current)
    if (el) {
      el.focus()
      focusKey.current = -1
    }
  })

  const update = (key: number, patch: Partial<Draft>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  const remove = (key: number) =>
    setRows((rs) => {
      const left = rs.filter((r) => r.key !== key)
      return left.length ? left : [blank(defaultRequired)]
    })

  const addRow = () => {
    const row = blank(defaultRequired)
    focusKey.current = row.key
    setRows((rs) => [...rs, row])
  }

  const onNameKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, index: number) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    if (e.ctrlKey || e.metaKey) {
      save()
      return
    }
    if (index < rows.length - 1) {
      nameRefs.current.get(rows[index + 1].key)?.focus()
    } else if (rows[index].name.trim()) {
      addRow()
    }
  }

  const onNamePaste = (e: React.ClipboardEvent<HTMLInputElement>, index: number) => {
    const lines = e.clipboardData
      .getData('text')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
    if (lines.length < 2) return
    e.preventDefault()
    setRows((rs) => {
      const current = rs[index]
      // An empty row takes the first line; a filled one keeps its text and the list goes after it.
      const head = current.name.trim() ? [current] : [{ ...current, name: lines[0] }]
      const rest = current.name.trim() ? lines : lines.slice(1)
      const extra = rest.map((name) => ({ ...blank(defaultRequired), name }))
      const tail = rs.slice(index + 1)
      // Drop trailing empty rows so the pasted list stays together.
      const keptTail = tail.some((r) => r.name.trim()) ? tail : []
      const next = [...rs.slice(0, index), ...head, ...extra, ...keptTail]
      const trailing = blank(defaultRequired)
      focusKey.current = trailing.key
      return [...next, trailing]
    })
  }

  const setAllRequired = (value: boolean) => {
    setDefaultRequired(value)
    setRows((rs) => rs.map((r) => ({ ...r, required: value })))
  }

  const save = async () => {
    if (!game) {
      setError('Choose a game first.')
      return
    }
    const items = rows
      .filter((r) => r.name.trim())
      .map((r) => ({ name: r.name.trim(), unlocked: r.unlocked, required_for_mythic: r.required, notes: r.notes.trim() }))
    if (items.length === 0) {
      setError('Enter at least one achievement name.')
      return
    }
    setSaving(true)
    setError('')
    try {
      onAdded(game, await createAchievementsBatch(game.id, items))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed')
      setSaving(false)
    }
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !saving && onClose()}>
      <div className="dialog dialog-wide" role="dialog" aria-modal="true" aria-labelledby="add-achievements-title">
        <h3 id="add-achievements-title">
          Add achievements{fixedGame && <span className="muted"> — {fixedGame.title}</span>}
        </h3>

        {!fixedGame && (
          <GamePicker platform={platform} onPlatform={setPlatform} game={pickedGame} onGame={setPickedGame} />
        )}

        {game && (
          <>
            <p className="muted field-hint">
              Press Enter to go to the next row, or paste a list (one achievement per line) into a name box.
            </p>
            <div className="achievement-drafts">
              <div className="achievement-draft achievement-draft-head muted">
                <span>Achievement</span>
                <span>Unlocked</span>
                <label className="checkbox-label" title="Set Required for Mythic on every row">
                  <input
                    type="checkbox"
                    checked={rows.every((r) => r.required)}
                    onChange={(e) => setAllRequired(e.target.checked)}
                  />
                  Mythic
                </label>
                <span>Notes</span>
                <span></span>
              </div>
              {rows.map((r, i) => (
                <div className="achievement-draft" key={r.key}>
                  <input
                    className="edit-input"
                    placeholder={`Achievement ${i + 1}`}
                    value={r.name}
                    ref={(el) => {
                      if (el) nameRefs.current.set(r.key, el)
                      else nameRefs.current.delete(r.key)
                    }}
                    onChange={(e) => update(r.key, { name: e.target.value })}
                    onKeyDown={(e) => onNameKeyDown(e, i)}
                    onPaste={(e) => onNamePaste(e, i)}
                    aria-label={`Achievement ${i + 1} name`}
                  />
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={r.unlocked}
                      onChange={(e) => update(r.key, { unlocked: e.target.checked })}
                    />
                    <span className="mobile-only">Unlocked</span>
                  </label>
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={r.required}
                      onChange={(e) => update(r.key, { required: e.target.checked })}
                    />
                    <span className="mobile-only">Required for Mythic</span>
                  </label>
                  <input
                    className="edit-input"
                    placeholder="Notes (optional)"
                    value={r.notes}
                    onChange={(e) => update(r.key, { notes: e.target.value })}
                    aria-label={`Achievement ${i + 1} notes`}
                  />
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => remove(r.key)}
                    aria-label={`Remove row ${i + 1}`}
                    title="Remove row"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
            <button type="button" className="secondary-button" onClick={addRow}>
              + Add row
            </button>
          </>
        )}

        {error && <p className="error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="secondary-button" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="button" onClick={save} disabled={saving || !game || filled.length === 0}>
            {saving
              ? 'Saving…'
              : filled.length
                ? `Add ${filled.length} achievement${filled.length === 1 ? '' : 's'}`
                : 'Add achievements'}
          </button>
        </div>
      </div>
    </div>
  )
}
