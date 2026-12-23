import { swapsWaiting } from './swaps'
import { STATION_CAP_MAX } from '../../../shared/shopLayout'
import { Hono } from 'hono'
import { storeBirthdays } from '../lib/birthdays'
import { parseBirthday } from '../../../shared/birthdays'
import { and, asc, desc, eq, gt, gte, inArray, isNull, lte } from 'drizzle-orm'
import * as schema from '../db/schema'
import {
  allStores,
  audit,
  body,
  displayName,
  fail,
  intParam,
  loadSettings,
  myManagedStoreIds,
  requireAccess,
  requireManager,
  requireStoreWork,
  coveringOff,
  storeById,
  usersByIds,
  type AppEnv,
  type DB,
} from '../lib/core'
import { DEFAULT_SETTINGS, ROLES, type Role, type Settings } from '../../../shared/constants'
import { addDays, isValidDate, mondayOf, normalizePhone, todayIn, utcToZoned, weekDays } from '../../../shared/dates'
import { canManageStore, canSeeReportCards, growthSchedule } from '../../../shared/rules'
import { shiftOut } from './schedule'
import { projectedWeek } from '../lib/sales'
import { loadShopData } from '../lib/storeData'
import { laborPct } from '../../../shared/sales'
import { totals } from '../../../shared/storeData'
import { autoRules } from '../../../shared/autoSchedule'
import { adminWeek } from './adminTime'
import { seesWarehouse, orderStoreIds } from './orders'
import { transferIssues, transfersToPrice, transfersWaiting } from './transfers'
import { evalsDueCount } from './evaluations'
import { openComplaintsCount } from './bonus'
import { buildTimesheet, missedPunches, missedPunchesByStore } from './timeclock'
import { hqStore } from './hq'
import { calendarDays } from './calendar'
import { promosFor } from '../lib/promos'
import { deadlineStatus, publishDeadline, publishedOnTime } from '../../../shared/deadlines'
import { syncAutoFollowUps } from '../lib/followups'
import { shopSuggestions } from '../lib/insights'
import { timingFor } from '../../../shared/followups'
import { parseCsv } from '../../../shared/csv'

// ---------------------------------------------------------------------------
// Me & employee views
// ---------------------------------------------------------------------------

export const meRoutes = new Hono<AppEnv>()

meRoutes.get('/', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const stores = await allStores(db)
  const managed = await myManagedStoreIds(db, user)
  const settings = await loadSettings(db)
  const me = (await usersByIds(db, [user.id]))[0]
  const hq = await hqStore(db)
  // The owner works from Headquarters but doesn't clock in or request time off there (docs/owner.md).
  const atHq = !!hq && user.storeId === hq.id && !user.owner
  return c.json({
    user: { ...user, access: user.owner ? 'owner' : user.access, phone: me.phone, role: me.role, hasPin: !!me.pinHash },
    managedStores: stores.filter((s) => managed.includes(s.id)),
    homeStore: atHq ? hq : (stores.find((s) => s.id === user.storeId) ?? null),
    hq: { member: atHq, approver: !!hq && settings.hq.timesheetApproverId === user.id, canSeeTimesheets: !!hq && !user.owner && (user.access === 'admin' || settings.hq.timesheetApproverId === user.id) },
    canSeeReportCards: canSeeReportCards(user, settings),
    // Store managers log admin time (docs/manager-admin-time.md).
    adminTime: !atHq && me.active && me.storeId != null && me.role != null && settings.adminTime.roles.includes(me.role),
    // Warehouse orders (docs/orders.md): stores this person can order for, including an Assistant Manager's own.
    orderStoreIds: user.owner ? [] : await orderStoreIds(db, user),
    // Sees and prints every shop's warehouse orders: admins and the Headquarters people they pick.
    warehouse: await seesWarehouse(db, user),
    // Covering for the store manager today (docs/covering.md).
    covering: user.coverStoreId ? await coveringInfo(db, user.id, user.coverStoreId, stores) : null,
    // Nav counts: transfers this shop has to confirm; "doesn't match" transfers for a regional or admin to sort out.
    transfersWaiting: await transfersWaiting(db, user),
    transferIssues: await transferIssues(db, user),
    evalsDue: await evalsDueCount(db, user),
    openComplaints: await openComplaintsCount(db, user),
    transfersToPrice: await transfersToPrice(db, user),
    swapsWaiting: await swapsWaiting(db, user),
    authMode: c.env.AUTH_MODE,
  })
})

async function coveringInfo(db: DB, userId: number, storeId: number, stores: (typeof schema.stores.$inferSelect)[]) {
  const store = stores.find((s) => s.id === storeId)!
  const today = todayIn(store.timezone)
  const rows = await db
    .select()
    .from(schema.covers)
    .where(and(eq(schema.covers.userId, userId), eq(schema.covers.storeId, storeId), isNull(schema.covers.endedAt), lte(schema.covers.fromDate, today), gte(schema.covers.toDate, today)))
  // Back-to-back covers read as one stretch.
  let toDate = rows.reduce((m, r) => (r.toDate > m ? r.toDate : m), today)
  const later = await db.select().from(schema.covers).where(and(eq(schema.covers.userId, userId), eq(schema.covers.storeId, storeId), isNull(schema.covers.endedAt), gt(schema.covers.toDate, toDate)))
  for (const r of later.sort((a, b) => a.fromDate.localeCompare(b.fromDate))) if (r.fromDate <= addDays(toDate, 1)) toDate = r.toDate
  return { store, toDate }
}

meRoutes.get('/schedule', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const week = c.req.query('week')
  if (!isValidDate(week)) fail(400, 'Invalid week.')
  const ws = mondayOf(week)
  const days = weekDays(ws)
  const shifts = await db.select().from(schema.shifts).where(and(eq(schema.shifts.userId, user.id), gte(schema.shifts.date, days[0]), lte(schema.shifts.date, days[5]))).orderBy(asc(schema.shifts.startsAt))
  const stores = new Map((await allStores(db)).map((s) => [s.id, s]))
  const weeks = await db.select().from(schema.weeks).where(eq(schema.weeks.weekStart, ws))
  // Crew only see published weeks.
  const visible = shifts.filter((s) => weeks.some((w) => w.storeId === s.storeId && w.status === 'published'))
  const timeOff = await db.select().from(schema.timeOff).where(and(eq(schema.timeOff.userId, user.id), inArray(schema.timeOff.status, ['approved', 'pending']), lte(schema.timeOff.startDate, days[5]), gte(schema.timeOff.endDate, days[0])))
  // Coworkers on the same days (first names only), so people know who they're working with.
  const coworkers = visible.length
    ? await db
        .select({ s: schema.shifts, firstName: schema.users.firstName, lastName: schema.users.lastName })
        .from(schema.shifts)
        .innerJoin(schema.users, eq(schema.users.id, schema.shifts.userId))
        .where(and(inArray(schema.shifts.storeId, [...new Set(visible.map((s) => s.storeId))]), inArray(schema.shifts.date, [...new Set(visible.map((s) => s.date))])))
    : []
  // Everyone working at your home store this week, for the "Everyone" filter. Published weeks only.
  const homePublished = weeks.some((w) => w.storeId === user.storeId && w.status === 'published')
  const home = user.storeId != null ? stores.get(user.storeId) : undefined
  const everyone =
    home && homePublished
      ? (
          await db
            .select({ s: schema.shifts, firstName: schema.users.firstName, lastName: schema.users.lastName, role: schema.users.role })
            .from(schema.shifts)
            .innerJoin(schema.users, eq(schema.users.id, schema.shifts.userId))
            .where(and(eq(schema.shifts.storeId, home.id), gte(schema.shifts.date, days[0]), lte(schema.shifts.date, days[5])))
            .orderBy(asc(schema.shifts.startsAt))
        ).map((x) => ({ ...shiftOut(x.s, home.timezone), name: `${x.firstName} ${x.lastName.charAt(0)}.`, role: x.role, mine: x.s.userId === user.id }))
      : []
  // Home store hours each day, so crew see closures and special hours.
  const dayHours = home && home.kind === 'store' ? await calendarDays(db, home.id, days) : {}
  // Promo days at the home store, shown to everyone whether or not they work that day (docs/promos.md §3).
  const promos = home && home.kind === 'store' ? await promosFor(db, home.id, days[0], days[5]) : []
  // Birthdays at the home store, shown to everyone whether or not they work that day (shared/birthdays.ts).
  const birthdays = home && home.kind === 'store' ? await storeBirthdays(db, home.id, days, user.id) : []
  const trainerIds = visible.map((s) => s.trainerId).filter((x): x is number => x != null)
  const trainerNames = new Map((trainerIds.length ? await usersByIds(db, trainerIds) : []).map((p) => [p.id, p.firstName]))
  return c.json({
    week: ws,
    days,
    dayHours,
    promos,
    birthdays,
    published: homePublished,
    everyone,
    shifts: visible.map((s) => {
      const st = stores.get(s.storeId)!
      return {
        ...shiftOut(s, st.timezone),
        storeName: st.name,
        trainer: s.trainerId ? (trainerNames.get(s.trainerId) ?? null) : null,
        with: coworkers.filter((x) => x.s.date === s.date && x.s.storeId === s.storeId && x.s.userId !== user.id && x.s.startsAt < s.endsAt && s.startsAt < x.s.endsAt).map((x) => x.firstName),
        // The same people with their ids, for their photos (docs/profiles.md).
        withPeople: coworkers.filter((x) => x.s.date === s.date && x.s.storeId === s.storeId && x.s.userId !== user.id && x.s.startsAt < s.endsAt && s.startsAt < x.s.endsAt).map((x) => ({ id: x.s.userId, name: `${x.firstName} ${x.lastName}` })),
      }
    }),
    timeOff,
  })
})

// Your own birthday (decided by Dustin, Dec 16, 2026): month and day only; blank means it isn't shown.
meRoutes.get('/birthday', async (c) => {
  const u = await c.get('db').query.users.findFirst({ where: eq(schema.users.id, c.get('user').id) })
  return c.json({ birthday: u?.birthday ?? null })
})

meRoutes.put('/birthday', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const b = await body<{ birthday: string | null }>(c)
  const birthday = b.birthday === null || b.birthday === '' ? null : (parseBirthday(b.birthday) ?? fail(422, 'Pick a month and day.'))
  const u = (await db.query.users.findFirst({ where: eq(schema.users.id, user.id) }))!
  if (u.birthday !== birthday) {
    await db.update(schema.users).set({ birthday }).where(eq(schema.users.id, user.id))
    await audit(db, user, { action: 'update', entity: 'user', entityId: user.id, storeId: u.storeId, before: { birthday: u.birthday }, after: { birthday } })
  }
  return c.json({ birthday })
})

meRoutes.get('/time-off', async (c) => {
  const db = c.get('db')
  const rows = await db.select().from(schema.timeOff).where(eq(schema.timeOff.userId, c.get('user').id)).orderBy(desc(schema.timeOff.startDate)).limit(100)
  return c.json(rows)
})

meRoutes.get('/hours', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  if (user.storeId == null) return c.json(null)
  const store = await storeById(db, user.storeId)
  const week = c.req.query('week')
  if (!isValidDate(week)) fail(400, 'Invalid week.')
  const { rows, days } = await buildTimesheet(db, store, mondayOf(week), user.id)
  return c.json({ days, timezone: store.timezone, row: rows[0] ?? null })
})

// ---------------------------------------------------------------------------
// Manager dashboard
// ---------------------------------------------------------------------------

export const dashboardRoutes = new Hono<AppEnv>()

dashboardRoutes.get('/', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const storeId = intParam(c.req.query('storeId'), 'store')
  requireStoreWork(user, storeId)
  // An Assistant Manager covering for the store manager sees only the day-to-day work (docs/covering.md).
  const covering = !canManageStore(user, storeId)
  const off = await coveringOff(db, user, storeId)
  const store = await storeById(db, storeId)
  const settings = await loadSettings(db)
  const today = todayIn(store.timezone)
  await syncAutoFollowUps(db, [storeId])
  const [timeOff, people, followUps, raises, missed, attendance] = await Promise.all([
    db.select().from(schema.timeOff).where(and(eq(schema.timeOff.storeId, storeId), eq(schema.timeOff.status, 'pending'))).orderBy(asc(schema.timeOff.startDate)),
    db.select().from(schema.users).where(and(eq(schema.users.storeId, storeId), eq(schema.users.active, true))),
    // A store manager's own raise check is for their regional manager.
    db
      .select()
      .from(schema.followUps)
      .where(and(eq(schema.followUps.storeId, storeId), isNull(schema.followUps.doneAt), ...(user.access === 'manager' ? [eq(schema.followUps.audience, 'manager')] : [])))
      .orderBy(asc(schema.followUps.dueDate)),
    db.select().from(schema.raiseRequests).where(eq(schema.raiseRequests.storeId, storeId)).orderBy(desc(schema.raiseRequests.createdAt)).limit(10),
    missedPunches(db, store),
    db
      .select({ id: schema.attendanceFlags.id, userId: schema.attendanceFlags.userId, kind: schema.attendanceFlags.kind, date: schema.attendanceFlags.date, minutesLate: schema.attendanceFlags.minutesLate })
      .from(schema.attendanceFlags)
      .where(and(eq(schema.attendanceFlags.storeId, storeId), eq(schema.attendanceFlags.status, 'open')))
      .orderBy(desc(schema.attendanceFlags.date)),
  ])
  // Attendance flags waiting for review (a store manager's own are for the regional).
  const attendanceOpen = attendance.filter((a) => !(user.access === 'manager' && a.userId === user.id) && !off.has(a.userId))
  const names = new Map(people.map((p) => [p.id, displayName(p)]))
  const growth = people.map((p) => ({ id: p.id, name: displayName(p), role: p.role, ...growthSchedule(p, settings, today) }))
  // "On the clock" came from the tablet kiosk, which isn't the store clock (Touchpoint is, imported later), so it's left out.
  const [todayShifts, auto, adminTime] = await Promise.all([
    db.select().from(schema.shifts).where(and(eq(schema.shifts.storeId, storeId), eq(schema.shifts.date, today))).orderBy(asc(schema.shifts.startsAt)),
    db.query.autoScheduleSettings.findFirst({ where: eq(schema.autoScheduleSettings.storeId, storeId) }),
    myAdminTime(db, user.id, store, settings, today),
  ])
  return c.json({
    store,
    today,
    covering,
    timeOff: timeOff.filter((t) => !off.has(t.userId)).map((t) => ({ ...t, name: names.get(t.userId) ?? '?' })),
    // Baristas and Animals with an open raise check do their review there, so it isn't listed twice.
    reviewsDue: covering ? [] : growth.filter((g) => g.reviewDue && !(timingFor(settings.followUps, g.role)?.reviewWithCheck && followUps.some((f) => f.userId === g.id && f.kind === 'raise_check'))),
    // Raises are decided through raise checks, which show with the follow-ups.
    // Only follow-ups due within the next week; the full list is under Team → Follow-ups.
    followUps: covering ? [] : followUps.filter((f) => f.dueDate <= addDays(today, 7)).map((f) => ({ ...f, name: names.get(f.userId) ?? '?', auto: f.kind !== 'manual', due: f.dueDate <= addDays(today, settings.reviews.dueSoonDays) })),
    followUpsOpen: covering ? 0 : followUps.length,
    // Weekly suggestions about the crew (docs/team-insights.md §4).
    suggestions: covering ? { total: 0, shown: [] } : await shopSuggestions(db, store, today),
    attendanceOpen: attendanceOpen.length,
    noShowsOpen: attendanceOpen.filter((a) => a.kind === 'no_show').length,
    attendance: attendanceOpen.slice(0, 8).map((a) => ({ ...a, name: names.get(a.userId) ?? '?' })),
    autoSchedule: auto?.enabled ?? false,
    adminTime: covering ? null : adminTime,
    raiseRequests: covering ? [] : raises.map((r) => ({ ...r, name: names.get(r.userId) ?? '?' })),
    missed: missed.filter((m) => !off.has(m.userId)),
    todayShifts: todayShifts.map((s) => ({ ...shiftOut(s, store.timezone), name: names.get(s.userId) ?? '?' })),
  })
})

/** The signed-in store manager's own admin time for the dashboard, or null if they don't log it at this store. */
async function myAdminTime(db: DB, userId: number, store: typeof schema.stores.$inferSelect, settings: Settings, today: string) {
  const me = (await usersByIds(db, [userId]))[0]
  if (!me?.active || me.storeId !== store.id || me.role == null || !settings.adminTime.roles.includes(me.role)) return null
  const thisWeek = mondayOf(today)
  const [now, last, open] = await Promise.all([
    adminWeek(db, me, store, thisWeek, settings),
    adminWeek(db, me, store, addDays(thisWeek, -7), settings),
    db.query.adminTime.findFirst({ where: and(eq(schema.adminTime.userId, me.id), isNull(schema.adminTime.outAt), isNull(schema.adminTime.deletedAt)), orderBy: desc(schema.adminTime.inAt) }),
  ])
  return {
    clockedIn: open && open.date === today ? { since: open.inAt, note: open.note } : null,
    forgotten: open && open.date !== today ? { date: open.date, inAt: open.inAt } : null,
    weekMinutes: now.totals.adminMinutes,
    lastWeek: { week: last.week, minutes: last.totals.adminMinutes, status: last.status },
  }
}

// ---------------------------------------------------------------------------
// Regional overview (Phase 4 adds sales data; for now: open items per store)
// ---------------------------------------------------------------------------

dashboardRoutes.get('/regional', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  requireAccess(user, 'admin', 'regional')
  const ids = await myManagedStoreIds(db, user)
  const stores = (await allStores(db)).filter((s) => ids.includes(s.id))
  const settings = await loadSettings(db)
  // Every store's numbers come from a few queries for all stores together, not a few per store.
  const monday = mondayOf(todayIn('America/Chicago'))
  const [timeOff, people, raises, followUps, allWeeks, allShifts, missed, alerts] = await Promise.all([
    db.select().from(schema.timeOff).where(and(inArray(schema.timeOff.storeId, ids), eq(schema.timeOff.status, 'pending'))),
    db.select().from(schema.users).where(and(inArray(schema.users.storeId, ids), eq(schema.users.active, true))),
    db.select().from(schema.raiseRequests).where(and(inArray(schema.raiseRequests.storeId, ids), inArray(schema.raiseRequests.status, ['pending', 'awaiting_admin']))),
    db.select().from(schema.followUps).where(and(inArray(schema.followUps.storeId, ids), isNull(schema.followUps.doneAt))),
    // One query for every store's weeks (deadlines and on-time rate), not one per store.
    db.select().from(schema.weeks).where(and(inArray(schema.weeks.storeId, ids), gte(schema.weeks.weekStart, addDays(monday, -56)))),
    // A day of slack each side in case a store's time zone puts it in a different week.
    db.select().from(schema.shifts).where(and(inArray(schema.shifts.storeId, ids), gte(schema.shifts.date, addDays(monday, -1)), lte(schema.shifts.date, addDays(monday, 7)))),
    missedPunchesByStore(db, stores),
    // Regional updates (hours, holidays, promos) in the last 30 days: open ones and how fast they were acknowledged.
    db.select().from(schema.storeAlerts).where(and(inArray(schema.storeAlerts.storeId, ids), gte(schema.storeAlerts.createdAt, Date.now() - 30 * 86_400_000))),
  ])
  // Sales and labor % (Dec 17, 2026): this week's projected sales against the schedule, and last week as it happened
  // (Touchpoint timecards and sales). One store at a time in parallel; each reads only its own rows.
  const autoRows = await db.select().from(schema.autoScheduleSettings).where(inArray(schema.autoScheduleSettings.storeId, ids))
  const money = new Map(
    await Promise.all(
      stores.map(async (s) => {
        const ws = mondayOf(todayIn(s.timezone))
        const last = addDays(ws, -7)
        const [proj, data] = await Promise.all([projectedWeek(db, s.id, weekDays(ws)), loadShopData(db, s, last, addDays(last, 5))])
        const t = totals(data.sales, data.cashiers, data.clock, data.wages, last, addDays(last, 5))
        const rules = autoRules(autoRows.find((r) => r.storeId === s.id)?.rules)
        return [s.id, { projectedSalesCents: proj.weekCents, lastWeekLaborPct: t.clockDays >= 3 ? t.laborPct : null, laborTargetPct: rules.laborTargetOn ? rules.laborTargetPct : settings.shopGrades.laborTargetPct }] as const
      }),
    ),
  )
  const out = []
  for (const s of stores) {
    const today = todayIn(s.timezone)
    const ws = mondayOf(today)
    const team = people.filter((p) => p.storeId === s.id)
    const laborCostCents = allShifts
      .filter((x) => x.storeId === s.id && x.date >= ws && x.date <= addDays(ws, 5))
      .reduce((a, x) => a + (x.segments.reduce((b, y) => b + y.minutes, 0) / 60) * (team.find((p) => p.id === x.userId)?.wageCents ?? 0), 0)
    const m = money.get(s.id)
    const growth = team.map((p) => growthSchedule(p, settings, today))
    const weekShifts = allShifts.filter((x) => x.storeId === s.id && x.date >= ws && x.date <= addDays(ws, 5))
    const myAlerts = alerts.filter((a) => a.storeId === s.id)
    const ackHours = myAlerts.filter((a) => a.acknowledgedAt).map((a) => (a.acknowledgedAt! - a.createdAt) / 3_600_000)
    const myWeeks = allWeeks.filter((w) => w.storeId === s.id)
    const deadlines = deadlineStatus(myWeeks.filter((w) => w.weekStart >= ws).map((w) => ({ week: w.weekStart, firstPublishedAt: w.firstPublishedAt })), Date.now(), today, settings.scheduling, s.timezone, settings.scheduling.weeksAhead)
    // On-time publishing over the last 8 weeks whose deadline has passed (the full numbers belong to the shop report).
    const recent = Array.from({ length: 8 }, (_, i) => addDays(ws, 7 - i * 7)).filter((w) => publishDeadline(w, settings.scheduling, s.timezone).at < Date.now())
    const recentWeeks = myWeeks.filter((w) => recent.includes(w.weekStart))
    // Weeks with no row at all predate the store's use of Crew, so they aren't counted.
    const counted = recent.filter((w) => recentWeeks.some((x) => x.weekStart === w))
    const onTime = counted.filter((w) => publishedOnTime(recentWeeks.find((x) => x.weekStart === w)?.firstPublishedAt ?? null, publishDeadline(w, settings.scheduling, s.timezone))).length
    const manager = team.find((p) => p.access === 'manager')
    out.push({
      id: s.id,
      name: s.name,
      manager: manager ? displayName(manager) : null,
      teamSize: team.length,
      scheduledMinutes: weekShifts.reduce((a, x) => a + x.segments.reduce((b, y) => b + y.minutes, 0), 0),
      laborCostCents,
      projectedSalesCents: m?.projectedSalesCents ?? null,
      laborPct: laborPct(laborCostCents, m?.projectedSalesCents ?? null),
      lastWeekLaborPct: m?.lastWeekLaborPct ?? null,
      laborTargetPct: m?.laborTargetPct ?? null,
      schedulesOverdue: deadlines.overdue.length,
      nextDue: deadlines.next ? { week: deadlines.next.week, at: deadlines.next.at, urgent: deadlines.next.urgent } : null,
      publishedOnTime: { onTime, weeks: counted.length },
      timeOffPending: timeOff.filter((t) => t.storeId === s.id).length,
      reviewsDue: growth.filter((g) => g.reviewDue).length,
      // Raise checks waiting on the store manager, and the store manager's own (waiting on the regional).
      raisesDue: followUps.filter((f) => f.storeId === s.id && f.kind === 'raise_check' && f.audience === 'manager' && f.dueDate <= addDays(today, settings.reviews.dueSoonDays)).length,
      managerRaiseCheck: (() => {
        const f = followUps.find((x) => x.storeId === s.id && x.kind === 'raise_check' && x.audience === 'regional' && x.dueDate <= addDays(today, settings.reviews.dueSoonDays))
        const p = f && team.find((x) => x.id === f.userId)
        return f ? { id: f.id, name: p ? displayName(p) : '?', dueDate: f.dueDate } : null
      })(),
      raiseRequests: raises.filter((r) => r.storeId === s.id).length,
      followUpsDue: followUps.filter((f) => f.storeId === s.id && f.audience === 'manager' && f.dueDate <= addDays(today, settings.reviews.dueSoonDays)).length,
      missedPunches: missed.get(s.id)?.length ?? 0,
      updatesUnread: myAlerts.filter((a) => !a.acknowledgedAt).length,
      updatesAckHours: ackHours.length ? Math.round((ackHours.reduce((a, b) => a + b, 0) / ackHours.length) * 10) / 10 : null,
    })
  }
  return c.json(out)
})

// ---------------------------------------------------------------------------
// Admin: settings, stores, audit log, text log
// ---------------------------------------------------------------------------

export const adminRoutes = new Hono<AppEnv>()

// Rules and the audit log are for Regional Managers and Admins (only Admins change rules).
adminRoutes.get('/settings', async (c) => {
  requireAccess(c.get('user'), 'admin', 'regional')
  return c.json({ settings: await loadSettings(c.get('db')), defaults: DEFAULT_SETTINGS })
})

adminRoutes.put('/settings', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  requireAccess(user, 'admin')
  const b = await body<Record<string, Record<string, unknown>>>(c)
  const before = await loadSettings(db)
  for (const [key, val] of Object.entries(b)) {
    if (!(key in DEFAULT_SETTINGS) || typeof val !== 'object' || val === null) fail(422, `Unknown setting: ${key}`)
    if (key === 'bonus') continue // saved through /bonus/settings (teams don't fit the checks below)
    const defaults = DEFAULT_SETTINGS[key as keyof typeof DEFAULT_SETTINGS] as Record<string, unknown>
    // Station caps (shared/shopLayout.ts): whole people, 1 to 10.
    if (key === 'stationCaps') for (const v of Object.values(val)) if (!Number.isInteger(v) || (v as number) < 1 || (v as number) > STATION_CAP_MAX) fail(422, `Most people at a position must be 1 to ${STATION_CAP_MAX}.`)
    const clean: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(val)) {
      if (!(k in defaults)) fail(422, `Unknown setting: ${key}.${k}`)
      const t = typeof defaults[k]
      if (v === null && defaults[k] === null) clean[k] = null
      else if (v === null && (k === 'minutesBeforeOpen' || k === 'minutesAfterClose')) clean[k] = null
      else if (t === 'number' || defaults[k] === null) {
        if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) fail(422, `${k} must be a positive number.`)
        clean[k] = v
      } else if (t === 'boolean') clean[k] = !!v
      else if (Array.isArray(defaults[k])) {
        // Threshold bands, e.g. shopReport.timeOffAnswerDays = [2, 4]
        const d = defaults[k] as unknown[]
        if (!Array.isArray(v) || v.length !== d.length || v.some((x) => typeof x !== 'number' || !Number.isFinite(x) || x < 0)) fail(422, `${k} must be ${d.length} positive numbers.`)
        clean[k] = v
      } else if (t === 'object' && Object.values(defaults[k] as object).every((x) => x === null || typeof x === 'number')) {
        // A flat map of amounts, e.g. approvals.startingWageCents = { barista: 1200, animal: null }
        const d = defaults[k] as Record<string, unknown>
        if (typeof v !== 'object' || v === null || Array.isArray(v)) fail(422, `${k} must be a set of amounts.`)
        const out: Record<string, number | null> = {}
        for (const [kk, vv] of Object.entries(v as Record<string, unknown>)) {
          if (!(kk in d)) fail(422, `Unknown setting: ${key}.${k}.${kk}`)
          if (vv !== null && (typeof vv !== 'number' || !Number.isInteger(vv) || vv < 0 || vv > 10_000)) fail(422, `${k}.${kk} must be ${k.endsWith('Cents') ? 'an amount in cents' : 'a whole number, 0 or more'}.`)
          out[kk] = vv as number | null
        }
        clean[k] = { ...d, ...out }
      }
    }
    await db.insert(schema.settings).values({ key, value: { ...(before[key as keyof typeof before] as object), ...clean } }).onConflictDoUpdate({ target: schema.settings.key, set: { value: { ...(before[key as keyof typeof before] as object), ...clean } } })
  }
  await audit(db, user, { action: 'update', entity: 'settings', before, after: await loadSettings(db) })
  return c.json({ ok: true })
})

adminRoutes.get('/stores', async (c) => {
  const db = c.get('db')
  const stores = await allStores(db)
  const regional = await db.select({ r: schema.regionalStores, u: schema.users }).from(schema.regionalStores).innerJoin(schema.users, eq(schema.users.id, schema.regionalStores.userId))
  return c.json(stores.map((s) => ({ ...s, regionals: regional.filter((r) => r.r.storeId === s.id).map((r) => ({ id: r.u.id, name: displayName(r.u) })) })))
})

adminRoutes.patch('/stores/:id', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  requireAccess(user, 'admin')
  const s = await storeById(db, intParam(c.req.param('id')))
  const b = await body<Partial<typeof s>>(c)
  const patch: Partial<typeof s> = {}
  for (const k of ['name', 'address', 'phone', 'timezone'] as const) if (typeof b[k] === 'string') patch[k] = (b[k] as string).trim()
  // Store hours are set on the store calendar (/calendar/hours), not here.
  await db.update(schema.stores).set(patch).where(eq(schema.stores.id, s.id))
  await audit(db, user, { action: 'update', entity: 'store', entityId: s.id, storeId: s.id, before: s, after: patch })
  return c.json({ ok: true })
})

adminRoutes.get('/audit', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  requireAccess(user, 'admin', 'regional')
  const ids = await myManagedStoreIds(db, user)
  const storeId = c.req.query('storeId')
  const where = storeId ? (requireManager(user, Number(storeId)), eq(schema.auditLog.storeId, Number(storeId))) : user.access === 'admin' ? undefined : inArray(schema.auditLog.storeId, ids)
  const rows = await db.select().from(schema.auditLog).where(where).orderBy(desc(schema.auditLog.at)).limit(300)
  const people = new Map((await usersByIds(db, [...new Set(rows.flatMap((r) => [r.actorId ?? 0, r.entity === 'user' ? Number(r.entityId) : 0]).filter(Boolean))])).map((u) => [u.id, displayName(u)]))
  return c.json(rows.map((r) => ({ ...r, actorName: r.actorId ? (people.get(r.actorId) ?? '?') : 'System', subjectName: r.entity === 'user' ? (people.get(Number(r.entityId)) ?? null) : null })))
})

adminRoutes.get('/notifications', async (c) => {
  const db = c.get('db')
  requireAccess(c.get('user'), 'admin')
  const rows = await db.select({ n: schema.notifications, u: schema.users }).from(schema.notifications).innerJoin(schema.users, eq(schema.users.id, schema.notifications.userId)).orderBy(desc(schema.notifications.createdAt)).limit(200)
  return c.json(rows.map((r) => ({ ...r.n, name: displayName(r.u), phone: r.u.phone })))
})

// ---------------------------------------------------------------------------
// When I Work team import (open question 10: real export format unknown, so columns match loosely)
// ---------------------------------------------------------------------------

// Edit these lists to match the real When I Work export.
export const TEAM_COLUMNS: Record<string, string[]> = {
  firstName: ['first name', 'firstname', 'first'],
  lastName: ['last name', 'lastname', 'last', 'surname'],
  fullName: ['name', 'employee', 'employee name', 'full name'],
  phone: ['phone', 'mobile', 'mobile phone', 'cell', 'phone number'],
  role: ['role', 'position', 'positions', 'job title', 'title'],
  wage: ['wage', 'hourly rate', 'base hourly rate', 'pay rate', 'rate'],
  hireDate: ['hire date', 'hired', 'start date', 'hire_date'],
}

export function mapColumns(header: string[], spec: Record<string, string[]>) {
  const norm = header.map((h) => h.trim().toLowerCase().replace(/[_\s]+/g, ' '))
  const map: Record<string, number> = {}
  for (const [field, names] of Object.entries(spec)) {
    const i = norm.findIndex((h) => names.includes(h))
    if (i >= 0) map[field] = i
  }
  return map
}

function parseRole(s: string): Role | null {
  const n = s.trim().toLowerCase().replace(/[\s-]+/g, '_')
  if ((ROLES as readonly string[]).includes(n)) return n as Role
  if (n.includes('assistant')) return 'assistant_manager'
  if (n.includes('manager')) return 'manager'
  if (n.includes('shift')) return 'shift_leader'
  if (n.includes('train')) return 'trainee'
  if (n.includes('animal')) return 'animal'
  if (n.includes('barista')) return 'barista'
  return null
}

function parseLooseDate(s: string): string | null {
  const t = s.trim()
  if (isValidDate(t)) return t
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(t)
  if (!m) return null
  const y = m[3].length === 2 ? `20${m[3]}` : m[3]
  const d = `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`
  return isValidDate(d) ? d : null
}

export const importRoutes = new Hono<AppEnv>()

importRoutes.post('/team', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  requireAccess(user, 'admin') // a one-time setup job for admins (Dustin, Dec 17, 2026)
  const b = await body<{ storeId: number; csv: string; commit?: boolean }>(c)
  const storeId = intParam(String(b.storeId), 'store')
  requireManager(user, storeId)
  const rows = parseCsv(String(b.csv ?? ''))
  if (rows.length < 2) fail(422, 'Paste a header row and at least one person.')
  const map = mapColumns(rows[0], TEAM_COLUMNS)
  if (map.phone == null || (map.firstName == null && map.fullName == null)) fail(422, 'Need at least a name column and a phone column.')
  const existing = new Map((await db.select().from(schema.users)).map((u) => [u.phone, u]))
  const preview = rows.slice(1).map((r, i) => {
    const full = map.fullName != null ? r[map.fullName]?.trim() ?? '' : ''
    const firstName = map.firstName != null ? r[map.firstName]?.trim() : full.split(/\s+/)[0]
    const lastName = map.lastName != null ? r[map.lastName]?.trim() : full.split(/\s+/).slice(1).join(' ')
    const phone = normalizePhone(r[map.phone] ?? '')
    const role = map.role != null ? parseRole(r[map.role] ?? '') : null
    const wageNum = map.wage != null ? Number(String(r[map.wage] ?? '').replace(/[$,]/g, '')) : NaN
    const hireDate = map.hireDate != null ? parseLooseDate(r[map.hireDate] ?? '') : null
    const problems: string[] = []
    if (!firstName || !lastName) problems.push('missing name')
    if (!phone) problems.push('bad phone')
    else if (existing.has(phone)) problems.push(`already in Crew (${displayName(existing.get(phone)!)})`)
    return { line: i + 2, firstName, lastName, phone, role: role ?? 'barista', wageCents: Number.isFinite(wageNum) && wageNum > 0 ? Math.round(wageNum * 100) : null, hireDate, problems }
  })
  const good = preview.filter((p) => p.problems.length === 0)
  if (!b.commit) return c.json({ columns: Object.fromEntries(Object.entries(map).map(([k, i]) => [k, rows[0][i]])), rows: preview, ready: good.length })
  const now = Date.now()
  for (const p of good) {
    const [u] = await db
      .insert(schema.users)
      .values({ firstName: p.firstName!, lastName: p.lastName!, phone: p.phone!, role: p.role, access: p.role === 'manager' ? 'manager' : 'crew', storeId, wageCents: p.wageCents, hireDate: p.hireDate ?? todayIn('America/Chicago'), createdAt: now })
      .returning()
    await audit(db, user, { action: 'import', entity: 'user', entityId: u.id, storeId, after: { ...u, pinHash: undefined }, reason: 'When I Work import' })
  }
  return c.json({ imported: good.length, skipped: preview.length - good.length })
})

export { utcToZoned }
