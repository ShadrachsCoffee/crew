// Gathers the Promos & hours report (Reports → Promos & hours, Dec 17, 2026). Math in shared/events.ts.
import { and, eq, gte, inArray, isNull, lte } from 'drizzle-orm'
import * as schema from '../db/schema'
import type { DB } from './core'
import { loadShopData } from './storeData'
import { addDays, isSunday } from '../../../shared/dates'
import { LOOK_BACK_WEEKS, byDate, edgeHours, eventResult, eventsRecs } from '../../../shared/events'
import type { DateRange } from '../../../shared/reportRange'

type Store = typeof schema.stores.$inferSelect

const datesIn = (a: string, b: string, r: DateRange) => {
  const out: string[] = []
  for (let d = a < r.from ? r.from : a; d <= (b > r.to ? r.to : b); d = addDays(d, 1)) if (!isSunday(d)) out.push(d)
  return out
}

export async function eventsReport(db: DB, stores: Store[], range: DateRange) {
  const ids = stores.map((s) => s.id)
  if (!ids.length) return { shops: [], recs: [] }
  const [promoLinks, exLinks, hours] = await Promise.all([
    db
      .select({ storeId: schema.promoStores.storeId, id: schema.promos.id, name: schema.promos.name, startDate: schema.promos.startDate, endDate: schema.promos.endDate, rushStartMin: schema.promos.rushStartMin, rushEndMin: schema.promos.rushEndMin, extraStaff: schema.promos.extraStaff })
      .from(schema.promoStores)
      .innerJoin(schema.promos, and(eq(schema.promos.id, schema.promoStores.promoId), isNull(schema.promos.deletedAt), lte(schema.promos.startDate, range.to), gte(schema.promos.endDate, addDays(range.from, -7 * LOOK_BACK_WEEKS))))
      .where(inArray(schema.promoStores.storeId, ids)),
    db
      .select({ storeId: schema.storeExceptionStores.storeId, exceptionId: schema.storeExceptionStores.exceptionId, name: schema.storeExceptions.name, type: schema.storeExceptions.type, startDate: schema.storeExceptions.startDate, endDate: schema.storeExceptions.endDate, openMin: schema.storeExceptions.openMin, closeMin: schema.storeExceptions.closeMin })
      .from(schema.storeExceptionStores)
      .innerJoin(schema.storeExceptions, and(eq(schema.storeExceptions.id, schema.storeExceptionStores.exceptionId), isNull(schema.storeExceptions.deletedAt), lte(schema.storeExceptions.startDate, range.to), gte(schema.storeExceptions.endDate, addDays(range.from, -7 * LOOK_BACK_WEEKS))))
      .where(inArray(schema.storeExceptionStores.storeId, ids)),
    db.select().from(schema.storeHours).where(inArray(schema.storeHours.storeId, ids)),
  ])
  const promos = promoLinks
  const exceptions = exLinks

  const shops = []
  for (const store of stores) {
    const data = await loadShopData(db, store, addDays(range.from, -7 * LOOK_BACK_WEEKS), range.to)
    const days = byDate(
      data.sales,
      data.clock,
      data.wages,
      data.cashiers.map((x) => ({ date: x.date, orders: x.orders })),
      data.shifts,
    )
    const mine = promos.filter((p) => p.storeId === store.id)
    const ex = exceptions.filter((e) => e.storeId === store.id)
    // Typical days skip every promo, holiday and special-hours day, inside the period or in the weeks before it.
    const all: DateRange = { from: addDays(range.from, -7 * LOOK_BACK_WEEKS), to: range.to }
    const skip = new Set([...mine.flatMap((p) => datesIn(p.startDate, p.endDate, all)), ...ex.flatMap((e) => datesIn(e.startDate, e.endDate, all))])
    const promoRows = mine
      .filter((p) => p.startDate <= range.to && p.endDate >= range.from)
      .map((p) => {
        const dates = datesIn(p.startDate, p.endDate, range)
        return { id: p.id, name: p.name, startDate: p.startDate, endDate: p.endDate, extraStaff: p.extraStaff, rush: p.rushStartMin != null && p.rushEndMin != null ? { startMin: p.rushStartMin, endMin: p.rushEndMin } : null, result: eventResult(dates, days, skip, data.sales, p.rushStartMin != null && p.rushEndMin != null ? { startMin: p.rushStartMin, endMin: p.rushEndMin } : null) }
      })
    const exRows = ex
      .filter((e) => e.startDate <= range.to && e.endDate >= range.from)
      .map((e) => ({ id: e.exceptionId, name: e.name, type: e.type, startDate: e.startDate, endDate: e.endDate, openMin: e.openMin, closeMin: e.closeMin, result: eventResult(datesIn(e.startDate, e.endDate, range), days, skip, data.sales) }))
    const edges = edgeHours(
      data.sales,
      data.clock,
      data.wages,
      hours.filter((h) => h.storeId === store.id),
      range.from,
      range.to,
      skip,
    )
    shops.push({ storeId: store.id, store: store.name, promos: promoRows, exceptions: exRows, edges })
  }
  return { shops, recs: eventsRecs(shops) }
}
