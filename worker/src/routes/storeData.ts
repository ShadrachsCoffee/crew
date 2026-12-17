// Store data (docs/store-data.md): one shop's dashboard from Touchpoint and Crew. Store managers (their shop),
// regionals (their shops) and admins; not covering Assistant Managers (it shows labor cost). Math in shared/storeData.ts.
import { Hono } from 'hono'
import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, ne } from 'drizzle-orm'
import * as schema from '../db/schema'
import { displayName, fail, intParam, requireManager, storeById, type AppEnv } from '../lib/core'
import { shopFacts } from '../lib/insights'
import { addDays, mondayOf, todayIn, utcToZoned, zonedToUtc } from '../../../shared/dates'
import { POSITIONS, ROLE_LABEL } from '../../../shared/constants'
import {
  PERIODS,
  TREND_WEEKS,
  change,
  fullyCovered,
  dayParts,
  heat,
  positionPeople,
  register,
  totals,
  weekStarts,
  type CashierRow,
  type ClockSpan,
  type Period,
  type SaleHour,
  type ScheduledShift,
} from '../../../shared/storeData'
import { averageRating } from '../../../shared/teamRecords'

export const storeDataRoutes = new Hono<AppEnv>()

storeDataRoutes.get('/', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const storeId = intParam(c.req.query('storeId'))
  requireManager(user, storeId)
  const store = await storeById(db, storeId)
  const period = (c.req.query('period') ?? '4w') as Period
  if (!(period in PERIODS)) fail(400, 'Pick a period.')
  const tz = store.timezone
  const today = todayIn(tz)

  // Whole Mon–Sat weeks that have ended: this period, the one before it, and 8 weeks of trend.
  const lastWeek = addDays(mondayOf(today), -7)
  const weeks = PERIODS[period]
  const from = addDays(lastWeek, -(weeks - 1) * 7)
  const to = addDays(lastWeek, 5)
  const prevFrom = addDays(from, -weeks * 7)
  const prevTo = addDays(from, -2)
  const trend = weekStarts(lastWeek, TREND_WEEKS)
  const loadFrom = [prevFrom, trend[0]].sort()[0]

  const P = schema.punches
  const [salesRows, cashierRows, punches, shifts, people, flags, matchedIds] = await Promise.all([
    db
      .select({ date: schema.touchpointHourlySales.businessDate, hour: schema.touchpointHourlySales.hour, cents: schema.touchpointHourlySales.salesCents })
      .from(schema.touchpointHourlySales)
      .where(and(eq(schema.touchpointHourlySales.storeId, storeId), gte(schema.touchpointHourlySales.businessDate, loadFrom), lte(schema.touchpointHourlySales.businessDate, to))),
    db
      .select()
      .from(schema.touchpointCashierDays)
      .where(and(eq(schema.touchpointCashierDays.storeId, storeId), gte(schema.touchpointCashierDays.date, loadFrom), lte(schema.touchpointCashierDays.date, to))),
    db
      .select({ userId: P.userId, ext: P.externalId, type: P.type, at: P.at })
      .from(P)
      .where(and(eq(P.storeId, storeId), eq(P.source, 'touchpoint'), isNotNull(P.externalId), gte(P.at, zonedToUtc(loadFrom, 0, tz)), lt(P.at, zonedToUtc(addDays(to, 1), 0, tz)), isNull(P.deletedAt))),
    db.select().from(schema.shifts).where(and(eq(schema.shifts.storeId, storeId), gte(schema.shifts.date, loadFrom), lte(schema.shifts.date, to))),
    db.select().from(schema.users).where(eq(schema.users.storeId, storeId)),
    db
      .select({ userId: schema.attendanceFlags.userId, date: schema.attendanceFlags.date, kind: schema.attendanceFlags.kind })
      .from(schema.attendanceFlags)
      .where(and(eq(schema.attendanceFlags.storeId, storeId), gte(schema.attendanceFlags.date, prevFrom), lte(schema.attendanceFlags.date, to), ne(schema.attendanceFlags.status, 'disregarded'))),
    db.select({ id: schema.users.id }).from(schema.users).where(and(eq(schema.users.storeId, storeId), isNotNull(schema.users.touchpointEmployeeId))),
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

  const sales: SaleHour[] = salesRows
  const cashiers: CashierRow[] = cashierRows
  const wages = new Map(people.filter((p) => p.wageCents != null).map((p) => [p.id, p.wageCents!]))
  const scheduled: ScheduledShift[] = shifts.map((s) => ({ userId: s.userId, date: s.date, startMin: utcToZoned(s.startsAt, tz).minutes, segments: s.segments }))
  const nameOf = new Map(people.map((p) => [p.id, displayName(p)]))
  const name = (id: number | null) => (id != null ? (nameOf.get(id) ?? 'Someone who left') : null)

  // On time: past shifts on days with timecards, less late clock-ins and no clock-ins (not disregarded).
  const clockDays = new Set(clock.map((k) => k.date))
  const onTime = (a: string, b: string) => {
    const checked = shifts.filter((s) => s.date >= a && s.date <= b && clockDays.has(s.date)).length
    const flagged = flags.filter((f) => f.date >= a && f.date <= b).length
    return checked ? Math.round(((checked - Math.min(flagged, checked)) / checked) * 1000) / 10 : null
  }

  const now = totals(sales, cashiers, clock, wages, from, to)
  const prev = totals(sales, cashiers, clock, wages, prevFrom, prevTo)

  // Top people by position, with their Crew record alongside (never blended).
  const active = people.filter((p) => p.active)
  const { facts } = await shopFacts(db, store, today, active.map((p) => p.id))
  const reviews = await db
    .select({ userId: schema.reviews.userId, date: schema.reviews.date, ratings: schema.reviews.ratings })
    .from(schema.reviews)
    .where(inArray(schema.reviews.userId, active.length ? active.map((p) => p.id) : [-1]))
    .orderBy(desc(schema.reviews.date))
  const latestReview = (id: number) => {
    const r = reviews.find((x) => x.userId === id)
    return r ? { date: r.date, avg: averageRating(r.ratings), ratings: r.ratings } : null
  }
  const activeIds = new Set(active.map((p) => p.id))
  const byPosition = positionPeople(sales, clock, scheduled, from, to)
  const reg = register(cashiers, from, to)
  const regBy = new Map(reg.people.filter((p) => p.userId != null).map((p) => [p.userId!, p]))
  const positions = POSITIONS.map((pos) => ({
    position: pos,
    people: byPosition[pos]
      .filter((p) => activeIds.has(p.userId))
      .slice(0, 3)
      .map((p) => ({
        ...p,
        name: name(p.userId),
        onTimePct: facts.get(p.userId)?.onTimePct ?? null,
        review: latestReview(p.userId),
        register: pos === 'window' ? (regBy.get(p.userId) ?? null) : null,
      })),
    others: Math.max(0, byPosition[pos].filter((p) => activeIds.has(p.userId)).length - 3),
  }))

  // The team for this period: worked vs scheduled, on time, missed clock-outs.
  const team = active
    .map((p) => {
      const worked = clock.filter((k) => k.userId === p.id && k.date >= from && k.date <= to).reduce((a, k) => a + (k.outMin - k.inMin), 0)
      const sched = shifts.filter((s) => s.userId === p.id && s.date >= from && s.date <= to).reduce((a, s) => a + Math.round((s.endsAt - s.startsAt) / 60_000), 0)
      const f = facts.get(p.id)
      return {
        userId: p.id,
        name: displayName(p),
        role: p.role ? ROLE_LABEL[p.role] : null,
        workedMinutes: worked,
        scheduledMinutes: sched,
        onTimePct: f?.onTimePct ?? null,
        lates: f?.lates ?? 0,
        noShows: f?.noShows ?? 0,
        missingClockOuts: f?.missingClockOuts ?? 0,
        matched: matchedIds.some((m) => m.id === p.id) || clock.some((k) => k.userId === p.id),
      }
    })
    .filter((t) => t.workedMinutes || t.scheduledMinutes)
    .sort((a, b) => b.workedMinutes - a.workedMinutes)

  const parts = dayParts(sales, clock, from, to)
  const withNames = (r: (typeof parts)[number]) => ({ ...r, crew: r.crew.map((id) => name(id)) })

  return c.json({
    store: { id: store.id, name: store.name },
    period,
    range: { from, to },
    prevRange: { from: prevFrom, to: prevTo },
    has: { sales: now.salesCents > 0, register: now.orders != null, clock: now.laborMinutes > 0 },
    now: { ...now, onTimePct: onTime(from, to) },
    prev: { ...prev, onTimePct: onTime(prevFrom, prevTo) },
    // Changes only where both periods are covered, so a gap in timecards or register data isn't shown as a drop.
    changes: {
      salesCents: now.days && prev.days >= Math.ceil(now.days * 0.9) ? change(now.salesCents, prev.salesCents) : null,
      orders: fullyCovered(now, 'registerDays') && fullyCovered(prev, 'registerDays') ? change(now.orders, prev.orders) : null,
      avgTicketCents: now.registerDays && prev.registerDays ? change(now.avgTicketCents, prev.avgTicketCents) : null,
      splhCents: now.clockDays && prev.clockDays ? change(now.splhCents, prev.splhCents) : null,
      laborPts: now.laborPct != null && prev.laborPct != null ? Math.round((now.laborPct - prev.laborPct) * 10) / 10 : null,
      onTimePts: null as number | null,
    },
    weeks: trend.map((w) => ({ weekStart: w, ...totals(sales, cashiers, clock, wages, w, addDays(w, 5)) })),
    heat: heat(sales, clock, from, to),
    parts: { best: parts.slice(0, 5).map(withNames), worst: parts.slice(-5).reverse().map(withNames), rated: parts.length },
    register: { shop: reg.shop, people: reg.people.map((p) => ({ ...p, name: name(p.userId) })) },
    positions,
    team,
  })
})
