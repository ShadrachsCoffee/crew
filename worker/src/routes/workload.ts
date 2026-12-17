// Station workload model (docs/touchpoint-import.md §3): per-store station timing and capacity, workload by
// weekday and hour from Touchpoint Gross Revenue + All Options, and the store's measured pace from timecards.
// Store managers (their store), regionals (their stores) and admins can see it and change their store's timing.
import { Hono } from 'hono'
import { and, asc, desc, eq, gte, isNotNull, lte } from 'drizzle-orm'
import * as schema from '../db/schema'
import { auditRow, body, fail, intParam, requireManager, storeById, type AppEnv, type DB } from '../lib/core'
import { addDays, utcToZoned, zonedToUtc } from '../../../shared/dates'
import { canOverseeStore } from '../../../shared/rules'
import { emptyCounts, type DrinkCounts } from '../../../shared/touchpointReports'
import {
  DEFAULT_CAPACITY,
  DEFAULT_TIMING,
  MAX_CAPACITY,
  MAX_SECONDS,
  MIN_CAPACITY,
  MIN_SECONDS,
  TIMING_STEPS,
  measuredPace,
  timingWith,
  workload,
  type ClockShift,
  type MixPull,
  type StationTiming,
} from '../../../shared/workload'

export const workloadRoutes = new Hono<AppEnv>()

const PACE_DAYS = 12 * 7 // measured pace looks at up to 12 weeks of timecards and sales

async function timingFor(db: DB, storeId: number): Promise<{ timing: StationTiming; capacity: number; custom: boolean }> {
  const [rows, cap] = await Promise.all([db.select().from(schema.stationTiming).where(eq(schema.stationTiming.storeId, storeId)), db.select().from(schema.storeCapacity).where(eq(schema.storeCapacity.storeId, storeId))])
  const timing = timingWith(Object.fromEntries(rows.map((r) => [r.step, r.seconds])))
  const capacity = cap[0]?.minutesPerHour ?? DEFAULT_CAPACITY
  return { timing, capacity, custom: rows.length > 0 || cap.length > 0 }
}

workloadRoutes.get('/', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const storeId = intParam(c.req.query('storeId'), 'store')
  requireManager(user, storeId)
  const store = await storeById(db, storeId)
  if (store.kind !== 'store') fail(422, 'Pick a store.')
  const { timing, capacity, custom } = await timingFor(db, storeId)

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

  // Touchpoint shifts (clock-in to clock-out) on the same dates, for measured pace.
  const shifts: ClockShift[] = []
  if (first && latest) {
    const P = schema.punches
    const punches = await db
      .select({ userId: P.userId, ext: P.externalId, type: P.type, at: P.at })
      .from(P)
      .where(and(eq(P.storeId, storeId), eq(P.source, 'touchpoint'), isNotNull(P.externalId), gte(P.at, zonedToUtc(first, 0, store.timezone)), lte(P.at, zonedToUtc(addDays(latest.d, 1), 0, store.timezone))))
    const byShift = new Map<string, { in?: number; out?: number }>()
    for (const p of punches) {
      const k = `${p.userId}|${p.ext}`
      const s = byShift.get(k) ?? {}
      if (p.type === 'clock_in') s.in = p.at
      if (p.type === 'clock_out') s.out = p.at
      byShift.set(k, s)
    }
    for (const s of byShift.values()) {
      if (s.in == null || s.out == null || s.out <= s.in) continue
      const a = utcToZoned(s.in, store.timezone)
      shifts.push({ date: a.date, inMin: a.minutes, outMin: a.minutes + Math.round((s.out - s.in) / 60_000) })
    }
  }

  return c.json({
    store: { id: store.id, name: store.name },
    timing,
    defaults: DEFAULT_TIMING,
    capacity,
    defaultCapacity: DEFAULT_CAPACITY,
    custom,
    workload: workload(sales, pulls, timing, capacity, importedDates),
    pace: measuredPace(sales, pulls, timing, shifts, importedDates),
    feedMix: (() => {
      const days = mixRows.filter((m) => fromFeed(m) && m.hourFrom == null)
      return days.length ? { days: days.length, from: days[0].fromDate, to: days[days.length - 1].toDate, hourly: mixRows.some((m) => fromFeed(m) && m.hourFrom != null) } : null
    })(),
    pulls: mixRows.filter((m) => !fromFeed(m)).map((m) => ({ id: m.id, from: m.fromDate, to: m.toDate, hourFrom: m.hourFrom, hourTo: m.hourTo, hotBar: m.hotBar, middle: m.middle, both: m.both, total: m.total })).reverse(),
    salesFrom: sales.length ? sales.reduce((a, s) => (s.date < a ? s.date : a), sales[0].date) : null,
    salesTo: latest?.d ?? null,
  })
})

workloadRoutes.put('/timing', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const b = await body<{ storeId: number; timing?: Record<string, unknown>; capacity?: unknown; reset?: boolean }>(c)
  const storeId = intParam(String(b.storeId), 'store')
  // Store managers see the timing but can't change it (Robby, Dec 16, 2026).
  if (!canOverseeStore(user, storeId)) fail(403, 'Only regional managers (for their stores) and admins can change station timing.')
  const store = await storeById(db, storeId)
  if (store.kind !== 'store') fail(422, 'Pick a store.')
  const before = await timingFor(db, storeId)

  let timing = before.timing
  let capacity = before.capacity
  if (b.reset) {
    timing = { ...DEFAULT_TIMING }
    capacity = DEFAULT_CAPACITY
  } else {
    if (b.timing != null) {
      timing = { ...before.timing }
      for (const [k, v] of Object.entries(b.timing)) {
        if (!(TIMING_STEPS as readonly string[]).includes(k)) fail(422, `Unknown step: ${k}`)
        const n = Number(v)
        if (!Number.isInteger(n) || n < MIN_SECONDS || n > MAX_SECONDS) fail(422, `Seconds per drink must be a whole number from ${MIN_SECONDS} to ${MAX_SECONDS}.`)
        timing[k as keyof StationTiming] = n
      }
    }
    if (b.capacity != null) {
      const n = Number(b.capacity)
      if (!Number.isInteger(n) || n < MIN_CAPACITY || n > MAX_CAPACITY) fail(422, `Capacity must be a whole number of minutes from ${MIN_CAPACITY} to ${MAX_CAPACITY}.`)
      capacity = n
    }
  }

  // Only steps that differ from the defaults are stored, so a later change to a default reaches every store that kept it.
  const T = schema.stationTiming
  const changed = TIMING_STEPS.filter((k) => timing[k] !== DEFAULT_TIMING[k])
  await db.batch([
    db.delete(T).where(eq(T.storeId, storeId)),
    ...changed.map((k) => db.insert(T).values({ storeId, step: k, seconds: timing[k] })),
    capacity === DEFAULT_CAPACITY
      ? db.delete(schema.storeCapacity).where(eq(schema.storeCapacity.storeId, storeId))
      : db.insert(schema.storeCapacity).values({ storeId, minutesPerHour: capacity }).onConflictDoUpdate({ target: schema.storeCapacity.storeId, set: { minutesPerHour: capacity } }),
    db.insert(schema.auditLog).values(
      auditRow(user, { action: b.reset ? 'workload.reset' : 'workload.update', entity: 'store', entityId: storeId, storeId, before: { timing: before.timing, capacity: before.capacity }, after: { timing, capacity } }),
    ),
  ])
  return c.json({ ok: true, timing, capacity })
})
