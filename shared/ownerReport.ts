// Owner reports (docs/owner-reports.md): trends, recommendations and the upper-management lists, from shop grades
// and the extra numbers gathered with them. Pure: the API loads everything. Recommendations come from rules, not AI,
// so they're the same every time and always say the numbers behind them.
import { WEEKDAYS } from './constants'
import { AREA_LABEL, MEASURES, type Area, type Letter, type ShopGrade, type ShopGradeSettings } from './shopGrades'

export const REC_SCORE_BELOW = 70 // a number scoring under this gets a recommendation
export const RECS_PER_SHOP = 3
export const TREND_EDGE_WEEKS = 4 // trends compare the first 4 weeks with the last 4
export const WATCH_SALES_DROP = 5 // % fall in sales that puts a shop on the watch list
export const MIN_GAP = 0.05 // a number scored against the other shops needs to be 5% off their average to get a recommendation

export type DayPart = 'open' | 'mid' | 'close'
const PART_LABEL: Record<DayPart, string> = { open: 'opens', mid: 'mids', close: 'closes' }

export interface Week {
  weekStart: string
  salesCents: number
  orders: number | null
  avgTicketCents: number | null
  laborPct: number | null
  splhCents: number | null
  onTimePct: number | null
}

export interface PeriodTotals {
  salesCents: number
  orders: number | null
  avgTicketCents: number | null
  laborPct: number | null
  splhCents: number | null
  laborCostCents: number
  onTimePct: number | null
  compCents: number | null
  /** Discounts from the feed's complete days (Dec 17, 2026). */
  discountCents?: number | null
  /** Labor clocked beyond the schedule (early, late, unscheduled) and overtime, from Touchpoint timecards. */
  offScheduleCents?: number | null
  overtimeCents?: number | null
  /** People hired, and people who left, in the period. */
  hires?: number
  left?: number
  days: number
}

export interface Extras {
  weeks: Week[]
  now: PeriodTotals
  /** The compare period's totals (Dec 17, 2026); missing when it has no sales on record. */
  before?: PeriodTotals | null
  laborTargetPct: number
  laborOverCents: number | null
  worstPart: { weekday: number; part: DayPart; splhCents: number } | null
  bestPart: { weekday: number; part: DayPart; splhCents: number } | null
  overCapacity: { weekday: number; hour: number; station: 'Hot Bar' | 'Middle' }[]
  bench: { name: string; role: string }[]
}

export type TrendKey = 'salesCents' | 'laborPct' | 'splhCents' | 'onTimePct'
export const TREND_LABEL: Record<TrendKey, string> = { salesCents: 'Weekly sales', laborPct: 'Labor %', splhCents: 'Sales per labor hour', onTimePct: 'On time' }
/** Which way is good, and whether the number is a percentage (change in points) or an amount (change in %). */
const TREND_KIND: Record<TrendKey, { good: 'up' | 'down'; points: boolean }> = { salesCents: { good: 'up', points: false }, laborPct: { good: 'down', points: true }, splhCents: { good: 'up', points: false }, onTimePct: { good: 'up', points: true } }

export interface Trend {
  key: TrendKey
  first: number | null
  last: number | null
  change: number | null // % for amounts, points for percentages
  dir: 'up' | 'down' | 'steady' | null
  good: boolean | null // the direction is the good one (steady = null)
}

const avg = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x != null)
  return v.length >= 2 ? v.reduce((a, b) => a + b, 0) / v.length : null
}

/** First 4 weeks against the last 4: steady within 3% (amounts) or 1 point (percentages). */
export function trendOf(weeks: Week[], key: TrendKey): Trend {
  const vals = weeks.map((w) => (key === 'salesCents' ? (w.salesCents > 0 ? w.salesCents : null) : w[key]))
  const first = avg(vals.slice(0, TREND_EDGE_WEEKS))
  const last = avg(vals.slice(-TREND_EDGE_WEEKS))
  const k = TREND_KIND[key]
  if (first == null || last == null || weeks.length < TREND_EDGE_WEEKS * 2) return { key, first, last, change: null, dir: null, good: null }
  const change = k.points ? Math.round((last - first) * 10) / 10 : first > 0 ? Math.round((last / first - 1) * 1000) / 10 : null
  if (change == null) return { key, first, last, change, dir: null, good: null }
  const dir = Math.abs(change) < (k.points ? 1 : 3) ? 'steady' : change > 0 ? 'up' : 'down'
  return { key, first: Math.round(first * 10) / 10, last: Math.round(last * 10) / 10, change, dir, good: dir === 'steady' ? null : dir === k.good }
}

/** Sales a week (6 open days), so periods of different lengths compare fairly. */
export const salesPerWeek = (p: PeriodTotals) => (p.days > 0 ? Math.round((p.salesCents / p.days) * 6) : null)

/** The period against the compare period: steady within 3% (amounts) or 1 point (percentages). */
export function periodTrend(now: PeriodTotals, before: PeriodTotals, key: TrendKey): Trend {
  const val = (p: PeriodTotals) => (key === 'salesCents' ? salesPerWeek(p) : p[key])
  const first = val(before)
  const last = val(now)
  const k = TREND_KIND[key]
  if (first == null || last == null) return { key, first, last, change: null, dir: null, good: null }
  const change = k.points ? Math.round((last - first) * 10) / 10 : first > 0 ? Math.round((last / first - 1) * 1000) / 10 : null
  if (change == null) return { key, first, last, change, dir: null, good: null }
  const dir = Math.abs(change) < (k.points ? 1 : 3) ? 'steady' : change > 0 ? 'up' : 'down'
  return { key, first, last, change, dir, good: dir === 'steady' ? null : dir === k.good }
}

/** Trends compare the period with the compare period; without one on record, the first 4 weeks with the last 4. */
export const trendsOf = (e: Extras) => (Object.keys(TREND_LABEL) as TrendKey[]).map((k) => (e.before ? periodTrend(e.now, e.before, k) : trendOf(e.weeks, k)))

/** What the report calls its two periods in recommendations ("Q3 2026", "Q2 2026"). */
export interface PeriodNames {
  now: string
  before: string
}
export const USUAL_NAMES: PeriodNames = { now: 'the last 13 weeks', before: 'the 13 weeks before' }

// ---- Recommendations ----

export interface Rec {
  storeId: number
  store: string
  area: Area
  key: string
  priority: number
  text: string
  /** Other picked shops with the same recommendation (only on the report's top list). */
  alsoAt?: string[]
}

/** The report's top recommendations: the most important, one per kind, naming the other shops that share it. */
export function topRecs(recs: Rec[], n = 3): Rec[] {
  const byKey = new Map<string, Rec[]>()
  for (const r of [...recs].sort((a, b) => b.priority - a.priority)) byKey.set(r.key, [...(byKey.get(r.key) ?? []), r])
  return [...byKey.values()].slice(0, n).map((list) => ({ ...list[0], alsoAt: list.slice(1).map((r) => r.store) }))
}

const money = (c: number | null | undefined) => (c == null ? '—' : `$${Math.round(c / 100).toLocaleString('en-US')}`)
const cents = (c: number | null | undefined) => (c == null ? '—' : `$${(c / 100).toFixed(2)}`)
const partText = (p: Extras['worstPart']) => (p ? `${WEEKDAYS[p.weekday]} ${PART_LABEL[p.part]} (${money(p.splhCents)} sales per labor hour)` : null)
const signed = (v: number) => `${v > 0 ? 'up' : 'down'} ${Math.abs(v)}%`

/** Each measure's average across the given shops (null when no shop has it). */
export function measureAverages(grades: ShopGrade[]): Record<string, number> {
  const sums = new Map<string, { s: number; n: number }>()
  for (const g of grades)
    for (const a of g.areas)
      for (const m of a.measures)
        if (m.value != null) {
          const x = sums.get(m.key) ?? { s: 0, n: 0 }
          x.s += m.value
          x.n++
          sums.set(m.key, x)
        }
  return Object.fromEntries([...sums].map(([k, x]) => [k, Math.round((x.s / x.n) * 10) / 10]))
}

type Template = (v: number, a: number | undefined, x: { t: ShopGradeSettings; e: Extras | undefined; period: string }) => string
const vs = (a: number | undefined, unit = '%') => (a == null ? '' : ` (other shops ${a}${unit})`)

const TEMPLATES: Record<string, Template> = {
  turnoverPct: (v, a) => `Turnover is ${v}% a year${vs(a)}. Ask the manager why people leave, and check new hires get their two-week check-ins and steady hours.`,
  earlyLossPct: (v) => `${v}% of new hires left within 90 days. Look at their first two weeks: training shifts with a named trainer, the new-hire checklist and enough hours.`,
  traineeDays: (v, _a, { t }) => `Trainees take ${v} days to reach Barista (target ${t.traineeDays[0]}). Use the training tracker to keep Phase I to 8 shifts and get the tests scheduled.`,
  stalled: (v) => `${v} ${v === 1 ? 'person is' : 'people are'} past due for their next step (Trainees over 90 days, Baristas over 6 months). Make sure each raise check is decided, not waited on.`,
  retakePct: (v) => `${v}% of training tests were retaken. Check trainers go through the packet before testing.`,
  leadersPer10: (v, a) => `Few leaders grown or ready: ${v} per 10 people${vs(a, '')}. Pick an Animal to mark Ready and give them opens alongside a Shift Leader.`,
  salesGrowthPct: (v, a) => `Sales are ${signed(v)}${a == null ? '' : ` while the other shops average ${a}%`}. Compare its busiest hours and promo days with the top shop's, and check rush hours aren't losing cars.`,
  ordersGrowthPct: (v, a) => `Orders are ${signed(v)}${a == null ? '' : ` (other shops ${a}%)`}: fewer cars, not smaller tickets. Look at service at the busiest hours and whether a Line Buster is out at rush.`,
  avgTicketCents: (v, a) => `Average ticket is ${cents(v)}${a == null ? '' : ` (other shops ${cents(a)})`}. Coach suggestive selling at the window; Store data shows who sells the most add-ons.`,
  addonPct: (v, a) => `${v}% of drinks have a paid add-on${vs(a)}. Have the strongest seller on Store data's register list coach the others.`,
  ringSecs: (v, a) => `Ring time is ${v} seconds an order${a == null ? '' : ` (other shops ${a})`}. Check who's slowest on Store data and practice the most common orders.`,
  laborOverPts: (_v, _a, { e, period }) =>
    `Labor is ${e?.now.laborPct}% of sales against a ${e?.laborTargetPct}% target, about ${money(e?.laborOverCents)} over in ${period}. Turn on auto-schedule's labor target${e?.worstPart ? ` and start with ${partText(e.worstPart)}` : ''}.`,
  splhCents: (v, a, { e }) => `Sales per labor hour is ${money(v)}${a == null ? '' : ` (other shops ${money(a)})`}.${e?.worstPart ? ` Its weakest stretch is ${partText(e.worstPart)}: trim or move a shift there.` : ''}`,
  compPct: (v, a, { e, period }) => `Comps (unpaid orders) are ${v}% of sales${vs(a)}, about ${money(e?.now.compCents)} in ${period}. Go over the comp policy and who rings unpaid orders with the manager.`,
  onTimePct: (v, _a, { t }) => `${v}% of shifts clocked in on time (target ${t.onTimePct[0]}%). Log late clock-ins on the Attendance page and talk with the repeat names.`,
  noClockInPct: (v) => `${v}% of scheduled shifts had no clock-in. Check whether people are missing shifts or forgetting to clock in, and log them.`,
  missedClockOutPct: (v) => `${v}% of shifts in the last 30 days missed a clock-out. Remind the team to clock out on Touchpoint; payroll fixes take the manager's time.`,
  shortHandedPct: (v, a) => `${v}% of rush hours had fewer people on than the drink work needs${vs(a)}. Check the morning schedule against Station workload on Store data.`,
  lateSchedules: (v) => `${v} ${v === 1 ? 'schedule was' : 'schedules were'} published late. Help the manager get two weeks ahead; auto-schedule can draft a week in a minute.`,
  latePayroll: (v) => `Payroll was finished late ${v} ${v === 1 ? 'time' : 'times'}. Timesheets are due Tuesday at noon of payday week.`,
  answerDays: (v) => `Time off and availability requests wait ${v} days on average for an answer. Aim for 2 days or less.`,
  overdueItems: (v) => `${v} reviews, raise checks or follow-ups are overdue. Go through the list with the manager.`,
  attendanceWaiting: (v) => `${v} attendance flags are waiting to be logged or disregarded.`,
  lateOrders: (v) => `${v} warehouse ${v === 1 ? 'order was' : 'orders were'} late. Orders are due Monday and Thursday at noon.`,
  openTransfers: (v) => `${v} transfers between shops don't match and haven't been sorted out.`,
}

/** Up to 3 recommendations for a shop, most important first, plus any from trends going the wrong way. */
export function shopRecs(g: ShopGrade & { store: string }, e: Extras | undefined, averages: Record<string, number>, t: ShopGradeSettings, names: PeriodNames = USUAL_NAMES): Rec[] {
  const out: Rec[] = []
  const weight = (a: Area) => t.weights[a] ?? 0
  for (const a of g.areas)
    for (const m of a.measures) {
      if (m.value == null || m.score == null || m.score >= REC_SCORE_BELOW) continue
      const tpl = TEMPLATES[m.key]
      if (!tpl) continue
      // Scored against the other shops: a small spread can still score low, so skip gaps under 5%.
      const chain = MEASURES.find((x) => x.key === m.key)?.chain
      const av = averages[m.key]
      if (chain && av != null && Math.abs(m.value - av) < Math.max(Math.abs(av) * MIN_GAP, m.unit === 'pct' ? 1 : 0)) continue
      out.push({ storeId: g.storeId, store: g.store, area: a.area, key: m.key, priority: weight(a.area) * ((REC_SCORE_BELOW - m.score) / REC_SCORE_BELOW), text: tpl(m.value, averages[m.key], { t, e, period: names.now }) })
    }
  // Trends going the wrong way, when the number itself didn't already get one.
  if (e) {
    const tr = Object.fromEntries(trendsOf(e).map((x) => [x.key, x])) as Record<TrendKey, Trend>
    // Said as "from the 13 weeks before to the last 13 weeks", or, with no compare period, within the period.
    const span = e.before ? `from ${names.before} to ${names.now}` : 'from the first 4 weeks to the last 4'
    const has = (k: string) => out.some((r) => r.key === k)
    if (tr.salesCents.good === false && (tr.salesCents.change ?? 0) <= -WATCH_SALES_DROP && !has('salesGrowthPct'))
      out.push({ storeId: g.storeId, store: g.store, area: 'sales', key: 'trend:sales', priority: 8, text: `Weekly sales fell ${Math.abs(tr.salesCents.change!)}% ${span} (${money(tr.salesCents.first)} to ${money(tr.salesCents.last)} a week). Find out what changed: hours, staffing, a competitor, road work.` })
    if (tr.laborPct.good === false && (tr.laborPct.change ?? 0) >= 2 && !has('laborOverPts'))
      out.push({ storeId: g.storeId, store: g.store, area: 'cost', key: 'trend:labor', priority: 6, text: `Labor rose from ${tr.laborPct.first}% to ${tr.laborPct.last}% of sales${e.before ? `, ${names.before} to ${names.now}` : ' over the period'}. Check scheduled hours kept pace with sales.` })
    if (tr.onTimePct.good === false && (tr.onTimePct.change ?? 0) <= -3 && !has('onTimePct'))
      out.push({ storeId: g.storeId, store: g.store, area: 'reliability', key: 'trend:onTime', priority: 5, text: `On time slipped from ${tr.onTimePct.first}% to ${tr.onTimePct.last}%${e.before ? `, ${names.before} to ${names.now}` : ' over the period'}. Talk about it at the next shift meeting before it becomes a habit.` })
    const off = e.now.offScheduleCents ?? 0
    if (e.now.laborCostCents > 0 && off >= 100_00 && off / e.now.laborCostCents >= 0.03)
      out.push({ storeId: g.storeId, store: g.store, area: 'cost', key: 'offSchedule', priority: 5, text: `${money(off)} of labor in ${names.now} wasn't on the schedule (clocked in early, out late or on days nobody was scheduled), ${Math.round((off / e.now.laborCostCents) * 100)}% of labor. Reports → Labor shows who.` })
    if ((e.now.left ?? 0) >= 3 && (e.now.left ?? 0) > (e.now.hires ?? 0))
      out.push({ storeId: g.storeId, store: g.store, area: 'people', key: 'shrinking', priority: 4.5, text: `${e.now.left} people left and ${e.now.hires ?? 0} were hired in ${names.now}: the team is shrinking. Check the schedule still covers every shift and start hiring before it doesn't.` })
    if (e.overCapacity.length >= 3)
      out.push({ storeId: g.storeId, store: g.store, area: 'sales', key: 'capacity', priority: 4, text: `${e.overCapacity.length} rush hours a week have more drink work at ${[...new Set(e.overCapacity.map((o) => o.station))].join(' and ')} than the station can take, e.g. ${e.overCapacity.slice(0, 2).map((o) => `${WEEKDAYS[o.weekday]} ${hourText(o.hour)}`).join(', ')}. More people won't help; look at the layout, equipment or drink prep.` })
  }
  return out.sort((a, b) => b.priority - a.priority).slice(0, RECS_PER_SHOP)
}

const hourText = (h: number) => `${h % 12 || 12}${h < 12 ? 'a' : 'p'}`

/** A shop's best numbers, up to 2, as short lines: at or past the target (shown), or in the top tenth of the shops. */
export function strengths(g: ShopGrade): string[] {
  return g.areas
    .flatMap((a) => a.measures.filter((m) => m.score != null && m.value != null && m.score >= (MEASURES.find((x) => x.key === m.key)?.band ? 100 : 90)).map((m) => ({ m, w: a.weight })))
    .sort((a, b) => b.w - a.w || (b.m.score ?? 0) - (a.m.score ?? 0))
    .slice(0, 2)
    .map(({ m }) => `${m.label}: ${m.unit === 'cents' ? cents(m.value) : m.unit === 'pct' ? `${m.value}%` : m.unit === 'secs' ? `${m.value} s` : m.unit === 'days' ? `${m.value} days` : m.value}${m.basis.startsWith('Full marks') ? ` (target ${m.basis.slice(11).split(' · ')[0].replace(/^at /, '')})` : ''}`)
}

// ---- For upper management ----

export interface Management {
  money: { storeId: number; store: string; laborOverCents: number | null; compCents: number | null }[]
  /** Null when no shop has the number (no timecards, or no comp data from the feed). */
  moneyTotal: { laborOverCents: number | null; compCents: number | null }
  watch: { storeId: number; store: string; why: string }[]
  learnFrom: { area: Area; storeId: number; store: string; letter: Letter | null; score: number }[]
  bench: { storeId: number; store: string; people: { name: string; role: string }[] }[]
  noBench: string[]
  capacity: { storeId: number; store: string; hours: number; example: string }[]
  weakestPart: { storeId: number; store: string; text: string }[]
}

const sumOf = (xs: (number | null)[]) => (xs.some((x) => x != null) ? xs.reduce<number>((a, x) => a + (x ?? 0), 0) : null)

export function management(grades: (ShopGrade & { store: string })[], extras: Map<number, Extras>, names: PeriodNames = USUAL_NAMES): Management {
  const money = grades.map((g) => ({ storeId: g.storeId, store: g.store, laborOverCents: extras.get(g.storeId)?.laborOverCents ?? null, compCents: extras.get(g.storeId)?.now.compCents ?? null }))
  const watch: Management['watch'] = []
  for (const g of grades) {
    const e = extras.get(g.storeId)
    if (g.trend === 'down') watch.push({ storeId: g.storeId, store: g.store, why: `Grade is ${g.letter ?? '—'}, down ${Math.abs(Math.round(g.change ?? 0))} points` })
    const s = e ? trendsOf(e).find((x) => x.key === 'salesCents') : null
    if (s?.change != null && s.change <= -WATCH_SALES_DROP) watch.push({ storeId: g.storeId, store: g.store, why: `Weekly sales down ${Math.abs(s.change)}% (${e?.before ? `vs ${names.before.includes('–') ? 'the earlier period' : names.before}` : 'first 4 weeks vs last 4'})` })
  }
  const areas = [...new Set(grades.flatMap((g) => g.areas.map((a) => a.area)))]
  const learnFrom = areas
    .map((area) => {
      const best = grades
        .map((g) => ({ g, a: g.areas.find((a) => a.area === area) }))
        .filter((x) => x.a?.score != null && !x.g.isNew)
        .sort((x, y) => (y.a!.score ?? 0) - (x.a!.score ?? 0))[0]
      // Only a shop doing well is worth copying: best of a weak lot isn't.
      return best && (best.a!.letter === 'A' || best.a!.letter === 'B') ? { area, storeId: best.g.storeId, store: best.g.store, letter: best.a!.letter as Letter | null, score: best.a!.score! } : null
    })
    .filter((x): x is Management['learnFrom'][number] => !!x && grades.length > 1)
  const bench = grades.map((g) => ({ storeId: g.storeId, store: g.store, people: extras.get(g.storeId)?.bench ?? [] })).filter((b) => b.people.length)
  return {
    money,
    moneyTotal: { laborOverCents: sumOf(money.map((m) => m.laborOverCents)), compCents: sumOf(money.map((m) => m.compCents)) },
    watch,
    learnFrom,
    bench,
    noBench: grades.filter((g) => !(extras.get(g.storeId)?.bench.length)).map((g) => g.store),
    capacity: grades
      .map((g) => {
        const o = extras.get(g.storeId)?.overCapacity ?? []
        return { storeId: g.storeId, store: g.store, hours: o.length, example: o.slice(0, 3).map((x) => `${WEEKDAYS[x.weekday]} ${hourText(x.hour)} ${x.station}`).join(', ') }
      })
      .filter((c) => c.hours > 0)
      .sort((a, b) => b.hours - a.hours),
    weakestPart: grades.flatMap((g) => {
      const p = extras.get(g.storeId)?.worstPart
      return p ? [{ storeId: g.storeId, store: g.store, text: partText(p)! }] : []
    }),
  }
}

export const areaLabel = (a: Area) => AREA_LABEL[a]
