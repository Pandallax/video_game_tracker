import { api } from './client'

export interface Achievement {
  id: number
  name: string
  game_id: number | null
  unlocked: boolean
  required_for_mythic: boolean
  notes: string
}

export interface AchievementCreate {
  name: string
  game_id: number
  unlocked?: boolean
  required_for_mythic?: boolean
  notes?: string
}

export interface AchievementUpdate {
  name?: string
  unlocked?: boolean
  required_for_mythic?: boolean
  notes?: string
}

export interface MythicStatus {
  game_id: number
  achieved: boolean
  required_total: number
  required_unlocked: number
  total: number
  unlocked: number
}

export const listAchievements = (gameId: number) => api.get<Achievement[]>(`/achievements?game_id=${gameId}`)

export const getMythicStatus = (gameId: number) =>
  api.get<MythicStatus>(`/achievements/mythic-status?game_id=${gameId}`)

/** Mythic status for every game that has at least one achievement recorded. */
export const getMythicStatusBulk = () => api.get<MythicStatus[]>('/achievements/mythic-status/bulk')

export const createAchievement = (body: AchievementCreate) => api.post<Achievement>('/achievements', body)

export const updateAchievement = (id: number, body: AchievementUpdate) =>
  api.patch<Achievement>(`/achievements/${id}`, body)

export const deleteAchievement = (id: number) => api.delete<void>(`/achievements/${id}`)

export interface AchievementImportResult {
  source_url: string
  created: Achievement[]
  /** Exophase entries whose name already matched an existing achievement for this game. */
  skipped_existing: number
}

/** Pre-fills this game's achievement list from Exophase (names/descriptions/rarity).
 * Unlocked and Required for Mythic are still yours to set per achievement. */
export const importAchievements = (gameId: number) =>
  api.post<AchievementImportResult>(`/achievements/import?game_id=${gameId}`)

export interface AchievementBatchItem {
  name: string
  unlocked?: boolean
  required_for_mythic?: boolean
  notes?: string
}

export interface AchievementBatchResult {
  created: Achievement[]
  /** Names that were already recorded for this game (or repeated in the batch), so not added again. */
  skipped_existing: string[]
}

/** Adds several achievements to one game in one go. Blank names are ignored. */
export const createAchievementsBatch = (gameId: number, achievements: AchievementBatchItem[]) =>
  api.post<AchievementBatchResult>('/achievements/batch', { game_id: gameId, achievements })
