// Employee scorecards (docs/shop-grades.md §2, Dec 17, 2026): each person against their own shop, as
// Ahead / On par / Behind with both numbers. Never a letter grade. Managers, regionals and admins only.
import { POSITIONS, POSITION_LABEL, type Position } from './constants'
import { REGISTER_MIN_ORDERS, RUSH_MIN_HOURS, type PositionPerson, type RegisterRow } from './storeData'

export type Mark = 'ahead' | 'par' | 'behind' | 'thin' | 'info'
export const MARK_LABEL: Record<Mark, string> = { ahead: 'Ahead', par: 'On par', behind: 'Behind', thin: 'Not enough data yet', info: '' }

export const SCORECARD_WEEKS = 13
/** How far from the shop counts as Ahead or Behind: 5% of the shop's number, or 3 points for percentages. */
export const TOLERANCE = { relative: 0.05, points: 3, pace: 0.05 }
export const ON_TIME_MIN_SHIFTS = 8
export const POSITION_MIN_HOURS = 4 // a position shows on the scorecard after this many hours there

export type Unit = 'cents' | 'pct' | 'secs' | 'num' | 'pace' | 'hours' | 'count'
export interface ScoreLine {
  key: string
  group: 'register' | 'positions' | 'reliability'
  label: string
  them: number | null
  shop: number | null
  unit: Unit
  mark: Mark
  better?: 'higher' | 'lower'
  estimate?: boolean
  note?: string
  gap?: number // how far ahead (+) or behind (−), as a share, for picking the summary
}

/** Ahead / On par / Behind. `points` compares percentages by points; otherwise by share of the shop's number. */
export function markOf(them: number | null, shop: number | null, better: 'higher' | 'lower', by: 'relative' | 'points'): { mark: Mark; gap?: number } {
  if (them == null || shop == null) return { mark: 'thin' }
  let gap = by === 'points' ? (them - shop) / 100 : shop === 0 ? 0 : them / shop - 1
  if (better === 'lower') gap = -gap
  const tol = by === 'points' ? TOLERANCE.points / 100 : TOLERANCE.relative
  return { mark: gap >= tol ? 'ahead' : gap <= -tol ? 'behind' : 'par', gap: Math.round(gap * 1000) / 1000 }
}

export interface ScorecardInput {
  userId: number
  /** This person's register numbers with no minimum (null if they rang nothing), and the shop's. */
  register: { them: Omit<RegisterRow, 'userId' | 'employeeId'> | null; shop: Omit<RegisterRow, 'userId' | 'employeeId'> | null }
  positions: Record<Position, PositionPerson[]>
  onTime: { them: number | null; shop: number | null; shiftsChecked: number }
  late: number
  noClockIn: number
}

export function scorecard(x: ScorecardInput): { lines: ScoreLine[]; summary: string | null } {
  const lines: ScoreLine[] = []
  const r = x.register.them
  const s = x.register.shop
  if (r && r.orders > 0 && s) {
    const enough = r.orders >= REGISTER_MIN_ORDERS
    const add = (key: string, label: string, them: number | null, shop: number | null, unit: Unit, better: 'higher' | 'lower', by: 'relative' | 'points') => {
      const m = enough ? markOf(them, shop, better, by) : { mark: 'thin' as Mark }
      lines.push({ key, group: 'register', label, them, shop, unit, better, ...m, note: enough ? undefined : `${r.orders} of ${REGISTER_MIN_ORDERS} orders so far` })
    }
    lines.push({ key: 'orders', group: 'register', label: 'Orders rung', them: r.orders, shop: null, unit: 'count', mark: 'info' })
    add('ticket', 'Average ticket', r.avgTicketCents, s.avgTicketCents, 'cents', 'higher', 'relative')
    add('addons', 'Drinks with a paid add-on', r.addonPct, s.addonPct, 'pct', 'higher', 'points')
    add('food', 'Orders with food', r.foodPct, s.foodPct, 'pct', 'higher', 'points')
    add('items', 'Items per order', r.itemsPerOrder, s.itemsPerOrder, 'num', 'higher', 'relative')
    add('ring', 'Ring time per order', r.ringSecs, s.ringSecs, 'secs', 'lower', 'relative')
  }

  for (const pos of POSITIONS) {
    const p = x.positions[pos].find((q) => q.userId === x.userId)
    if (!p || p.minutes < POSITION_MIN_HOURS * 60) continue
    const hours = Math.round(p.minutes / 6) / 10
    if (p.pace == null) {
      lines.push({ key: `pace-${pos}`, group: 'positions', label: `${POSITION_LABEL[pos]} rush pace`, them: null, shop: 0, unit: 'pace', mark: 'thin', estimate: true, note: `${hours} h there · ${p.rushHours} of ${RUSH_MIN_HOURS} rush hours so far` })
      continue
    }
    const gap = p.pace
    const mark: Mark = gap >= TOLERANCE.pace ? 'ahead' : gap <= -TOLERANCE.pace ? 'behind' : 'par'
    lines.push({ key: `pace-${pos}`, group: 'positions', label: `${POSITION_LABEL[pos]} rush pace`, them: p.pace, shop: 0, unit: 'pace', mark, gap, estimate: true, better: 'higher', note: `${hours} h there · ${p.rushHours} rush hours` })
  }

  const ot = x.onTime.shiftsChecked >= ON_TIME_MIN_SHIFTS ? markOf(x.onTime.them, x.onTime.shop, 'higher', 'points') : { mark: 'thin' as Mark }
  if (x.onTime.shiftsChecked > 0 || x.onTime.shop != null)
    lines.push({ key: 'onTime', group: 'reliability', label: 'Clocking in on time', them: x.onTime.them, shop: x.onTime.shop, unit: 'pct', better: 'higher', ...ot, note: ot.mark === 'thin' ? `${x.onTime.shiftsChecked} of ${ON_TIME_MIN_SHIFTS} shifts with timecards so far` : `${x.onTime.shiftsChecked} shifts with timecards` })
  if (x.onTime.shiftsChecked > 0) {
    lines.push({ key: 'late', group: 'reliability', label: 'Late clock-ins', them: x.late, shop: null, unit: 'count', mark: 'info' })
    lines.push({ key: 'noClockIn', group: 'reliability', label: 'No clock-ins', them: x.noClockIn, shop: null, unit: 'count', mark: 'info' })
  }
  return { lines, summary: summaryOf(lines) }
}

/** Up to 2 strengths and 1 thing to work on, the biggest gaps first. */
export function summaryOf(lines: ScoreLine[]): string | null {
  const name = (l: ScoreLine) => (l.key === 'addons' ? 'add-ons' : l.key === 'onTime' ? 'clocking in on time' : l.label.charAt(0).toLowerCase() + l.label.slice(1))
  const ahead = lines.filter((l) => l.mark === 'ahead').sort((a, b) => (b.gap ?? 0) - (a.gap ?? 0)).slice(0, 2)
  const behind = lines.filter((l) => l.mark === 'behind').sort((a, b) => (a.gap ?? 0) - (b.gap ?? 0))[0]
  const parts: string[] = []
  if (ahead.length) parts.push(`Strong on ${ahead.map(name).join(' and ')}.`)
  if (behind) parts.push(`${name(behind).charAt(0).toUpperCase() + name(behind).slice(1)} is behind the shop.`)
  if (!parts.length) return lines.some((l) => l.mark === 'par') ? 'On par with the shop.' : null
  return parts.join(' ')
}
