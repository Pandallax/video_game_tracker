import { api } from './client'
import type { Game } from './games'

export interface PlatformStats {
  platform: string
  owned: number
  total: number
}

export const getCompletion = () => api.get<PlatformStats[]>('/stats/completion')

export const getMissing = (platform?: string) =>
  api.get<Game[]>(`/stats/missing${platform ? `?platform=${encodeURIComponent(platform)}` : ''}`)

export interface PlatformMythicStats {
  platform: string
  /** Owned games with Mythic achieved. */
  mythic: number
  /** Owned games with Required for Mythic achievements recorded but not all unlocked. */
  in_progress: number
  /** Targeted games with a Collection copy -- the same "owned" as completion. */
  owned: number
}

export const getMythicByPlatform = () => api.get<PlatformMythicStats[]>('/stats/mythic')
