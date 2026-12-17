// Loads what the Station workload model needs for one store (docs/touchpoint-import.md §3): station timing,
// drink mixes (uploads and the feed, daily and hourly) and recent hourly sales. Used by the Workload page and
// the auto-scheduler (the busier station for midday shifts).
import { and, asc, desc, eq, gte, lte } from 'drizzle-orm'
import * as schema from '../db/schema'
import { loadSettings, type DB } from './core'
import { addDays } from '../../../shared/dates'
import { shopLayout, stationCaps } from '../../../shared/shopLayout'
import { emptyCounts, type DrinkCounts } from '../../../shared/touchpointReports'
import { DEFAULT_CAPACITY, timingWith, workload, type MixPull, type StationTiming } from '../../../shared/workload'

export const PACE_DAYS = 12 * 7 // measured pace looks at up to 12 weeks of timecards and sales

export async function timingFor(db: DB, storeId: number): Promise<{ timing: StationTiming; capacity: number; custom: boolean }> {
  const [rows, cap] = await Promise.all([db.select().from(schema.stationTiming).where(eq(schema.stationTiming.storeId, storeId)), db.select().from(schema.storeCapacity).where(eq(schema.storeCapacity.storeId, storeId))])
  const timing = timingWith(Object.fromEntries(rows.map((r) => [r.step, r.seconds])))
  const capacity = cap[0]?.minutesPerHour ?? DEFAULT_CAPACITY
  return { timing, capacity, custom: rows.length > 0 || cap.length > 0 }
}

export async function workloadInputs(db: DB, storeId: number) {
  const allMix = await db.select().from(schema.touchpointDrinkMix).where(eq(schema.touchpointDrinkMix.storeId, storeId)).orderBy(asc(schema.touchpointDrinkMix.fromDate))
  // The feed saves a whole-day mix and one per hour for every day; hourly rows older than the pace window aren't needed.
  const fromFeed = (m: (typeof allMix)[number]) => (m.detail as { source?: string }).source === 'feed'
  const [newest] = allMix.length ? [allMix.reduce((a, m) => (m.toDate > a ? m.toDate : a), allMix[0].toDate)] : []
  const mixRows = allMix.filter((m) => !(fromFeed(m) && m.hourFrom != null && newest && m.toDate < addDays(newest, -PACE_DAYS)))
  const pulls: MixPull[] = mixRows.map((m) => ({ id: m.id, from: m.fromDate, to: m.toDate, hourFrom: m.hourFrom, hourTo: m.hourTo, counts: { ...emptyCounts(), ...((m.detail as { counts?: DrinkCounts }).counts ?? {}) }, total: m.total }))

  const S = schema.touchpointHourlySales
  const [latest] = await db.select({ d: S.businessDate }).from(S).where(eq(S.storeId, storeId)).orderBy(desc(S.businessDate)).limit(1)
  const first = latest ? addDays(latest.d, -(PACE_DAYS - 1)) : null
  const sales = latest
    ? (await db.select().from(S).where(and(eq(S.storeId, storeId), gte(S.businessDate, first!), lte(S.businessDate, latest.d)))).map((r) => ({ date: r.businessDate, hour: r.hour, cents: r.salesCents }))
    : []

  // Weeks with a Gross Revenue import: a day there with no sales was closed.
  const grossImports = await db
    .select({ from: schema.touchpointImports.fromDate, to: schema.touchpointImports.toDate })
    .from(schema.touchpointImports)
    .where(and(eq(schema.touchpointImports.storeId, storeId), eq(schema.touchpointImports.kind, 'gross')))
  const importedDates = new Set<string>()
  for (const g of grossImports) for (let d = g.from; d <= g.to; d = addDays(d, 1)) importedDates.add(d)
  return { allMix, mixRows, fromFeed, pulls, sales, latest, first, importedDates }
}

/** Most people at Hot Bar and Middle at once, from the shop layout and the admins' caps (settings.stationCaps). */
export function workloadCaps(layout: unknown, per: Record<string, number>) {
  const c = stationCaps(shopLayout(layout), per)
  return { hotBar: c.hot_bar, middle: c.middle || stationCaps({ ...shopLayout(layout), middle: true }, per).middle }
}

/** The store's workload model, or null without sales and a drink mix. */
export async function storeWorkload(db: DB, storeId: number) {
  const [{ timing, capacity }, x, store, settings] = await Promise.all([timingFor(db, storeId), workloadInputs(db, storeId), db.query.stores.findFirst({ where: eq(schema.stores.id, storeId) }), loadSettings(db)])
  return workload(x.sales, x.pulls, timing, capacity, x.importedDates, workloadCaps(store?.layout, settings.stationCaps))
}
