// Store data (docs/store-data.md): one shop's dashboard from Touchpoint and Crew. Store managers (their shop),
// regionals (their shops) and admins; not covering Assistant Managers (it shows labor cost). Math in shared/storeData.ts.
import { Hono } from 'hono'
import { desc, inArray } from 'drizzle-orm'
import * as schema from '../db/schema'
import { audit, displayName, fail, intParam, requireManager, storeById, type AppEnv } from '../lib/core'
import { shopFacts } from '../lib/insights'
import { loadShopData } from '../lib/storeData'
import { addDays, mondayOf, todayIn } from '../../../shared/dates'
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
  type Period,
} from '../../../shared/storeData'
import { averageRating } from '../../../shared/teamRecords'
import { SCORECARD_WEEKS, scorecard } from '../../../shared/scorecard'
import { personFor } from './people'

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

  const data = await loadShopData(db, store, [loadFrom, prevFrom].sort()[0], to)
  const { sales, cashiers, clock, shifts, people, wages, scheduled, onTime } = data
  const matchedIds = people.filter((p) => p.touchpointEmployeeId != null)
  const nameOf = new Map([...people, ...data.visitors].map((p) => [p.id, displayName(p)]))
  const name = (id: number | null) => (id != null ? (nameOf.get(id) ?? 'Someone who left') : null)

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

// Employee scorecard (docs/shop-grades.md §2): one person against their shop, last 13 whole weeks.
// Same people as their record: the store manager (their shop), the regional and admins; never their own.
storeDataRoutes.get('/person/:id', async (c) => {
  const db = c.get('db')
  const u = await personFor(db, c.get('user'), intParam(c.req.param('id')))
  if (u.storeId == null) return c.json({ range: null, lines: [], summary: null })
  const store = await storeById(db, u.storeId)
  const today = todayIn(store.timezone)
  const to = addDays(mondayOf(today), -2)
  const from = addDays(mondayOf(today), -7 * SCORECARD_WEEKS)
  const data = await loadShopData(db, store, from, to)
  const reg = register(data.cashiers, from, to, 0)
  const clockDays = new Set(data.clock.map((k) => k.date))
  const sc = scorecard({
    userId: u.id,
    register: { them: reg.people.find((p) => p.userId === u.id) ?? null, shop: reg.shop },
    positions: positionPeople(data.sales, data.clock, data.scheduled, from, to),
    onTime: { them: data.onTime(from, to, u.id), shop: data.onTime(from, to), shiftsChecked: data.shifts.filter((s) => s.userId === u.id && clockDays.has(s.date)).length },
    late: data.flags.filter((f) => f.userId === u.id && f.kind === 'late').length,
    noClockIn: data.flags.filter((f) => f.userId === u.id && f.kind === 'no_show').length,
  })
  return c.json({ range: { from, to }, store: store.name, ...sc })
})

// Printed store summary: logged, and whether it included people's names (rankings).
storeDataRoutes.post('/printed', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const b = (await c.req.json().catch(() => ({}))) as { storeId?: unknown; withPeople?: unknown }
  const storeId = intParam(String(b.storeId ?? ''))
  requireManager(user, storeId)
  await audit(db, user, { action: 'print', entity: 'store_data', entityId: storeId, storeId, reason: b.withPeople ? 'Store summary printed, with people' : 'Store summary printed' })
  return c.json({ ok: true })
})
