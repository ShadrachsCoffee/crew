// Touchpoint import (docs/touchpoint-import.md). Regional managers (their stores) and admins.
// One or many files at once: each file's report type is worked out from its contents (Timecard Audit Log,
// Gross Revenue by hour, All Options drink mix), and the preview lists every file before anything is saved.
// Imported shifts become clock-in / clock-out punches (source 'touchpoint'), so timesheets, payroll and the
// late clock-in check read them like any other punch. Re-importing the same dates replaces them.
import { Hono } from 'hono'
import { and, desc, eq, gte, isNull, lt, lte } from 'drizzle-orm'
import * as schema from '../db/schema'
import { auditRow, body, displayName, fail, intParam, loadSettings, storeById, type AppEnv, type CurrentUser, type DB } from '../lib/core'
import { syncAutoFollowUps } from '../lib/followups'
import { checkAttendance } from '../lib/attendance'
import { parseCsv } from '../../../shared/csv'
import { analyzeTimecards, importRangeProblem, normalizeName, type TimecardAnalysis } from '../../../shared/touchpoint'
import {
  DEFAULT_OLD_MENU_GROUPS,
  analyzeAllOptions,
  analyzeGrossRevenue,
  cleanOldMenuGroups,
  detectReport,
  fileNameDates,
  optionsRangeProblem,
  rangeLabel,
  sundayOf,
  type DrinkMix,
  type DrinkType,
  type GrossRevenueAnalysis,
} from '../../../shared/touchpointReports'
import { addDays, fmtDate, todayIn, zonedToUtc } from '../../../shared/dates'
import { canManageStore, canOverseeStore } from '../../../shared/rules'
import { feedProblem, sourceStores, syncStoreFeed, unmatchedEmployees } from '../lib/touchpointFeed'

export const touchpointRoutes = new Hono<AppEnv>()

type Store = typeof schema.stores.$inferSelect

function requireOversee(user: CurrentUser, storeId: number) {
  if (!canOverseeStore(user, storeId)) fail(403, 'Only regional managers (for their stores) and admins can import Touchpoint files.')
}

/** Store managers (their store), regionals (their assigned stores) and admins: the automatic feed. */
async function managedStore(db: DB, user: CurrentUser, raw: unknown): Promise<Store> {
  const storeId = intParam(String(raw), 'store')
  if (!canManageStore(user, storeId)) fail(403, 'You can only see Touchpoint data for your own stores.')
  const store = await storeById(db, storeId)
  if (store.kind !== 'store') fail(422, 'Pick a store.')
  return store
}

async function overseenStore(db: DB, user: CurrentUser, raw: unknown): Promise<Store> {
  const storeId = intParam(String(raw), 'store')
  requireOversee(user, storeId)
  const store = await storeById(db, storeId)
  if (store.kind !== 'store') fail(422, 'Pick a store.')
  return store
}

const MAX_FILES = 60
const MAX_TEXT = 4_000_000 // characters per file

interface FileIn {
  name?: string
  csv?: string
  week?: string | null // Gross Revenue: the Sunday the week starts (picked)
  from?: string | null // All Options: first and last day (picked)
  to?: string | null
  hourFrom?: number | null
  hourTo?: number | null
}

type Item =
  | { i: number; name: string; kind: null; error: string }
  | { i: number; name: string; kind: 'timecards'; error: string | null; a: TimecardAnalysis | null }
  | { i: number; name: string; kind: 'gross'; error: string | null; week: string | null; weekFrom: 'picked' | 'file' | 'timecards' | null; a: GrossRevenueAnalysis | null }
  | { i: number; name: string; kind: 'options'; error: string | null; from: string | null; to: string | null; hourFrom: number | null; hourTo: number | null; datesFrom: 'picked' | 'file' | null; mix: DrinkMix | null }

const optHour = (v: unknown) => (v === '' || v == null ? null : Number(v))

/** Reads every file: its type, dates and contents. Nothing is saved. */
function analyzeFiles(files: FileIn[], today: string, oldMenu: Record<string, DrinkType>): Item[] {
  if (!Array.isArray(files) || !files.length) fail(422, 'Choose at least one file.')
  if (files.length > MAX_FILES) fail(422, `Import at most ${MAX_FILES} files at a time.`)
  const parsed = files.map((f, i) => {
    const text = String(f.csv ?? '')
    if (text.length > MAX_TEXT) fail(422, `${f.name ?? 'A file'} is too large.`)
    const rows = parseCsv(text)
    return { f, i, name: String(f.name ?? `File ${i + 1}`).slice(0, 200), rows, kind: detectReport(rows) }
  })
  const items: Item[] = []
  // Timecards first: Gross Revenue files without dates are matched to their week.
  for (const p of parsed.filter((p) => p.kind === 'timecards')) {
    const a = analyzeTimecards(p.rows)
    if ('error' in a) items.push({ i: p.i, name: p.name, kind: 'timecards', error: a.error, a: null })
    else items.push({ i: p.i, name: p.name, kind: 'timecards', error: importRangeProblem(a), a })
  }
  const timecardWeeks = [...new Set(items.flatMap((x) => (x.kind === 'timecards' && x.a ? [sundayOf(x.a.from), sundayOf(x.a.to)] : [])))]
  const grossFiles = parsed.filter((p) => p.kind === 'gross')
  for (const p of parsed) {
    if (p.kind === 'timecards') continue
    if (!p.kind) {
      items.push({ i: p.i, name: p.name, kind: null, error: p.rows.length ? "Not a Gross Revenue, Timecard Audit Log or All Options export, so it's skipped." : 'Empty or unreadable file.' })
      continue
    }
    const fd = fileNameDates(p.name)
    if (p.kind === 'gross') {
      let week: string | null = null
      let weekFrom: 'picked' | 'file' | 'timecards' | null = null
      if (p.f.week) [week, weekFrom] = [String(p.f.week), 'picked']
      else if (fd) [week, weekFrom] = [sundayOf('one' in fd ? fd.one : fd.from), 'file']
      else if (timecardWeeks.length === 1 && grossFiles.length === 1) [week, weekFrom] = [timecardWeeks[0], 'timecards']
      if (!week) {
        items.push({ i: p.i, name: p.name, kind: 'gross', error: 'Pick the Sunday that starts the week this report covers.', week: null, weekFrom: null, a: null })
        continue
      }
      const a = analyzeGrossRevenue(p.rows, week, today)
      items.push({ i: p.i, name: p.name, kind: 'gross', error: 'error' in a ? a.error : null, week, weekFrom, a: 'error' in a ? null : a })
      continue
    }
    // All Options
    let from: string | null = null
    let to: string | null = null
    let datesFrom: 'picked' | 'file' | null = null
    if (p.f.from || p.f.to) [from, to, datesFrom] = [String(p.f.from ?? ''), String(p.f.to ?? p.f.from ?? ''), 'picked']
    else if (fd) [from, to, datesFrom] = 'one' in fd ? [fd.one, fd.one, 'file'] : [fd.from, fd.to, 'file']
    const hourFrom = optHour(p.f.hourFrom)
    const hourTo = optHour(p.f.hourTo)
    const base = { i: p.i, name: p.name, kind: 'options' as const, from, to, hourFrom, hourTo, datesFrom }
    if (!from || !to) {
      items.push({ ...base, error: 'Set the first and last day this All Options report covers (they are not in the file name).', mix: null })
      continue
    }
    const range = optionsRangeProblem({ from, to, hourFrom, hourTo }, today)
    const mix = analyzeAllOptions(p.rows, oldMenu)
    items.push({ ...base, error: range ?? ('error' in mix ? mix.error : null), mix: 'error' in mix ? null : mix })
  }
  // Two Gross Revenue files for the same week, or two All Options pulls for the same dates and hours: the later file wins.
  const seen = new Map<string, Item>()
  for (const x of items) {
    if (x.error) continue
    const key = x.kind === 'gross' ? `g:${x.week}` : x.kind === 'options' ? `o:${x.from}:${x.to}:${x.hourFrom}:${x.hourTo}` : null
    if (!key) continue
    const prev = seen.get(key)
    if (prev) prev.error = `${x.name} covers the same ${x.kind === 'gross' ? 'week' : 'dates'}, so this file is skipped.`
    seen.set(key, x)
  }
  return items.sort((a, b) => a.i - b.i)
}

/** Timecard people across every Timecard file, matched to Crew people at the store. */
async function matchPeople(db: DB, store: Store, items: Item[], chosen: Record<string, number> | undefined) {
  const people = new Map<string, { name: string; role: string; shifts: number; minutes: number }>()
  for (const x of items)
    if (x.kind === 'timecards' && x.a && !x.error)
      for (const p of x.a.people) {
        const q = people.get(p.name) ?? { ...p, shifts: 0, minutes: 0 }
        q.shifts += p.shifts
        q.minutes += p.minutes
        people.set(p.name, q)
      }
  const staff = await db.select().from(schema.users).where(eq(schema.users.storeId, store.id))
  const byName = new Map<string, number>()
  for (const u of staff) {
    byName.set(normalizeName(`${u.firstName} ${u.lastName}`), u.id)
    if (u.touchpointName) byName.set(normalizeName(u.touchpointName), u.id)
  }
  const ids = new Set(staff.map((u) => u.id))
  const match = new Map<string, number | null>()
  for (const p of people.values()) {
    const c = chosen?.[p.name]
    if (c != null && !ids.has(Number(c))) fail(422, `${p.name} can only be matched to someone at ${store.name}.`)
    match.set(p.name, c != null ? Number(c) : (byName.get(normalizeName(p.name)) ?? null))
  }
  return {
    match,
    people: [...people.values()].sort((a, b) => a.name.localeCompare(b.name)).map((p) => ({ ...p, matchId: match.get(p.name) ?? null })),
    staff: staff
      .filter((u) => u.active)
      .map((u) => ({ id: u.id, name: displayName(u) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  }
}

async function prepare(db: DB, user: CurrentUser, b: { storeId?: number; files?: FileIn[]; matches?: Record<string, number> }) {
  const store = await overseenStore(db, user, b.storeId)
  const settings = await loadSettings(db)
  const items = analyzeFiles(b.files ?? [], todayIn(store.timezone), settings.touchpoint.oldMenuGroups)
  const m = await matchPeople(db, store, items, b.matches)
  return { store, items, ...m }
}

/** What the preview shows for each file. */
function itemView(x: Item) {
  const base = { index: x.i, name: x.name, kind: x.kind, error: x.error }
  if (x.kind === 'timecards') {
    const a = x.a
    return {
      ...base,
      label: a ? (a.from === a.to ? fmtDate(a.from, true) : `${fmtDate(a.from, true)} – ${fmtDate(a.to, true)}`) : null,
      timecards: a && { from: a.from, to: a.to, shifts: a.shifts.length, open: a.open.length, duplicates: a.duplicates, hours: Math.round(a.shifts.reduce((n, s) => n + s.minutes, 0) / 6) / 10, flags: a.flags },
    }
  }
  if (x.kind === 'gross') {
    const a = x.a
    return {
      ...base,
      week: x.week,
      weekFrom: x.weekFrom,
      label: x.week ? `Week of ${fmtDate(addDays(x.week, 1), true)}` : null,
      gross: a && { days: a.days, sundayCents: a.sundayCents, totalsCheck: a.totalsCheck, mismatchDays: a.mismatchDays, badRows: a.badRows, totalCents: a.totalCents, hours: a.rows.length },
    }
  }
  if (x.kind === 'options') {
    return { ...base, from: x.from, to: x.to, hourFrom: x.hourFrom, hourTo: x.hourTo, datesFrom: x.datesFrom, label: x.from && x.to ? rangeLabel({ from: x.from, to: x.to, hourFrom: x.hourFrom, hourTo: x.hourTo }) : null, mix: x.mix }
  }
  return { ...base, label: null }
}

touchpointRoutes.post('/preview', async (c) => {
  const { store, items, people, staff } = await prepare(c.get('db'), c.get('user'), await body(c))
  return c.json({ store: { id: store.id, name: store.name }, items: items.map(itemView), people, staff })
})

const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n))
type Stmt = Parameters<DB['batch']>[0][number]

async function importTimecards(db: DB, user: CurrentUser, store: Store, name: string, a: TimecardAnalysis, match: Map<string, number | null>) {
  const tz = store.timezone
  const now = Date.now()
  const startMs = zonedToUtc(a.from, 0, tz)
  const endMs = zonedToUtc(addDays(a.to, 1), 0, tz)
  const names = new Set([...a.shifts.map((s) => s.name), ...a.open.map((o) => o.name)])
  const [imp] = await db
    .insert(schema.touchpointImports)
    .values({ storeId: store.id, userId: user.id, kind: 'timecards', fromDate: a.from, toDate: a.to, shifts: a.shifts.length + a.open.length, rows: a.shifts.length + a.open.length, unmatched: [...names].filter((n) => match.get(n) == null).length, fileName: name, createdAt: now })
    .returning()

  const punches: (typeof schema.punches.$inferInsert)[] = []
  for (const s of a.shifts) {
    const userId = match.get(s.name)
    if (userId == null) continue
    const base = { userId, storeId: store.id, source: 'touchpoint' as const, externalId: s.shiftId, createdAt: now }
    punches.push({ ...base, type: 'clock_in', at: zonedToUtc(s.date, s.inMin, tz) })
    // A missed clock-out is left open, so it shows up for the manager to fix like any missed punch.
    if (s.outDate != null && s.outMin != null) punches.push({ ...base, type: 'clock_out', at: zonedToUtc(s.outDate, s.outMin, tz) })
  }
  for (const o of a.open) {
    const userId = match.get(o.name)
    if (userId != null) punches.push({ userId, storeId: store.id, source: 'touchpoint', externalId: o.shiftId, type: 'clock_in', at: zonedToUtc(o.date, o.inMin, tz), createdAt: now })
  }
  const stmts: Stmt[] = [
    // Replace earlier Touchpoint punches and flags for these dates.
    db.delete(schema.punches).where(and(eq(schema.punches.storeId, store.id), eq(schema.punches.source, 'touchpoint'), gte(schema.punches.at, startMs), lt(schema.punches.at, endMs))),
    db.delete(schema.touchpointFlags).where(and(eq(schema.touchpointFlags.storeId, store.id), gte(schema.touchpointFlags.date, a.from), lt(schema.touchpointFlags.date, addDays(a.to, 1)))),
    ...punches.map((p) => db.insert(schema.punches).values(p)),
    ...a.flags.map((f) => db.insert(schema.touchpointFlags).values({ storeId: store.id, importId: imp.id, userId: match.get(f.name) ?? null, date: f.date, kind: f.kind, text: f.text })),
    db.insert(schema.auditLog).values(
      auditRow(user, { action: 'touchpoint.import_timecards', entity: 'store', entityId: store.id, storeId: store.id, after: { importId: imp.id, file: name, from: a.from, to: a.to, punches: punches.length, flags: a.flags.length } }),
    ),
  ]
  await db.batch(stmts as [Stmt, ...Stmt[]])
  const attendance = await checkAttendance(db, store.id, a.from, a.to)
  return { punches: punches.length, flags: a.flags.length, lates: attendance.late, noShows: attendance.noShow }
}

async function importGross(db: DB, user: CurrentUser, store: Store, name: string, a: GrossRevenueAnalysis) {
  const from = addDays(a.week, 1)
  const to = addDays(a.week, 6)
  const [imp] = await db
    .insert(schema.touchpointImports)
    .values({ storeId: store.id, userId: user.id, kind: 'gross', fromDate: from, toDate: to, shifts: 0, unmatched: 0, rows: a.rows.length, fileName: name, createdAt: Date.now() })
    .returning()
  const stmts: Stmt[] = [
    db.delete(schema.touchpointHourlySales).where(and(eq(schema.touchpointHourlySales.storeId, store.id), gte(schema.touchpointHourlySales.businessDate, from), lte(schema.touchpointHourlySales.businessDate, to))),
    // D1 allows 100 bound values per statement: 5 per row.
    ...chunk(a.rows, 19).map((rows) => db.insert(schema.touchpointHourlySales).values(rows.map((r) => ({ storeId: store.id, businessDate: r.date, hour: r.hour, salesCents: r.cents, importId: imp.id })))),
    db.insert(schema.auditLog).values(
      auditRow(user, { action: 'touchpoint.import_gross_revenue', entity: 'store', entityId: store.id, storeId: store.id, after: { importId: imp.id, file: name, week: a.week, hours: a.rows.length, salesCents: a.totalCents, totalsCheck: a.totalsCheck } }),
    ),
  ]
  await db.batch(stmts as [Stmt, ...Stmt[]])
  return { hours: a.rows.length }
}

async function importOptions(db: DB, user: CurrentUser, store: Store, name: string, x: { from: string; to: string; hourFrom: number | null; hourTo: number | null; mix: DrinkMix }) {
  const now = Date.now()
  const [imp] = await db
    .insert(schema.touchpointImports)
    .values({ storeId: store.id, userId: user.id, kind: 'options', fromDate: x.from, toDate: x.to, hourFrom: x.hourFrom, hourTo: x.hourTo, shifts: 0, unmatched: 0, rows: 1, fileName: name, createdAt: now })
    .returning()
  const m = schema.touchpointDrinkMix
  const sameHours = x.hourFrom == null ? and(isNull(m.hourFrom), isNull(m.hourTo)) : and(eq(m.hourFrom, x.hourFrom), eq(m.hourTo, x.hourTo!))
  const { counts, shots, toppings, size32, oldMenuDrinks } = x.mix
  await db.batch([
    db.delete(m).where(and(eq(m.storeId, store.id), eq(m.fromDate, x.from), eq(m.toDate, x.to), sameHours)),
    db.insert(m).values({ storeId: store.id, importId: imp.id, fromDate: x.from, toDate: x.to, hourFrom: x.hourFrom, hourTo: x.hourTo, hotBar: x.mix.hotBar, middle: x.mix.middle, both: x.mix.both, total: x.mix.total, detail: { counts, shots, toppings, size32, oldMenuDrinks }, createdAt: now }),
    db.insert(schema.auditLog).values(
      auditRow(user, { action: 'touchpoint.import_all_options', entity: 'store', entityId: store.id, storeId: store.id, after: { importId: imp.id, file: name, from: x.from, to: x.to, hourFrom: x.hourFrom, hourTo: x.hourTo, drinks: x.mix.total } }),
    ),
  ])
  return { drinks: x.mix.total }
}

touchpointRoutes.post('/import', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const b = await body<{ storeId: number; files: FileIn[]; matches?: Record<string, number> }>(c)
  const { store, items, match } = await prepare(db, user, b)
  const ready = items.filter((x) => !x.error)
  if (!ready.length) fail(422, 'None of these files can be imported. Fix the problems shown in the preview.')
  const done = { timecards: 0, gross: 0, options: 0, punches: 0, flags: 0, lates: 0, hours: 0, drinks: 0, followUps: 0 }

  // Timecards oldest first, so a later pull of overlapping days wins.
  const tc = ready.filter((x): x is Extract<Item, { kind: 'timecards' }> => x.kind === 'timecards' && !!x.a).sort((p, q) => p.a!.from.localeCompare(q.a!.from))
  for (const x of tc) {
    const r = await importTimecards(db, user, store, x.name, x.a!, match)
    done.timecards++
    done.punches += r.punches
    done.flags += r.flags
    done.lates += r.lates
  }
  // Names the importer matched by hand are remembered for next time.
  const learned = Object.entries(b.matches ?? {}).filter(([name, id]) => id != null && match.get(name) === Number(id))
  if (tc.length && learned.length) {
    await db.batch(
      learned.map(([name, id]) => db.update(schema.users).set({ touchpointName: name }).where(and(eq(schema.users.id, Number(id)), eq(schema.users.storeId, store.id)))) as unknown as [Stmt, ...Stmt[]],
    )
  }
  for (const x of ready) {
    if (x.kind === 'gross' && x.a) {
      done.hours += (await importGross(db, user, store, x.name, x.a)).hours
      done.gross++
    } else if (x.kind === 'options' && x.mix && x.from && x.to) {
      done.drinks += (await importOptions(db, user, store, x.name, { from: x.from, to: x.to, hourFrom: x.hourFrom, hourTo: x.hourTo, mix: x.mix })).drinks
      done.options++
    }
  }
  if (tc.length) done.followUps = await syncAutoFollowUps(db, [store.id])
  return c.json({ ok: true, skipped: items.length - ready.length, ...done })
})

touchpointRoutes.get('/imports', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const storeId = intParam(c.req.query('storeId'), 'store')
  requireOversee(user, storeId)
  const rows = await db
    .select({ i: schema.touchpointImports, firstName: schema.users.firstName, lastName: schema.users.lastName })
    .from(schema.touchpointImports)
    .innerJoin(schema.users, eq(schema.users.id, schema.touchpointImports.userId))
    .where(eq(schema.touchpointImports.storeId, storeId))
    .orderBy(desc(schema.touchpointImports.createdAt), desc(schema.touchpointImports.id))
    .limit(50)
  return c.json(rows.map((r) => ({ ...r.i, by: `${r.firstName} ${r.lastName}` })))
})

// ---- Older menu groups (All Options before August 2026) ----

function requireImporter(user: CurrentUser) {
  if (user.access !== 'admin' && user.access !== 'regional') fail(403, 'Only regional managers and admins can change the older menu groups.')
}

touchpointRoutes.get('/old-menu', async (c) => {
  requireImporter(c.get('user'))
  const s = await loadSettings(c.get('db'))
  return c.json({ groups: s.touchpoint.oldMenuGroups, defaults: DEFAULT_OLD_MENU_GROUPS })
})

touchpointRoutes.put('/old-menu', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  requireImporter(user)
  const b = await body<{ groups?: unknown; reset?: boolean }>(c)
  const groups = b.reset ? DEFAULT_OLD_MENU_GROUPS : cleanOldMenuGroups(b.groups)
  if (!groups) fail(422, 'Each group needs a name and a drink type.')
  const before = (await loadSettings(db)).touchpoint
  const value = { ...before, oldMenuGroups: groups }
  await db.batch([
    db.insert(schema.settings).values({ key: 'touchpoint', value }).onConflictDoUpdate({ target: schema.settings.key, set: { value } }),
    db.insert(schema.auditLog).values(auditRow(user, { action: b.reset ? 'touchpoint.old_menu_reset' : 'touchpoint.old_menu_update', entity: 'settings', entityId: 'touchpoint', before, after: value })),
  ])
  return c.json({ ok: true, groups })
})

// ---- Automatic feed (read from the shared insights database; lib/touchpointFeed.ts) ----

touchpointRoutes.get('/feed', async (c) => {
  const db = c.get('db')
  const store = await managedStore(db, c.get('user'), c.req.query('storeId'))
  const problem = feedProblem(c.env)
  const [state] = await db.select().from(schema.touchpointFeedState).where(eq(schema.touchpointFeedState.storeId, store.id))
  const days = await db.select().from(schema.touchpointFeedDays).where(eq(schema.touchpointFeedDays.storeId, store.id)).orderBy(desc(schema.touchpointFeedDays.date)).limit(14)
  let sources: { serviceId: string; name: string; usedBy: string | null; syncedAt: number | null }[] = []
  let unmatched: Awaited<ReturnType<typeof unmatchedEmployees>> = []
  let people: { id: number; name: string; touchpointEmployeeId: string | null }[] = []
  let sourceError: string | null = null
  let linkedName: string | null = null
  if (!problem) {
    try {
      const all = await sourceStores(c.env.TP_DB!)
      linkedName = all.find((s) => s.service_id === store.touchpointServiceId)?.name ?? null
      const linked = await db.select({ id: schema.stores.id, name: schema.stores.name, sid: schema.stores.touchpointServiceId }).from(schema.stores)
      if (c.get('user').access === 'admin') sources = all.filter((s) => s.active).map((s) => ({ serviceId: s.service_id, name: s.name, usedBy: linked.find((l) => l.sid === s.service_id && l.id !== store.id)?.name ?? null, syncedAt: s.last_synced_ts == null ? null : s.last_synced_ts * (s.last_synced_ts < 1e12 ? 1000 : 1) }))
      if (store.touchpointServiceId) {
        unmatched = await unmatchedEmployees(db, c.env.TP_DB!, store, todayIn(store.timezone))
        people = (await db.select().from(schema.users).where(and(eq(schema.users.storeId, store.id), eq(schema.users.active, true))).orderBy(schema.users.firstName, schema.users.lastName)).map((u) => ({ id: u.id, name: displayName(u), touchpointEmployeeId: u.touchpointEmployeeId }))
      }
    } catch (e) {
      console.error('touchpoint feed source', e)
      sourceError = 'Couldn\'t read the shared Touchpoint database.'
    }
  }
  return c.json({ problem, sourceError, serviceId: store.touchpointServiceId, linkedName, canPick: c.get('user').access === 'admin', state: state ?? null, days, sources, unmatched, people })
})

touchpointRoutes.put('/feed/service', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const b = await body<{ storeId?: unknown; serviceId?: unknown }>(c)
  if (user.access !== 'admin') fail(403, 'Only admins pick which Touchpoint store a shop is.')
  const store = await overseenStore(db, user, b.storeId)
  const serviceId = typeof b.serviceId === 'string' && b.serviceId.trim() ? b.serviceId.trim() : null
  if (serviceId) {
    const problem = feedProblem(c.env)
    if (problem) fail(422, problem)
    const all = await sourceStores(c.env.TP_DB!)
    if (!all.some((s) => s.service_id === serviceId)) fail(422, 'That Touchpoint store isn\'t in the shared database.')
    const [other] = await db.select({ name: schema.stores.name }).from(schema.stores).where(eq(schema.stores.touchpointServiceId, serviceId))
    if (other && other.name !== store.name) fail(409, `${other.name} already uses that Touchpoint store.`)
  }
  if (serviceId === store.touchpointServiceId) return c.json({ ok: true })
  await db.batch([
    db.update(schema.stores).set({ touchpointServiceId: serviceId }).where(eq(schema.stores.id, store.id)),
    // A different Touchpoint store: read every day again.
    db.delete(schema.touchpointFeedDays).where(eq(schema.touchpointFeedDays.storeId, store.id)),
    db.delete(schema.touchpointCashierDays).where(eq(schema.touchpointCashierDays.storeId, store.id)),
    db.insert(schema.auditLog).values(auditRow(user, { action: 'touchpoint.feed_store', entity: 'store', entityId: store.id, storeId: store.id, before: { serviceId: store.touchpointServiceId }, after: { serviceId } })),
  ])
  return c.json({ ok: true })
})

touchpointRoutes.post('/feed/sync', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const b = await body<{ storeId?: unknown }>(c)
  const store = await managedStore(db, user, b.storeId)
  const problem = feedProblem(c.env)
  if (problem) fail(422, problem)
  if (!store.touchpointServiceId) fail(422, 'Pick this shop\'s Touchpoint store first.')
  const [state] = await db.select().from(schema.touchpointFeedState).where(eq(schema.touchpointFeedState.storeId, store.id))
  if (state && Date.now() - state.lastRunAt < 60_000) fail(429, 'It just updated. Try again in a minute.')
  const r = await syncStoreFeed(c.env, db, store, { actorId: user.id })
  if (r.error) fail(422, 'Couldn\'t read the shared Touchpoint database. Try again in a few minutes.')
  return c.json(r)
})

touchpointRoutes.post('/feed/match', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const b = await body<{ storeId?: unknown; employeeId?: unknown; userId?: unknown }>(c)
  const store = await managedStore(db, user, b.storeId)
  const employeeId = typeof b.employeeId === 'string' ? b.employeeId.trim() : ''
  if (!employeeId) fail(422, 'Pick a Touchpoint employee.')
  const userId = intParam(String(b.userId), 'person')
  const [person] = await db.select().from(schema.users).where(eq(schema.users.id, userId))
  if (!person) fail(404, 'Person not found.')
  const here = person.storeId === store.id
  // Someone from another shop: only the exact-name suggestion, checked again here, so nobody's hours go to a stranger.
  if (!here) {
    const problem = feedProblem(c.env)
    if (problem) fail(422, problem)
    const u = (await unmatchedEmployees(db, c.env.TP_DB!, store, todayIn(store.timezone))).find((x) => x.employeeId === employeeId)
    if (u?.suggested?.id !== userId) fail(404, 'That person isn\'t on this shop\'s team.')
  }
  // Someone who already has an ID from another shop keeps it and gets a link here, so their hours at both count.
  const byLink = !here || (person.touchpointEmployeeId != null && store.touchpointServiceId != null && !person.touchpointEmployeeId.startsWith(`${store.touchpointServiceId}~`))
  await db.batch([
    db.update(schema.users).set({ touchpointEmployeeId: null }).where(eq(schema.users.touchpointEmployeeId, employeeId)),
    db.delete(schema.touchpointLinks).where(and(eq(schema.touchpointLinks.storeId, store.id), eq(schema.touchpointLinks.employeeId, employeeId))),
    byLink
      ? db.insert(schema.touchpointLinks).values({ storeId: store.id, employeeId, userId, createdAt: Date.now() })
      : db.update(schema.users).set({ touchpointEmployeeId: employeeId }).where(eq(schema.users.id, userId)),
    // Read every day again so their earlier shifts come in.
    db.delete(schema.touchpointFeedDays).where(eq(schema.touchpointFeedDays.storeId, store.id)),
    db.insert(schema.auditLog).values(auditRow(user, { action: 'touchpoint.feed_match', entity: 'user', entityId: userId, storeId: store.id, before: { touchpointEmployeeId: person.touchpointEmployeeId }, after: { touchpointEmployeeId: employeeId, fromOtherShop: !here } })),
  ])
  const problem = feedProblem(c.env)
  if (!problem && store.touchpointServiceId) await syncStoreFeed(c.env, db, store, { actorId: user.id })
  return c.json({ ok: true })
})
