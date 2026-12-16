// Sample Touchpoint sales for demo stores (made-up numbers; shared/sales.ts SAMPLE_CURVE).
// Used by build-seed.ts, and by `npm run seed:sales` to refresh sales without reloading the whole demo database.
import { addDays, weekdayIndex } from '../shared/dates'
import { sampleSalesDay, sampleScale } from '../shared/sales'
import type { DayHours } from '../shared/calendar'

export const SAMPLE_SALES_DAYS = 42 // 6 weeks: projections use the last 4

interface StoreHours {
  id: number
  weekdayOpen: number
  weekdayClose: number
  saturdayOpen: number
  saturdayClose: number
}

/** INSERT statements (100 rows each) for each store's last 6 weeks of sample sales, up to yesterday. */
export function sampleSalesSql(stores: StoreHours[], today: string, createdAt: number): string[] {
  const rows: string[] = []
  for (const s of stores)
    for (let i = SAMPLE_SALES_DAYS; i >= 1; i--) {
      const date = addDays(today, -i)
      const wd = weekdayIndex(date)
      if (wd === 6) continue
      const sat = wd === 5
      const hours: DayHours = { date, closed: false, open: sat ? s.saturdayOpen : s.weekdayOpen, close: sat ? s.saturdayClose : s.weekdayClose, kind: 'regular', name: null, note: null }
      for (const h of sampleSalesDay(s.id, date, hours, sampleScale(s.id))) rows.push(`(${s.id}, '${date}', ${h.hour}, ${h.cents}, 'sample', ${createdAt})`)
    }
  const out: string[] = []
  for (let i = 0; i < rows.length; i += 100) out.push(`INSERT INTO sales_hours (store_id, date, hour, net_cents, source, created_at) VALUES ${rows.slice(i, i + 100).join(', ')};`)
  return out
}
