import { useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { getGame, type Game } from '../api/games'
import {
  createAchievement,
  deleteAchievement,
  importAchievements,
  listAchievements,
  updateAchievement,
  type Achievement,
  type AchievementBatchResult,
} from '../api/achievements'
import { AddAchievementsDialog } from '../components/AddAchievementsDialog'

export function AchievementsPage() {
  const { gameId } = useParams<{ gameId: string }>()
  const id = Number(gameId)

  const [game, setGame] = useState<Game | null>(null)
  const [achievements, setAchievements] = useState<Achievement[]>([])
  const [loading, setLoading] = useState(true)

  const [name, setName] = useState('')
  const [requiredForMythic, setRequiredForMythic] = useState(true)
  const [importing, setImporting] = useState(false)
  const [importResult, setImportResult] = useState('')
  const [importError, setImportError] = useState('')
  const [bulkAdding, setBulkAdding] = useState(false)

  const refresh = () => listAchievements(id).then(setAchievements)

  useEffect(() => {
    setLoading(true)
    Promise.all([getGame(id).then(setGame), refresh()]).finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const required = achievements.filter((a) => a.required_for_mythic)
  const requiredUnlocked = required.filter((a) => a.unlocked).length
  const mythicAchieved = required.length > 0 && requiredUnlocked === required.length

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    await createAchievement({ name: name.trim(), game_id: id, required_for_mythic: requiredForMythic })
    setName('')
    setRequiredForMythic(true)
    refresh()
  }

  const toggleUnlocked = async (a: Achievement) => {
    await updateAchievement(a.id, { unlocked: !a.unlocked })
    refresh()
  }

  const toggleRequired = async (a: Achievement) => {
    await updateAchievement(a.id, { required_for_mythic: !a.required_for_mythic })
    refresh()
  }

  const commitNotes = async (a: Achievement, value: string) => {
    if (value === a.notes) return
    await updateAchievement(a.id, { notes: value })
    refresh()
  }

  const handleDelete = async (a: Achievement) => {
    await deleteAchievement(a.id)
    refresh()
  }

  const handleBulkAdded = (_game: Game, result: AchievementBatchResult) => {
    setBulkAdding(false)
    setImportError('')
    const n = result.created.length
    const skipped = result.skipped_existing
    setImportResult(
      `Added ${n} achievement${n === 1 ? '' : 's'}` +
        (skipped.length ? ` (already here, skipped: ${skipped.join(', ')})` : '') +
        '.',
    )
    refresh()
  }

  const handleImport = async () => {
    setImporting(true)
    setImportError('')
    setImportResult('')
    try {
      const result = await importAchievements(id)
      if (result.created.length) {
        setImportResult(
          `Added ${result.created.length} achievement${result.created.length === 1 ? '' : 's'} from Exophase` +
            (result.skipped_existing ? ` (${result.skipped_existing} already here, skipped)` : '') +
            '. "Required for Mythic" was set for base-game achievements only -- review and adjust if any DLC pack isn\'t actually missable for you.',
        )
      } else {
        setImportResult(
          result.skipped_existing
            ? 'All of Exophase’s achievements for this game are already here.'
            : 'Exophase had no achievements listed for this game.',
        )
      }
      refresh()
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Import failed')
    } finally {
      setImporting(false)
    }
  }

  if (loading) return <p>Loading...</p>

  return (
    <div>
      <p>
        <Link to="/games">← Back to Game List</Link>
      </p>
      <h2>{game ? game.title : `Game #${id}`} — Achievements</h2>

      <div className={`scan-result mythic-status ${mythicAchieved ? 'mythic-achieved' : ''}`}>
        {required.length === 0 ? (
          <p>No achievements marked "Required for Mythic" yet.</p>
        ) : (
          <p>
            Mythic: {mythicAchieved ? '✅ Achieved' : `${requiredUnlocked} / ${required.length} required unlocked`}
          </p>
        )}
        <p className="muted">
          {achievements.filter((a) => a.unlocked).length} / {achievements.length} total unlocked
        </p>
      </div>

      <form className="inline-form" onSubmit={handleAdd}>
        <input placeholder="Achievement name" value={name} onChange={(e) => setName(e.target.value)} />
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={requiredForMythic}
            onChange={(e) => setRequiredForMythic(e.target.checked)}
          />
          Required for Mythic
        </label>
        <button type="submit">Add Achievement</button>
        <button type="button" className="secondary-button" onClick={() => setBulkAdding(true)} disabled={!game}>
          Add several…
        </button>
        <button type="button" className="secondary-button" onClick={handleImport} disabled={importing}>
          {importing ? 'Importing…' : 'Import from Exophase'}
        </button>
      </form>
      {bulkAdding && game && (
        <AddAchievementsDialog game={game} onAdded={handleBulkAdded} onClose={() => setBulkAdding(false)} />
      )}
      {importResult && <p className="muted">{importResult}</p>}
      {importError && <p className="error">{importError}</p>}

      {achievements.length === 0 ? (
        <p className="muted">No achievements added yet.</p>
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              <th>Unlocked</th>
              <th>Achievement</th>
              <th>Required for Mythic</th>
              <th>Notes</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {achievements.map((a) => (
              <tr key={a.id}>
                <td>
                  <input type="checkbox" checked={a.unlocked} onChange={() => toggleUnlocked(a)} />
                </td>
                <td className={a.unlocked ? '' : 'muted'}>{a.name}</td>
                <td>
                  <input type="checkbox" checked={a.required_for_mythic} onChange={() => toggleRequired(a)} />
                </td>
                <td>
                  <input
                    className="notes-cell"
                    defaultValue={a.notes}
                    placeholder="e.g. need to record footage"
                    onBlur={(e) => commitNotes(a, e.target.value)}
                  />
                </td>
                <td>
                  <button onClick={() => handleDelete(a)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
