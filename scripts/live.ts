// Going live with real people (docs/go-live.md). Run from your own terminal:
//
//   npm run live:stores         adds the 15 stores (docs/stores.md) and their hours to the live database
//   npm run live:first-admin    adds the first admin: asks for a name and phone number right here
//
// Add --local to try either one on your local copy of the live database first.
// Nothing typed here is saved in the repo: the SQL goes to a temporary file that is deleted afterwards.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { normalizePhone, todayIn } from '../shared/dates'
import { storesFromDoc } from '../seed/storesDoc'

const DB = 'crew-live'
const TZ = 'America/Chicago'
const where = process.argv.includes('--local') ? '--local' : '--remote'
const q = (v: unknown) => (v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`)

function run(sql: string) {
  const dir = mkdtempSync(join(tmpdir(), 'crew-live-'))
  const file = join(dir, 'run.sql')
  try {
    writeFileSync(file, sql)
    execFileSync('npx', ['wrangler', 'd1', 'execute', DB, where, '--file', file], { stdio: ['inherit', 'ignore', 'inherit'] })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function query<T>(sql: string): T[] {
  const out = execFileSync('npx', ['wrangler', 'd1', 'execute', DB, where, '--json', '--command', sql], { encoding: 'utf8', stdio: ['inherit', 'pipe', 'inherit'] })
  return (JSON.parse(out)[0]?.results ?? []) as T[]
}

/** The stores, their regular hours, Nettleton's Touchpoint store and orders being off for Conway. Safe to run again. */
export function storesSql(): string {
  const sql: string[] = []
  for (const s of storesFromDoc()) {
    sql.push(
      `INSERT INTO stores (name, address, phone, timezone, weekday_open, weekday_close, saturday_open, saturday_close, active, kind)
       SELECT ${[s.name, s.address, s.phone, TZ, s.weekdayOpen, s.weekdayClose, s.saturdayOpen, s.saturdayClose].map(q).join(', ')}, 1, 'store'
       WHERE NOT EXISTS (SELECT 1 FROM stores WHERE name = ${q(s.name)});`,
    )
    for (let d = 0; d < 6; d++)
      sql.push(
        `INSERT INTO store_hours (store_id, weekday, is_open, open_min, close_min)
         SELECT id, ${d}, 1, ${d === 5 ? s.saturdayOpen : s.weekdayOpen}, ${d === 5 ? s.saturdayClose : s.weekdayClose} FROM stores WHERE name = ${q(s.name)}
         ON CONFLICT DO NOTHING;`,
      )
  }
  sql.push(`UPDATE stores SET touchpoint_service_id = 'sc003' WHERE name = 'Nettleton Ave' AND kind = 'store' AND touchpoint_service_id IS NULL;`)
  sql.push(`INSERT INTO settings (key, value) SELECT 'orders', json_object('storeIdsOff', json_group_array(id)) FROM stores WHERE name = 'Conway' ON CONFLICT(key) DO NOTHING;`)
  return sql.join('\n')
}

/** The first admin, at Headquarters. Refuses a phone number that's already in use. */
export function firstAdminSql(firstName: string, lastName: string, phone: string, now = Date.now()): string {
  return `INSERT INTO users (first_name, last_name, phone, access, role, store_id, hire_date, created_at, active)
  SELECT ${q(firstName)}, ${q(lastName)}, ${q(phone)}, 'admin', NULL, (SELECT id FROM stores WHERE kind = 'hq' LIMIT 1), ${q(todayIn(TZ, now))}, ${now}, 1
  WHERE NOT EXISTS (SELECT 1 FROM users WHERE phone = ${q(phone)});
INSERT INTO audit_log (actor_id, store_id, action, entity, entity_id, before, after, reason, at)
  SELECT NULL, store_id, 'create', 'user', CAST(id AS TEXT), NULL, json_object('firstName', first_name, 'lastName', last_name, 'access', 'admin'), 'First admin, added from the terminal at go-live', ${now}
  FROM users WHERE phone = ${q(phone)} AND created_at = ${now};`
}

async function main() {
  const cmd = process.argv[2]
  const target = where === '--local' ? 'your LOCAL copy of crew-live' : 'the LIVE database (crew-live)'
  if (cmd === 'stores') {
    run(storesSql())
    const n = query<{ n: number }>(`SELECT COUNT(*) n FROM stores WHERE kind = 'store'`)[0]?.n
    console.log(`\nDone: ${n} stores in ${target}, plus Headquarters.`)
    return
  }
  if (cmd === 'first-admin') {
    const hq = query<{ n: number }>(`SELECT COUNT(*) n FROM stores WHERE kind = 'hq'`)[0]?.n
    if (!hq) throw new Error('Headquarters is missing: run the migrations first (npm run live:migrate).')
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    const lines = rl[Symbol.asyncIterator]()
    const ask = async (prompt: string) => {
      process.stdout.write(prompt)
      const r = await lines.next()
      return r.done ? '' : String(r.value)
    }
    console.log(`Adding the first admin to ${target}.`)
    const firstName = (await ask('First name: ')).trim()
    const lastName = (await ask('Last name: ')).trim()
    const phone = normalizePhone(await ask('Mobile number (10 digits): '))
    rl.close()
    if (!firstName || !lastName) throw new Error('Enter a first and last name.')
    if (!phone) throw new Error('That isn\'t a 10-digit phone number.')
    const before = query<{ n: number }>(`SELECT COUNT(*) n FROM users WHERE access = 'admin'`)[0]?.n ?? 0
    run(firstAdminSql(firstName, lastName, phone))
    const after = query<{ n: number }>(`SELECT COUNT(*) n FROM users WHERE access = 'admin'`)[0]?.n ?? 0
    if (after > before) console.log(`\nDone: ${firstName} ${lastName} is an admin in ${target}. Sign in with that number once Crew is switched over.`)
    else console.log('\nNothing added: that phone number is already in use.')
    return
  }
  console.log('Use: npm run live:stores  or  npm run live:first-admin   (add -- --local to try it locally)')
}

if (process.argv[1]?.endsWith('live.ts'))
  main().catch((e) => {
    console.error(`\n${e instanceof Error ? e.message : e}`)
    process.exit(1)
  })
