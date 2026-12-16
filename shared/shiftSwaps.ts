// Shift swaps (docs/shift-swaps.md): who can take a shift someone gives away or trades, and the time limits.
import { POSITION_BASE, POSITION_LABEL, type Role, type ShiftPosition } from './constants'
import { dayFor, dayText, type Availability, type Preferences } from './availability'
import { DAY_MAX_MINUTES } from './rules'

/** A shift can't be given away or traded this close to its start (then it's a call-off). */
export const SWAP_CUTOFF_HOURS = 12

export type SwapKind = 'give' | 'trade'
export type SwapStatus = 'offered' | 'asked' | 'waiting' | 'approved' | 'denied' | 'declined' | 'cancelled' | 'expired'
export const OPEN_STATUSES: SwapStatus[] = ['offered', 'asked', 'waiting']

export const SWAP_STATUS_LABEL: Record<SwapStatus, string> = {
  offered: 'Up for grabs',
  asked: 'Waiting for your teammate',
  waiting: 'Waiting for your manager',
  approved: 'Approved',
  denied: 'Denied',
  declined: 'Declined',
  cancelled: 'Cancelled',
  expired: 'Expired',
}

const LEADERS: Role[] = ['shift_leader', 'assistant_manager', 'manager']
export const isLeaderRole = (r: Role | null) => !!r && LEADERS.includes(r)

export interface SwapShift {
  id: number
  userId: number
  date: string
  startMin: number
  endMin: number
  startsAt: number // UTC ms
  segments: { position: string; minutes: number }[]
}

/** Too close to the start to give away or trade. */
export const pastCutoff = (startsAt: number, now: number) => startsAt - now < SWAP_CUTOFF_HOURS * 3_600_000

/**
 * A leader spot: the person giving it up is a Shift Leader or above and no other Shift Leader or above is on at any
 * point during the shift. Then only a Shift Leader or above can take it.
 */
export function isLeaderSpot(shift: SwapShift, giverRole: Role | null, dayShifts: SwapShift[], roleOf: (userId: number) => Role | null): boolean {
  if (!isLeaderRole(giverRole)) return false
  return !dayShifts.some((s) => s.id !== shift.id && s.userId !== shift.userId && s.date === shift.date && isLeaderRole(roleOf(s.userId)) && s.startMin < shift.endMin && shift.startMin < s.endMin)
}

export interface TakerCheck {
  /** The shift they'd take. */
  shift: SwapShift
  role: Role | null
  /** Their shifts that week (any store), without the one they give up in a trade. */
  ownShifts: SwapShift[]
  timeOff: { startDate: string; endDate: string; status: 'approved' | 'pending' }[]
  availability: Availability | null
  preferences: Preferences | null
  leaderSpot: boolean
  overtimeMinutes: number
  /** In a trade: the length of the shift they give up (counted in "before", not "after"). */
  giveUpMinutes?: number
}

const hrs = (m: number) => `${Number.isInteger(m / 60) ? m / 60 : (m / 60).toFixed(1)}h`

/** Why someone can't take a shift (blocked), and what the manager should know (warnings). */
export function checkTaker(c: TakerCheck): { blocked: string[]; warnings: string[]; weekBefore: number; weekAfter: number } {
  const s = c.shift
  const len = s.endMin - s.startMin
  const blocked: string[] = []
  const warnings: string[] = []
  const onDay = (t: { startDate: string; endDate: string }) => t.startDate <= s.date && s.date <= t.endDate
  if (c.timeOff.some((t) => t.status === 'approved' && onDay(t))) blocked.push('Has approved time off that day')
  const today = c.ownShifts.filter((x) => x.date === s.date)
  if (today.some((x) => x.startMin < s.endMin && s.startMin < x.endMin)) blocked.push('Already working at that time')
  const day = today.reduce((a, x) => a + x.endMin - x.startMin, 0) + len
  if (day > DAY_MAX_MINUTES) blocked.push(`Would work ${hrs(day)} that day (max ${hrs(DAY_MAX_MINUTES)})`)
  const others = c.ownShifts.reduce((a, x) => a + x.endMin - x.startMin, 0)
  const weekBefore = others + (c.giveUpMinutes ?? 0)
  const weekAfter = others + len
  if (weekAfter > c.overtimeMinutes) blocked.push(`Would work ${hrs(weekAfter)} that week (max ${hrs(c.overtimeMinutes)})`)
  if (c.leaderSpot && !isLeaderRole(c.role)) blocked.push('Needs a Shift Leader or above (no other leader is on then)')

  if (c.timeOff.some((t) => t.status === 'pending' && onDay(t))) warnings.push('Asked for that day off (not decided)')
  if (c.availability) {
    const d = dayFor(c.availability, s.date)
    if (!d?.on) warnings.push('Marked that day unavailable')
    else if (!d.windows.some((w) => w.from <= s.startMin && s.endMin <= w.to)) warnings.push(`Outside their availability (${dayText(d)})`)
  }
  if (c.preferences) {
    const avoid = s.segments.filter((x) => c.preferences!.positions[POSITION_BASE[x.position as ShiftPosition]] === 'avoid')
    if (avoid.length) warnings.push(`Would rather not work ${avoid.map((x) => POSITION_LABEL[x.position as ShiftPosition]).join(', ')}`)
  }
  return { blocked, warnings, weekBefore, weekAfter }
}
