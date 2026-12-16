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

/** Removes earlier sample sales (only rows from sample imports). */
export const clearSampleSalesSql = () => [
  `DELETE FROM touchpoint_hourly_sales WHERE import_id IN (SELECT id FROM touchpoint_imports WHERE file_name = '${SAMPLE_FILE_NAME}');`,
  `DELETE FROM touchpoint_imports WHERE file_name = '${SAMPLE_FILE_NAME}';`,
]
