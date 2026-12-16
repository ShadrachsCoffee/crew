// Writes seed/sample-sales.sql: replaces sample sales for every shop with 6 fresh weeks up to yesterday.
// Real Touchpoint rows (source = 'touchpoint') are left alone. Run: npm run seed:sales && npm run db:sales:local
import { writeFileSync } from 'node:fs'
import { todayIn } from '../shared/dates'
import { sampleSalesSql } from './sampleSales'
import { storesFromDoc } from './storesDoc'

const today = todayIn('America/Chicago')
const stores = storesFromDoc()
const sql = [`DELETE FROM sales_hours WHERE source = 'sample';`, ...sampleSalesSql(stores, today, Date.now())]
writeFileSync(new URL('./sample-sales.sql', import.meta.url), sql.join('\n') + '\n')
console.log(`sample-sales.sql: ${stores.length} stores, ${sql.length - 1} insert statements, through ${today}.`)
