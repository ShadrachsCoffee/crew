// Gathers each shop's numbers for shop grades (docs/shop-grades.md). Math in shared/shopGrades.ts.
import { and, eq, gte, inArray, lte, sql } from 'drizzle-orm'
import * as schema from '../db/schema'
import { loadSettings, type DB } from './core'
import { shopReportFacts } from './shopReport'
import { loadShopData } from './storeData'
import { loadOrderSettings } from '../routes/orders'
import { autoRules } from '../../../shared/autoSchedule'
import { addDays, mondayOf, todayIn } from '../../../shared/dates'
import { managerRows, type StatPerson } from '../../../shared/managerStats'
import { dayParts, laborByHour, register, totals, weekStarts, type DayPart } from '../../../shared/storeData'
import type { Extras } from '../../../shared/ownerReport'
import { minClockDays, rangeDays, type DateRange } from '../../../shared/reportRange'
import { leaks, localShifts, overtime } from '../../../shared/labor'
import { FEW_DEPARTURES, PERIOD_WEEKS, gradeShops, shortHandedPct, type Measures, type ShopInput } from '../../../shared/shopGrades'
import { weekdayIndex } from '../../../shared/dates'
import { storeWorkload } from './workload'

type Store = typeof schema.stores.$inferSelect

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : null)
const growth = (now: number, before: number) => (before > 0 ? Math.round((now / before - 1) * 1000) / 10 : null)

export type { Extras as ShopExtras } from '../../../shared/ownerReport'

/** People as the Manager report counts them: someone deactivated with no last day on record is left out of turnover. */
export const statPeople = (users: (typeof schema.users.$inferSelect)[]): StatPerson[] =>
  users.flatMap((u) => (u.storeId == null ? [] : [{ id: u.id, name: '', storeId: u.storeId, role: u.role, access: u.access, hireDate: u.hireDate, leftDate: u.active ? null : u.leftDate, leftReason: u.active ? null : u.leftReason }]))

/** Grades over a period, compared with another (the trend arrow). Usual: the last 13 whole Mon–Sat weeks against the
 *  13 before them. Reports can pick any period of a year or less (Dec 17, 2026). */
export async function shopGrades(db: DB, stores: Store[], opts: { extras?: boolean; range?: DateRange; compare?: DateRange } = {}) {
  const extras = new Map<number, Extras>()
  const settings = await loadSettings(db)
  const t = settings.shopGrades
  const today = todayIn('America/Chicago')
  const to = opts.range?.to ?? addDays(mondayOf(today), -2)
  const from = opts.range?.from ?? addDays(mondayOf(today), -7 * PERIOD_WEEKS)
  const prevTo = opts.compare?.to ?? addDays(from, -2)
  const prevFrom = opts.compare?.from ?? addDays(from, -7 * PERIOD_WEEKS)
  // Everything loaded once, from the earlier start to the later end.
  const lo = from < prevFrom ? from : prevFrom
  const hi = to > prevTo ? to : prevTo
  // Things only known today (overdue items, people stalled, the bench) count only when the period is recent.
  const live = to >= addDays(today, -14)
  // Short periods need fewer days before a number counts: 12 open days, or about three quarters of a shorter period.
  const minDays = minClockDays({ from, to })
  const minShifts = Math.min(20, minDays * 2)
  const periodWeeks = Math.max(1, Math.min(53, Math.ceil(rangeDays({ from, to }) / 7)))
  const ids = stores.map((s) => s.id)
  if (!ids.length) return { range: { from, to }, prevRange: { from: prevFrom, to: prevTo }, shops: [], settings: t, extras }

  // Daily sales and orders back to the year before the earlier period, for growth vs the same weeks last year.
  const yearFrom = addDays(lo, -364)
  const H = schema.touchpointHourlySales
  const C = schema.touchpointCashierDays
  const [daySales, dayOrders, facts, users, changes, training, autos, schedLate, payLate, lateOrders, mismatches, orderSettings, firstOrders] = await Promise.all([
    db
      .select({ storeId: H.storeId, date: H.businessDate, cents: sql<number>`sum(${H.salesCents})` })
      .from(H)
      .where(and(inArray(H.storeId, ids), gte(H.businessDate, yearFrom), lte(H.businessDate, hi)))
      .groupBy(H.storeId, H.businessDate),
    db
      .select({ storeId: C.storeId, date: C.date, orders: sql<number>`sum(${C.orders})` })
      .from(C)
      .where(and(inArray(C.storeId, ids), gte(C.date, yearFrom), lte(C.date, hi)))
      .groupBy(C.storeId, C.date),
    shopReportFacts(db, stores),
    db.select().from(schema.users).where(inArray(schema.users.storeId, ids)),
    db.select().from(schema.roleChanges).where(inArray(schema.roleChanges.storeId, ids)),
    db.select().from(schema.trainingEntries).where(inArray(schema.trainingEntries.storeId, ids)),
    db.select().from(schema.autoScheduleSettings).where(inArray(schema.autoScheduleSettings.storeId, ids)),
    db.select().from(schema.scheduleNotices).where(and(inArray(schema.scheduleNotices.storeId, ids), eq(schema.scheduleNotices.kind, 'late'), gte(schema.scheduleNotices.weekStart, lo))),
    db.select().from(schema.payPeriodNotices).where(and(inArray(schema.payPeriodNotices.storeId, ids), eq(schema.payPeriodNotices.kind, 'late'), gte(schema.payPeriodNotices.payday, lo))),
    db
      .select({ storeId: schema.orders.storeId, date: schema.orders.deliveryDate })
      .from(schema.orders)
      .where(and(inArray(schema.orders.storeId, ids), eq(schema.orders.late, true), gte(schema.orders.deliveryDate, lo))),
    db.select({ toStoreId: schema.transfers.toStoreId, fromStoreId: schema.transfers.fromStoreId }).from(schema.transfers).where(eq(schema.transfers.status, 'mismatch')),
    loadOrderSettings(db),
    db.select({ storeId: schema.orders.storeId, first: sql<string>`min(${schema.orders.deliveryDate})` }).from(schema.orders).where(inArray(schema.orders.storeId, ids)).groupBy(schema.orders.storeId),
  ])

  // People: the Manager report's By store numbers, for the 12 months to each period's end.
  const people = statPeople(users)
  const roleChanges = changes.map((x) => ({ userId: x.userId, fromRole: x.fromRole, toRole: x.toRole, date: x.date }))
  const train = training.map((x) => ({ userId: x.userId, kind: x.kind, item: x.item, result: x.result, date: x.date }))
  const byStore = (end: string) =>
    new Map(
      managerRows(
        ids.map((id) => ({ storeId: id, userId: 0, name: '', startDate: addDays(end, -365), endDate: null })),
        people,
        roleChanges,
        addDays(end, -365),
        end,
        end,
        train,
      ).map((r) => [r.storeId, r]),
    )
  const peopleNow = byStore(to)
  const peoplePrev = byStore(prevTo)
  const bench = new Map<number, number>()
  for (const u of users) if (u.active && u.benchRole && u.benchRole === u.role) bench.set(u.storeId!, (bench.get(u.storeId!) ?? 0) + 1)

  const inputs: ShopInput[] = []
  for (const store of stores) {
    const f = facts.find((x) => x.id === store.id)!.facts
    const [data, work, feedDays] = await Promise.all([
      loadShopData(db, store, lo, hi),
      storeWorkload(db, store.id),
      db.select().from(schema.touchpointFeedDays).where(and(eq(schema.touchpointFeedDays.storeId, store.id), gte(schema.touchpointFeedDays.date, lo), lte(schema.touchpointFeedDays.date, hi))),
    ])
    const labor = laborByHour(data.clock)
    const rules = autoRules(autos.find((a) => a.storeId === store.id)?.rules)
    const target = rules.laborTargetOn ? rules.laborTargetPct : t.laborTargetPct
    const sales = new Map(daySales.filter((x) => x.storeId === store.id).map((x) => [x.date, Number(x.cents)]))
    const orders = new Map(dayOrders.filter((x) => x.storeId === store.id).map((x) => [x.date, Number(x.orders)]))
    const notes: Record<string, string> = {}

    const period = (a: string, b: string, current: boolean): Measures => {
      const m: Measures = {}
      // People
      const p = (current ? peopleNow : peoplePrev).get(store.id)
      if (p) {
        if (p.turnover.avgTeam >= 3 && p.turnover.annualRate != null) m.turnoverPct = Math.round(p.turnover.annualRate * 1000) / 10
        if (current && p.turnover.left < FEW_DEPARTURES && m.turnoverPct != null) notes.turnoverPct = `Few departures (${p.turnover.left} in 12 months): one person swings this a lot.`
        if (p.growth.hiresCounted >= 3) m.earlyLossPct = pct(p.growth.hiresLeftEarly, p.growth.hiresCounted)
        m.traineeDays = p.trainee.medianDays
        if (p.growth.testsTaken >= 5) m.retakePct = pct(p.growth.retakes, p.growth.testsTaken)
        if (p.turnover.avgTeam >= 3) m.leadersPer10 = Math.round(((p.growth.leaders + (current && live ? (bench.get(store.id) ?? 0) : 0)) / p.turnover.avgTeam) * 100) / 10
      }
      // Stalled is only known today; the earlier period uses the same count.
      const now = live ? peopleNow.get(store.id) : undefined
      if (now) m.stalled = now.growth.stalledTrainees + now.growth.stalledBaristas

      // Sales and guests: growth vs the same weeks last year (364 days back keeps weekdays), else vs the weeks before.
      const sum = (mp: Map<string, number>, x: string, y: string) => {
        let total = 0
        let days = 0
        for (const [d, v] of mp) if (d >= x && d <= y) ((total += v), days++)
        return { total, days }
      }
      const vsBefore = (mp: Map<string, number>, key: 'salesGrowthPct' | 'ordersGrowthPct') => {
        const n = sum(mp, a, b)
        if (n.days < minDays) return
        const ly = sum(mp, addDays(a, -364), addDays(b, -364))
        if (ly.days >= n.days * 0.9) {
          m[key] = growth(n.total, ly.total)
          if (current) notes[key] = 'Against the same weeks last year.'
          return
        }
        const len = periodWeeks * 7
        const before = sum(mp, addDays(a, -len), addDays(b, -len))
        if (before.days >= n.days * 0.9) {
          m[key] = growth(n.total, before.total)
          if (current) notes[key] = `Against the ${periodWeeks === 1 ? 'week' : `${periodWeeks} weeks`} before (no full year of data yet).`
        }
      }
      vsBefore(sales, 'salesGrowthPct')
      vsBefore(orders, 'ordersGrowthPct')
      const tot = totals(data.sales, data.cashiers, data.clock, data.wages, a, b)
      if (tot.registerDays >= minDays) {
        const r = register(data.cashiers, a, b).shop
        if (r) {
          m.avgTicketCents = r.avgTicketCents
          m.addonPct = r.addonPct
          m.ringSecs = r.ringSecs
        }
      }
      // Cost control
      if (tot.clockDays >= minDays) {
        if (tot.laborPct != null) {
          m.laborOverPts = Math.max(0, Math.round((tot.laborPct - target) * 10) / 10)
          if (current) notes.laborOverPts = `Labor ${tot.laborPct}% against a ${target}% target${rules.laborTargetOn ? '' : ' (the default; the shop has none set)'}.`
        }
        m.splhCents = tot.splhCents
        // Short-handed rush hours, from Station workload's people needed (Reliability).
        if (work) m.shortHandedPct = shortHandedPct(work.cells, data.sales.filter((x) => x.date >= a && x.date <= b && x.cents > 0), labor, weekdayIndex)
      }
      // Comps: unpaid orders at menu price ÷ net sales, from the feed's complete days.
      const fd = feedDays.filter((x) => x.date >= a && x.date <= b && x.salesComplete && x.salesCents > 0)
      if (fd.length >= minDays) {
        const net = fd.reduce((x, y) => x + y.salesCents, 0)
        m.compPct = Math.round((fd.reduce((x, y) => x + y.compCents, 0) / net) * 1000) / 10
        if (current) notes.compPct = `${fd.reduce((x, y) => x + y.compOrders, 0).toLocaleString()} unpaid orders over ${fd.length} days. Discounts aren't graded: they look company-wide.`
      }
      // Reliability
      const clockDays = new Set(data.clock.map((k) => k.date))
      const checked = data.shifts.filter((s) => s.date >= a && s.date <= b && clockDays.has(s.date)).length
      if (checked >= minShifts) {
        m.onTimePct = data.onTime(a, b)
        m.noClockInPct = pct(data.flags.filter((x) => x.kind === 'no_show' && x.date >= a && x.date <= b).length, checked)
      }
      if (current && live && f.timecards) {
        const d30 = addDays(today, -30)
        const shifts30 = data.shifts.filter((s) => s.date >= d30 && clockDays.has(s.date)).length
        if (shifts30 >= 20) m.missedClockOutPct = pct(f.missedClockOuts, shifts30)
      }
      // Manager follow-through (counts in the period; answer times and overdue items are only known today)
      // Only for a period the shop used Crew: from its start, or for its last 4 weeks. Nothing late on record from
      // before that isn't a perfect score.
      const usedSince = (first: string | null | undefined) => first != null && first <= (a > addDays(b, -27) ? a : addDays(b, -27))
      if (!f.newToCrew && usedSince(f.crewSince)) {
        m.lateSchedules = schedLate.filter((x) => x.storeId === store.id && x.weekStart >= a && x.weekStart <= b).length
        m.latePayroll = payLate.filter((x) => x.storeId === store.id && x.payday >= a && x.payday <= addDays(b, 6)).length
        if (live) {
          const ans = [f.timeOffAnswerDays, f.availabilityAnswerDays].filter((x): x is number => x != null)
          if (ans.length) m.answerDays = Math.round((ans.reduce((x, y) => x + y, 0) / ans.length) * 10) / 10
          m.overdueItems = f.reviewsOverdue + f.raiseChecksOverdue + f.followUpsOverdue
          if (f.lateWaiting != null) m.attendanceWaiting = f.lateWaiting
        }
        if (!orderSettings.storeIdsOff.includes(store.id) && usedSince(firstOrders.find((x) => x.storeId === store.id)?.first)) {
          m.lateOrders = lateOrders.filter((x) => x.storeId === store.id && x.date >= a && x.date <= b).length
          if (live) m.openTransfers = mismatches.filter((x) => x.toStoreId === store.id || x.fromStoreId === store.id).length
        }
      }
      return m
    }
    inputs.push({ storeId: store.id, isNew: f.newToCrew, now: period(from, to, true), prev: period(prevFrom, prevTo, false), notes })
    if (opts.extras) {
      const tot = totals(data.sales, data.cashiers, data.clock, data.wages, from, to)
      const fd = feedDays.filter((x) => x.date >= from && x.date <= to && x.salesComplete)
      // The compare period's totals, for side-by-side numbers and trends.
      const bt = totals(data.sales, data.cashiers, data.clock, data.wages, prevFrom, prevTo)
      const bfd = feedDays.filter((x) => x.date >= prevFrom && x.date <= prevTo && x.salesComplete)
      const local = localShifts(data.shifts, store.timezone)
      const mine = users.filter((u) => u.storeId === store.id)
      const sums = (x: typeof tot, f: typeof fd, a: string, b: string) => ({
        salesCents: x.salesCents,
        orders: x.orders,
        avgTicketCents: x.avgTicketCents,
        laborPct: x.clockDays >= minDays ? x.laborPct : null,
        splhCents: x.clockDays >= minDays ? x.splhCents : null,
        laborCostCents: x.laborCostCents,
        onTimePct: data.onTime(a, b),
        compCents: f.length >= minDays ? f.reduce((s, y) => s + y.compCents, 0) : null,
        discountCents: f.length >= minDays ? f.reduce((s, y) => s + y.discountCents, 0) : null,
        offScheduleCents: x.clockDays >= minDays ? leaks(data.clock, local, data.wages, a, b).extraCents : null,
        overtimeCents: x.clockDays >= minDays ? overtime(data.clock, data.wages, a, b, data.elsewhere).cents : null,
        hires: mine.filter((u) => u.hireDate != null && u.hireDate >= a && u.hireDate <= b).length,
        left: mine.filter((u) => !u.active && u.leftDate != null && u.leftDate >= a && u.leftDate <= b).length,
        days: x.days,
      })
      // Sales per labor hour by weekday and day part over the period (3+ dates each).
      const parts = new Map<string, { weekday: number; part: DayPart; cents: number; min: number; n: number }>()
      for (const r of dayParts(data.sales, data.clock, from, to)) {
        const k = `${weekdayIndex(r.date)}|${r.part}`
        const p = parts.get(k) ?? { weekday: weekdayIndex(r.date), part: r.part, cents: 0, min: 0, n: 0 }
        p.cents += r.salesCents
        p.min += r.laborMinutes
        p.n++
        parts.set(k, p)
      }
      const ranked = [...parts.values()].filter((p) => p.n >= 3 && p.min > 0).map((p) => ({ weekday: p.weekday, part: p.part, splhCents: Math.round(p.cents / (p.min / 60)) })).sort((a, b) => a.splhCents - b.splhCents)
      extras.set(store.id, {
        weeks: weekStarts(mondayOf(to), periodWeeks).map((w) => {
          const x = totals(data.sales, data.cashiers, data.clock, data.wages, w, addDays(w, 5))
          return { weekStart: w, salesCents: x.salesCents, orders: x.orders, avgTicketCents: x.avgTicketCents, laborPct: x.clockDays >= 3 ? x.laborPct : null, splhCents: x.clockDays >= 3 ? x.splhCents : null, onTimePct: data.onTime(w, addDays(w, 5)) }
        }),
        now: sums(tot, fd, from, to),
        before: bt.days ? sums(bt, bfd, prevFrom, prevTo) : null,
        laborTargetPct: target,
        // Labor % only counts days with timecards, so the sales it's measured against are labor cost ÷ labor %.
        laborOverCents: tot.clockDays >= minDays && tot.laborPct != null ? (tot.laborPct > target ? Math.round(tot.laborCostCents * (1 - target / tot.laborPct)) : 0) : null,
        worstPart: ranked[0] ?? null,
        bestPart: ranked.length > 1 ? ranked[ranked.length - 1] : null,
        overCapacity: work ? work.cells.flatMap((c) => [...(c.hotBarOver ? [{ weekday: c.weekday, hour: c.hour, station: 'Hot Bar' as const }] : []), ...(c.middleOver ? [{ weekday: c.weekday, hour: c.hour, station: 'Middle' as const }] : [])]) : [],
        bench: users.filter((u) => u.storeId === store.id && u.active && u.benchRole && u.benchRole === u.role).map((u) => ({ name: `${u.firstName} ${u.lastName}`, role: u.role ?? '' })),
      })
    }
  }
  return { range: { from, to }, prevRange: { from: prevFrom, to: prevTo }, shops: gradeShops(inputs, t), settings: t, extras }
}
