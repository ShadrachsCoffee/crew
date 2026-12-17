// Sample Touchpoint sales for demo stores (made-up numbers; shared/sales.ts SAMPLE_CURVE), saved like a Gross
// Revenue import (touchpoint_imports kind 'gross' + touchpoint_hourly_sales). A real import or the feed replaces
// them for the dates it covers. Used by build-seed.ts, and by `npm run seed:sales` without reloading the demo database.
import { addDays, weekdayIndex } from '../shared/dates'
import { sampleSalesDay, sampleScale } from '../shared/sales'
import type { DayHours } from '../shared/calendar'

export const SAMPLE_SALES_DAYS = 42 // 6 weeks: projections use the last 4
export const SAMPLE_FILE_NAME = 'Sample sales (made up)'

interface StoreHours {
  id: number
  weekdayOpen: number
  weekdayClose: number
  saturdayOpen: number
  saturdayClose: number
}

/**
 * INSERT statements for each store's last 6 weeks of sample sales, up to yesterday: one import row per store
 * (by `userSql`, a user id or a subquery for one) and its hourly rows, 100 per statement.
 */
export function sampleSalesSql(stores: StoreHours[], today: string, createdAt: number, userSql: string): string[] {
  const out: string[] = []
  const from = addDays(today, -SAMPLE_SALES_DAYS)
  const to = addDays(today, -1)
  for (const s of stores) {
    out.push(
      `INSERT INTO touchpoint_imports (store_id, user_id, kind, from_date, to_date, shifts, unmatched, rows, file_name, created_at) VALUES (${s.id}, ${userSql}, 'gross', '${from}', '${to}', 0, 0, 0, '${SAMPLE_FILE_NAME}', ${createdAt});`,
    )
    const imp = `(SELECT max(id) FROM touchpoint_imports WHERE store_id = ${s.id} AND file_name = '${SAMPLE_FILE_NAME}')`
    const rows: string[] = []
    for (let i = SAMPLE_SALES_DAYS; i >= 1; i--) {
      const date = addDays(today, -i)
      const wd = weekdayIndex(date)
      if (wd === 6) continue
      const sat = wd === 5
      const hours: DayHours = { date, closed: false, open: sat ? s.saturdayOpen : s.weekdayOpen, close: sat ? s.saturdayClose : s.weekdayClose, kind: 'regular', name: null, note: null }
      for (const h of sampleSalesDay(s.id, date, hours, sampleScale(s.id))) rows.push(`(${s.id}, '${date}', ${h.hour}, ${h.cents}, ${imp})`)
    }
    // A store's real sales (import or feed) for these dates win: sample rows only fill days without any.
    for (let i = 0; i < rows.length; i += 100)
      out.push(`INSERT OR IGNORE INTO touchpoint_hourly_sales (store_id, business_date, hour, sales_cents, import_id) VALUES ${rows.slice(i, i + 100).join(', ')};`)
    out.push(`UPDATE touchpoint_imports SET rows = (SELECT count(*) FROM touchpoint_hourly_sales WHERE import_id = ${imp}) WHERE id = ${imp};`)
  }
  return out
}

/** Each store's sample sales per day (`storeId|date` → cents), the same numbers sampleSalesSql writes. */
export function sampleDailySales(stores: StoreHours[], today: string): Map<string, number> {
  const out = new Map<string, number>()
  for (const s of stores)
    for (let i = SAMPLE_SALES_DAYS; i >= 1; i--) {
      const date = addDays(today, -i)
      const wd = weekdayIndex(date)
      if (wd === 6) continue
      const sat = wd === 5
      const hours: DayHours = { date, closed: false, open: sat ? s.saturdayOpen : s.weekdayOpen, close: sat ? s.saturdayClose : s.weekdayClose, kind: 'regular', name: null, note: null }
      out.set(`${s.id}|${date}`, sampleSalesDay(s.id, date, hours, sampleScale(s.id)).reduce((a, h) => a + h.cents, 0))
    }
  return out
}

/** Removes earlier sample sales (only rows from sample imports). */
export const clearSampleSalesSql = () => [
  `DELETE FROM touchpoint_hourly_sales WHERE import_id IN (SELECT id FROM touchpoint_imports WHERE file_name = '${SAMPLE_FILE_NAME}');`,
  `DELETE FROM touchpoint_imports WHERE file_name = '${SAMPLE_FILE_NAME}';`,
]

// ---- Sample register data (docs/store-data.md): who rang the orders, made up from the sample sales ----

const unit = (a: number, b: number) => {
  let h = (a * 2654435761) ^ (b * 40503)
  h = Math.imul(h ^ (h >>> 15), 2246822507)
  h = Math.imul(h ^ (h >>> 13), 3266489909)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

export interface SampleWindowShift {
  storeId: number
  userId: number
  date: string
  windowMinutes: number
}

/**
 * Sample cashier days: each day's sales are split among the people scheduled on Window (by their minutes there),
 * each with a steady made-up average ticket, add-on rate, food rate and ring time. Rows for days without sales are skipped.
 */
export function sampleCashierSql(dailySales: Map<string, number>, windowShifts: SampleWindowShift[]): string[] {
  const byDay = new Map<string, SampleWindowShift[]>()
  for (const s of windowShifts) if (s.windowMinutes > 0) byDay.set(`${s.storeId}|${s.date}`, [...(byDay.get(`${s.storeId}|${s.date}`) ?? []), s])
  const rows: string[] = []
  for (const [key, list] of byDay) {
    const cents = dailySales.get(key)
    if (!cents) continue
    const [storeId, date] = key.split('|')
    const minutes = list.reduce((a, s) => a + s.windowMinutes, 0)
    const per = new Map<number, number>()
    for (const s of list) per.set(s.userId, (per.get(s.userId) ?? 0) + s.windowMinutes)
    for (const [userId, m] of per) {
      const day = Number(date.replaceAll('-', ''))
      const sales = Math.round((cents * m) / minutes)
      const ticket = 900 * (0.85 + unit(userId, 1) * 0.3) * (0.95 + unit(userId, day) * 0.1)
      const orders = Math.max(1, Math.round(sales / ticket))
      const drinks = Math.round(orders * (1.2 + unit(userId, 2) * 0.25))
      const addon = Math.round(drinks * (0.22 + unit(userId, 3) * 0.23))
      const food = Math.round(orders * (0.03 + unit(userId, 4) * 0.07))
      const ring = Math.round(45 + unit(userId, 5) * 50)
      rows.push(`(${storeId}, '${date}', 'demo-${userId}', ${userId}, ${orders}, ${sales}, ${drinks + food}, ${drinks}, ${addon}, ${food}, ${orders}, ${orders * ring})`)
    }
  }
  const out: string[] = []
  for (let i = 0; i < rows.length; i += 100)
    out.push(`INSERT OR REPLACE INTO touchpoint_cashier_days (store_id, date, employee_id, user_id, orders, sales_cents, items, drinks, addon_drinks, food_orders, ring_orders, ring_secs) VALUES ${rows.slice(i, i + 100).join(', ')};`)
  return out
}
