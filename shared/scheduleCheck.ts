// Check before publishing (requested by Dustin, Dec 16, 2026): every soft problem in a week in one list, so the
// manager can fix or accept them before the team is texted. Nothing here blocks publishing.
import { POSITION_LABEL, type ShiftPosition } from './constants'
import { availabilityWarnings, type Availability } from './availability'
import { outsideStoreHours, storeHoursWarning, type DayHours, type HoursLimits } from './calendar'
import { fmtDate, fmtMinutesOfDay } from './dates'
import { coverage, shiftLengthWarnings } from './rules'

export type IssueKind = 'closed' | 'hours' | 'availability' | 'short' | 'long_day' | 'overtime' | 'asked_off' | 'uncovered'

export const ISSUE_LABEL: Record<IssueKind, string> = {
  closed: 'On a closed day',
  hours: 'Outside store hours',
  availability: 'Outside availability',
  short: 'Under 3 hours',
  long_day: 'Over 8 hours in a day',
  overtime: 'Over 40 hours',
  asked_off: 'Asked for the day off',
  uncovered: 'Nobody on a position',
}

export interface Issue {
  kind: IssueKind
  date: string | null
  userId: number | null
  shiftId: number | null
  text: string
}

export interface CheckInput {
  days: string[]
  today: string
  positions: readonly ShiftPosition[]
  people: { id: number; name: string; firstName: string }[]
  shifts: { id: number; userId: number; date: string; startMin: number; endMin: number; segments: { position: string; minutes: number }[] }[]
  timeOff: { userId: number; startDate: string; endDate: string; status: 'approved' | 'pending' }[]
  availability: Record<number, Availability | null>
  dayHours: Record<string, DayHours>
  hoursLimits: HoursLimits
  overtimeMinutes: number
}

const t = (m: number) => fmtMinutesOfDay(m, true)
const hrs = (m: number) => `${Number.isInteger(m / 60) ? m / 60 : (m / 60).toFixed(1)}h`

/** Problems from today on, in day order (week-wide ones last). */
export function scheduleIssues(i: CheckInput): Issue[] {
  const out: Issue[] = []
  const name = new Map(i.people.map((p) => [p.id, p]))
  const upcoming = i.shifts.filter((s) => s.date >= i.today).sort((a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin)
  for (const s of upcoming) {
    const p = name.get(s.userId)
    if (!p) continue
    const when = `${p.name}, ${fmtDate(s.date, true)} ${t(s.startMin)}–${t(s.endMin)}`
    const add = (kind: IssueKind, text: string) => out.push({ kind, date: s.date, userId: s.userId, shiftId: s.id, text: `${when}: ${text}` })
    const day = i.dayHours[s.date]
    if (day?.closed) add('closed', day.name ? `the store is closed (${day.name})` : 'the store is closed')
    else if (day && outsideStoreHours(day, s.startMin, s.endMin, i.hoursLimits)) add('hours', storeHoursWarning(day, s.startMin, s.endMin, i.hoursLimits) ?? 'outside store hours')
    for (const w of availabilityWarnings(i.availability[s.userId] ?? null, p.firstName, s)) add('availability', w)
    if (i.timeOff.some((x) => x.status === 'pending' && x.userId === s.userId && x.startDate <= s.date && s.date <= x.endDate)) add('asked_off', `${p.firstName} asked for this day off (not decided yet)`)
    if (s.endMin - s.startMin < 3 * 60) add('short', `under 3 hours`)
  }
  // Long days: once per person per day
  const seen = new Set<string>()
  for (const s of upcoming) {
    const k = `${s.userId}|${s.date}`
    if (seen.has(k)) continue
    seen.add(k)
    const p = name.get(s.userId)
    if (!p) continue
    const others = upcoming.filter((x) => x.userId === s.userId && x.date === s.date && x.id !== s.id)
    const long = shiftLengthWarnings(p.firstName, s, others).find((w) => w.includes('that day'))
    if (long) out.push({ kind: 'long_day', date: s.date, userId: s.userId, shiftId: s.id, text: `${p.name}, ${fmtDate(s.date, true)}: ${long}` })
  }
  // Nobody on a position
  const cov = coverage(i.shifts)
  for (const date of i.days) {
    if (date < i.today || i.dayHours[date]?.closed) continue
    const missing = i.positions.filter((pos) => !cov.get(date)?.[pos])
    if (missing.length) out.push({ kind: 'uncovered', date, userId: null, shiftId: null, text: `${fmtDate(date, true)}: nobody on ${missing.map((p) => POSITION_LABEL[p]).join(', ')}` })
  }
  // Over 40 hours in the week (all shifts, past days included)
  const week = new Map<number, number>()
  for (const s of i.shifts) week.set(s.userId, (week.get(s.userId) ?? 0) + s.endMin - s.startMin)
  for (const [id, m] of week) {
    if (m <= i.overtimeMinutes) continue
    const p = name.get(id)
    if (p) out.push({ kind: 'overtime', date: null, userId: id, shiftId: null, text: `${p.name}: ${hrs(m)} this week, over ${hrs(i.overtimeMinutes)}` })
  }
  const order = (x: Issue) => (x.date ?? '9999') + (x.kind === 'uncovered' ? '0' : '1')
  return out.sort((a, b) => order(a).localeCompare(order(b)))
}
