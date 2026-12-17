// Covering for the store manager (docs/covering.md, decided by Dustin, Dec 16, 2026): an Assistant Manager named for
// set dates gets the manager's day-to-day tasks at that store. Pure rules, used by the API and the UI.
import type { Role } from './constants'
import { addDays, daysBetween, isValidDate } from './dates'

export interface CoveringSettings {
  maxDays: number // longest single cover, first to last day
  aheadDays: number // how far ahead a cover can start
}
export const DEFAULT_COVERING: CoveringSettings = { maxDays: 31, aheadDays: 91 }

/** Roles that can cover for the store manager. */
export const COVER_ROLES: readonly Role[] = ['assistant_manager']

export function coverProblem(
  i: { fromDate: unknown; toDate: unknown; person: { active: boolean; role: Role | null; storeId: number | null } | null; storeId: number },
  today: string,
  s: CoveringSettings,
): string | null {
  if (!i.person || !i.person.active || i.person.storeId !== i.storeId || !i.person.role || !COVER_ROLES.includes(i.person.role)) return 'Only an Assistant Manager at this shop can cover.'
  if (!isValidDate(i.fromDate) || !isValidDate(i.toDate)) return 'Pick the first and last day.'
  if (i.fromDate < today) return 'The first day can’t be in the past.'
  if (i.toDate < i.fromDate) return 'The last day is before the first day.'
  if (i.fromDate > addDays(today, s.aheadDays)) return `Start within ${Math.round(s.aheadDays / 7)} weeks.`
  if (daysBetween(i.fromDate, i.toDate) + 1 > s.maxDays) return `A cover can be at most ${s.maxDays} days.`
  return null
}
