// "Who can work this?" (requested by Dustin, Dec 16, 2026): ranks the team for one shift so a manager can fill an
// unfilled spot, add a shift or replace someone who called off in one click. Uses auto-schedule's weights, so the
// order matches what Generate would pick. Pure: runs in the browser on the schedule payload.
import { POSITION_BASE, POSITION_LABEL, type Role, type ShiftPosition } from './constants'
import { dayText, dayFor, type Availability, type Preferences } from './availability'
import { AUTO_WEIGHTS as W } from './autoSchedule'
import { DAY_MAX_MINUTES } from './rules'
import { fmtMinutesOfDay } from './dates'

export interface CandidateInput {
  people: { id: number; name: string; firstName: string; role: Role | null }[]
  shifts: { id: number; userId: number; date: string; startMin: number; endMin: number }[]
  timeOff: { userId: number; startDate: string; endDate: string; status: 'approved' | 'pending' }[]
  availability: Record<number, Availability | null>
  preferences: Record<number, Preferences | undefined>
  overtimeMinutes: number
  date: string
  startMin: number
  endMin: number
  position: ShiftPosition
  /** The shift being edited or replaced: not counted against anyone. */
  ignoreShiftId?: number
}

export type CandidateFit = 'good' | 'warn' | 'blocked'

export interface Candidate {
  id: number
  name: string
  role: Role | null
  fit: CandidateFit
  score: number
  /** Short reasons, good and bad, in the order to show them. */
  notes: { text: string; tone: 'good' | 'warn' | 'muted' }[]
  weekMinutes: number
  wantMinutes: number | null
}

const t = (m: number) => fmtMinutesOfDay(m, true)
const hrs = (m: number) => `${Number.isInteger(m / 60) ? m / 60 : (m / 60).toFixed(1)}h`

/** Everyone on the team, best fit first: good fits, then those with warnings, then those who can't (time off, overlap). */
export function rankCandidates(i: CandidateInput): Candidate[] {
  const len = i.endMin - i.startMin
  const base = POSITION_BASE[i.position]
  const am = (i.startMin + i.endMin) / 2 < 13 * 60
  const out: Candidate[] = []
  for (const p of i.people) {
    if (!p.role) continue
    const mine = i.shifts.filter((s) => s.userId === p.id && s.id !== i.ignoreShiftId)
    const today = mine.filter((s) => s.date === i.date)
    const weekMinutes = mine.reduce((a, s) => a + s.endMin - s.startMin, 0)
    const avail = i.availability[p.id] ?? null
    const prefs = i.preferences[p.id]
    const wantMinutes = avail?.weekMinutes || null
    const notes: Candidate['notes'] = []
    let fit: CandidateFit = 'good'
    const warn = (text: string) => {
      notes.push({ text, tone: 'warn' })
      if (fit === 'good') fit = 'warn'
    }
    const off = i.timeOff.find((x) => x.userId === p.id && x.startDate <= i.date && i.date <= x.endDate)
    if (off?.status === 'approved') {
      fit = 'blocked'
      notes.push({ text: 'Approved time off', tone: 'warn' })
    }
    const overlap = today.find((s) => s.startMin < i.endMin && i.startMin < s.endMin)
    if (overlap) {
      fit = 'blocked'
      notes.push({ text: `Already on ${t(overlap.startMin)}–${t(overlap.endMin)}`, tone: 'warn' })
    }
    // Availability
    if (!avail) warn('No availability set')
    else {
      const d = dayFor(avail, i.date)
      if (!d?.on) warn('Unavailable this day')
      else if (!d.windows.some((w) => w.from <= i.startMin && i.endMin <= w.to)) warn(`Outside availability (${dayText(d)})`)
      else notes.push({ text: `Free ${dayText(d)}`, tone: 'good' })
    }
    if (off?.status === 'pending') warn('Asked for this day off')
    const dayMinutes = today.reduce((a, s) => a + s.endMin - s.startMin, 0) + len
    if (!overlap && today.length) notes.push({ text: `Also on ${today.map((s) => `${t(s.startMin)}–${t(s.endMin)}`).join(', ')}`, tone: 'muted' })
    if (dayMinutes > DAY_MAX_MINUTES) warn(`${hrs(dayMinutes)} that day`)
    if (weekMinutes + len > i.overtimeMinutes) warn(`Over ${hrs(i.overtimeMinutes)} this week`)
    // Hours so far against what they asked for
    notes.push({ text: wantMinutes ? `${hrs(weekMinutes)} of ${hrs(wantMinutes)} wanted` : `${hrs(weekMinutes)} this week`, tone: 'muted' })
    if (prefs) {
      const pref = prefs.positions[base]
      if (pref === 'like') notes.push({ text: `Favorite: ${POSITION_LABEL[i.position]}`, tone: 'good' })
      if (pref === 'avoid') notes.push({ text: `Rather not: ${POSITION_LABEL[i.position]}`, tone: 'warn' })
      if (prefs.time === 'am' && !am) notes.push({ text: 'Prefers mornings', tone: 'muted' })
      if (prefs.time === 'pm' && am) notes.push({ text: 'Prefers evenings', tone: 'muted' })
    }

    // Score: the same weights auto-schedule uses, without the random factor.
    let score = p.role === 'trainee' ? W.skillFallbackTrainee : W.skillFallback
    const target = wantMinutes || W.defaultWeekMinutes
    score += Math.max(-1, Math.min(1, (target - weekMinutes) / target)) * W.hoursTarget
    if (weekMinutes < target / 2) score += W.underHalfHours
    if (prefs) {
      const pref = prefs.positions[base]
      if (pref === 'like') score += W.favorite
      if (pref === 'avoid') score += W.ratherNot
      if (prefs.time === 'am') score += am ? W.preferredTime : W.oppositeTime
      if (prefs.time === 'pm') score += am ? W.oppositeTime : W.preferredTime
    }
    if (off?.status === 'pending') score += W.pendingTimeOff
    if (today.length) score += W.secondShift
    if (p.role === 'trainee' && base === 'window') score += W.traineeWindowOrLead
    if (p.role === 'manager') score += W.manager
    out.push({ id: p.id, name: p.name, role: p.role, fit, score, notes, weekMinutes, wantMinutes })
  }
  const order: Record<CandidateFit, number> = { good: 0, warn: 1, blocked: 2 }
  const warns = (c: Candidate) => c.notes.filter((n) => n.tone === 'warn').length
  // Fewer problems first among those with warnings; then the auto-schedule score.
  return out.sort((a, b) => order[a.fit] - order[b.fit] || warns(a) - warns(b) || b.score - a.score || a.name.localeCompare(b.name))
}
