// Loads one shop's Touchpoint and Crew data for a date range (Store data, scorecards, shop grades).
import { and, eq, gte, inArray, isNotNull, isNull, lt, lte, ne, sql } from 'drizzle-orm'
import * as schema from '../db/schema'
import { usersByIds, type DB } from './core'
import { addDays, utcToZoned, zonedToUtc } from '../../../shared/dates'
import { wagesOverTime, type CashierRow, type ClockSpan, type SaleHour, type ScheduledShift, type Wages } from '../../../shared/storeData'

type Store = typeof schema.stores.$inferSelect

export interface ShopData {
  sales: SaleHour[]
  cashiers: CashierRow[]
  clock: ClockSpan[]
  shifts: (typeof schema.shifts.$inferSelect)[]
  scheduled: ScheduledShift[]
  people: (typeof schema.users.$inferSelect)[]
  /** People from other shops who clocked in or rang orders here in these dates. */
  visitors: (typeof schema.users.$inferSelect)[]
  flags: { userId: number; date: string; kind: 'late' | 'no_show' }[] // not disregarded
  /** What each person earned on a date: everyone who clocked in here, people from other shops too. */
  wages: Wages
  /** This shop's people clocked in at other shops, for their weekly hours and overtime (never this shop's labor). */
  elsewhere: ClockSpan[]
  /** On time: past shifts on days with timecards, less late clock-ins and no clock-ins. */
  onTime: (from: string, to: string, userId?: number) => number | null
}

/** Touchpoint shifts → clock spans in store time, split around breaks. */
function clockSpans(punches: { userId: number; storeId: number; ext: string | null; type: string; at: number }[], tz: string): ClockSpan[] {
  const byShift = new Map<string, { userId: number; in?: number; out?: number; breaks: [number, number | null][] }>()
  for (const p of punches) {
    const k = `${p.userId}|${p.storeId}|${p.ext}`
    const s = byShift.get(k) ?? { userId: p.userId, breaks: [] }
    if (p.type === 'clock_in') s.in = p.at
    if (p.type === 'clock_out') s.out = p.at
    if (p.type === 'break_start') s.breaks.push([p.at, null])
    if (p.type === 'break_end' && s.breaks.length) s.breaks[s.breaks.length - 1][1] = p.at
    byShift.set(k, s)
  }
  const clock: ClockSpan[] = []
  for (const s of byShift.values()) {
    if (s.in == null || s.out == null || s.out <= s.in) continue
    const start = utcToZoned(s.in, tz)
    const min = (ms: number) => start.minutes + Math.round((ms - s.in!) / 60_000)
    let at = s.in
    for (const [b, e] of s.breaks.sort((x, y) => x[0] - y[0])) {
      if (b <= at || b >= s.out) continue
      clock.push({ userId: s.userId, date: start.date, inMin: min(at), outMin: min(b) })
      at = e != null && e < s.out ? e : s.out
    }
    if (at < s.out) clock.push({ userId: s.userId, date: start.date, inMin: min(at), outMin: min(s.out) })
  }
  return clock
}

/** Wages by date for these people, from the audit log's pay changes. */
async function wagesFor(db: DB, store: Store, people: (typeof schema.users.$inferSelect)[], from: string): Promise<Wages> {
  const current = new Map(people.filter((p) => p.wageCents != null).map((p) => [p.id, p.wageCents!]))
  const ids = people.map((p) => String(p.id))
  const A = schema.auditLog
  const changes: { userId: number; date: string; fromCents: number | null }[] = []
  // D1 allows at most 100 values in one query.
  for (let i = 0; i < ids.length; i += 90)
    for (const r of await db
      .select({ userId: A.entityId, at: A.at, from: sql<number | null>`json_extract(${A.before}, '$.wageCents')`, to: sql<number | null>`json_extract(${A.after}, '$.wageCents')` })
      .from(A)
      .where(and(eq(A.entity, 'user'), inArray(A.entityId, ids.slice(i, i + 90)), inArray(A.action, ['promote', 'update']), gte(A.at, zonedToUtc(from, 0, store.timezone)), sql`json_extract(${A.after}, '$.wageCents') is not null`)))
      if (r.from !== r.to) changes.push({ userId: Number(r.userId), date: utcToZoned(r.at, store.timezone).date, fromCents: r.from })
  return wagesOverTime(current, changes)
}

export async function loadShopData(db: DB, store: Store, from: string, to: string): Promise<ShopData> {
  const tz = store.timezone
  const P = schema.punches
  const punchCols = { userId: P.userId, storeId: P.storeId, ext: P.externalId, type: P.type, at: P.at }
  const inTime = and(eq(P.source, 'touchpoint'), isNotNull(P.externalId), gte(P.at, zonedToUtc(from, 0, tz)), lt(P.at, zonedToUtc(addDays(to, 1), 0, tz)), isNull(P.deletedAt))
  const [sales, cashiers, punches, shifts, people, flags, awayPunches] = await Promise.all([
    db
      .select({ date: schema.touchpointHourlySales.businessDate, hour: schema.touchpointHourlySales.hour, cents: schema.touchpointHourlySales.salesCents })
      .from(schema.touchpointHourlySales)
      .where(and(eq(schema.touchpointHourlySales.storeId, store.id), gte(schema.touchpointHourlySales.businessDate, from), lte(schema.touchpointHourlySales.businessDate, to))),
    db
      .select()
      .from(schema.touchpointCashierDays)
      .where(and(eq(schema.touchpointCashierDays.storeId, store.id), gte(schema.touchpointCashierDays.date, from), lte(schema.touchpointCashierDays.date, to))),
    db
      .select(punchCols)
      .from(P)
      .where(and(eq(P.storeId, store.id), inTime)),
    db.select().from(schema.shifts).where(and(eq(schema.shifts.storeId, store.id), gte(schema.shifts.date, from), lte(schema.shifts.date, to))),
    db.select().from(schema.users).where(eq(schema.users.storeId, store.id)),
    db
      .select({ userId: schema.attendanceFlags.userId, date: schema.attendanceFlags.date, kind: schema.attendanceFlags.kind })
      .from(schema.attendanceFlags)
      .where(and(eq(schema.attendanceFlags.storeId, store.id), gte(schema.attendanceFlags.date, from), lte(schema.attendanceFlags.date, to), ne(schema.attendanceFlags.status, 'disregarded'))),
    db
      .select(punchCols)
      .from(P)
      .where(and(ne(P.storeId, store.id), inTime, inArray(P.userId, db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.storeId, store.id))))),
  ])

  const clock = clockSpans(punches, tz)
  const elsewhere = clockSpans(awayPunches, tz)
  const onTeam = new Set(people.map((p) => p.id))
  const away = [...new Set([...clock.map((k) => k.userId), ...cashiers.map((c) => c.userId)])].filter((id): id is number => id != null && !onTeam.has(id))
  const visitors = await usersByIds(db, away)
  const wages = await wagesFor(db, store, [...people, ...visitors], from)

  const clockDays = new Set(clock.map((k) => k.date))
  const onTime = (a: string, b: string, userId?: number) => {
    const mine = <T extends { userId: number }>(x: T) => userId == null || x.userId === userId
    const checked = shifts.filter((s) => mine(s) && s.date >= a && s.date <= b && clockDays.has(s.date)).length
    const flagged = flags.filter((f) => mine(f) && f.date >= a && f.date <= b).length
    return checked ? Math.round(((checked - Math.min(flagged, checked)) / checked) * 1000) / 10 : null
  }

  return {
    sales,
    cashiers,
    clock,
    shifts,
    scheduled: shifts.map((s) => ({ userId: s.userId, date: s.date, startMin: utcToZoned(s.startsAt, tz).minutes, segments: s.segments })),
    people,
    visitors,
    flags,
    wages,
    elsewhere,
    onTime,
  }
}
