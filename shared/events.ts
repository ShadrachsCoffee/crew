// Promos & hours report (Reports → Promos & hours, requested by Dustin, Dec 17, 2026): how promo days, holidays and
// special hours did against a typical day, and whether each shop's first and last open hours pay for their labor.
// Pure: the API loads hourly sales, timecards, wages, promos and store hours. Rules, not AI.
import { addDays, weekdayIndex } from './dates'
import { WEEKDAYS } from './constants'
import type { ClockSpan, SaleHour, Wages } from './storeData'
import { topReportRecs, type ReportRec } from './reportRecs'

export const TYPICAL_WEEKS = 4 // a typical day: the same weekday, the 4 weeks before (skipping other events)
export const LOOK_BACK_WEEKS = 8
export const EDGE_MIN_DAYS = 3 // an opening or closing hour needs 3 days of sales and timecards
export const EDGE_LABOR_SHARE = 0.5 // labor at half the hour's sales or more is worth a look

export interface DayNumbers {
  salesCents: number
  laborCents: number
  orders: number
  shifts: number
}

/** Sales, labor cost (timecards × wage), orders and scheduled shifts per date. */
export function byDate(sales: SaleHour[], clock: ClockSpan[], wages: Wages, orders: { date: string; orders: number }[], shifts: { date: string }[]): Map<string, DayNumbers> {
  const out = new Map<string, DayNumbers>()
  const get = (d: string) => out.get(d) ?? (out.set(d, { salesCents: 0, laborCents: 0, orders: 0, shifts: 0 }), out.get(d)!)
  for (const s of sales) get(s.date).salesCents += s.cents
  for (const c of clock) get(c.date).laborCents += Math.round(((c.outMin - c.inMin) / 60) * (wages.get(c.userId, c.date) ?? 0))
  for (const o of orders) get(o.date).orders += o.orders
  for (const s of shifts) get(s.date).shifts++
  return out
}

/** The same weekday in the weeks before, with sales, not another event: up to 4 of them. */
export function typicalDates(date: string, days: Map<string, DayNumbers>, skip: Set<string>): string[] {
  const out: string[] = []
  for (let w = 1; w <= LOOK_BACK_WEEKS && out.length < TYPICAL_WEEKS; w++) {
    const d = addDays(date, -7 * w)
    if (!skip.has(d) && (days.get(d)?.salesCents ?? 0) > 0) out.push(d)
  }
  return out
}

export interface EventResult {
  dates: number // event days with sales (or closed)
  salesCents: number
  typicalCents: number | null // what typical days sold, for the same number of days
  changePct: number | null
  laborPct: number | null
  typicalLaborPct: number | null
  orders: number
  typicalOrders: number | null
  shifts: number
  typicalShifts: number | null
  rush: { salesCents: number; typicalCents: number | null; changePct: number | null } | null
}

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b - 1) * 1000) / 10 : null)
const share = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null)

/** An event's days against typical days. Closed days count what a typical day would have sold. */
export function eventResult(dates: string[], days: Map<string, DayNumbers>, skip: Set<string>, sales: SaleHour[], rush?: { startMin: number; endMin: number } | null): EventResult {
  let sales$ = 0
  let labor = 0
  let orders = 0
  let shifts = 0
  let tSales = 0
  let tLabor = 0
  let tLaborSales = 0 // typical sales on days with timecards, so labor % only uses days that have both
  let laborSales = 0
  let tOrderDays = 0
  let tShiftDays = 0
  let orderDays = 0
  let tOrders = 0
  let tShifts = 0
  let tDays = 0
  let rushNow = 0
  let rushTyp = 0
  const inRush = (h: number) => rush != null && h * 60 >= rush.startMin && h * 60 < rush.endMin
  const rushSales = (d: string) => sales.filter((s) => s.date === d && inRush(s.hour)).reduce((a, s) => a + s.cents, 0)
  let counted = 0
  for (const d of dates) {
    const n = days.get(d)
    const typ = typicalDates(d, days, skip)
    if (!typ.length) continue
    counted++
    sales$ += n?.salesCents ?? 0
    labor += n?.laborCents ?? 0
    if (n?.laborCents) laborSales += n.salesCents
    orders += n?.orders ?? 0
    if (n?.orders) orderDays++
    shifts += n?.shifts ?? 0
    // Typical, scaled to one day per event day.
    const k = 1 / typ.length
    for (const t of typ) {
      const x = days.get(t)!
      tSales += x.salesCents * k
      tLabor += x.laborCents * k
      if (x.laborCents) tLaborSales += x.salesCents * k
      tOrders += x.orders * k
      if (x.orders) tOrderDays += k
      tShifts += x.shifts * k
      if (x.shifts) tShiftDays += k
      if (rush) rushTyp += rushSales(t) * k
    }
    tDays++
    if (rush) rushNow += rushSales(d)
  }
  const has = tDays > 0
  return {
    dates: counted,
    salesCents: sales$,
    typicalCents: has ? Math.round(tSales) : null,
    changePct: has ? pct(sales$, tSales) : null,
    // Labor and orders only where the days have them (timecards and register data arrive a day or so later).
    laborPct: labor > 0 ? share(labor, laborSales) : null,
    typicalLaborPct: tLabor > 0 ? share(tLabor, tLaborSales) : null,
    orders,
    typicalOrders: orderDays && tOrderDays ? Math.round((tOrders / tOrderDays) * orderDays) : null,
    shifts,
    typicalShifts: tShiftDays ? Math.round((tShifts / tShiftDays) * 10) / 10 : null,
    rush: rush && has ? { salesCents: rushNow, typicalCents: Math.round(rushTyp), changePct: pct(rushNow, rushTyp) } : null,
  }
}

export interface EdgeHour {
  hour: number
  avgSalesCents: number
  avgLaborCents: number
  days: number
}
export interface EdgeRow {
  weekday: number
  open: EdgeHour | null
  close: EdgeHour | null
}

/** Each weekday's first and last open hour: average sales against average labor cost in that hour. */
export function edgeHours(sales: SaleHour[], clock: ClockSpan[], wages: Wages, hours: { weekday: number; isOpen: boolean; openMin: number; closeMin: number }[], from: string, to: string, skip: Set<string>): EdgeRow[] {
  const s = sales.filter((x) => x.date >= from && x.date <= to && !skip.has(x.date))
  const c = clock.filter((x) => x.date >= from && x.date <= to && !skip.has(x.date))
  const salesAt = new Map<string, number>()
  for (const x of s) salesAt.set(`${x.date}|${x.hour}`, (salesAt.get(`${x.date}|${x.hour}`) ?? 0) + x.cents)
  const laborAt = new Map<string, number>()
  for (const x of c)
    for (let h = Math.floor(x.inMin / 60); h * 60 < x.outMin; h++) {
      const m = Math.max(0, Math.min((h + 1) * 60, x.outMin) - Math.max(h * 60, x.inMin))
      if (m) laborAt.set(`${x.date}|${h}`, (laborAt.get(`${x.date}|${h}`) ?? 0) + (m / 60) * (wages.get(x.userId, x.date) ?? 0))
    }
  const clockDays = new Set(c.map((x) => x.date))
  const dates = [...new Set(s.map((x) => x.date))].filter((d) => clockDays.has(d))
  const edge = (weekday: number, hour: number): EdgeHour | null => {
    const ds = dates.filter((d) => weekdayIndex(d) === weekday && (salesAt.get(`${d}|${hour}`) ?? 0) + (laborAt.get(`${d}|${hour}`) ?? 0) > 0)
    if (ds.length < EDGE_MIN_DAYS) return null
    const avg = (m: Map<string, number>) => Math.round(ds.reduce((a, d) => a + (m.get(`${d}|${hour}`) ?? 0), 0) / ds.length)
    return { hour, avgSalesCents: avg(salesAt), avgLaborCents: avg(laborAt), days: ds.length }
  }
  return hours
    .filter((h) => h.isOpen && h.weekday <= 5 && h.closeMin > h.openMin)
    .sort((a, b) => a.weekday - b.weekday)
    .map((h) => ({ weekday: h.weekday, open: edge(h.weekday, Math.floor(h.openMin / 60)), close: edge(h.weekday, Math.ceil(h.closeMin / 60) - 1) }))
}

const money = (c: number) => `$${Math.round(c / 100).toLocaleString('en-US')}`
export const hourLabel = (h: number) => `${h % 12 || 12}${h < 12 ? 'a' : 'p'}–${(h + 1) % 12 || 12}${h + 1 < 12 || h + 1 === 24 ? 'a' : 'p'}`

export interface EventsShop {
  store: string
  promos: { name: string; result: EventResult }[]
  edges: EdgeRow[]
}

/** Up to 3 things to act on: promos that didn't lift sales (or cost too much labor), and edge hours where labor eats
 *  half the sales or more. */
export function eventsRecs(shops: EventsShop[]): ReportRec[] {
  const out: ReportRec[] = []
  for (const s of shops) {
    for (const p of s.promos) {
      const r = p.result
      if (r.changePct == null || r.dates === 0) continue
      if (r.changePct < 3)
        out.push({ key: `promo:${p.name}`, store: s.store, priority: 2 + Math.max(0, -r.changePct) / 20, text: `"${p.name}" sold ${money(r.salesCents)}, ${r.changePct < 0 ? `${Math.abs(r.changePct)}% under` : `only ${r.changePct}% over`} a typical day (${money(r.typicalCents ?? 0)}). Ask the manager how it was promoted at the window and on signs before running it again.` })
      else if (r.laborPct != null && r.typicalLaborPct != null && r.laborPct - r.typicalLaborPct >= 5)
        out.push({ key: `promoLabor:${p.name}`, store: s.store, priority: 1.5, text: `"${p.name}" lifted sales ${r.changePct}%, but labor was ${r.laborPct}% of sales against ${r.typicalLaborPct}% on a typical day: more people were on than the extra sales needed.` })
    }
    for (const e of s.edges)
      for (const [kind, h] of [['opening', e.open], ['closing', e.close]] as const) {
        if (!h || h.avgSalesCents <= 0) continue
        const ratio = h.avgLaborCents / h.avgSalesCents
        if (ratio >= EDGE_LABOR_SHARE)
          out.push({ key: kind, store: s.store, priority: 1 + ratio, text: `The ${kind} hour on ${WEEKDAYS[e.weekday]} (${hourLabel(h.hour)}) sells ${money(h.avgSalesCents)} on average against ${money(h.avgLaborCents)} of labor (${Math.round(ratio * 100)}%, ${h.days} days). Fewer people then, or ${kind === 'opening' ? 'opening later' : 'closing earlier'} that day, would save money.` })
      }
  }
  return topReportRecs(out)
}
