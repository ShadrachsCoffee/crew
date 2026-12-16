// Team insights settings (docs/team-insights.md). Kept apart from insights.ts so constants.ts can use the defaults
// without a circular import.
import type { Role } from './constants'


/** What "ready for the next role" means, by current role. Dustin's defaults; confirm with the owner. */
export interface ReadinessCriteria {
  positions: number | 'all' // base positions worked (2+ shifts each); 'all' = every position the shop used
  onTimePct: number
  maxNoShows: number // missed clock-ins in 90 days
  reviewAvg: number | null // latest review's average (1–4), within 200 days; null = not needed
  opensOrCloses: number
  shifts: number // shifts in 90 days
}

export interface InsightSettings {
  readiness: Partial<Record<Role, ReadinessCriteria>>
  hoursGapMinutes: number // weekly scheduled vs wanted, either way
  stalledTraineeDays: number
  benchDays: number
  thanksPickups: number // in 30 days
  thanksShifts: number // in 90 days with no late or missed clock-ins
  maxShown: number
  dismissDays: number
}

export const DEFAULT_INSIGHTS: InsightSettings = {
  readiness: {
    trainee: { positions: 3, onTimePct: 90, maxNoShows: 1, reviewAvg: null, opensOrCloses: 0, shifts: 20 },
    barista: { positions: 4, onTimePct: 95, maxNoShows: 0, reviewAvg: 3, opensOrCloses: 2, shifts: 40 },
    animal: { positions: 'all', onTimePct: 97, maxNoShows: 0, reviewAvg: 3, opensOrCloses: 8, shifts: 60 },
    shift_leader: { positions: 'all', onTimePct: 97, maxNoShows: 0, reviewAvg: 3.25, opensOrCloses: 20, shifts: 60 },
    assistant_manager: { positions: 'all', onTimePct: 97, maxNoShows: 0, reviewAvg: 3.5, opensOrCloses: 20, shifts: 60 },
  },
  hoursGapMinutes: 6 * 60,
  stalledTraineeDays: 120,
  benchDays: 120,
  thanksPickups: 3,
  thanksShifts: 20,
  maxShown: 5,
  dismissDays: 30,
}

