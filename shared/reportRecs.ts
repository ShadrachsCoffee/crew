// "What to do" on the Managers and Orders tabs of Reports (requested by Dustin, Dec 17, 2026). Like the Owner report:
// written from rules, not AI, always with the numbers behind them, at most 3, most important first.
import type { PeriodNames } from './ownerReport'

export interface ReportRec {
  store: string
  text: string
  priority: number
}

export const REPORT_RECS = 3
const WORSE = 1.25 // 25% worse than the average across the viewer's shops

const pct = (n: number) => `${Math.round(n * 1000) / 10}%`
const top = (recs: ReportRec[]) => recs.sort((a, b) => b.priority - a.priority).slice(0, REPORT_RECS)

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
      out.push({ store: r.store, priority: t / avg.traineeMedianDays, text: `Trainees take ${t} days to reach Barista (${avg.traineeMedianDays} across your shops). Use the training tracker to keep Phase I to 8 shifts and get the tests scheduled.` })
    const early = r.growth.hiresCounted >= 3 ? r.growth.hiresLeftEarly / r.growth.hiresCounted : null
    if (early != null && earlyAvg != null && r.growth.hiresLeftEarly >= 2 && early > earlyAvg * WORSE)
      out.push({ store: r.store, priority: 1 + early / Math.max(earlyAvg, 0.01) / 2, text: `${r.growth.hiresLeftEarly} of ${r.growth.hiresCounted} new hires left within 90 days (${pct(early)}; ${pct(earlyAvg)} across your shops). Look at their first two weeks: a named trainer, the new-hire checklist and steady hours.` })
    const rate = r.turnover.annualRate
    if (rate != null && avg.annualRate && r.turnover.avgTeam >= 3 && r.turnover.left >= 2 && rate > avg.annualRate * WORSE)
      out.push({ store: r.store, priority: rate / avg.annualRate, text: `Turnover is ${pct(rate)} a year (${pct(avg.annualRate)} across your shops). Ask the manager why people leave; the reasons are on each person's page.` })
    const stalled = r.growth.stalledTrainees + r.growth.stalledBaristas
    if (stalled >= 3)
      out.push({ store: r.store, priority: 1 + stalled / 10, text: `${r.growth.stalledTrainees} Trainee${r.growth.stalledTrainees === 1 ? '' : 's'} past 90 days and ${r.growth.stalledBaristas} Barista${r.growth.stalledBaristas === 1 ? '' : 's'} past 6 months. Decide each raise check rather than waiting.` })
    const b = before?.rows.find((x) => x.store === r.store)
    const bt = b?.trainee.medianDays
    if (before && t != null && bt != null && r.trainee.graduated >= 3 && (b?.trainee.graduated ?? 0) >= 3 && t > bt * WORSE && !out.some((x) => x.store === r.store && x.text.startsWith('Trainees take')))
      out.push({ store: r.store, priority: t / bt, text: `Trainees took ${t} days to reach Barista in ${before.names.now}, up from ${bt} in ${before.names.before}. Ask what changed in training: trainers, hours, test scheduling.` })
  }
  return top(out)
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
      out.push({ store: r.store, priority: 2 + (1 - r.onTimeRate) * 4, text: `${r.late} of ${sent} orders were sent late${lateBy(r.avgMinutesLate)}. Orders are due Monday and Thursday at noon; a phone reminder the night before helps.` })
    if (r.none >= 2 && r.deliveries >= 4)
      out.push({ store: r.store, priority: 1 + r.none / r.deliveries, text: `No order was sent for ${r.none} of ${r.deliveries} deliveries. Check the shop isn't running short or borrowing product from other shops (Transfers below).` })
    const b = r.before
    if (names && b?.onTimeRate != null && r.onTimeRate != null && b.onTime + b.late >= 4 && sent >= 4 && b.onTimeRate - r.onTimeRate >= 0.15 && !out.some((x) => x.store === r.store && x.text.includes('sent late')))
      out.push({ store: r.store, priority: 2 + (b.onTimeRate - r.onTimeRate) * 4, text: `On-time orders fell from ${pct(b.onTimeRate)} in ${names.before} to ${pct(r.onTimeRate)} in ${names.now}. Ask who places the orders now and whether the deadline reminder reaches them.` })
  }
  return top(out)
}
