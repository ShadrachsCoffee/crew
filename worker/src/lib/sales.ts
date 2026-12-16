import { and, eq, gte, lte, sql } from 'drizzle-orm'
import * as schema from '../db/schema'
import type { DB } from './core'
import { addDays } from '../../../shared/dates'
import { dailyTotals, projectWeek, PROJECTION_LOOKBACK_WEEKS } from '../../../shared/sales'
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

/** Projected sales for a Mon–Sat week, with busy and slow days. `weekCents` is null when the store has no sales data. */
export async function projectedWeek(db: DB, storeId: number, days: string[]) {
  const [regular, hours, totals] = await Promise.all([
    regularHours(db, storeId),
    calendarDays(db, storeId, days),
    salesTotals(db, storeId, addDays(days[0], -7 * PROJECTION_LOOKBACK_WEEKS), addDays(days[days.length - 1], -1)),
  ])
  return projectWeek(days.map((d) => hours[d]), regular, totals)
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
