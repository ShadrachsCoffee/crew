// Store data (docs/store-data.md): the shop dashboard's numbers. Pure, so tested.
import { POSITION_BASE, POSITIONS, type Position, type ShiftPosition } from './constants'
import { addDays, weekdayIndex } from './dates'

// ---------------------------------------------------------------------------
// Orders per cashier (read by the Touchpoint feed)
// ---------------------------------------------------------------------------

/** Orders are timed from opening to closing the ticket; outside this range it was left open or rung after the fact. */
export const RING_MIN_SECS = 5
export const RING_MAX_SECS = 600

export interface CashierOrderRow {
  business_date: string
  cashier_id: string
  n: number
  cents: number | null
  items: number | null
  food: number | null
  ring_n: number | null
  ring_s: number | null
}
export interface CashierDrinkRow {
  business_date: string
  cashier_id: string
  drinks: number | null
  addon: number | null
}
export interface CashierDay {
  employeeId: string
  orders: number
  salesCents: number
  items: number
  drinks: number
  addonDrinks: number
  foodOrders: number
  ringOrders: number
  ringSecs: number
}

/** One day's rows from the shared database → one total per cashier. */
export function cashierDays(orders: CashierOrderRow[], drinks: CashierDrinkRow[]): CashierDay[] {
  const d = new Map(drinks.map((r) => [String(r.cashier_id), r]))
  return orders
    .map((r) => {
      const x = d.get(String(r.cashier_id))
      return {
        employeeId: String(r.cashier_id),
        orders: Number(r.n) || 0,
        salesCents: Number(r.cents) || 0,
        items: Number(r.items) || 0,
        drinks: Number(x?.drinks) || 0,
        addonDrinks: Number(x?.addon) || 0,
        foodOrders: Number(r.food) || 0,
        ringOrders: Number(r.ring_n) || 0,
        ringSecs: Number(r.ring_s) || 0,
      }
    })
    .filter((x) => x.orders > 0)
    .sort((a, b) => a.employeeId.localeCompare(b.employeeId))
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

export const PERIODS = { week: 1, '4w': 4, '13w': 13 } as const
export type Period = keyof typeof PERIODS
export const TREND_WEEKS = 8
export const REGISTER_MIN_ORDERS = 50 // per person, to show at the register
export const RUSH_SHARE = 0.3 // the busiest 30% of weekday-hours are rush hours
export const RUSH_MIN_HOURS = 10 // rush hours at a position before a pace is shown
export const RUSH_PRIOR_HOURS = 8 // thin records are pulled toward usual by this many hours
export const PART_MIN_LABOR_HOURS = 4 // a day part needs this much labor to be rated
export const POSITION_MIN_MINUTES = 30 // an hour counts at a position with at least this much of it there

export interface SaleHour {
  date: string
  hour: number
  cents: number
}
/** One stretch on the clock, in store-local minutes of `date` (may run past 1440). */
export interface ClockSpan {
  userId: number
  date: string
  inMin: number
  outMin: number
}
export interface ScheduledShift {
  userId: number
  date: string
  startMin: number // store-local
  segments: { position: string; minutes: number }[]
}
export interface CashierRow extends CashierDay {
  date: string
  userId: number | null
}

export interface Totals {
  salesCents: number
  orders: number | null // null: no register data
  avgTicketCents: number | null
  laborMinutes: number
  splhCents: number | null // sales per labor hour
  laborCostCents: number
  laborPct: number | null
  days: number // days with sales
  clockDays: number // of those, days with timecards (labor numbers use only these)
  registerDays: number // of those, days with register data (orders and ticket use only these)
}

const inRange = (d: string, from: string, to: string) => d >= from && d <= to

/** Minutes of a clock span inside the hour starting at `hour` (store-local, on its own date). */
export const overlap = (s: { inMin: number; outMin: number }, hour: number) => Math.max(0, Math.min((hour + 1) * 60, s.outMin) - Math.max(hour * 60, s.inMin))

/** Someone's hourly wage in cents, on a date when given (a raise doesn't change what earlier hours cost). A plain Map works. */
export interface Wages {
  get(userId: number, date?: string): number | undefined
}

/** Wages by date from today's wage and the recorded changes: before a change, what it was then. */
export function wagesOverTime(current: Map<number, number>, changes: { userId: number; date: string; fromCents: number | null }[]): Wages {
  const by = new Map<number, { date: string; fromCents: number }[]>()
  for (const c of [...changes].sort((a, b) => a.date.localeCompare(b.date))) if (c.fromCents != null) by.set(c.userId, [...(by.get(c.userId) ?? []), { date: c.date, fromCents: c.fromCents }])
  return { get: (userId, date) => (date != null ? by.get(userId)?.find((c) => c.date > date)?.fromCents : undefined) ?? current.get(userId) }
}

/** Totals for a date range. Labor is time on the clock; its cost uses each person's wage (unknown wages count as 0). */
export function totals(sales: SaleHour[], cashiers: CashierRow[], clock: ClockSpan[], wages: Wages, from: string, to: string): Totals {
  const s = sales.filter((x) => inRange(x.date, from, to))
  const salesCents = s.reduce((a, x) => a + x.cents, 0)
  const days = new Set(s.filter((x) => x.cents > 0).map((x) => x.date)).size
  const c = cashiers.filter((x) => inRange(x.date, from, to))
  const orders = c.length ? c.reduce((a, x) => a + x.orders, 0) : null
  const k = clock.filter((x) => inRange(x.date, from, to))
  const laborMinutes = k.reduce((a, x) => a + Math.max(0, x.outMin - x.inMin), 0)
  const laborCostCents = Math.round(k.reduce((a, x) => a + (Math.max(0, x.outMin - x.inMin) / 60) * (wages.get(x.userId, x.date) ?? 0), 0))
  // Labor is compared only with sales on days that have timecards, so a gap in either doesn't skew it.
  const clockDates = new Set(k.map((x) => x.date))
  const salesWithClock = s.filter((x) => clockDates.has(x.date)).reduce((a, x) => a + x.cents, 0)
  const saleDates = new Set(s.filter((x) => x.cents > 0).map((x) => x.date))
  return {
    salesCents,
    orders,
    avgTicketCents: orders ? Math.round(c.reduce((a, x) => a + x.salesCents, 0) / orders) : null,
    laborMinutes,
    splhCents: laborMinutes && salesWithClock ? Math.round(salesWithClock / (laborMinutes / 60)) : null,
    laborCostCents,
    laborPct: salesWithClock > 0 && laborCostCents > 0 ? Math.round((laborCostCents / salesWithClock) * 1000) / 10 : null,
    days,
    clockDays: [...clockDates].filter((d) => saleDates.has(d)).length,
    registerDays: new Set(c.map((x) => x.date)).size,
  }
}

/** Whether a period has timecards / register data for (nearly) every day with sales. */
export const fullyCovered = (t: Totals, k: 'clockDays' | 'registerDays') => t.days > 0 && t[k] >= Math.ceil(t.days * 0.9)

/** Change from `before` to `now` as a percent, one decimal; null when there's nothing to compare. */
export const change = (now: number | null, before: number | null) => (now == null || before == null || before === 0 ? null : Math.round((now / before - 1) * 1000) / 10)

/** The last `weeks` Mon–Sat weeks ending with the week of `lastWeekStart`, oldest first. */
export function weekStarts(lastWeekStart: string, weeks = TREND_WEEKS): string[] {
  return Array.from({ length: weeks }, (_, i) => addDays(lastWeekStart, -(weeks - 1 - i) * 7))
}

// ---- Busiest hours ----

export interface HeatCell {
  weekday: number // 0 = Monday
  hour: number
  avgSalesCents: number
  splhCents: number | null
}

/** Labor minutes per date and hour. */
export function laborByHour(clock: ClockSpan[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const s of clock)
    for (let h = Math.max(0, Math.floor(s.inMin / 60)); h * 60 < Math.min(s.outMin, 1440); h++) {
      const m = overlap(s, h)
      if (m > 0) out.set(`${s.date}|${h}`, (out.get(`${s.date}|${h}`) ?? 0) + m)
    }
  return out
}

/** Average sales by weekday and hour, and sales per labor hour, over the dates in range that had sales. */
export function heat(sales: SaleHour[], clock: ClockSpan[], from: string, to: string): HeatCell[] {
  const s = sales.filter((x) => inRange(x.date, from, to))
  const labor = laborByHour(clock.filter((x) => inRange(x.date, from, to)))
  const daysPer = new Map<number, Set<string>>()
  for (const x of s) if (x.cents > 0) daysPer.set(weekdayIndex(x.date), (daysPer.get(weekdayIndex(x.date)) ?? new Set()).add(x.date))
  const cells = new Map<string, { weekday: number; hour: number; cents: number; laborMin: number }>()
  for (const x of s) {
    const wd = weekdayIndex(x.date)
    const key = `${wd}|${x.hour}`
    const c = cells.get(key) ?? { weekday: wd, hour: x.hour, cents: 0, laborMin: 0 }
    c.cents += x.cents
    c.laborMin += labor.get(`${x.date}|${x.hour}`) ?? 0
    cells.set(key, c)
  }
  return [...cells.values()]
    .filter((c) => c.cents > 0)
    .map((c) => ({ weekday: c.weekday, hour: c.hour, avgSalesCents: Math.round(c.cents / (daysPer.get(c.weekday)?.size || 1)), splhCents: c.laborMin >= 30 ? Math.round(c.cents / (c.laborMin / 60)) : null }))
    .sort((a, b) => a.weekday - b.weekday || a.hour - b.hour)
}

// ---- Day parts ----

export type DayPart = 'open' | 'mid' | 'close'
export const PART_LABEL: Record<DayPart, string> = { open: 'Open', mid: 'Mid', close: 'Close' }
/** Open before 10 AM, Mid 10 AM – 2 PM, Close after 2 PM. */
export const partOf = (hour: number): DayPart => (hour < 10 ? 'open' : hour < 14 ? 'mid' : 'close')

export interface PartRow {
  date: string
  part: DayPart
  salesCents: number
  laborMinutes: number
  splhCents: number
  crew: number[] // userIds on the clock in it, most time first
}

/** Sales per labor hour for each date and day part with enough labor to rate, best first. */
export function dayParts(sales: SaleHour[], clock: ClockSpan[], from: string, to: string): PartRow[] {
  const rows = new Map<string, { date: string; part: DayPart; cents: number; laborMin: number; crew: Map<number, number> }>()
  const get = (date: string, part: DayPart) => {
    const key = `${date}|${part}`
    let r = rows.get(key)
    if (!r) rows.set(key, (r = { date, part, cents: 0, laborMin: 0, crew: new Map() }))
    return r
  }
  for (const x of sales) if (inRange(x.date, from, to) && x.cents > 0) get(x.date, partOf(x.hour)).cents += x.cents
  for (const s of clock) {
    if (!inRange(s.date, from, to)) continue
    for (let h = Math.max(0, Math.floor(s.inMin / 60)); h * 60 < Math.min(s.outMin, 1440); h++) {
      const m = overlap(s, h)
      if (m <= 0) continue
      const r = get(s.date, partOf(h))
      r.laborMin += m
      r.crew.set(s.userId, (r.crew.get(s.userId) ?? 0) + m)
    }
  }
  return [...rows.values()]
    .filter((r) => r.cents > 0 && r.laborMin >= PART_MIN_LABOR_HOURS * 60)
    .map((r) => ({
      date: r.date,
      part: r.part,
      salesCents: r.cents,
      laborMinutes: r.laborMin,
      splhCents: Math.round(r.cents / (r.laborMin / 60)),
      crew: [...r.crew.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id),
    }))
    .sort((a, b) => b.splhCents - a.splhCents)
}

// ---- At the register ----

export interface RegisterRow {
  userId: number | null
  employeeId: string
  orders: number
  salesCents: number
  avgTicketCents: number
  addonPct: number | null // drinks with a paid add-on ÷ drinks
  foodPct: number // orders with food ÷ orders
  itemsPerOrder: number
  ringSecs: number | null // average
}

const pct1 = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : null)

function registerOf(rows: CashierRow[]): Omit<RegisterRow, 'userId' | 'employeeId'> {
  const sum = (k: keyof CashierDay) => rows.reduce((a, x) => a + (x[k] as number), 0)
  const orders = sum('orders')
  return {
    orders,
    salesCents: sum('salesCents'),
    avgTicketCents: orders ? Math.round(sum('salesCents') / orders) : 0,
    addonPct: pct1(sum('addonDrinks'), sum('drinks')),
    foodPct: pct1(sum('foodOrders'), orders) ?? 0,
    itemsPerOrder: orders ? Math.round((sum('items') / orders) * 100) / 100 : 0,
    ringSecs: sum('ringOrders') ? Math.round(sum('ringSecs') / sum('ringOrders')) : null,
  }
}

/** Per person at the register (at least 50 orders), sorted by average ticket, plus the shop's own numbers. */
export function register(cashiers: CashierRow[], from: string, to: string, minOrders = REGISTER_MIN_ORDERS): { shop: Omit<RegisterRow, 'userId' | 'employeeId'> | null; people: RegisterRow[] } {
  const rows = cashiers.filter((x) => inRange(x.date, from, to))
  if (!rows.length) return { shop: null, people: [] }
  const by = new Map<string, CashierRow[]>()
  for (const r of rows) {
    const key = r.userId != null ? `u${r.userId}` : `e${r.employeeId}`
    by.set(key, [...(by.get(key) ?? []), r])
  }
  const people = [...by.values()]
    .map((rs) => ({ userId: rs[0].userId, employeeId: rs[0].employeeId, ...registerOf(rs) }))
    .filter((p) => p.orders >= minOrders)
    .sort((a, b) => b.avgTicketCents - a.avgTicketCents || b.orders - a.orders)
  return { shop: registerOf(rows), people }
}

// ---- Positions and rush-hour pace ----

/** Minutes each person spent at each base position in each date-hour: where their scheduled segments overlap the clock. */
export function positionMinutes(clock: ClockSpan[], scheduled: ScheduledShift[]): Map<string, Map<Position, number>> {
  // key `${userId}|${date}|${hour}`
  const out = new Map<string, Map<Position, number>>()
  const clockBy = new Map<string, ClockSpan[]>()
  for (const c of clock) clockBy.set(`${c.userId}|${c.date}`, [...(clockBy.get(`${c.userId}|${c.date}`) ?? []), c])
  for (const s of scheduled) {
    const spans = clockBy.get(`${s.userId}|${s.date}`)
    if (!spans) continue
    let at = s.startMin
    for (const seg of s.segments) {
      const pos = POSITION_BASE[seg.position as ShiftPosition]
      const segEnd = at + seg.minutes
      if (pos)
        for (const c of spans) {
          const a = Math.max(at, c.inMin)
          const b = Math.min(segEnd, c.outMin, 1440)
          for (let h = Math.floor(a / 60); h * 60 < b; h++) {
            const m = Math.min(b, (h + 1) * 60) - Math.max(a, h * 60)
            if (m <= 0) continue
            const key = `${s.userId}|${s.date}|${h}`
            const cell = out.get(key) ?? new Map<Position, number>()
            cell.set(pos, (cell.get(pos) ?? 0) + m)
            out.set(key, cell)
          }
        }
      at = segEnd
    }
  }
  return out
}

export interface PositionPerson {
  userId: number
  minutes: number // at this position, on the clock, in range
  rushHours: number
  pace: number | null // rush-hour sales per person vs usual, e.g. 0.06 = 6% above; null until enough rush hours
}

const median = (xs: number[]) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/**
 * For each position, the people who worked it (on the clock, per the schedule) and their rush-hour pace:
 * in the shop's busiest weekday-hours, sales per labor hour when they were at that position, compared with
 * the usual for that weekday and hour, averaged and pulled toward usual for thin records.
 */
export function positionPeople(sales: SaleHour[], clock: ClockSpan[], scheduled: ScheduledShift[], from: string, to: string): Record<Position, PositionPerson[]> {
  const s = sales.filter((x) => inRange(x.date, from, to) && x.cents > 0)
  const k = clock.filter((x) => inRange(x.date, from, to))
  const labor = laborByHour(k)
  const pm = positionMinutes(k, scheduled.filter((x) => inRange(x.date, from, to)))

  // Sales per labor hour for each date-hour, and the usual (median) per weekday-hour.
  const splh = new Map<string, number>()
  const byCell = new Map<string, { splh: number[]; sales: number[] }>()
  for (const x of s) {
    const lm = labor.get(`${x.date}|${x.hour}`) ?? 0
    const cell = `${weekdayIndex(x.date)}|${x.hour}`
    const c = byCell.get(cell) ?? { splh: [], sales: [] }
    c.sales.push(x.cents)
    if (lm >= 30) {
      const v = x.cents / (lm / 60)
      splh.set(`${x.date}|${x.hour}`, v)
      c.splh.push(v)
    }
    byCell.set(cell, c)
  }
  const usual = new Map([...byCell].map(([cell, c]) => [cell, median(c.splh)]))
  const cellSales = [...byCell].map(([cell, c]) => ({ cell, sales: median(c.sales) ?? 0 })).sort((a, b) => b.sales - a.sales)
  const rush = new Set(cellSales.slice(0, Math.max(1, Math.round(cellSales.length * RUSH_SHARE))).map((c) => c.cell))

  const acc = new Map<string, { minutes: number; ratios: number[] }>() // `${pos}|${userId}`
  for (const [key, cell] of pm) {
    const [uid, date, hour] = key.split('|')
    const dh = `${date}|${hour}`
    const wh = `${weekdayIndex(date)}|${hour}`
    for (const [pos, minutes] of cell) {
      const a = acc.get(`${pos}|${uid}`) ?? { minutes: 0, ratios: [] }
      a.minutes += minutes
      const v = splh.get(dh)
      const u = usual.get(wh)
      if (minutes >= POSITION_MIN_MINUTES && rush.has(wh) && v != null && u) a.ratios.push(v / u)
      acc.set(`${pos}|${uid}`, a)
    }
  }
  const out = Object.fromEntries(POSITIONS.map((p) => [p, [] as PositionPerson[]])) as Record<Position, PositionPerson[]>
  for (const [key, a] of acc) {
    const [pos, uid] = key.split('|') as [Position, string]
    const n = a.ratios.length
    const pace = n >= RUSH_MIN_HOURS ? Math.round(((a.ratios.reduce((x, y) => x + y, 0) + RUSH_PRIOR_HOURS) / (n + RUSH_PRIOR_HOURS) - 1) * 1000) / 1000 : null
    out[pos].push({ userId: Number(uid), minutes: Math.round(a.minutes), rushHours: n, pace })
  }
  for (const p of POSITIONS) out[p].sort((a, b) => (b.pace ?? -9) - (a.pace ?? -9) || b.minutes - a.minutes)
  return out
}
