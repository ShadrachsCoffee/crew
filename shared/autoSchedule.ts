/**
 * Auto-schedule: builds a draft week for one store (docs/auto-schedule.md).
 * Pure: the API loads everything from the database and passes it in; nothing here touches storage.
 *
 * Projected sales (shared/sales.ts) drive the labor % target, busy-day Floaters and the slow-day closing Middle.
 * Skill comes from each person's rush-hour pace at the position (shared/storeData.ts positionPeople, Dec 17, 2026).
 * Not built yet:
 * manager float shifts on the busiest days, and leader rotation swaps.
 */
import { addDays, weekdayIndex } from './dates'
import { POSITION_BASE, POSITION_LABEL, type Position, type Role, type ShiftPosition } from './constants'
import type { Availability, Preferences } from './availability'
import type { DayHours } from './calendar'
import type { Promo } from './promos'
import { DAY_MAX_MINUTES, MIN_SHIFT_MINUTES } from './rules'
import { fairnessAverage, fairnessCounts, type FairCounts } from './fairness'
import { laborPct, type DayLevel } from './sales'

// ---------------------------------------------------------------------------
// Rules (per store, Rules dialog) and scoring weights
// ---------------------------------------------------------------------------

export interface AutoRules {
  /** Openers start this many minutes before opening; closers stay this long after closing. Decided by Dustin, Dec 11, 2026. */
  prepMinutes: number
  samePosLimitOn: boolean
  samePosLimitDays: number
  /** When on, never bent, even if the slot stays empty (decided by Dustin, Dec 15, 2026). */
  noThreeSaturdays: boolean
  leaderCapOn: boolean
  leaderCap: number
  leadersRotateAll: boolean
  leadersFloatFirst: boolean
  laborTargetOn: boolean
  laborTargetPct: number
  usePreferences: boolean
  crewSizeOn: boolean
  openers: number
  closers: number
  rushOn: boolean
  rushPeople: number
  rushStartMin: number
  rushEndMin: number
  traineesNoOpenClose: boolean
  traineesOff: boolean
  leadersOnly: boolean
  promoExtra: boolean
  aimRequestedHours: boolean
  /** Add Hot Bar or Middle shifts where Station workload needs more people than the plan has (Dec 17, 2026). */
  workloadOn: boolean
  /** At most this many such shifts a day. */
  workloadMax: number
}

export const DEFAULT_AUTO_RULES: AutoRules = {
  prepMinutes: 30,
  samePosLimitOn: true,
  samePosLimitDays: 3,
  noThreeSaturdays: true,
  leaderCapOn: true,
  leaderCap: 2,
  leadersRotateAll: true,
  leadersFloatFirst: true,
  laborTargetOn: false,
  laborTargetPct: 20,
  usePreferences: true,
  crewSizeOn: false,
  openers: 3,
  closers: 3,
  rushOn: false,
  rushPeople: 6,
  rushStartMin: 6 * 60 + 30,
  rushEndMin: 9 * 60 + 30,
  traineesNoOpenClose: false,
  traineesOff: false,
  leadersOnly: false,
  promoExtra: true,
  aimRequestedHours: true,
  workloadOn: true,
  workloadMax: 2,
}

/** Every scoring number in one place, so they can be tuned (docs/auto-schedule.md §5). */
// Hard rules for auto-schedule, warnings for hand-built shifts: no shift under 3 hours, 8 hours a day at most.
export { DAY_MAX_MINUTES, MIN_SHIFT_MINUTES } from './rules'

export const AUTO_WEIGHTS = {
  skillFallback: 68, // skill score with under 3 hours at the position (store average = 75)
  skillFallbackTrainee: 55,
  skillAverage: 75, // 3+ hours at the position: 75, plus or minus their rush-hour pace once there is one
  skillPacePoints: 100, // points per 100% of pace: +6% above the shop's usual = +6
  skillPaceCap: 0.2, // pace counts up to ±20% (±20 points), so one number can't decide everything
  skillMinMinutes: 3 * 60,
  hoursTarget: 40, // ± scaled by how far below/above requested weekly hours
  underHalfHours: 30,
  defaultWeekMinutes: 32 * 60, // requested hours when not set
  favorite: 16,
  ratherNot: -22,
  preferredTime: 16,
  oppositeTime: -22,
  pendingTimeOff: -80, // asked for the day off, not yet decided: only if no one else fits (Dustin, Dec 15, 2026)
  traineeWindowOrLead: -12,
  manager: -6,
  leaderNewPosition: 24, // Manager/AM on a position they haven't worked this week
  leaderFloat: 20, // Manager/AM on Floater (first pick)
  random: 6, // ± half of this, so identical weeks don't come out the same
  secondShift: -18, // already working that day: a second shift goes to them only when it suits better than someone off
  partShift: -10, // a shift cut to fit someone's availability: only when no one can work it all
  fairClose: -6, // per close above the team average (last 3 weeks and this one), so closes are spread out
  fairSaturday: -6, // per Saturday above the team average, same window
  cheaperWage: -4, // with a labor target: per $1/hr above the store's average wage
}

const int = (v: unknown, d: number, min: number, max: number) => (Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : d)
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d)

/** Stored rules with anything missing or out of range filled from the defaults. */
export function autoRules(v: unknown): AutoRules {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const d = DEFAULT_AUTO_RULES
  return {
    prepMinutes: int(o.prepMinutes, d.prepMinutes, 0, 60),
    samePosLimitOn: bool(o.samePosLimitOn, d.samePosLimitOn),
    samePosLimitDays: int(o.samePosLimitDays, d.samePosLimitDays, 2, 6),
    noThreeSaturdays: bool(o.noThreeSaturdays, d.noThreeSaturdays),
    leaderCapOn: bool(o.leaderCapOn, d.leaderCapOn),
    leaderCap: int(o.leaderCap, d.leaderCap, 1, 6),
    leadersRotateAll: bool(o.leadersRotateAll, d.leadersRotateAll),
    leadersFloatFirst: bool(o.leadersFloatFirst, d.leadersFloatFirst),
    laborTargetOn: bool(o.laborTargetOn, d.laborTargetOn),
    laborTargetPct: int(o.laborTargetPct, d.laborTargetPct, 5, 60),
    usePreferences: bool(o.usePreferences, d.usePreferences),
    crewSizeOn: bool(o.crewSizeOn, d.crewSizeOn),
    openers: int(o.openers, d.openers, 1, 10),
    closers: int(o.closers, d.closers, 1, 10),
    rushOn: bool(o.rushOn, d.rushOn),
    rushPeople: int(o.rushPeople, d.rushPeople, 1, 20),
    rushStartMin: int(o.rushStartMin, d.rushStartMin, 0, 24 * 60),
    rushEndMin: int(o.rushEndMin, d.rushEndMin, 0, 24 * 60),
    traineesNoOpenClose: bool(o.traineesNoOpenClose, d.traineesNoOpenClose),
    traineesOff: bool(o.traineesOff, d.traineesOff),
    leadersOnly: bool(o.leadersOnly, d.leadersOnly),
    promoExtra: bool(o.promoExtra, d.promoExtra),
    aimRequestedHours: bool(o.aimRequestedHours, d.aimRequestedHours),
    workloadOn: bool(o.workloadOn, d.workloadOn),
    workloadMax: int(o.workloadMax, d.workloadMax, 1, 6),
  }
}

/** Problems with rules sent by a client (empty when fine). */
export function validateRules(v: unknown): string[] {
  if (!v || typeof v !== 'object') return ['Pick the rules.']
  const o = v as Record<string, unknown>
  const errors: string[] = []
  const num = (k: keyof AutoRules, min: number, max: number, label: string) => {
    if (o[k] !== undefined && !(Number.isInteger(o[k]) && (o[k] as number) >= min && (o[k] as number) <= max)) errors.push(`${label} must be ${min} to ${max}.`)
  }
  num('prepMinutes', 0, 60, 'Prep and cleanup minutes')
  num('samePosLimitDays', 2, 6, 'Days in a row in one position')
  num('leaderCap', 1, 6, 'Managers and assistant managers at once')
  num('laborTargetPct', 5, 60, 'Labor target')
  num('openers', 1, 10, 'Openers')
  num('closers', 1, 10, 'Closers')
  num('rushPeople', 1, 20, 'People for the morning rush')
  num('rushStartMin', 0, 24 * 60, 'Rush start')
  num('rushEndMin', 0, 24 * 60, 'Rush end')
  num('workloadMax', 1, 6, 'Extra station shifts a day')
  const r = autoRules(o)
  if (r.rushOn && r.rushEndMin - r.rushStartMin < 60) errors.push('The morning rush must be at least an hour.')
  for (const [k, val] of Object.entries(o)) if (!(k in DEFAULT_AUTO_RULES)) errors.push(`Unknown rule: ${k}`)
  else if (typeof (DEFAULT_AUTO_RULES as unknown as Record<string, unknown>)[k] === 'boolean' && typeof val !== 'boolean') errors.push(`Unknown value for ${k}.`)
  return errors
}

const clock = (m: number) => {
  const h = Math.floor(m / 60) % 24
  const mm = m % 60
  return `${h % 12 || 12}${mm ? `:${String(mm).padStart(2, '0')}` : ''}${h < 12 ? 'a' : 'p'}`
}

/** One-line summary of the active rules, for the auto-schedule bar. */
export function rulesSummary(r: AutoRules): string {
  const parts: string[] = []
  if (r.samePosLimitOn) parts.push(`no ${r.samePosLimitDays} days in a row in one position`)
  if (r.noThreeSaturdays) parts.push('no 3 Saturdays in a row')
  if (r.leaderCapOn) parts.push(`max ${r.leaderCap} managers/AMs at once`)
  if (r.crewSizeOn) parts.push(`${r.openers} openers, ${r.closers} closers`)
  if (r.rushOn) parts.push(`${r.rushPeople} on for the rush ${clock(r.rushStartMin)}–${clock(r.rushEndMin)}`)
  if (r.workloadOn) parts.push(`up to ${r.workloadMax} station shifts a day by workload`)
  if (r.leadersOnly) parts.push('leaders only')
  else if (r.traineesOff) parts.push('no trainees')
  else if (r.traineesNoOpenClose) parts.push("trainees don't open or close")
  if (r.usePreferences) parts.push('preferences on')
  parts.push(r.prepMinutes ? `${r.prepMinutes} min prep and cleanup` : 'no prep time')
  return parts.join(' · ')
}

// ---------------------------------------------------------------------------
// Generator
// ---------------------------------------------------------------------------

export interface GenPerson {
  id: number
  name: string
  role: Role | null
  wageCents: number | null
  availability: Availability | null
  preferences: Preferences | null
  /** Hours and rush-hour pace at each position over the last 13 weeks (Touchpoint timecards and sales). */
  skills?: Partial<Record<Position, { minutes: number; pace: number | null }>>
}

/**
 * Skill score for a position (store average = 75): the fallback with under 3 hours there; otherwise 75 plus
 * their rush-hour pace (sales per person in the shop's busiest hours against usual for that hour, an estimate),
 * capped at ±20 points. Someone with hours but no pace yet counts as average.
 */
export function skillScore(p: Pick<GenPerson, 'role' | 'skills'>, base: Position): number {
  const W = AUTO_WEIGHTS
  const k = p.skills?.[base]
  if (!k || k.minutes < W.skillMinMinutes) return p.role === 'trainee' ? W.skillFallbackTrainee : W.skillFallback
  const pace = k.pace == null ? 0 : Math.max(-W.skillPaceCap, Math.min(W.skillPaceCap, k.pace))
  return Math.round(W.skillAverage + pace * W.skillPacePoints)
}

export interface GenShift {
  userId: number
  date: string
  startMin: number
  endMin: number
  segments: { position: string; minutes: number }[]
  note?: string | null
}

export interface GenDay {
  date: string
  hours: DayHours
  promos: Promo[]
  /** Projected sales and busy/slow level; null without Touchpoint sales. */
  sales?: { cents: number; level: DayLevel } | null
  /** The station with more drink work during the midday shift's hours (Station workload); null = no drink data. */
  middayStation?: 'hot_bar' | 'middle' | null
  /** People needed at Hot Bar and Middle each hour on this weekday (Station workload); null = no drink data. */
  need?: HourNeed[] | null
}

export interface HourNeed {
  hour: number
  hotBar: number
  middle: number
}

export interface GenInput {
  days: GenDay[] // the week's Mon–Sat
  today: string
  people: GenPerson[]
  positions: readonly ShiftPosition[] // the shop layout
  approvedOff: { userId: number; startDate: string; endDate: string }[]
  pendingOff: { userId: number; startDate: string; endDate: string }[]
  keep: GenShift[] // shifts already this week that stay
  history: GenShift[] // earlier weeks (streak and Saturday rules)
  rules: AutoRules
  limits: { weeklyMaxMinutes: number; maxShiftMinutes: number }
  seed: number
  /** The whole week's projected sales (even when generating one day); null without Touchpoint sales. */
  weekSalesCents?: number | null
  /** Most people at each position at once (shared/shopLayout.ts stationCaps); none = no limit. */
  caps?: Partial<Record<Position, number>>
}

export type SlotKind = 'open' | 'close' | 'rush' | 'midday' | 'promo' | 'busy' | 'workload'
export const SLOT_NOTE: Record<SlotKind, string> = { open: 'Opener', close: 'Closer', rush: 'Morning rush', midday: 'Midday', promo: 'Promo', busy: 'Busy day', workload: 'Station workload' }

export interface Unfilled {
  date: string
  startMin: number
  endMin: number
  position: ShiftPosition
  needLeader: boolean
  kind: SlotKind
  leftForCrew: boolean // leaders-only rule: a crew slot left for the manager to fill
}

export type RuleKey = 'samePos' | 'saturdays' | 'leaderCap' | 'trainees' | 'leadersOnly'
export const RULE_BLOCK_TEXT: Record<RuleKey, (n: number) => string> = {
  samePos: (n) => `${n} kept off a position they'd have worked too many days in a row`,
  saturdays: (n) => `${n} kept off a 3rd Saturday in a row`,
  leaderCap: (n) => `${n} kept off to cap managers and assistant managers on at once`,
  trainees: (n) => `${n} trainee${n === 1 ? '' : 's'} kept off by the trainee rules`,
  leadersOnly: (n) => `${n} crew member${n === 1 ? '' : 's'} left off (leaders only)`,
}

export interface GenSummary {
  created: number
  minutes: number
  laborCents: number | null // wages × hours of the new shifts (people without a wage count as 0); null when the viewer can't see wages
  unfilled: Unfilled[]
  leaders: { userId: number; name: string; missing: Position[]; floaters: number }[]
  ruleBlocks: Partial<Record<RuleKey, number>>
  /** Shifts that went past the days-in-a-row limit because no one else could take them. */
  samePosBent: number
  /** Rush and midday extras given as 4 hours because no one could work the full length. */
  shortened: number
  /** Extras cut to fit inside someone's availability (at least 3 hours). */
  fitted: number
  /** Opening or closing spots split between two people because no one could work all of it. */
  split: number
  prefs: { favorite: number; ratherNot: number; preferredTime: number }
  belowRequested: { userId: number; name: string; minutes: number; target: number }[]
  noAvailability: { userId: number; name: string }[]
  daysSkipped: string[] // past days in this week, not scheduled
  /** With projected sales: the whole week's labor (kept + new shifts) against sales. Null without sales data. */
  labor?: LaborSummary | null
}

export interface LaborSummary {
  costCents: number | null // null when the viewer can't see wages
  salesCents: number
  pct: number | null
  targetPct: number | null // null when the target is off
  /** The minimum opening and closing crews alone are over the target. */
  overAtMinimum: boolean
  /** Extra shifts left off to stay at or under the target. */
  leftOff: { date: string; startMin: number; endMin: number; position: ShiftPosition; kind: SlotKind }[]
  busyDays: string[]
  slowDays: string[]
}

export interface GenResult {
  shifts: GenShift[]
  summary: GenSummary
}

const LEADER_ROLES: Role[] = ['shift_leader', 'assistant_manager', 'manager']
const MGR_ROLES: Role[] = ['assistant_manager', 'manager']
export const isLeader = (r: Role | null) => !!r && LEADER_ROLES.includes(r)
const isMgr = (r: Role | null) => !!r && MGR_ROLES.includes(r)

/** Small seeded random number generator (mulberry32), so a run can be repeated in tests. */
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface Slot {
  date: string
  start: number
  end: number
  position: ShiftPosition
  kind: SlotKind
  note: string
  /** Extra coverage: added only while the week stays under the labor target. */
  optional: boolean
}

/**
 * Staff by the hour (docs/auto-schedule.md §5, Dec 17, 2026): where Station workload needs more people at Hot Bar
 * or Middle than the day's planned shifts give, extra shifts at that station, at most `max` a day, each 3 to 6
 * hours. A planned shift counts for an hour when it's on at half past. Floaters fill the bigger gap first; Line
 * Busters and Window don't make drinks. A shop without Middle counts all drink work at Hot Bar.
 */
export function workloadSlots(need: HourNeed[], planned: { start: number; end: number; position: ShiftPosition }[], o: { dayStart: number; dayEnd: number; max: number; hasMiddle: boolean }) {
  const on = (h: number, base: Position) => planned.filter((s) => POSITION_BASE[s.position] === base && s.start <= h * 60 + 30 && s.end > h * 60 + 30).length
  const short = new Map<number, { hot_bar: number; middle: number }>()
  for (const n of need) {
    const hot = o.hasMiddle ? n.hotBar : n.hotBar + n.middle
    const mid = o.hasMiddle ? n.middle : 0
    const g = { hot_bar: Math.max(0, hot - on(n.hour, 'hot_bar')), middle: o.hasMiddle ? Math.max(0, mid - on(n.hour, 'middle')) : 0 }
    for (let f = on(n.hour, 'floater'); f > 0 && g.hot_bar + g.middle > 0; f--) g[g.hot_bar >= g.middle ? 'hot_bar' : 'middle']--
    short.set(n.hour, g)
  }
  const out: { station: 'hot_bar' | 'middle'; start: number; end: number; peak: number }[] = []
  const first = Math.ceil(o.dayStart / 60)
  const last = Math.floor(o.dayEnd / 60) - 1
  const gap = (h: number, st: 'hot_bar' | 'middle') => short.get(h)?.[st] ?? 0
  while (out.length < o.max) {
    // The biggest gap; ties go to the earlier hour and Hot Bar.
    let best: { h: number; st: 'hot_bar' | 'middle'; v: number } | null = null
    for (const h of [...short.keys()].sort((a, b) => a - b))
      for (const st of ['hot_bar', 'middle'] as const) if (gap(h, st) > 0 && (!best || gap(h, st) > best.v)) best = { h, st, v: gap(h, st) }
    if (!best) break
    let a = best.h
    let b = best.h
    // Grow toward the side with the bigger gap while both ends still need someone, up to 6 hours.
    while (b - a + 1 < 6) {
      const l = a - 1 >= first ? gap(a - 1, best.st) : 0
      const r = b + 1 <= last ? gap(b + 1, best.st) : 0
      if (!l && !r) break
      if (r >= l) b++
      else a--
    }
    // At least 3 hours: add hours on whichever side the day allows.
    while (b - a + 1 < 3 && (b < last || a > first)) {
      if (b < last) b++
      else a--
    }
    if (b - a + 1 < 3) break
    for (let h = a; h <= b; h++) {
      const g = short.get(h)
      if (g && g[best.st] > 0) g[best.st]--
    }
    out.push({ station: best.st, start: Math.max(a * 60, o.dayStart), end: Math.min((b + 1) * 60, o.dayEnd), peak: best.v })
  }
  return out
}

/** Opening/closing crew positions in order, from the shop layout. */
export function crewPositions(positions: readonly ShiftPosition[], n: number): ShiftPosition[] {
  const has = (p: ShiftPosition) => positions.includes(p)
  const windows = positions.filter((p) => POSITION_BASE[p] === 'window')
  const hotBars = positions.filter((p) => POSITION_BASE[p] === 'hot_bar')
  const core = [...windows, ...hotBars, ...(has('middle') ? (['middle'] as const) : [])]
  const extra = [...(has('line_buster') ? (['line_buster'] as const) : []), ...(has('floater') ? (['floater'] as const) : []), ...hotBars, ...(has('middle') ? (['middle'] as const) : []), ...(has('floater') ? (['floater'] as const) : [])]
  const order: ShiftPosition[] = [...core, ...extra]
  const out: ShiftPosition[] = []
  for (let i = 0; out.length < n && order.length; i++) out.push(order[i % order.length])
  return out
}

/** Default crew size: one per Window and Hot Bar, plus Middle (3 at a one-lane shop, 5 at a two-lane shop). */
export const defaultCrewSize = (positions: readonly ShiftPosition[]) => positions.filter((p) => ['window', 'hot_bar', 'middle'].includes(POSITION_BASE[p])).length

const overlaps = (a: { startMin: number; endMin: number }, s: number, e: number) => a.startMin < e && s < a.endMin
const prevStoreDay = (d: string) => (weekdayIndex(d) === 0 ? addDays(d, -2) : addDays(d, -1)) // Monday → Saturday (Sundays closed)
const nextStoreDay = (d: string) => (weekdayIndex(d) === 5 ? addDays(d, 2) : addDays(d, 1))

export function generateWeek(input: GenInput): GenResult {
  const { rules, positions } = input
  const W = AUTO_WEIGHTS
  const random = rng(input.seed)
  const P = rules.prepMinutes
  const people = input.people.filter((p) => p.role != null)
  const byId = new Map(people.map((p) => [p.id, p]))
  const created: GenShift[] = []
  const all = () => [...input.keep, ...created]
  // ---- Labor (docs/auto-schedule.md §5): wages × hours of the whole week against projected sales ----
  const salesCents = input.weekSalesCents && input.weekSalesCents > 0 ? input.weekSalesCents : null
  const target = rules.laborTargetOn && salesCents ? (salesCents * rules.laborTargetPct) / 100 : null
  const wages = people.map((p) => p.wageCents).filter((w): w is number => w != null && w > 0)
  const avgWage = wages.length ? wages.reduce((a, b) => a + b, 0) / wages.length : 0
  const wageOf = new Map(input.people.map((p) => [p.id, p.wageCents ?? 0]))
  const costOf = (list: GenShift[]) => list.reduce((a, x) => a + (wageOf.get(x.userId) ?? 0) * (x.endMin - x.startMin) / 60, 0)
  const keepCost = costOf(input.keep)
  const weekCost = () => keepCost + costOf(created)
  const ruleBlocks: Partial<Record<RuleKey, Set<string>>> = {}
  const block = (k: RuleKey, who: number, date: string) => (ruleBlocks[k] ??= new Set()).add(`${who}|${date}`)

  // ---- Step 1: slots per open day, today on ----
  const groups: { kind: 'open' | 'close'; date: string; start: number; end: number; positions: ShiftPosition[] }[] = []
  const singles: Slot[] = []
  const daysSkipped: string[] = []
  /** Max people at a base position at any moment in [start, end), among these shifts. */
  const peak = (list: { start: number; end: number; position: ShiftPosition }[], base: Position, start: number, end: number) => {
    const at = list.filter((x) => POSITION_BASE[x.position] === base && x.start < end && start < x.end)
    return Math.max(0, ...[start, ...at.map((x) => x.start).filter((t) => t > start)].map((t) => at.filter((x) => x.start <= t && t < x.end).length))
  }
  for (const day of input.days) {
    const firstSingle = singles.length
    const h = day.hours
    if (day.date < input.today) {
      daysSkipped.push(day.date)
      continue
    }
    if (h.closed || h.open == null || h.close == null) continue
    const open = h.open
    const close = h.close
    const dayStart = Math.max(0, open - P)
    const dayEnd = Math.min(24 * 60, close + P)
    const short = close - open <= 8 * 60
    const nOpen = rules.crewSizeOn ? rules.openers : defaultCrewSize(positions)
    const nClose = rules.crewSizeOn ? rules.closers : defaultCrewSize(positions)
    const level = day.sales?.level ?? null
    // Slow days (10%+ below the week's average) leave the closing Middle off, unless openers/closers is set.
    const closeCrew = () => {
      const c = crewPositions(positions, nClose)
      return !rules.crewSizeOn && level === 'slow' && c.length > 2 ? c.filter((p) => POSITION_BASE[p] !== 'middle') : c
    }
    if (short) {
      groups.push({ kind: 'open', date: day.date, start: dayStart, end: dayEnd, positions: crewPositions(positions, nOpen) })
    } else {
      groups.push({ kind: 'open', date: day.date, start: dayStart, end: Math.min(dayStart + 8 * 60, dayEnd), positions: crewPositions(positions, nOpen) })
      groups.push({ kind: 'close', date: day.date, start: Math.max(dayEnd - 8 * 60, dayStart), end: dayEnd, positions: closeCrew() })
    }
    const has = (p: ShiftPosition) => positions.includes(p)
    const firstHot = positions.find((p) => POSITION_BASE[p] === 'hot_bar') ?? positions[0]
    // Morning rush
    if (rules.rushOn) {
      const rs = Math.max(rules.rushStartMin, dayStart)
      const re = Math.min(rules.rushEndMin, dayEnd)
      if (re - rs >= 60) {
        const onAlready = groups.filter((g) => g.date === day.date && g.start <= rs && g.end >= re).reduce((a, g) => a + g.positions.length, 0)
        const order = [...(has('line_buster') ? (['line_buster'] as const) : []), ...(has('floater') ? (['floater'] as const) : []), firstHot, ...(has('middle') ? (['middle'] as const) : []), ...(has('floater') ? (['floater'] as const) : []), ...(has('line_buster') ? (['line_buster'] as const) : [])]
        for (let i = 0; i < rules.rushPeople - onAlready; i++) singles.push({ date: day.date, start: rs, end: re, position: order[i % order.length], kind: 'rush', note: SLOT_NOTE.rush, optional: false })
      }
    } else if (!short) {
      if (has('line_buster')) singles.push({ date: day.date, start: open + 30, end: Math.min(open + 30 + 6 * 60, dayEnd), position: 'line_buster', kind: 'rush', note: SLOT_NOTE.rush, optional: true })
      if (has('floater')) singles.push({ date: day.date, start: open + 60, end: Math.min(open + 60 + 6 * 60, dayEnd), position: 'floater', kind: 'rush', note: SLOT_NOTE.rush, optional: true })
    }
    // Midday: 6 hours from 4 hours after opening at the station with more drink work then (Station workload, from
    // Touchpoint's hourly drink mix); Hot Bar without drink data, or when the shop has no Middle.
    if (!short && open + 4 * 60 + 6 * 60 <= dayEnd) {
      const atMiddle = day.middayStation === 'middle' && has('middle')
      const note = atMiddle ? `${SLOT_NOTE.midday} (Middle is busier then)` : day.middayStation === 'hot_bar' ? `${SLOT_NOTE.midday} (Hot Bar is busier then)` : SLOT_NOTE.midday
      singles.push({ date: day.date, start: open + 4 * 60, end: open + 10 * 60, position: atMiddle ? 'middle' : firstHot, kind: 'midday', note, optional: true })
    }
    // Busy days (8%+ above the week's average): a Floater 10a–3p (Line Buster if the shop has no Floater).
    const busyPos = has('floater') ? 'floater' : has('line_buster') ? 'line_buster' : null
    if (level === 'busy' && busyPos) {
      const bs = Math.max(10 * 60, open)
      const be = Math.min(15 * 60, close)
      if (be - bs >= MIN_SHIFT_MINUTES) singles.push({ date: day.date, start: bs, end: be, position: busyPos, kind: 'busy', note: SLOT_NOTE.busy, optional: true })
    }
    // Promos: extra people during the promo's rush window (or 4 hours from an hour after opening)
    if (rules.promoExtra)
      for (const pr of day.promos) {
        if (!pr.extraStaff) continue
        const ps = Math.max(pr.rushStartMin ?? open + 60, dayStart)
        const pe = Math.min(pr.rushEndMin ?? ps + 4 * 60, dayEnd)
        if (pe - ps < 60) continue
        const order = [...(has('floater') ? (['floater'] as const) : []), ...(has('line_buster') ? (['line_buster'] as const) : []), firstHot, ...(has('middle') ? (['middle'] as const) : [])]
        for (let i = 0; i < pr.extraStaff; i++) singles.push({ date: day.date, start: ps, end: pe, position: order[i % order.length], kind: 'promo', note: `Promo: ${pr.name}`, optional: true })
      }
    // Station caps (decided by Dustin, Dec 17, 2026): an extra person goes where there's room. Required slots first,
    // then extras in fill order; one that would put too many on its station moves to the next spot with room
    // (drink extras only to the other drink station; never to Window), or is left off: more people wouldn't help.
    const planned = [
      ...groups.filter((g) => g.date === day.date).flatMap((g) => g.positions.map((position) => ({ start: g.start, end: g.end, position }))),
      ...input.keep.filter((s) => s.date === day.date).map((s) => ({ start: s.startMin, end: s.endMin, position: s.segments[0].position as ShiftPosition })),
    ]
    const caps = input.caps
    const fits = (pos: ShiftPosition, start: number, end: number) => {
      const cap = caps?.[POSITION_BASE[pos]]
      return cap == null || peak([...planned, ...singles.filter((s) => s.date === day.date)], POSITION_BASE[pos], start, end) < cap
    }
    const drink = (p: ShiftPosition) => ['hot_bar', 'middle'].includes(POSITION_BASE[p])
    const others = (p: ShiftPosition) =>
      (drink(p) ? [firstHot, ...(has('middle') ? (['middle'] as const) : [])] : [...(has('line_buster') ? (['line_buster'] as const) : []), ...(has('middle') ? (['middle'] as const) : []), firstHot, ...(has('floater') ? (['floater'] as const) : [])]).filter(
        (x) => POSITION_BASE[x] !== POSITION_BASE[p],
      )
    if (caps) {
      const fillRank: SlotKind[] = ['promo', 'rush', 'busy', 'midday']
      const daySingles = singles.splice(firstSingle).sort((a, b) => Number(a.optional) - Number(b.optional) || fillRank.indexOf(a.kind) - fillRank.indexOf(b.kind))
      for (const s of daySingles) {
        const pos = [s.position, ...others(s.position)].find((p) => fits(p, s.start, s.end))
        if (pos) singles.push(pos === s.position ? s : { ...s, position: pos, note: s.kind === 'midday' ? `${SLOT_NOTE.midday} (${POSITION_LABEL[POSITION_BASE[s.position]]} is full then)` : s.note })
        else if (!s.optional) singles.push(s)
      }
    }
    // Staff by the hour: extra Hot Bar or Middle where Station workload needs more people than everything above.
    if (rules.workloadOn && day.need?.length) {
      for (const x of workloadSlots(day.need, [...planned, ...singles.filter((s) => s.date === day.date)], { dayStart, dayEnd, max: rules.workloadMax, hasMiddle: has('middle') })) {
        const position = x.station === 'middle' ? 'middle' : firstHot
        if (fits(position, x.start, x.end)) singles.push({ date: day.date, start: x.start, end: x.end, position, kind: 'workload', note: `Extra ${POSITION_LABEL[x.station]} (${SLOT_NOTE.workload})`, optional: true })
      }
    }
  }

  // ---- Eligibility ----
  const weekMinutes = (id: number) => all().filter((s) => s.userId === id).reduce((a, s) => a + (s.endMin - s.startMin), 0)
  const shiftsOn = (id: number, date: string) => [...all(), ...input.history].filter((s) => s.userId === id && s.date === date)
  const onDay = (id: number, date: string) => shiftsOn(id, date).length > 0
  const worksPos = (id: number, date: string, pos: string) => shiftsOn(id, date).some((s) => s.segments.some((x) => x.position === pos))
  const offOn = (list: GenInput['approvedOff'], id: number, date: string) => list.some((t) => t.userId === id && t.startDate <= date && date <= t.endDate)

  /** Why someone can't take a slot: 'hard' for always-applied rules, a rule key for store rules, null when they can. */
  // "Days in a row in one position" bends: a slot nobody else can take is retried without it (decided by Dustin, Dec 15, 2026).
  let bendSamePos = false
  let samePosBent = 0
  /** Run a fill attempt; if it finds no one and the days-in-a-row rule is on, try once more with that rule bent. */
  function orBend<T>(attempt: () => T | null): { found: T | null; bent: boolean } {
    const first = attempt()
    if (first || !rules.samePosLimitOn) return { found: first, bent: false }
    bendSamePos = true
    try {
      const second = attempt()
      return { found: second, bent: !!second }
    } finally {
      bendSamePos = false
    }
  }
  const BENT_NOTE = ' · days in a row (no one else free)'

  function blocked(p: GenPerson, date: string, start: number, end: number, pos: ShiftPosition, kind: SlotKind): 'hard' | RuleKey | null {
    const len = end - start
    const a = p.availability
    if (!a) return 'hard'
    const d = a.days[weekdayIndex(date)]
    if (!d?.on || !d.windows.some((w) => w.from <= start && end <= w.to)) return 'hard'
    if (offOn(input.approvedOff, p.id, date)) return 'hard'
    if (len < MIN_SHIFT_MINUTES) return 'hard'
    // Two shifts a day are fine: no overlap, 8 hours a day in all (decided by Dustin, Dec 16, 2026).
    const today = shiftsOn(p.id, date)
    if (today.some((s) => s.startMin < end && start < s.endMin)) return 'hard'
    if (today.reduce((a, s) => a + s.endMin - s.startMin, 0) + len > Math.min(DAY_MAX_MINUTES, d.maxMinutes)) return 'hard'
    if (len > input.limits.maxShiftMinutes || weekMinutes(p.id) + len > input.limits.weeklyMaxMinutes) return 'hard'
    if (rules.leadersOnly && !isLeader(p.role)) return 'leadersOnly'
    if (p.role === 'trainee' && (rules.traineesOff || (rules.traineesNoOpenClose && (kind === 'open' || kind === 'close')))) return 'trainees'
    if (rules.samePosLimitOn && !bendSamePos) {
      let run = 1
      for (let x = prevStoreDay(date); worksPos(p.id, x, pos); x = prevStoreDay(x)) run++
      for (let x = nextStoreDay(date); worksPos(p.id, x, pos); x = nextStoreDay(x)) run++
      if (run >= rules.samePosLimitDays) return 'samePos'
    }
    // When on, never bent.
    if (rules.noThreeSaturdays && weekdayIndex(date) === 5 && onDay(p.id, addDays(date, -7)) && onDay(p.id, addDays(date, -14))) return 'saturdays'
    if (rules.leaderCapOn && isMgr(p.role)) {
      const on = all().filter((s) => s.date === date && isMgr(byId.get(s.userId)?.role ?? null) && overlaps(s, start, end)).length
      if (on >= rules.leaderCap) return 'leaderCap'
    }
    return null
  }

  const workedBaseThisWeek = (id: number, base: Position) => all().some((s) => s.userId === id && s.segments.some((x) => POSITION_BASE[x.position as ShiftPosition] === base))

  // Opens, closes and Saturdays so far (history and this week), recounted only when shifts were added.
  let fairAt = -1
  let fair: { counts: Map<number, FairCounts>; avg: FairCounts } = { counts: new Map(), avg: { opens: 0, closes: 0, saturdays: 0 } }
  const fairness = () => {
    if (fairAt !== created.length) {
      const counts = fairnessCounts([...input.history, ...all()])
      fair = { counts, avg: fairnessAverage(counts) }
      fairAt = created.length
    }
    return fair
  }

  function score(p: GenPerson, date: string, start: number, end: number, pos: ShiftPosition, leadSlot: boolean, kind?: SlotKind): number {
    const base = POSITION_BASE[pos]
    let s = skillScore(p, base)
    if (rules.aimRequestedHours) {
      const target = p.availability?.weekMinutes || W.defaultWeekMinutes
      const have = weekMinutes(p.id)
      s += Math.max(-1, Math.min(1, (target - have) / target)) * W.hoursTarget
      if (have < target / 2) s += W.underHalfHours
    }
    if (rules.usePreferences && p.preferences) {
      const pref = p.preferences.positions[base]
      if (pref === 'like') s += W.favorite
      if (pref === 'avoid') s += W.ratherNot
      const am = (start + end) / 2 < 13 * 60
      if (p.preferences.time === 'am') s += am ? W.preferredTime : W.oppositeTime
      if (p.preferences.time === 'pm') s += am ? W.oppositeTime : W.preferredTime
    }
    if (offOn(input.pendingOff, p.id, date)) s += W.pendingTimeOff
    if (onDay(p.id, date)) s += W.secondShift
    if (kind === 'close' || weekdayIndex(date) === 5) {
      const f = fairness()
      const mine = f.counts.get(p.id) ?? { opens: 0, closes: 0, saturdays: 0 }
      if (kind === 'close') s += Math.max(0, mine.closes - f.avg.closes) * W.fairClose
      if (weekdayIndex(date) === 5) s += Math.max(0, mine.saturdays - f.avg.saturdays) * W.fairSaturday
    }
    if (p.role === 'trainee' && (base === 'window' || leadSlot)) s += W.traineeWindowOrLead
    if (p.role === 'manager') s += W.manager
    if (target != null && p.wageCents != null && avgWage > 0) s += (Math.max(0, p.wageCents - avgWage) / 100) * W.cheaperWage
    if (isMgr(p.role)) {
      if (rules.leadersRotateAll && !workedBaseThisWeek(p.id, base)) s += W.leaderNewPosition
      if (rules.leadersFloatFirst && base === 'floater') s += W.leaderFloat
    }
    return s + (random() - 0.5) * W.random
  }

  /** Best person for a slot, or null. `need` limits candidates (e.g. leaders). Records store rules that blocked someone. */
  function pick(date: string, start: number, end: number, pos: ShiftPosition, kind: SlotKind, need: (p: GenPerson) => boolean = () => true, leadSlot = false): GenPerson | null {
    let best: GenPerson | null = null
    let bestScore = -Infinity
    for (const p of people) {
      if (!need(p)) continue
      const why = blocked(p, date, start, end, pos, kind)
      if (why === 'hard') continue
      if (why) {
        block(why, p.id, date)
        continue
      }
      const sc = score(p, date, start, end, pos, leadSlot, kind)
      if (sc > bestScore) {
        best = p
        bestScore = sc
      }
    }
    return best
  }

  const place = (p: GenPerson, date: string, start: number, end: number, pos: ShiftPosition, note: string) =>
    created.push({ userId: p.id, date, startMin: start, endMin: end, segments: [{ position: pos, minutes: end - start }], note })

  /**
   * Best person for part of a slot that fits inside one of their availability blocks, at least 3 hours, or null.
   * `anchor` keeps the slot's start or end (an opener must be there at the start, a closer at the end); 'any' takes
   * the biggest piece of the slot the block covers.
   */
  function pickFit(date: string, start: number, end: number, pos: ShiftPosition, kind: SlotKind, anchor: 'start' | 'end' | 'any', allowWhole = false) {
    let best: { p: GenPerson; s: number; e: number } | null = null
    let bestScore = -Infinity
    for (const p of people) {
      for (const w of p.availability?.days[weekdayIndex(date)]?.windows ?? []) {
        let s = Math.max(start, w.from)
        let e = Math.min(end, w.to)
        if ((anchor === 'start' && s !== start) || (anchor === 'end' && e !== end)) continue
        if (!allowWhole && e - s >= end - start) continue // fits whole: the normal pick already tried them
        // Keep within 8 hours a day, cutting from the end that isn't anchored.
        const room = Math.min(DAY_MAX_MINUTES, p.availability!.days[weekdayIndex(date)].maxMinutes) - shiftsOn(p.id, date).reduce((a, x) => a + x.endMin - x.startMin, 0)
        if (e - s > room) {
          if (anchor === 'end') s = e - room
          else e = s + room
        }
        if (e - s < MIN_SHIFT_MINUTES) continue
        const why = blocked(p, date, s, e, pos, kind)
        if (why === 'hard') continue
        if (why) {
          block(why, p.id, date)
          continue
        }
        // Longer pieces cover more of the slot: a small nudge toward them.
        const sc = score(p, date, s, e, pos, false, kind) + W.partShift + (e - s) / 60
        if (sc > bestScore) {
          best = { p, s, e }
          bestScore = sc
        }
      }
    }
    return best
  }
  const fitText = (s: number, e: number) => `fits availability (${clock(s)}–${clock(e)})`

  const unfilled: Unfilled[] = []
  /** Try the slot as given; a slot over 8 hours that nobody can take is retried as 8 hours (keeping the open or close end). */
  function fillOne(date: string, start: number, end: number, pos: ShiftPosition, kind: SlotKind, note: string, need?: (p: GenPerson) => boolean, leadSlot = false): GenPerson | null {
    const { found, bent } = orBend(() => {
      let p = pick(date, start, end, pos, kind, need, leadSlot)
      let s = start
      let e = end
      if (!p && end - start > 8 * 60) {
        if (kind === 'close') s = end - 8 * 60
        else e = start + 8 * 60
        p = pick(date, s, e, pos, kind, need, leadSlot)
      }
      return p ? { p, s, e } : null
    })
    if (!found) return null
    if (bent) samePosBent++
    place(found.p, date, found.s, found.e, pos, note + (bent ? BENT_NOTE : ''))
    return found.p
  }

  let split = 0
  function splitSpot(date: string, start: number, end: number, pos: ShiftPosition, kind: 'open' | 'close', note: string) {
    const anchor = kind === 'open' ? 'start' : 'end'
    // Leave the second person at least 3 hours.
    const first = pickFit(date, kind === 'open' ? start : start + MIN_SHIFT_MINUTES, kind === 'open' ? end - MIN_SHIFT_MINUTES : end, pos, kind, anchor, true)
    if (!first) return false
    const [rs, re] = kind === 'open' ? [first.e, end] : [start, first.s]
    place(first.p, date, first.s, first.e, pos, `${note} · first part, ${fitText(first.s, first.e)}`)
    const second = pick(date, rs, re, pos, kind)
    if (second) {
      place(second, date, rs, re, pos, `${note} · second part`)
      return true
    }
    created.pop()
    return false
  }

  // ---- Step 2: fill. Crews first (leader slot first), then promo, morning rush, midday; by date and time ----
  // Hardest days first, so people still have hours left for them: Saturdays and promo days, then the rest by date
  // (decided by Dustin, Dec 15, 2026).
  const promoDates = new Set(input.days.filter((d) => d.promos.length).map((d) => d.date))
  const hardFirst = (date: string) => (weekdayIndex(date) === 5 || promoDates.has(date) ? 0 : 1)
  for (const g of groups.sort((a, b) => hardFirst(a.date) - hardFirst(b.date) || a.date.localeCompare(b.date) || a.start - b.start)) {
    const note = SLOT_NOTE[g.kind]
    const open = [...g.positions]
    // The leader takes whichever crew position suits them best. Like other slots, a crew over 8 hours that no leader
    // can work is retried as 8 hours, keeping the opening or closing end.
    const findLeader = (start: number, end: number) => {
      let best: { p: GenPerson; pos: ShiftPosition } | null = null
      let bestScore = -Infinity
      for (const pos of new Set(open)) {
        for (const p of people) {
          if (!isLeader(p.role)) continue
          const why = blocked(p, g.date, start, end, pos, g.kind)
          if (why === 'hard') continue
          if (why) {
            block(why, p.id, g.date)
            continue
          }
          const sc = score(p, g.date, start, end, pos, true, g.kind)
          if (sc > bestScore) {
            best = { p, pos }
            bestScore = sc
          }
        }
      }
      return best
    }
    const lead = orBend(() => {
      let ls = g.start
      let le = g.end
      let f = findLeader(ls, le)
      if (!f && le - ls > 8 * 60) {
        if (g.kind === 'close') ls = le - 8 * 60
        else le = ls + 8 * 60
        f = findLeader(ls, le)
      }
      return f ? { ...f, ls, le } : null
    })
    const leader = lead.found?.p ?? null
    const leaderPos = lead.found?.pos ?? null
    if (lead.found && leader && leaderPos) {
      if (lead.bent) samePosBent++
      place(leader, g.date, lead.found.ls, lead.found.le, leaderPos, `${note} · leads the crew${lead.bent ? BENT_NOTE : ''}`)
      open.splice(open.indexOf(leaderPos), 1)
    } else if (open.length) {
      // No leader available: the crew is one short and the manager fills it.
      const pos = open.pop()!
      unfilled.push({ date: g.date, startMin: g.start, endMin: g.end, position: pos, needLeader: true, kind: g.kind, leftForCrew: false })
    }
    const crewStart = created.length
    const missing: ShiftPosition[] = []
    for (const pos of open) if (!fillOne(g.date, g.start, g.end, pos, g.kind, note)) missing.push(pos)
    // Window is always covered: move someone on this crew from Floater, Line Buster, Middle or Hot Bar.
    for (const w of missing.filter((p) => POSITION_BASE[p] === 'window')) {
      const crew = created.slice(crewStart)
      const from = (['floater', 'line_buster', 'middle', 'hot_bar'] as Position[])
        .map((b) => crew.find((s) => POSITION_BASE[s.segments[0].position as ShiftPosition] === b && byId.get(s.userId)?.role !== 'trainee') ?? crew.find((s) => POSITION_BASE[s.segments[0].position as ShiftPosition] === b))
        .find(Boolean)
      if (from) {
        const vacated = from.segments[0].position as ShiftPosition
        from.segments = [{ position: w, minutes: from.endMin - from.startMin }]
        missing.splice(missing.indexOf(w), 1, vacated)
      }
    }
    // A spot nobody can work all of is split between two people: the first covers the opening (or closing) end
    // inside their availability, the second the rest (decided by Dustin, Dec 16, 2026). Both or neither.
    for (const pos of missing) {
      if (splitSpot(g.date, g.start, g.end, pos, g.kind, note)) {
        split++
        continue
      }
      unfilled.push({ date: g.date, startMin: g.start, endMin: g.end, position: pos, needLeader: false, kind: g.kind, leftForCrew: rules.leadersOnly })
    }
  }
  // Minimum crews (and the morning-rush rule's shifts) first; then extras in this order, each only while the week
  // stays at or under the labor target: promo help, morning rush, station workload, busy-day Floaters, midday
  // (first to go).
  const order: SlotKind[] = ['promo', 'rush', 'workload', 'busy', 'midday']
  const SHORT_EXTRA = 4 * 60
  let shortened = 0
  let fitted = 0
  let overAtMinimum = false
  let checkedMinimum = false
  const leftOff: LaborSummary['leftOff'] = []
  /** Place one single slot: whole, as 4 hours, or the biggest piece inside someone's availability. */
  function tryFill(s: Slot): 'whole' | 'short' | 'fit' | null {
    if (fillOne(s.date, s.start, s.end, s.position, s.kind, s.note)) return 'whole'
    // A rush or midday extra nobody can work is retried as 4 hours from the same start (decided by Dustin, Dec 15, 2026).
    if ((s.kind === 'rush' || s.kind === 'midday' || s.kind === 'workload') && s.end - s.start > SHORT_EXTRA && fillOne(s.date, s.start, s.start + SHORT_EXTRA, s.position, s.kind, `${s.note} · shortened to 4 h`)) return 'short'
    // Then the biggest piece (3 hours or more) that fits inside someone's availability, e.g. a student free until 10a.
    const fit = pickFit(s.date, s.start, s.end, s.position, s.kind, 'any')
    if (fit) {
      place(fit.p, s.date, fit.s, fit.e, s.position, `${s.note} · ${fitText(fit.s, fit.e)}`)
      return 'fit'
    }
    return null
  }
  for (const s of singles.sort((a, b) => Number(a.optional) - Number(b.optional) || order.indexOf(a.kind) - order.indexOf(b.kind) || hardFirst(a.date) - hardFirst(b.date) || a.date.localeCompare(b.date) || a.start - b.start)) {
    if (s.optional && !checkedMinimum) {
      checkedMinimum = true
      overAtMinimum = target != null && weekCost() > target
    }
    const before = created.length
    const bentBefore = samePosBent
    const how = tryFill(s)
    if (how && s.optional && target != null && weekCost() > target) {
      created.length = before
      samePosBent = bentBefore
      leftOff.push({ date: s.date, startMin: s.start, endMin: s.end, position: s.position, kind: s.kind })
      continue
    }
    if (how === 'short') shortened++
    if (how === 'fit') fitted++
    if (how) continue
    unfilled.push({ date: s.date, startMin: s.start, endMin: s.end, position: s.position, needLeader: false, kind: s.kind, leftForCrew: rules.leadersOnly })
  }
  if (!checkedMinimum) overAtMinimum = target != null && weekCost() > target

  // ---- Summary ----
  const minutes = created.reduce((a, s) => a + (s.endMin - s.startMin), 0)
  const laborCents = Math.round(created.reduce((a, s) => a + ((byId.get(s.userId)?.wageCents ?? 0) * (s.endMin - s.startMin)) / 60, 0))
  const prefs = { favorite: 0, ratherNot: 0, preferredTime: 0 }
  for (const s of created) {
    const pr = byId.get(s.userId)?.preferences
    if (!pr) continue
    const v = pr.positions[POSITION_BASE[s.segments[0].position as ShiftPosition]]
    if (v === 'like') prefs.favorite++
    if (v === 'avoid') prefs.ratherNot++
    const am = (s.startMin + s.endMin) / 2 < 13 * 60
    if ((pr.time === 'am' && am) || (pr.time === 'pm' && !am)) prefs.preferredTime++
  }
  const leaders = people
    .filter((p) => isMgr(p.role) && all().some((s) => s.userId === p.id))
    .map((p) => ({
      userId: p.id,
      name: p.name,
      missing: (['window', 'hot_bar', 'middle', 'line_buster', 'floater'] as Position[]).filter((b) => positions.some((x) => POSITION_BASE[x] === b) && !workedBaseThisWeek(p.id, b)),
      floaters: all().filter((s) => s.userId === p.id && s.segments.some((x) => POSITION_BASE[x.position as ShiftPosition] === 'floater')).length,
    }))
  const belowRequested = people
    .filter((p) => p.availability && rules.aimRequestedHours)
    .map((p) => ({ userId: p.id, name: p.name, minutes: weekMinutes(p.id), target: p.availability!.weekMinutes || W.defaultWeekMinutes }))
    .filter((x) => x.target - x.minutes > 8 * 60)
  return {
    shifts: created,
    summary: {
      created: created.length,
      minutes,
      laborCents,
      unfilled: unfilled.sort((a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin),
      leaders,
      ruleBlocks: Object.fromEntries(Object.entries(ruleBlocks).map(([k, v]) => [k, v!.size])),
      samePosBent,
      shortened,
      fitted,
      split,
      prefs,
      belowRequested,
      noAvailability: people.filter((p) => !p.availability).map((p) => ({ userId: p.id, name: p.name })),
      daysSkipped,
      labor: salesCents
        ? {
            costCents: Math.round(weekCost()),
            salesCents,
            pct: laborPct(weekCost(), salesCents),
            targetPct: rules.laborTargetOn ? rules.laborTargetPct : null,
            overAtMinimum,
            leftOff,
            busyDays: input.days.filter((d) => d.sales?.level === 'busy').map((d) => d.date),
            slowDays: input.days.filter((d) => d.sales?.level === 'slow').map((d) => d.date),
          }
        : null,
    },
  }
}

export const unfilledLabel = (u: Unfilled) => (u.needLeader ? `Shift Leader or above (${POSITION_LABEL[u.position]})` : POSITION_LABEL[u.position])
