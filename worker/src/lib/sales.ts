import { and, eq, gte, lte, sql } from 'drizzle-orm'
import * as schema from '../db/schema'
import type { DB } from './core'
import { addDays } from '../../../shared/dates'
import { dailyTotals, projectWeek, promoLift, PROJECTION_LOOKBACK_WEEKS, PROMO_LOOKBACK_WEEKS } from '../../../shared/sales'
import { weekdayIndex } from '../../../shared/dates'
import { promosFor } from './promos'
import { calendarDays, regularHours } from '../routes/calendar'

// Hourly sales from Touchpoint Gross Revenue (imports and the automatic feed; demo stores get sample rows).
const H = schema.touchpointHourlySales

/** Daily sales totals for a store between two dates (inclusive). */
export async function salesTotals(db: DB, storeId: number, from: string, to: string) {
  const rows = await db
    .select({ date: H.businessDate, cents: sql<number>`sum(${H.salesCents})` })
    .from(H)
    .where(and(eq(H.storeId, storeId), gte(H.businessDate, from), lte(H.businessDate, to)))
    .groupBy(H.businessDate)
  return dailyTotals(rows.map((r) => ({ date: r.date, cents: Number(r.cents) })))
}

/**
 * Projected sales for a Mon–Sat week, with busy and slow days. `weekCents` is null when the store has no sales data.
 * Earlier holidays, special-hours days and promo days are left out of the history; this week's promo days get the
 * shop's promo lift (shared/sales.ts).
 */
export async function projectedWeek(db: DB, storeId: number, days: string[]) {
  const from = addDays(days[0], -7 * PROMO_LOOKBACK_WEEKS)
  const to = addDays(days[days.length - 1], -1)
  const past: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) if (weekdayIndex(d) !== 6) past.push(d)
  const [regular, hours, history, totals, promos] = await Promise.all([
    regularHours(db, storeId),
    calendarDays(db, storeId, days),
    calendarDays(db, storeId, past),
    salesTotals(db, storeId, from, to),
    promosFor(db, storeId, from, days[days.length - 1]),
  ])
  const promoDays = new Set<string>()
  for (const p of promos) for (let d = p.startDate; d <= p.endDate; d = addDays(d, 1)) promoDays.add(d)
  const skip = new Set(past.filter((d) => history[d].kind !== 'regular' || history[d].closed || promoDays.has(d)))
  const lift = promoLift(totals, past.filter((d) => promoDays.has(d) && history[d].kind === 'regular'), skip)
  return projectWeek(days.map((d) => hours[d]), regular, totals, { skip, promoDays, lift })
}

/** Whether a store has any sales in the 12 weeks before a date (the labor target needs some). */
export async function hasSales(db: DB, storeId: number, before: string) {
  const row = await db
    .select({ hour: H.hour })
    .from(H)
    .where(and(eq(H.storeId, storeId), gte(H.businessDate, addDays(before, -7 * PROJECTION_LOOKBACK_WEEKS)), lte(H.businessDate, before)))
    .limit(1)
  return row.length > 0
}
