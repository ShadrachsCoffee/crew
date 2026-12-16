// Team insights (docs/team-insights.md, requested by Dustin, Dec 16, 2026): facts per person, readiness for the next
// role, suggested review ratings and sentences, and weekly suggestions for the manager. Pure rules; never decides.
import { POSITION_BASE, POSITION_LABEL, POSITIONS, ROLE_LABEL, type Position, type Role, type ShiftPosition } from './constants'
import { addDays, daysBetween, mondayOf } from './dates'
import { benchTarget } from './followups'
import { RATING_LABEL } from './teamRecords'

export const WINDOW_DAYS = 90

export { DEFAULT_INSIGHTS, type InsightSettings, type ReadinessCriteria } from './insightSettings'
import type { InsightSettings } from './insightSettings'

// ---------------------------------------------------------------------------
// Facts
// ---------------------------------------------------------------------------

export interface InsightShift {
  id: number
  userId: number
  date: string
  startsAt: number
  endsAt: number
  segments: { position: string; minutes: number }[]
}

export interface FactInput {
  today: string
  shifts: InsightShift[] // this person's shifts, the last 90 days (any order)
  dayBounds: Map<string, { first: number; last: number }> // the shop's earliest start and latest end per date
  timecardsThrough: string | null // the last date a Touchpoint timecard import covers; null = none yet
  flags: { shiftId: number | null; date: string; kind: 'late' | 'no_show' }[] // not disregarded, last 90 days
  missingClockOuts: number
  pickups90: number
  pickups30: number
  wantedWeekMinutes: number | null
  latestReview: { date: string; avg: number | null } | null
}

export interface PersonFacts {
  shifts: number // past shifts, 90 days
  checked: number // past shifts on days a timecard import covers
  onTime: number
  onTimePct: number | null
  lates: number
  noShows: number
  lates30: number // late or missed, last 30 days
  latesPrior60: number // late or missed, the 60 days before that
  missingClockOuts: number
  positions: Partial<Record<Position, number>>
  positionsWorked: Position[] // 2+ shifts
  opensOrCloses: number
  pickups90: number
  pickups30: number
  scheduledWeekMinutes: number // average, last 4 weeks
  wantedWeekMinutes: number | null
  latestReview: { date: string; avg: number | null } | null
}

const shiftMins = (s: InsightShift) => Math.round((s.endsAt - s.startsAt) / 60_000)

/** Base positions a shift counts toward: the only one, or each worked an hour or more. */
export function shiftPositions(s: InsightShift): Position[] {
  const segs = s.segments.length > 1 ? s.segments.filter((g) => g.minutes >= 60) : s.segments
  return [...new Set(segs.map((g) => POSITION_BASE[g.position as ShiftPosition]).filter(Boolean))]
}

export function personFacts(i: FactInput): PersonFacts {
  const from = addDays(i.today, -WINDOW_DAYS)
  const past = i.shifts.filter((s) => s.date < i.today && s.date >= from)
  const checked = i.timecardsThrough ? past.filter((s) => s.date <= i.timecardsThrough!) : []
  const flagFor = (s: InsightShift) => i.flags.find((f) => (f.shiftId != null ? f.shiftId === s.id : f.date === s.date))
  const onTime = checked.filter((s) => !flagFor(s)).length
  const positions: Partial<Record<Position, number>> = {}
  for (const s of past) for (const p of shiftPositions(s)) positions[p] = (positions[p] ?? 0) + 1
  const d30 = addDays(i.today, -30)
  const flags = i.flags.filter((f) => f.date >= from && f.date < i.today)
  return {
    shifts: past.length,
    checked: checked.length,
    onTime,
    onTimePct: checked.length ? Math.round((onTime / checked.length) * 100) : null,
    lates: flags.filter((f) => f.kind === 'late').length,
    noShows: flags.filter((f) => f.kind === 'no_show').length,
    lates30: flags.filter((f) => f.date >= d30).length,
    latesPrior60: flags.filter((f) => f.date < d30).length,
    missingClockOuts: i.missingClockOuts,
    positions,
    positionsWorked: POSITIONS.filter((p) => (positions[p] ?? 0) >= 2),
    opensOrCloses: past.filter((s) => {
      const b = i.dayBounds.get(s.date)
      return !!b && (s.startsAt <= b.first || s.endsAt >= b.last)
    }).length,
    pickups90: i.pickups90,
    pickups30: i.pickups30,
    // Averaged over the last 4 weeks the shop had a schedule (a new shop, or demo data, may have fewer).
    scheduledWeekMinutes: Math.round(past.filter((s) => s.date >= addDays(i.today, -28)).reduce((n, s) => n + shiftMins(s), 0) / Math.max(1, new Set([...i.dayBounds.keys()].filter((d) => d >= addDays(i.today, -28) && d < i.today).map(mondayOf)).size)),
    wantedWeekMinutes: i.wantedWeekMinutes,
    latestReview: i.latestReview,
  }
}

/** The shop's earliest start and latest end per date, from all its shifts. */
export function dayBounds(shifts: InsightShift[]): Map<string, { first: number; last: number }> {
  const m = new Map<string, { first: number; last: number }>()
  for (const s of shifts) {
    const b = m.get(s.date)
    m.set(s.date, b ? { first: Math.min(b.first, s.startsAt), last: Math.max(b.last, s.endsAt) } : { first: s.startsAt, last: s.endsAt })
  }
  return m
}

/** Base positions the shop used in these shifts, in the usual order. */
export function shopPositions(shifts: InsightShift[]): Position[] {
  const used = new Set(shifts.flatMap(shiftPositions))
  return POSITIONS.filter((p) => used.has(p))
}

const list = (ps: Position[]) => ps.map((p) => POSITION_LABEL[p]).join(', ')
const hrs = (m: number) => `${Math.round(m / 60)}h`

// ---------------------------------------------------------------------------
// Readiness
// ---------------------------------------------------------------------------

export interface ReadinessItem {
  key: 'shifts' | 'positions' | 'on_time' | 'no_shows' | 'review' | 'opens'
  label: string
  met: boolean | null // null = no data yet
  detail: string
}

export interface Readiness {
  target: Role
  items: ReadinessItem[]
  suggestion: { kind: 'ready' | 'not_yet' | 'no_data'; text: string }
}

export function readiness(role: Role | null, f: PersonFacts, shop: Position[], s: InsightSettings, today: string): Readiness | null {
  const target = benchTarget(role)
  const c = role ? s.readiness[role] : undefined
  if (!target || !c) return null
  const items: ReadinessItem[] = []
  items.push({ key: 'shifts', label: `${c.shifts}+ shifts in 90 days`, met: f.shifts >= c.shifts, detail: `${f.shifts} shifts` })
  const pool = shop.length ? shop : [...POSITIONS]
  const need = c.positions === 'all' ? pool.length : Math.min(c.positions, pool.length)
  const worked = pool.filter((p) => f.positionsWorked.includes(p))
  const missing = pool.filter((p) => !f.positionsWorked.includes(p))
  items.push({
    key: 'positions',
    label: c.positions === 'all' ? `Works every position (${need})` : `Works ${need}+ positions`,
    met: worked.length >= need,
    detail: `${worked.length} of ${pool.length}${worked.length ? `: ${list(worked)}` : ''}${missing.length ? ` · not yet: ${list(missing)}` : ''}`,
  })
  const enough = f.checked >= 8
  items.push({
    key: 'on_time',
    label: `On time ${c.onTimePct}%+`,
    met: enough ? (f.onTimePct ?? 0) >= c.onTimePct : null,
    detail: enough ? `${f.onTime} of ${f.checked} (${f.onTimePct}%)` : 'Not enough Touchpoint timecards yet',
  })
  items.push({
    key: 'no_shows',
    label: c.maxNoShows === 0 ? 'No missed clock-ins' : `At most ${c.maxNoShows} missed clock-in${c.maxNoShows === 1 ? '' : 's'}`,
    met: enough ? f.noShows <= c.maxNoShows : null,
    detail: enough ? (f.noShows ? `${f.noShows} missed` : 'None') : 'Not enough Touchpoint timecards yet',
  })
  if (c.reviewAvg != null) {
    const r = f.latestReview && daysBetween(f.latestReview.date, today) <= 200 ? f.latestReview : null
    items.push({
      key: 'review',
      label: `Latest review ${c.reviewAvg >= 3 && c.reviewAvg < 3.25 ? 'Solid' : c.reviewAvg.toFixed(2)} or better`,
      met: r?.avg != null ? r.avg >= c.reviewAvg : false,
      detail: r?.avg != null ? `Average ${r.avg} of 4` : 'No review in the last 6 months',
    })
  }
  if (c.opensOrCloses > 0) items.push({ key: 'opens', label: `Opened or closed ${c.opensOrCloses}+ times`, met: f.opensOrCloses >= c.opensOrCloses, detail: `${f.opensOrCloses} times` })
  const first = items.find((x) => x.met === false)
  const suggestion: Readiness['suggestion'] =
    f.shifts < 10
      ? { kind: 'no_data', text: 'Not enough data yet (fewer than 10 shifts in 90 days).' }
      : first
        ? { kind: 'not_yet', text: `Not yet: ${first.label.toLowerCase()} (${first.detail}).` }
        : { kind: 'ready', text: items.some((x) => x.met === null) ? `Looks ready for ${ROLE_LABEL[target]} (attendance data incomplete).` : `Looks ready for ${ROLE_LABEL[target]}: recommend.` }
  return { target, items, suggestion }
}

// ---------------------------------------------------------------------------
// Suggested review ratings and sentences
// ---------------------------------------------------------------------------

export interface RatingSuggestion {
  rating: number | null
  why: string
}

export function suggestRatings(areas: string[], f: PersonFacts): Record<string, RatingSuggestion> {
  const out: Record<string, RatingSuggestion> = {}
  for (const a of areas) {
    const k = a.trim().toLowerCase()
    if (k === 'reliability') {
      if (f.checked < 8 || f.onTimePct == null) out[a] = { rating: null, why: 'Not enough Touchpoint timecards yet.' }
      else {
        const pct = f.onTimePct
        let r = pct >= 98 && f.noShows === 0 ? 4 : pct >= 93 ? 3 : pct >= 85 ? 2 : 1
        if (f.noShows >= 2) r = Math.min(r, 2)
        const parts = [`On time ${f.onTime} of ${f.checked} (${pct}%)`, f.noShows ? `${f.noShows} missed clock-in${f.noShows === 1 ? '' : 's'}` : null, f.missingClockOuts ? `${f.missingClockOuts} missing clock-out${f.missingClockOuts === 1 ? '' : 's'}` : null]
        out[a] = { rating: r, why: `${parts.filter(Boolean).join(', ')} in 90 days → ${RATING_LABEL[r]}` }
      }
    } else if (k === 'teamwork') {
      // Only ever in their favor: no pickups says nothing (class, a second job), so no line at all.
      if (f.pickups90) out[a] = { rating: null, why: `Picked up ${f.pickups90} shift${f.pickups90 === 1 ? '' : 's'} for teammates in 90 days.` }
    } else if (k === 'speed' || k === 'quality') {
      out[a] = { rating: null, why: 'From Touchpoint sales, once they are imported.' }
    }
  }
  return out
}

export function suggestSentences(f: PersonFacts, shop: Position[], r: Readiness | null): { strengths: string[]; workOn: string[] } {
  const strengths: string[] = []
  const workOn: string[] = []
  if (f.checked >= 8 && f.onTimePct != null && f.onTimePct >= 95) strengths.push(`On time for ${f.onTime} of ${f.checked} shifts in the last 90 days.`)
  if (f.positionsWorked.length >= 3) strengths.push(`Works ${f.positionsWorked.length} positions: ${list(f.positionsWorked)}.`)
  if (f.opensOrCloses >= 5) strengths.push(`Trusted to open or close: ${f.opensOrCloses} times in 90 days.`)
  if (f.pickups90 >= 2) strengths.push(`Picked up ${f.pickups90} shifts for teammates.`)
  if (f.lates + f.noShows >= 2) workOn.push(`Being on time: ${f.lates} late${f.noShows ? ` and ${f.noShows} missed` : ''} clock-in${f.lates + f.noShows === 1 ? '' : 's'} in 90 days.`)
  if (f.missingClockOuts >= 2) workOn.push(`Clocking out: ${f.missingClockOuts} missing clock-outs in 90 days.`)
  const missing = (shop.length ? shop : [...POSITIONS]).filter((p) => !f.positionsWorked.includes(p))
  if (missing.length && missing.length <= 3) workOn.push(`Learning ${list(missing)}.`)
  const gap = r?.items.find((x) => x.met === false && x.key === 'opens')
  if (gap) workOn.push(`Getting opening or closing experience (${gap.detail} so far).`)
  return { strengths, workOn }
}

// ---------------------------------------------------------------------------
// Weekly suggestions for the manager
// ---------------------------------------------------------------------------

export type SuggestionKind = 'attendance' | 'hours' | 'coverage' | 'stalled' | 'bench' | 'thanks'

export interface Suggestion {
  key: string // stable, for Got it
  kind: SuggestionKind
  userId: number | null
  title: string
  detail: string
}

export interface SuggestionPerson {
  id: number
  firstName: string
  name: string
  role: Role | null
  gradeSince: string | null
  benchRole: string | null
  benchSince: string | null
}

export interface SuggestionInput {
  today: string
  people: SuggestionPerson[] // active crew at the shop (not the store manager)
  facts: Map<number, PersonFacts>
  likes: Map<number, Position[]> // Favorite positions
  recentShifts: InsightShift[] // the shop's shifts, last 6 weeks
  openLateFollowUps: Set<number>
  waitsInARow: Map<number, number>
  shiftLeaders: number // at the shop now
  dismissed: Set<string>
}

const ORDER: SuggestionKind[] = ['attendance', 'hours', 'coverage', 'stalled', 'bench', 'thanks']

export function managerSuggestions(i: SuggestionInput, s: InsightSettings): Suggestion[] {
  const out: Suggestion[] = []
  const crew = new Set(i.people.map((p) => p.id))
  for (const p of i.people) {
    const f = i.facts.get(p.id)
    if (!f) continue
    if (f.lates30 >= 2 && f.latesPrior60 === 0 && !i.openLateFollowUps.has(p.id))
      out.push({ key: `attendance:${p.id}`, kind: 'attendance', userId: p.id, title: `${p.firstName}'s attendance is slipping`, detail: `${f.lates30} late or missed clock-ins in the last 30 days, after none in the 60 before. Worth a quick word before it becomes a pattern.` })
    if (f.wantedWeekMinutes && f.shifts >= 4) {
      const gap = f.scheduledWeekMinutes - f.wantedWeekMinutes
      if (Math.abs(gap) >= s.hoursGapMinutes)
        out.push({
          key: `hours:${p.id}:${gap < 0 ? 'under' : 'over'}`,
          kind: 'hours',
          userId: p.id,
          title: gap < 0 ? `${p.firstName} wants more hours` : `${p.firstName} is over the hours they want`,
          detail: `Wants ${hrs(f.wantedWeekMinutes)} a week, scheduled about ${hrs(f.scheduledWeekMinutes)} over the last 4 weeks.${gap < 0 ? ' Too few hours is when people start looking elsewhere.' : ''}`,
        })
    }
    if (p.role === 'trainee' && p.gradeSince && daysBetween(p.gradeSince, i.today) >= s.stalledTraineeDays)
      out.push({ key: `stalled:${p.id}:trainee`, kind: 'stalled', userId: p.id, title: `${p.firstName} has been a Trainee ${Math.round(daysBetween(p.gradeSince, i.today) / 30)} months`, detail: 'Is something holding them back? Their raise check and readiness are on their page.' })
    const waits = i.waitsInARow.get(p.id) ?? 0
    if (waits >= 2 && p.role !== 'animal' && p.role !== 'trainee')
      out.push({ key: `stalled:${p.id}:waits${waits}`, kind: 'stalled', userId: p.id, title: `${p.firstName}: "Not yet" ${waits} times in a row`, detail: 'Check their readiness: what is still missing, and is there a plan for it?' })
    if (p.benchRole && p.benchRole === p.role && p.benchSince) {
      const days = daysBetween(p.benchSince, i.today)
      const target = benchTarget(p.role)
      if (target === 'shift_leader' && i.shiftLeaders < 2)
        out.push({ key: `bench:${p.id}:openSL`, kind: 'bench', userId: p.id, title: `Only ${i.shiftLeaders} Shift Leader${i.shiftLeaders === 1 ? '' : 's'}, and ${p.firstName} is ready`, detail: `${p.firstName} has been on the leadership bench since ${p.benchSince}. Recommend them for Shift Leader?` })
      else if (days >= s.benchDays)
        out.push({ key: `bench:${p.id}`, kind: 'bench', userId: p.id, title: `${p.firstName} has been on the bench ${Math.round(days / 30)} months`, detail: `Ready for ${target ? ROLE_LABEL[target] : 'the next role'} with no spot yet. Make sure they know where they stand.` })
    }
    if (f.pickups30 >= s.thanksPickups)
      out.push({ key: `thanks:${p.id}`, kind: 'thanks', userId: p.id, title: `Thank ${p.firstName}`, detail: `Picked up ${f.pickups30} shifts for teammates in the last 30 days.` })
    else if (f.checked >= s.thanksShifts && f.lates === 0 && f.noShows === 0)
      out.push({ key: `thanks:${p.id}`, kind: 'thanks', userId: p.id, title: `Thank ${p.firstName}`, detail: `On time for every one of ${f.checked} shifts in the last 90 days.` })
  }
  // Positions only one person (or nobody) has worked in 6 weeks, with who to train.
  const recent = i.recentShifts.filter((x) => crew.has(x.userId))
  for (const pos of shopPositions(i.recentShifts)) {
    const who = new Set(recent.filter((x) => shiftPositions(x).includes(pos)).map((x) => x.userId))
    if (who.size > 1) continue
    const only = i.people.find((p) => who.has(p.id))
    const train = i.people.filter((p) => !who.has(p.id) && p.role !== 'trainee' && (i.likes.get(p.id) ?? []).includes(pos) && (i.facts.get(p.id)?.positions[pos] ?? 0) < 2).map((p) => p.firstName)
    out.push({
      key: `coverage:${pos}`,
      kind: 'coverage',
      userId: only?.id ?? null,
      title: only ? `Only ${only.firstName} has worked ${POSITION_LABEL[pos]} in 6 weeks` : `Nobody on the crew has worked ${POSITION_LABEL[pos]} in 6 weeks`,
      detail: train.length ? `${train.slice(0, 3).join(', ')} marked it a Favorite: train ${train.length === 1 ? 'them' : 'one of them'} on it.` : 'Train a second person on it, so one call-out doesn’t leave it empty.',
    })
  }
  // 3+ people under (or over) their hours: one item listing them all.
  for (const dir of ['under', 'over'] as const) {
    const group = out.filter((x) => x.key.startsWith('hours:') && x.key.endsWith(`:${dir}`))
    if (group.length < 3) continue
    const lines = group.map((x) => {
      const f = i.facts.get(x.userId!)!
      return `${i.people.find((p) => p.id === x.userId)!.firstName} ${hrs(f.scheduledWeekMinutes)} of ${hrs(f.wantedWeekMinutes!)}`
    })
    out.splice(out.indexOf(group[0]), 0, {
      key: `hours:${dir}:${group.map((x) => x.userId).sort((a, b) => a! - b!).join('-')}`,
      kind: 'hours',
      userId: null,
      title: `${group.length} people ${dir === 'under' ? 'want more hours' : 'are over the hours they want'}`,
      detail: `Scheduled a week (last 4 weeks) of what they want: ${lines.join(', ')}.${dir === 'under' ? ' Too few hours is when people start looking elsewhere.' : ''}`,
    })
    for (const x of group) out.splice(out.indexOf(x), 1)
  }
  return out.filter((x) => !i.dismissed.has(x.key)).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))
}

/** Hidden until this date after Got it. */
export const dismissUntil = (today: string, s: InsightSettings) => addDays(today, s.dismissDays)

// ---------------------------------------------------------------------------
// Trends on the person page (docs/team-insights.md §5)
// ---------------------------------------------------------------------------

export interface MonthTrend {
  month: string // YYYY-MM
  shifts: number
  positions: Partial<Record<Position, number>>
  checked: number // shifts on days a timecard import covers
  onTimePct: number | null
}

export interface CoachingEffect {
  id: number
  kind: string
  date: string
  before: { shifts: number; misses: number }
  after: { shifts: number; misses: number; days: number }
  tooSoon: boolean
}

export interface TrendInput {
  today: string
  shifts: InsightShift[] // this person's shifts, last 12 months
  flags: { shiftId: number | null; date: string }[] // late or missed, not disregarded, last 12 months
  timecardsThrough: string | null
  reviews: { date: string; avg: number | null }[]
  coaching: { id: number; kind: string; date: string }[]
}

export interface PersonTrends {
  months: MonthTrend[] // oldest first
  reviews: { date: string; avg: number }[] // oldest first
  coaching: CoachingEffect[] // newest first
}

const monthOf = (d: string) => d.slice(0, 7)
function lastMonths(today: string, n: number): string[] {
  const [y, m] = today.split('-').map(Number)
  return Array.from({ length: n }, (_, i) => {
    const t = new Date(Date.UTC(y, m - 1 - (n - 1 - i), 1))
    return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`
  })
}

export function personTrends(i: TrendInput, months = 6, windowDays = 30, tooSoonDays = 7): PersonTrends {
  const past = i.shifts.filter((s) => s.date < i.today)
  const missed = (s: InsightShift) => i.flags.some((f) => (f.shiftId != null ? f.shiftId === s.id : f.date === s.date))
  const covered = (s: InsightShift) => !!i.timecardsThrough && s.date <= i.timecardsThrough
  const monthRows = lastMonths(i.today, months).map((month): MonthTrend => {
    const ss = past.filter((s) => monthOf(s.date) === month)
    const positions: Partial<Record<Position, number>> = {}
    for (const s of ss) for (const p of shiftPositions(s)) positions[p] = (positions[p] ?? 0) + 1
    const checked = ss.filter(covered)
    return { month, shifts: ss.length, positions, checked: checked.length, onTimePct: checked.length ? Math.round((checked.filter((s) => !missed(s)).length / checked.length) * 100) : null }
  })
  const windowStats = (from: string, to: string) => {
    const ss = past.filter((s) => s.date >= from && s.date <= to && covered(s))
    return { shifts: ss.length, misses: ss.filter(missed).length }
  }
  const coaching = i.coaching
    .filter((c) => c.date >= addDays(i.today, -365) && c.date <= i.today)
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((c): CoachingEffect => {
      const end = addDays(c.date, windowDays)
      const lastDay = end < i.today ? end : addDays(i.today, -1)
      return {
        id: c.id,
        kind: c.kind,
        date: c.date,
        before: windowStats(addDays(c.date, -windowDays), addDays(c.date, -1)),
        after: { ...windowStats(addDays(c.date, 1), lastDay), days: Math.max(0, Math.min(windowDays, daysBetween(c.date, i.today) - 1)) },
        tooSoon: daysBetween(c.date, i.today) < tooSoonDays,
      }
    })
  return {
    months: monthRows,
    reviews: i.reviews.filter((r): r is { date: string; avg: number } => r.avg != null).sort((a, b) => a.date.localeCompare(b.date)),
    coaching,
  }
}
