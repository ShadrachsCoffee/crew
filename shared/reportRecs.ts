// "What to do" on the Managers and Orders tabs of Reports (requested by Dustin, Dec 17, 2026). Like the Owner report:
// written from rules, not AI, always with the numbers behind them, at most 3, most important first.
import type { PeriodNames } from './ownerReport'

export interface ReportRec {
  store: string
  text: string
  priority: number
  /** What it's about: shops with the same key share one line. */
  key: string
  /** Other shops with the same recommendation. */
  alsoAt?: string[]
}

export const REPORT_RECS = 3

/** The most important recommendations, one line per kind, naming the other shops that share it (as in the Owner report). */
export function topReportRecs(recs: ReportRec[], n = REPORT_RECS): ReportRec[] {
  const by = new Map<string, ReportRec[]>()
  for (const r of [...recs].sort((a, b) => b.priority - a.priority)) by.set(r.key, [...(by.get(r.key) ?? []), r])
  return [...by.values()].slice(0, n).map(([first, ...rest]) => {
    const also = [...new Set([...(first.alsoAt ?? []), ...rest.map((r) => r.store)])].filter((x) => x !== first.store)
    return also.length ? { ...first, alsoAt: also } : first
  })
}
const WORSE = 1.25 // 25% worse than the average across the viewer's shops

const pct = (n: number) => `${Math.round(n * 1000) / 10}%`

/** The numbers each By store row of the Manager report carries (shared/managerStats). */
export interface ManagerRecRow {
  store: string
  trainee: { medianDays: number | null; graduated: number }
  turnover: { annualRate: number | null; avgTeam: number; left: number }
  growth: { hiresLeftEarly: number; hiresCounted: number; stalledTrainees: number; stalledBaristas: number }
}
export interface ManagerRecAverages {
  traineeMedianDays: number | null
  annualRate: number | null
  hiresLeftEarly: number
  hiresCounted: number
}

/** Growing and keeping people: shops well behind the average across the viewer's shops, people stalled, and shops
 *  slower than in the compare period. */
export function managerRecs(rows: ManagerRecRow[], avg: ManagerRecAverages, before?: { rows: ManagerRecRow[]; names: PeriodNames }): ReportRec[] {
  const out: ReportRec[] = []
  const earlyAvg = avg.hiresCounted ? avg.hiresLeftEarly / avg.hiresCounted : null
  for (const r of rows) {
    const t = r.trainee.medianDays
    if (t != null && avg.traineeMedianDays && r.trainee.graduated >= 3 && t > avg.traineeMedianDays * WORSE)
      out.push({ key: 'trainee', store: r.store, priority: t / avg.traineeMedianDays, text: `Trainees take ${t} days to reach Barista (${avg.traineeMedianDays} across your shops). Use the training tracker to keep Phase I to 8 shifts and get the tests scheduled.` })
    const early = r.growth.hiresCounted >= 3 ? r.growth.hiresLeftEarly / r.growth.hiresCounted : null
    if (early != null && earlyAvg != null && r.growth.hiresLeftEarly >= 2 && early > earlyAvg * WORSE)
      out.push({ key: 'early', store: r.store, priority: 1 + early / Math.max(earlyAvg, 0.01) / 2, text: `${r.growth.hiresLeftEarly} of ${r.growth.hiresCounted} new hires left within 90 days (${pct(early)}; ${pct(earlyAvg)} across your shops). Look at their first two weeks: a named trainer, the new-hire checklist and steady hours.` })
    const rate = r.turnover.annualRate
    if (rate != null && avg.annualRate && r.turnover.avgTeam >= 3 && r.turnover.left >= 2 && rate > avg.annualRate * WORSE)
      out.push({ key: 'turnover', store: r.store, priority: rate / avg.annualRate, text: `Turnover is ${pct(rate)} a year (${pct(avg.annualRate)} across your shops). Ask the manager why people leave; the reasons are on each person's page.` })
    const stalled = r.growth.stalledTrainees + r.growth.stalledBaristas
    if (stalled >= 3)
      out.push({ key: 'stalled', store: r.store, priority: 1 + stalled / 10, text: `${r.growth.stalledTrainees} Trainee${r.growth.stalledTrainees === 1 ? '' : 's'} past 90 days and ${r.growth.stalledBaristas} Barista${r.growth.stalledBaristas === 1 ? '' : 's'} past 6 months. Decide each raise check rather than waiting.` })
    const b = before?.rows.find((x) => x.store === r.store)
    const bt = b?.trainee.medianDays
    if (before && t != null && bt != null && r.trainee.graduated >= 3 && (b?.trainee.graduated ?? 0) >= 3 && t > bt * WORSE && !out.some((x) => x.store === r.store && x.text.startsWith('Trainees take')))
      out.push({ key: 'traineeSlower', store: r.store, priority: t / bt, text: `Trainees took ${t} days to reach Barista in ${before.names.now}, up from ${bt} in ${before.names.before}. Ask what changed in training: trainers, hours, test scheduling.` })
  }
  return topReportRecs(out)
}

/** The numbers each row of the Order report carries (shared/orders orderStats). */
export interface OrderRecRow {
  store: string
  deliveries: number
  onTime: number
  late: number
  none: number
  onTimeRate: number | null
  avgMinutesLate: number | null
  before?: { onTime: number; late: number; onTimeRate: number | null } | null
}

const lateBy = (m: number | null) => (m == null ? '' : m < 60 ? `, about ${Math.round(m)} minutes late on average` : `, about ${Math.round((m / 60) * 10) / 10} hours late on average`)

/** Warehouse orders: shops often late, shops skipping deliveries, and shops later than in the compare period. */
export function orderRecs(rows: OrderRecRow[], names?: PeriodNames): ReportRec[] {
  const out: ReportRec[] = []
  for (const r of rows) {
    const sent = r.onTime + r.late
    if (r.onTimeRate != null && sent >= 4 && r.onTimeRate < 0.8)
      out.push({ key: 'orderLate', store: r.store, priority: 2 + (1 - r.onTimeRate) * 4, text: `${r.late} of ${sent} orders were sent late${lateBy(r.avgMinutesLate)}. Orders are due Monday and Thursday at noon; a phone reminder the night before helps.` })
    if (r.none >= 2 && r.deliveries >= 4)
      out.push({ key: 'orderNone', store: r.store, priority: 1 + r.none / r.deliveries, text: `No order was sent for ${r.none} of ${r.deliveries} deliveries. Check the shop isn't running short or borrowing product from other shops (Transfers below).` })
    const b = r.before
    if (names && b?.onTimeRate != null && r.onTimeRate != null && b.onTime + b.late >= 4 && sent >= 4 && b.onTimeRate - r.onTimeRate >= 0.15 && !out.some((x) => x.store === r.store && x.text.includes('sent late')))
      out.push({ key: 'orderSlower', store: r.store, priority: 2 + (b.onTimeRate - r.onTimeRate) * 4, text: `On-time orders fell from ${pct(b.onTimeRate)} in ${names.before} to ${pct(r.onTimeRate)} in ${names.now}. Ask who places the orders now and whether the deadline reminder reaches them.` })
  }
  return topReportRecs(out)
}

// ---- Manager follow-through over a period (Managers tab, Dec 17, 2026) ----

export interface FollowThrough {
  store: string
  reviews: number
  coaching: number
  warnings: number
  raiseDecided: number
  raiseWaited: number
  followUpsDone: number
  followUpsOnTime: number
}

/** Shops where raise checks keep being put off, or follow-ups are mostly done late. */
export function followThroughRecs(rows: FollowThrough[]): ReportRec[] {
  const out: ReportRec[] = []
  for (const r of rows) {
    const checks = r.raiseDecided + r.raiseWaited
    if (r.raiseWaited >= 3 && r.raiseWaited / checks >= 0.6)
      out.push({ key: 'waits', store: r.store, priority: 1.5 + r.raiseWaited / 10, text: `${r.raiseWaited} of ${checks} raise checks were put off with Wait, ${r.raiseDecided} decided. Go through the waiting ones with the manager: who's ready, and what does the rest need?` })
    if (r.followUpsDone >= 5 && r.followUpsOnTime / r.followUpsDone < 0.6)
      out.push({ key: 'followUps', store: r.store, priority: 1.2, text: `Only ${r.followUpsOnTime} of ${r.followUpsDone} follow-ups were done by their due date. Ask the manager to set aside time each week for check-ins.` })
  }
  return out.sort((a, b) => b.priority - a.priority)
}

// ---- Call-outs and swaps by weekday (Shops tab, Dec 17, 2026) ----

export type DayPart = 'open' | 'mid' | 'close'
export const partOfStart = (startMin: number): DayPart => (startMin < 600 ? 'open' : startMin < 840 ? 'mid' : 'close')

export interface CalloutRow {
  weekday: number
  shifts: number
  noClockIn: number
  late: number
  swaps: number
}

/** Per weekday: shifts on days with timecards, no clock-ins, late clock-ins and approved swaps. */
export function callouts(shifts: { date: string; weekday: number; startMin: number; checked: boolean }[], flags: { weekday: number; kind: 'late' | 'no_show'; startMin?: number }[], swaps: { weekday: number; startMin?: number }[]) {
  const rows: CalloutRow[] = [0, 1, 2, 3, 4, 5].map((weekday) => ({
    weekday,
    shifts: shifts.filter((s) => s.weekday === weekday && s.checked).length,
    noClockIn: flags.filter((f) => f.weekday === weekday && f.kind === 'no_show').length,
    late: flags.filter((f) => f.weekday === weekday && f.kind === 'late').length,
    swaps: swaps.filter((s) => s.weekday === weekday).length,
  }))
  const inPart = (part: DayPart) => (x: { startMin?: number }) => x.startMin != null && partOfStart(x.startMin) === part
  const parts = (['open', 'mid', 'close'] as DayPart[]).map((part) => ({
    part,
    shifts: shifts.filter((s) => s.checked && partOfStart(s.startMin) === part).length,
    noClockIn: flags.filter((f) => f.kind === 'no_show' && inPart(part)(f)).length,
    late: flags.filter((f) => f.kind === 'late' && inPart(part)(f)).length,
    swaps: swaps.filter(inPart(part)).length,
  }))
  return { rows, parts }
}

/** The weekday with the most no clock-ins per shift, when it's at least twice the shop's usual rate (3+ of them). */
export function worstDay(rows: CalloutRow[]): CalloutRow | null {
  const shifts = rows.reduce((a, r) => a + r.shifts, 0)
  const miss = rows.reduce((a, r) => a + r.noClockIn, 0)
  if (!shifts || !miss) return null
  const base = miss / shifts
  const w = [...rows].filter((r) => r.shifts > 0 && r.noClockIn >= 3).sort((a, b) => b.noClockIn / b.shifts - a.noClockIn / a.shifts)[0]
  return w && w.noClockIn / w.shifts >= base * 2 ? w : null
}
