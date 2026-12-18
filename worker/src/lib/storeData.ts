// Loads one shop's Touchpoint and Crew data for a date range (Store data, scorecards, shop grades).
import { and, eq, gte, isNotNull, isNull, lt, lte, ne } from 'drizzle-orm'
import * as schema from '../db/schema'
import type { DB } from './core'
import { addDays, utcToZoned, zonedToUtc } from '../../../shared/dates'
import type { CashierRow, ClockSpan, SaleHour, ScheduledShift } from '../../../shared/storeData'

type Store = typeof schema.stores.$inferSelect

export interface ShopData {
  sales: SaleHour[]
  cashiers: CashierRow[]
  clock: ClockSpan[]
  shifts: (typeof schema.shifts.$inferSelect)[]
  scheduled: ScheduledShift[]
  people: (typeof schema.users.$inferSelect)[]
  flags: { userId: number; date: string; kind: 'late' | 'no_show' }[] // not disregarded
  wages: Map<number, number>
  /** On time: past shifts on days with timecards, less late clock-ins and no clock-ins. */
  onTime: (from: string, to: string, userId?: number) => number | null
}

export async function loadShopData(db: DB, store: Store, from: string, to: string): Promise<ShopData> {
  const tz = store.timezone
  const P = schema.punches
  const [sales, cashiers, punches, shifts, people, flags] = await Promise.all([
    db
      .select({ date: schema.touchpointHourlySales.businessDate, hour: schema.touchpointHourlySales.hour, cents: schema.touchpointHourlySales.salesCents })
      .from(schema.touchpointHourlySales)
      .where(and(eq(schema.touchpointHourlySales.storeId, store.id), gte(schema.touchpointHourlySales.businessDate, from), lte(schema.touchpointHourlySales.businessDate, to))),
    db
      .select()
      .from(schema.touchpointCashierDays)
      .where(and(eq(schema.touchpointCashierDays.storeId, store.id), gte(schema.touchpointCashierDays.date, from), lte(schema.touchpointCashierDays.date, to))),
    db
      .select({ userId: P.userId, ext: P.externalId, type: P.type, at: P.at })
      .from(P)
      .where(and(eq(P.storeId, store.id), eq(P.source, 'touchpoint'), isNotNull(P.externalId), gte(P.at, zonedToUtc(from, 0, tz)), lt(P.at, zonedToUtc(addDays(to, 1), 0, tz)), isNull(P.deletedAt))),
    db.select().from(schema.shifts).where(and(eq(schema.shifts.storeId, store.id), gte(schema.shifts.date, from), lte(schema.shifts.date, to))),
    db.select().from(schema.users).where(eq(schema.users.storeId, store.id)),
    db
      .select({ userId: schema.attendanceFlags.userId, date: schema.attendanceFlags.date, kind: schema.attendanceFlags.kind })
      .from(schema.attendanceFlags)
      .where(and(eq(schema.attendanceFlags.storeId, store.id), gte(schema.attendanceFlags.date, from), lte(schema.attendanceFlags.date, to), ne(schema.attendanceFlags.status, 'disregarded'))),
  ])

  // Touchpoint shifts → clock spans in store time, split around breaks.
  const byShift = new Map<string, { userId: number; in?: number; out?: number; breaks: [number, number | null][] }>()
  for (const p of punches) {
    const k = `${p.userId}|${p.ext}`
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
    flags,
    wages: new Map(people.filter((p) => p.wageCents != null).map((p) => [p.id, p.wageCents!])),
    onTime,
  }
}
