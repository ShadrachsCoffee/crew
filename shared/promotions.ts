/**
 * Store-level promotions (decided by Dustin, Dec 16, 2026): Trainee → Barista and Barista → Animal don't need the
 * regional manager. The store manager promotes directly; the wage moves up to the starting wage admins set for the new
 * role (settings.approvals.startingWageCents), never down. Anything above that is a recommendation to the regional, as
 * before. Everything is audit-logged and shows on the regional's reports.
 */
import type { Role } from './constants'

export const DIRECT_PROMOTIONS: Partial<Record<Role, Role>> = { trainee: 'barista', barista: 'animal' }

export type StartingWages = Partial<Record<Role, number | null>>

export const directPromotionTo = (role: Role | null | undefined): Role | null => (role ? (DIRECT_PROMOTIONS[role] ?? null) : null)

/** The wage after a direct promotion: at least the new role's starting wage; unchanged when none is set. */
export function promotionWage(currentCents: number | null, toRole: Role, starting: StartingWages): number | null {
  const start = starting[toRole] ?? null
  if (start == null) return currentCents
  return currentCents == null ? start : Math.max(currentCents, start)
}
