// Shop grades (docs/shop-grades.md, Dec 17, 2026): an A–F grade per shop for regionals and admins, from five areas.
// Every measure scores 0–100: against a target band (full marks → failing) where one exists, otherwise against the
// other shops (top tenth → bottom tenth). Measures without enough data are left out and the rest re-weighted.
// Weights and targets are admin settings (settings.shopGrades); the numbers are placeholders to tune from real data.

export type Area = 'people' | 'sales' | 'cost' | 'reliability' | 'followThrough'
export const AREAS: Area[] = ['people', 'sales', 'cost', 'reliability', 'followThrough']
export const AREA_LABEL: Record<Area, string> = { people: 'People', sales: 'Sales & guests', cost: 'Cost control', reliability: 'Reliability', followThrough: 'Manager follow-through' }
export const AREA_SHORT: Record<Area, string> = { people: 'People', sales: 'Sales', cost: 'Cost', reliability: 'Reliability', followThrough: 'Follow-through' }

/** [full marks, failing]. Either way round: [60, 150] means lower is better, [97, 85] higher is better. */
export type Band = [number, number]

export interface ShopGradeSettings {
  weights: Record<Area, number>
  turnoverPct: Band
  earlyLossPct: Band
  traineeDays: Band
  stalled: Band
  retakePct: Band
  onTimePct: Band
  noClockInPct: Band
  missedClockOutPct: Band
  laborOverPts: Band
  laborTargetPct: number // used when the shop has no labor target in its auto-schedule rules
  lateSchedules: Band
  latePayroll: Band
  answerDays: Band
  overdueItems: Band
  attendanceWaiting: Band
  lateOrders: Band
  openTransfers: Band
  trendPoints: number // the overall score must move this much to show an arrow
}

export const DEFAULT_SHOP_GRADES: ShopGradeSettings = {
  weights: { people: 30, sales: 20, cost: 20, reliability: 15, followThrough: 15 },
  turnoverPct: [60, 150],
  earlyLossPct: [15, 50],
  traineeDays: [45, 120],
  stalled: [0, 3],
  retakePct: [10, 40],
  onTimePct: [97, 85],
  noClockInPct: [0.5, 3],
  missedClockOutPct: [1, 5],
  laborOverPts: [0, 4],
  laborTargetPct: 25,
  lateSchedules: [0, 2],
  latePayroll: [0, 2],
  answerDays: [2, 5],
  overdueItems: [0, 6],
  attendanceWaiting: [0, 5],
  lateOrders: [0, 3],
  openTransfers: [0, 2],
  trendPoints: 3,
}

export const PERIOD_WEEKS = 13
export const MIN_SHOPS_FOR_CHAIN = 3 // chain measures need at least this many shops with the number
export const FEW_DEPARTURES = 3
/** A letter needs numbers in at least this many of the five areas (Dec 23, 2026): fewer says too little about a shop. */
export const MIN_AREAS = 4

export type BandKey = { [K in keyof ShopGradeSettings]: ShopGradeSettings[K] extends Band ? K : never }[keyof ShopGradeSettings]
export type Unit = 'pct' | 'pts' | 'days' | 'count' | 'cents' | 'secs' | 'num'

export interface MeasureDef {
  key: string
  area: Area
  label: string
  unit: Unit
  band?: BandKey
  chain?: 'higher' | 'lower'
}

export const MEASURES: MeasureDef[] = [
  { key: 'turnoverPct', area: 'people', label: 'Turnover per year', unit: 'pct', band: 'turnoverPct' },
  { key: 'earlyLossPct', area: 'people', label: 'New hires lost within 90 days', unit: 'pct', band: 'earlyLossPct' },
  { key: 'traineeDays', area: 'people', label: 'Trainee → Barista (median)', unit: 'days', band: 'traineeDays' },
  { key: 'stalled', area: 'people', label: 'People stuck too long in a role', unit: 'count', band: 'stalled' },
  { key: 'leadersPer10', area: 'people', label: 'Leaders grown and on the bench, per 10 people', unit: 'num', chain: 'higher' },
  { key: 'retakePct', area: 'people', label: 'Training tests retaken', unit: 'pct', band: 'retakePct' },
  { key: 'salesGrowthPct', area: 'sales', label: 'Sales growth', unit: 'pct', chain: 'higher' },
  { key: 'ordersGrowthPct', area: 'sales', label: 'Order count growth', unit: 'pct', chain: 'higher' },
  { key: 'avgTicketCents', area: 'sales', label: 'Average ticket', unit: 'cents', chain: 'higher' },
  { key: 'addonPct', area: 'sales', label: 'Drinks with a paid add-on', unit: 'pct', chain: 'higher' },
  { key: 'ringSecs', area: 'sales', label: 'Ring time per order', unit: 'secs', chain: 'lower' },
  { key: 'laborOverPts', area: 'cost', label: 'Labor cost over target', unit: 'pts', band: 'laborOverPts' },
  { key: 'splhCents', area: 'cost', label: 'Sales per labor hour', unit: 'cents', chain: 'higher' },
  { key: 'compPct', area: 'cost', label: 'Comps (unpaid orders), % of sales', unit: 'pct', chain: 'lower' },
  { key: 'onTimePct', area: 'reliability', label: 'Clocking in on time', unit: 'pct', band: 'onTimePct' },
  { key: 'noClockInPct', area: 'reliability', label: 'Shifts with no clock-in', unit: 'pct', band: 'noClockInPct' },
  { key: 'missedClockOutPct', area: 'reliability', label: 'Missed clock-outs (30 days)', unit: 'pct', band: 'missedClockOutPct' },
  { key: 'shortHandedPct', area: 'reliability', label: 'Rush hours short-handed', unit: 'pct', chain: 'lower' },
  { key: 'lateSchedules', area: 'followThrough', label: 'Schedules published late', unit: 'count', band: 'lateSchedules' },
  { key: 'latePayroll', area: 'followThrough', label: 'Payroll finished late', unit: 'count', band: 'latePayroll' },
  { key: 'answerDays', area: 'followThrough', label: 'Time off and availability answered in (avg)', unit: 'days', band: 'answerDays' },
  { key: 'overdueItems', area: 'followThrough', label: 'Reviews, raise checks and follow-ups overdue', unit: 'count', band: 'overdueItems' },
  { key: 'attendanceWaiting', area: 'followThrough', label: 'Attendance flags waiting', unit: 'count', band: 'attendanceWaiting' },
  { key: 'lateOrders', area: 'followThrough', label: 'Warehouse orders late', unit: 'count', band: 'lateOrders' },
  { key: 'openTransfers', area: 'followThrough', label: "Transfers that don't match, not sorted out", unit: 'count', band: 'openTransfers' },
]

export const RUSH_CELL_SHARE = 0.3 // the busiest 30% of weekday-hours by drinks are rush hours
export const MIN_RUSH_HOURS = 20

/**
 * Short-handed rush hours (Dec 17, 2026): in the shop's rush hours (its busiest 30% of weekday-hours by drinks, from
 * Station workload), the share of hours with sales where fewer people were on the clock than Station workload says
 * Hot Bar and Middle need, plus one for Window (15 minutes of slack). Null under 20 such hours.
 */
export function shortHandedPct(cells: { weekday: number; hour: number; drinks: number; hotBarPeople: number; middlePeople: number }[], salesHours: { date: string; hour: number }[], laborMinutes: Map<string, number>, weekdayOf: (date: string) => number): number | null {
  const ranked = [...cells].sort((a, b) => b.drinks - a.drinks)
  const rush = new Map(ranked.slice(0, Math.max(1, Math.round(ranked.length * RUSH_CELL_SHARE))).map((c) => [`${c.weekday}|${c.hour}`, c]))
  let hours = 0
  let short = 0
  for (const s of salesHours) {
    const c = rush.get(`${weekdayOf(s.date)}|${s.hour}`)
    if (!c) continue
    hours++
    const on = (laborMinutes.get(`${s.date}|${s.hour}`) ?? 0) / 60
    if (on + 0.25 < c.hotBarPeople + c.middlePeople + 1) short++
  }
  return hours >= MIN_RUSH_HOURS ? Math.round((short / hours) * 1000) / 10 : null
}

/** One shop's numbers for one period; null = not enough data, left out. */
export type Measures = Partial<Record<string, number | null>>

export interface ShopInput {
  storeId: number
  isNew: boolean
  now: Measures
  prev: Measures
  notes?: Partial<Record<string, string>>
}

export interface MeasureResult {
  key: string
  label: string
  unit: Unit
  value: number | null
  score: number | null
  basis: string // "Full marks 60% or less · failing 150%" or "Against the other shops"
  note?: string
}
export interface AreaResult {
  area: Area
  weight: number
  score: number | null
  letter: Letter | null
  measures: MeasureResult[]
}
export type Letter = 'A' | 'B' | 'C' | 'D' | 'F'
export interface ShopGrade {
  storeId: number
  isNew: boolean
  score: number | null
  letter: Letter | null
  /** Points up or down from the compare period, on the numbers both periods have (null = too few to compare). */
  change: number | null
  trend: 'up' | 'down' | null
  areas: AreaResult[]
}

export const letterOf = (score: number | null): Letter | null =>
  score == null ? null : score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 70 ? 'C' : score >= 60 ? 'D' : 'F'

const clamp = (x: number) => Math.max(0, Math.min(1, x))
const round = (x: number) => Math.round(x * 10) / 10

/** 100 at or better than full marks, 0 at or worse than failing, in proportion between. */
export function bandScore(v: number, [full, failing]: Band): number {
  if (full === failing) return (full < 0 ? v >= full : v <= full) ? 100 : 0
  return round(clamp((v - failing) / (full - failing)) * 100)
}

/** Against the other shops: 100 in the top tenth, 0 in the bottom tenth, by rank. */
export function chainScore(v: number, all: number[], better: 'higher' | 'lower'): number | null {
  if (all.length < MIN_SHOPS_FOR_CHAIN) return null
  const worse = all.filter((x) => (better === 'higher' ? x < v : x > v)).length
  const ties = all.filter((x) => x === v).length - 1
  const p = (worse + ties / 2) / (all.length - 1)
  return round(clamp((p - 0.1) / 0.8) * 100)
}

function describe(b: Band, unit: Unit): string {
  const f = (n: number) => (unit === 'pct' ? `${n}%` : unit === 'pts' ? `${n} points` : unit === 'days' ? `${n} days` : String(n))
  const lowerBetter = b[0] <= b[1]
  return `Full marks ${b[0] === 0 && lowerBetter ? `at ${f(0)}` : `${f(b[0])} ${lowerBetter ? 'or less' : 'or more'}`} · failing ${f(b[1])} ${lowerBetter ? 'or more' : 'or less'}`
}

function areasFor(m: Measures, chainValues: (key: string) => number[], t: ShopGradeSettings, notes: Partial<Record<string, string>> = {}): AreaResult[] {
  return AREAS.map((area) => {
    const measures: MeasureResult[] = MEASURES.filter((d) => d.area === area).map((d) => {
      const value = m[d.key] ?? null
      const score = value == null ? null : d.band ? bandScore(value, t[d.band]) : chainScore(value, chainValues(d.key), d.chain!)
      return { key: d.key, label: d.label, unit: d.unit, value, score, basis: d.band ? describe(t[d.band], d.unit) : 'Against the other shops', note: notes[d.key] }
    })
    const scored = measures.filter((x) => x.score != null).map((x) => x.score!)
    const score = scored.length ? round(scored.reduce((a, b) => a + b, 0) / scored.length) : null
    return { area, weight: t.weights[area] ?? 0, score, letter: letterOf(score), measures }
  })
}

/** Overall: the areas with a score, combined by their weights (missing areas' weight is shared out). Null when fewer
 *  than MIN_AREAS of the areas that count have a score. */
export function overall(areas: { weight: number; score: number | null }[]): number | null {
  const counts = areas.filter((x) => x.weight > 0)
  const a = counts.filter((x) => x.score != null)
  if (a.length < Math.min(MIN_AREAS, counts.length)) return null
  const w = a.reduce((s, x) => s + x.weight, 0)
  return w ? round(a.reduce((s, x) => s + x.score! * x.weight, 0) / w) : null
}

export function gradeShops(shops: ShopInput[], t: ShopGradeSettings = DEFAULT_SHOP_GRADES): ShopGrade[] {
  const values = (period: 'now' | 'prev') => (key: string) =>
    shops.filter((s) => !s.isNew).map((s) => s[period][key]).filter((v): v is number => v != null)
  return shops.map((s) => {
    const areas = areasFor(s.now, values('now'), t, s.notes)
    if (s.isNew) return { storeId: s.storeId, isNew: true, score: null, letter: null, change: null, trend: null, areas }
    const score = overall(areas)
    // The trend compares like with like: only measures both periods have.
    const both = (m: Measures, other: Measures): Measures => Object.fromEntries(Object.entries(m).filter(([k, v]) => v != null && other[k] != null))
    const nowBoth = overall(areasFor(both(s.now, s.prev), values('now'), t))
    const prevBoth = overall(areasFor(both(s.prev, s.now), values('prev'), t))
    const d = score != null && nowBoth != null && prevBoth != null ? round(nowBoth - prevBoth) : null
    return { storeId: s.storeId, isNew: false, score, letter: letterOf(score), change: d, trend: d == null || Math.abs(d) < t.trendPoints ? null : d > 0 ? 'up' : 'down', areas }
  })
}

/** "How grades work" (Reports → Shops): each area's weight and, per number, how it's scored, from the live settings. */
export function gradeGuide(t: ShopGradeSettings): { area: Area; label: string; weight: number; measures: { label: string; how: string }[] }[] {
  return AREAS.map((area) => ({
    area,
    label: AREA_LABEL[area],
    weight: t.weights[area] ?? 0,
    measures: MEASURES.filter((d) => d.area === area).map((d) => ({
      label: d.label,
      how: d.band
        ? describe(t[d.band], d.unit) + (d.key === 'laborOverPts' ? ` (target ${t.laborTargetPct}% of sales unless the shop sets its own in auto-schedule)` : '')
        : d.key === 'salesGrowthPct' || d.key === 'ordersGrowthPct'
          ? "Growth against the shop's own history, ranked against the other shops"
          : `Ranked against the other shops (${d.chain === 'higher' ? 'higher' : 'lower'} is better)`,
    })),
  }))
}
