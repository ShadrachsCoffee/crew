import { and, eq, gte, lte, sql } from 'drizzle-orm'
import * as schema from '../db/schema'
import type { DB } from './core'
import { addDays } from '../../../shared/dates'
import { dailyTotals, projectWeek, PROJECTION_LOOKBACK_WEEKS } from '../../../shared/sales'
import { calendarDays, regularHours } from '../routes/calendar'

/** Daily sales totals for a store between two dates (inclusive). */
export async function salesTotals(db: DB, storeId: number, from: string, to: string) {
  const rows = await db
    .select({ date: schema.salesHours.date, cents: sql<number>`sum(${schema.salesHours.netCents})` })
    .from(schema.salesHours)
    .where(and(eq(schema.salesHours.storeId, storeId), gte(schema.salesHours.date, from), lte(schema.salesHours.date, to)))
    .groupBy(schema.salesHours.date)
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
    .select({ id: schema.salesHours.id })
    .from(schema.salesHours)
    .where(and(eq(schema.salesHours.storeId, storeId), gte(schema.salesHours.date, addDays(before, -7 * PROJECTION_LOOKBACK_WEEKS)), lte(schema.salesHours.date, before)))
    .limit(1)
  return row.length > 0
}
