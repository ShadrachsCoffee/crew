// Station workload model (docs/touchpoint-import.md §3): per-store station timing and capacity, workload by
// weekday and hour from Touchpoint Gross Revenue + All Options, and the store's measured pace from timecards.
// Store managers (their store), regionals (their stores) and admins can see it and change their store's timing.
import { Hono } from 'hono'
import { and, eq, gte, isNotNull, lte } from 'drizzle-orm'
import * as schema from '../db/schema'
import { auditRow, body, fail, intParam, loadSettings, requireManager, storeById, type AppEnv } from '../lib/core'
import { addDays, utcToZoned, zonedToUtc } from '../../../shared/dates'
import { canOverseeStore } from '../../../shared/rules'
import {
  DEFAULT_CAPACITY,
  DEFAULT_TIMING,
  MAX_CAPACITY,
  MAX_SECONDS,
  MIN_CAPACITY,
  MIN_SECONDS,
  TIMING_STEPS,
  measuredPace,
  workload,
  type ClockShift,
  type StationTiming,
} from '../../../shared/workload'

import { timingFor, workloadCaps, workloadInputs } from '../lib/workload'

export const workloadRoutes = new Hono<AppEnv>()


workloadRoutes.get('/', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const storeId = intParam(c.req.query('storeId'), 'store')
  requireManager(user, storeId)
  const store = await storeById(db, storeId)
  if (store.kind !== 'store') fail(422, 'Pick a store.')
  const { timing, capacity, custom } = await timingFor(db, storeId)

  const { mixRows, fromFeed, pulls, sales, latest, first, importedDates } = await workloadInputs(db, storeId)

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
    workload: workload(sales, pulls, timing, capacity, importedDates, workloadCaps(store.layout, (await loadSettings(db)).stationCaps)),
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
