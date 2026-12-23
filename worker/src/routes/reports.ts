// Manager report: trainee time and turnover per Store Manager. Regional managers (their stores) and admins only;
// store managers don't see it (it's about them).
import { Hono } from 'hono'
import { inArray, min } from 'drizzle-orm'
import * as schema from '../db/schema'
import { allStores, displayName, fail, loadSettings, myManagedStoreIds, pickStores, type AppEnv } from '../lib/core'
import { shopReportFacts } from '../lib/shopReport'
import { shopGrades } from '../lib/shopGrades'
import { management, measureAverages, shopRecs, strengths, topRecs, trendsOf } from '../../../shared/ownerReport'
import { audit } from '../lib/core'
import { reportPeriods, reportPeriodsOrUsual } from '../lib/reportPeriods'
import { laborReport } from '../lib/laborReport'
import { eventsReport } from '../lib/eventsReport'
import { callouts, followThroughRecs, managerRecs, topReportRecs, worstDay, type FollowThrough } from '../../../shared/reportRecs'
import { and, gte, lte, ne, eq } from 'drizzle-orm'
import { loadShopData } from '../lib/storeData'
import { localShifts } from '../../../shared/labor'
import { daysBetween, mondayOf, utcToZoned, weekdayIndex, zonedToUtc } from '../../../shared/dates'
import { EVALUATIONS_SINCE, regionalRecs, regionalRow } from '../../../shared/regionalStats'
import { isPayday } from '../../../shared/payroll'
import type { DateRange } from '../../../shared/reportRange'

import { needsAttention, score, summaryText } from '../../../shared/shopReport'
import { EARLY_LEAVER_DAYS, averages, managerRows, type StatPerson } from '../../../shared/managerStats'
import { addDays, fmtDateLong, isValidDate, todayIn } from '../../../shared/dates'

export const reportRoutes = new Hono<AppEnv>()

reportRoutes.get('/managers', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  if (user.access !== 'admin' && user.access !== 'regional') fail(403, 'Regional managers and admins only.')
  const months = [3, 6, 12].includes(Number(c.req.query('months'))) ? Number(c.req.query('months')) : 12
  const ids = await myManagedStoreIds(db, user)
  const p = reportPeriods((k) => c.req.query(k))
  // A chosen period (Reports dates), else the last 3, 6 or 12 months.
  const today = p.range?.to ?? todayIn('America/Chicago')
  const from = p.range?.from ?? addDays(today, -Math.round(months * 30.4))
  if (!ids.length) return c.json({ months, from, to: today, rows: [], averages: averages([]), stores: [], recs: [], compare: null, names: p.names })

  const [stores, users, stints] = await Promise.all([
    allStores(db),
    db.select().from(schema.users).where(inArray(schema.users.storeId, ids)),
    db.select().from(schema.storeManagers).where(inArray(schema.storeManagers.storeId, ids)),
  ])
  // By store, not by person: D1 allows at most 100 values in one query.
  const changes = await db.select().from(schema.roleChanges).where(inArray(schema.roleChanges.storeId, ids))
  const training = (await db.select().from(schema.trainingEntries).where(inArray(schema.trainingEntries.storeId, ids))).map((x) => ({ userId: x.userId, kind: x.kind, item: x.item, result: x.result, date: x.date }))
  const managerIds = [...new Set(stints.map((s) => s.userId))]
  const managers = managerIds.length ? await db.select().from(schema.users).where(inArray(schema.users.id, managerIds)) : []
  const name = new Map(managers.map((m) => [m.id, displayName(m)]))

  const people: StatPerson[] = users.map((u) => ({
    id: u.id,
    name: displayName(u),
    storeId: u.storeId!,
    role: u.role,
    access: u.access,
    hireDate: u.hireDate,
    // Deactivated with no last day on record: unknown, left out of turnover.
    leftDate: u.active ? null : u.leftDate,
    leftReason: u.active ? null : u.leftReason,
  }))
  const rows = managerRows(
    stints.map((s) => ({ ...s, name: name.get(s.userId) ?? '?' })),
    people,
    changes.map((x) => ({ userId: x.userId, fromRole: x.fromRole, toRole: x.toRole, date: x.date })),
    from,
    today,
    today,
    training,
  ).sort((a, b) => Number(b.current) - Number(a.current) || a.manager.localeCompare(b.manager))
  const storeName = new Map(stores.map((s) => [s.id, s.name]))
  // By store: the whole period at each store, whoever was manager (requested by Dustin, Dec 16, 2026).
  const byStore = managerRows(
    ids.map((id) => ({ storeId: id, userId: 0, name: stints.filter((s) => s.storeId === id && s.endDate == null).map((s) => name.get(s.userId) ?? '?').join(', ') || 'No manager', startDate: from, endDate: null })),
    people,
    changes.map((x) => ({ userId: x.userId, fromRole: x.fromRole, toRole: x.toRole, date: x.date })),
    from,
    today,
    today,
    training,
  ).sort((a, b) => (storeName.get(a.storeId) ?? '').localeCompare(storeName.get(b.storeId) ?? ''))
  // A shop selection narrows the rows; the averages they're compared with still count all the viewer's shops.
  const shown = new Set(pickStores(ids.map((id) => ({ id })), c.req.query('storeIds')).map((s) => s.id))
  // The compare period, by store, for side-by-side numbers.
  const compare = p.compare
    ? (() => {
        const cmp = managerRows(
          ids.map((id) => ({ storeId: id, userId: 0, name: '', startDate: p.compare!.from, endDate: null })),
          people,
          changes.map((x) => ({ userId: x.userId, fromRole: x.fromRole, toRole: x.toRole, date: x.date })),
          p.compare!.from,
          p.compare!.to,
          p.compare!.to,
          training,
        )
        return { from: p.compare!.from, to: p.compare!.to, averages: averages(cmp), stores: cmp.filter((r) => shown.has(r.storeId)).map((r) => ({ ...r, store: storeName.get(r.storeId) ?? '?' })) }
      })()
    : null
  const shownStores = byStore.filter((r) => shown.has(r.storeId)).map((r) => ({ ...r, store: storeName.get(r.storeId) ?? '?' }))
  // Follow-through over the period (Dec 17, 2026): counts only, never what was written.
  const shownIds = ids.filter((id) => shown.has(id))
  const [revs, notes, fus] = shownIds.length
    ? await Promise.all([
        db.select({ storeId: schema.reviews.storeId, date: schema.reviews.date }).from(schema.reviews).where(inArray(schema.reviews.storeId, shownIds)),
        db.select({ storeId: schema.coachingNotes.storeId, date: schema.coachingNotes.date, kind: schema.coachingNotes.kind }).from(schema.coachingNotes).where(inArray(schema.coachingNotes.storeId, shownIds)),
        db.select({ storeId: schema.followUps.storeId, kind: schema.followUps.kind, decision: schema.followUps.decision, dueDate: schema.followUps.dueDate, doneAt: schema.followUps.doneAt, audience: schema.followUps.audience }).from(schema.followUps).where(inArray(schema.followUps.storeId, shownIds)),
      ])
    : [[], [], []]
  const tzOf = new Map(stores.map((s) => [s.id, s.timezone]))
  const follow = (a: string, b: string): FollowThrough[] =>
    shownIds.map((id) => {
      const tz = tzOf.get(id) ?? 'America/Chicago'
      const done = fus.filter((f) => f.storeId === id && f.doneAt != null && f.audience === 'manager').map((f) => ({ ...f, doneDate: utcToZoned(f.doneAt!, tz).date })).filter((f) => f.doneDate >= a && f.doneDate <= b)
      const n = notes.filter((x) => x.storeId === id && x.date >= a && x.date <= b)
      const checks = done.filter((f) => f.kind === 'raise_check')
      return {
        store: storeName.get(id) ?? '?',
        reviews: revs.filter((r) => r.storeId === id && r.date >= a && r.date <= b).length,
        coaching: n.filter((x) => x.kind === 'coaching').length,
        warnings: n.filter((x) => x.kind !== 'coaching').length,
        raiseDecided: checks.filter((f) => f.decision && f.decision !== 'wait').length,
        raiseWaited: checks.filter((f) => f.decision === 'wait').length,
        followUpsDone: done.length,
        followUpsOnTime: done.filter((f) => f.doneDate <= f.dueDate).length,
      }
    })
  const followThrough = { now: follow(from, today), before: p.compare ? follow(p.compare.from, p.compare.to) : null }
  return c.json({
    followThrough,
    months,
    from,
    to: today,
    names: p.names,
    compare,
    recs: topReportRecs([...managerRecs(shownStores, averages(rows), compare ? { rows: compare.stores, names: p.names } : undefined), ...followThroughRecs(followThrough.now)]),
    rows: rows.filter((r) => shown.has(r.storeId)).map((r) => ({ ...r, store: storeName.get(r.storeId) ?? '?' })),
    stores: byStore.filter((r) => shown.has(r.storeId)).map((r) => ({ ...r, store: storeName.get(r.storeId) ?? '?' })),
    averages: averages(rows),
    noManager: ids.filter((id) => shown.has(id) && !stints.some((s) => s.storeId === id && s.endDate == null)).map((id) => storeName.get(id) ?? '?'),
  })
})

// ---------------------------------------------------------------------------
// Shop report (docs/shop-report.md): each store's scorecard. Regional managers (their stores) and admins only.
// ---------------------------------------------------------------------------

reportRoutes.get('/shops', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  if (user.access !== 'admin' && user.access !== 'regional') fail(403, 'Regional managers and admins only.')
  const ids = new Set(await myManagedStoreIds(db, user))
  const stores = pickStores((await allStores(db)).filter((s) => ids.has(s.id)), c.req.query('storeIds'))
  const rows = await shopReportFacts(db, stores)
  const settings = await loadSettings(db)
  return c.json({
    today: todayIn('America/Chicago'),
    stores: rows.map((r) => ({ ...r, score: score(r.checks) })),
    attention: needsAttention(rows),
    summary: summaryText(rows.map((r) => ({ ...r, newToCrew: r.facts.newToCrew })), `${displayName(user)} · ${fmtDateLong(todayIn('America/Chicago'))}`),
    thresholds: settings.shopReport,
  })
})

// Shop grades (docs/shop-grades.md): A–F per shop and area. Regional managers (their stores) and admins only.
reportRoutes.get('/grades', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  if (user.access !== 'admin' && user.access !== 'regional') fail(403, 'Regional managers and admins only.')
  const ids = new Set(await myManagedStoreIds(db, user))
  const stores = (await allStores(db)).filter((s) => ids.has(s.id) && s.kind !== 'hq')
  const p = reportPeriods((k) => c.req.query(k))
  const g = await shopGrades(db, stores, { range: p.range, compare: p.compare })
  const name = new Map(stores.map((s) => [s.id, s.name]))
  return c.json({ ...g, shops: g.shops.map((s) => ({ ...s, store: name.get(s.storeId) ?? '?' })).sort((a, b) => (b.score ?? -1) - (a.score ?? -1)) })
})

// Owner reports (docs/owner-reports.md): the picked shops, graded across all the viewer's shops, with trends,
// recommendations and the upper-management lists. Regional managers (their shops) and admins only.
reportRoutes.get('/owner', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  if (user.access !== 'admin' && user.access !== 'regional') fail(403, 'Regional managers and admins only.')
  const ids = new Set(await myManagedStoreIds(db, user))
  const stores = (await allStores(db)).filter((s) => ids.has(s.id) && s.kind === 'store')
  const picked = (c.req.query('storeIds') ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0)
  if (picked.some((id) => !stores.some((s) => s.id === id))) fail(403, "You can only report on your own shops.")
  const p = reportPeriods((k) => c.req.query(k))
  const g = await shopGrades(db, stores, { extras: true, range: p.range, compare: p.compare })
  const name = new Map(stores.map((s) => [s.id, s.name]))
  const all = g.shops.map((s) => ({ ...s, store: name.get(s.storeId) ?? '?' }))
  const averages = measureAverages(all.filter((s) => !s.isNew))
  // "Other shops" in a shop's recommendations leaves the shop itself out.
  const others = (id: number) => measureAverages(all.filter((s) => !s.isNew && s.storeId !== id))
  const chosen = (picked.length ? all.filter((s) => picked.includes(s.storeId)) : all).sort((a, b) => (b.score ?? -1) - (a.score ?? -1))
  const shops = chosen.map((s) => {
    const e = g.extras.get(s.storeId)
    return { ...s, extras: e ?? null, trends: e ? trendsOf(e) : [], recs: shopRecs(s, e, others(s.storeId), g.settings, p.names), strengths: strengths(s) }
  })
  const recs = topRecs(shops.flatMap((s) => s.recs))
  return c.json({
    range: g.range,
    prevRange: g.prevRange,
    names: p.names,
    live: g.range.to >= addDays(todayIn('America/Chicago'), -14),
    allShops: stores.map((s) => ({ id: s.id, name: s.name })),
    picked: shops.map((s) => s.storeId),
    averages,
    weights: g.settings.weights,
    shops,
    recs,
    management: management(chosen, g.extras, p.names),
  })
})

// Labor (Reports → Labor, Dec 17, 2026): schedule vs actual, overtime, hours against what people want, pay against the
// role wages, raises. Regional managers (their shops) and admins only.
reportRoutes.get('/labor', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  if (user.access !== 'admin' && user.access !== 'regional') fail(403, 'Regional managers and admins only.')
  const ids = new Set(await myManagedStoreIds(db, user))
  const stores = pickStores((await allStores(db)).filter((s) => ids.has(s.id)), c.req.query('storeIds'))
  const p = reportPeriodsOrUsual((k) => c.req.query(k))
  const r = await laborReport(db, stores, p.range, p.compare, await loadSettings(db), p.names.now)
  return c.json({ range: p.range, compare: p.compare, names: p.names, ...r })
})

// Promos & hours (Reports → Promos & hours, Dec 17, 2026): promo days, holidays and special hours against a typical
// day, and each shop's opening and closing hours. Regional managers (their shops) and admins only.
reportRoutes.get('/events', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  if (user.access !== 'admin' && user.access !== 'regional') fail(403, 'Regional managers and admins only.')
  const ids = new Set(await myManagedStoreIds(db, user))
  const stores = pickStores((await allStores(db)).filter((s) => ids.has(s.id)), c.req.query('storeIds'))
  const p = reportPeriodsOrUsual((k) => c.req.query(k))
  return c.json({ range: p.range, names: p.names, ...(await eventsReport(db, stores, p.range)) })
})

// Call-outs and swaps by weekday (Shops tab, Dec 17, 2026): no clock-ins and late clock-ins (not disregarded) and
// approved swaps, per weekday, against shifts on days with timecards; shifts by open / mid / close.
reportRoutes.get('/callouts', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  if (user.access !== 'admin' && user.access !== 'regional') fail(403, 'Regional managers and admins only.')
  const ids = new Set(await myManagedStoreIds(db, user))
  const stores = pickStores((await allStores(db)).filter((s) => ids.has(s.id)), c.req.query('storeIds'))
  const p = reportPeriodsOrUsual((k) => c.req.query(k))
  const { from, to } = p.range
  const sid = stores.map((s) => s.id)
  const [flags, swaps] = sid.length
    ? await Promise.all([
        db.select({ storeId: schema.attendanceFlags.storeId, date: schema.attendanceFlags.date, kind: schema.attendanceFlags.kind, scheduledAt: schema.attendanceFlags.scheduledAt }).from(schema.attendanceFlags).where(and(inArray(schema.attendanceFlags.storeId, sid), gte(schema.attendanceFlags.date, from), lte(schema.attendanceFlags.date, to), ne(schema.attendanceFlags.status, 'disregarded'))),
        db.select({ storeId: schema.shiftRequests.storeId, startsAt: schema.shiftRequests.startsAt }).from(schema.shiftRequests).where(and(inArray(schema.shiftRequests.storeId, sid), eq(schema.shiftRequests.status, 'approved'), gte(schema.shiftRequests.startsAt, zonedToUtc(from, 0, 'America/Chicago') - 86_400_000), lte(schema.shiftRequests.startsAt, zonedToUtc(to, 1440, 'America/Chicago') + 86_400_000))),
      ])
    : [[], []]
  const shops = []
  for (const s of stores) {
    const data = await loadShopData(db, s, from, to)
    const clockDays = new Set(data.clock.map((x) => x.date))
    const sh = localShifts(data.shifts, s.timezone).map((x) => ({ date: x.date, weekday: weekdayIndex(x.date), startMin: x.startMin, checked: clockDays.has(x.date) }))
    const sw = swaps
      .filter((x) => x.storeId === s.id)
      .map((x) => utcToZoned(x.startsAt, s.timezone))
      .filter((z) => z.date >= from && z.date <= to)
      .map((z) => ({ weekday: weekdayIndex(z.date), startMin: z.minutes }))
    const r = callouts(sh, flags.filter((f) => f.storeId === s.id).map((f) => ({ weekday: weekdayIndex(f.date), kind: f.kind, startMin: utcToZoned(f.scheduledAt, s.timezone).minutes })), sw)
    shops.push({ storeId: s.id, store: s.name, ...r, worst: worstDay(r.rows)?.weekday ?? null })
  }
  return c.json({ range: p.range, names: p.names, shops })
})

/**
 * Regional manager report (Dustin, Dec 21, 2026; docs/owner.md §4): per regional manager, their shops' grades,
 * evaluations done, how fast they decide raises and approve admin time, late schedules and payroll at their shops,
 * people hired and lost, and the bench. Admins and the owner only: regionals don't see the report about themselves.
 */
reportRoutes.get('/regionals', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  if (user.access !== 'admin') fail(403, 'Admins and the owner only.')
  const p = reportPeriodsOrUsual((k) => c.req.query(k))
  const today = todayIn('America/Chicago')
  const now = Date.now()
  const settings = await loadSettings(db)
  const stores = await allStores(db)
  const regionals = (await db.select().from(schema.users).where(and(eq(schema.users.access, 'regional'), eq(schema.users.active, true)))).sort((a, b) => a.firstName.localeCompare(b.firstName))
  const links = await db.select().from(schema.regionalStores)
  const storeIds = new Set(stores.map((s) => s.id))
  const shopsOf = new Map(regionals.map((r) => [r.id, links.filter((l) => l.userId === r.id && storeIds.has(l.storeId)).map((l) => l.storeId)]))
  const covered = stores.filter((s) => [...shopsOf.values()].some((ids) => ids.includes(s.id)))
  const firstWeeks = new Map((await db.select({ storeId: schema.weeks.storeId, first: min(schema.weeks.weekStart) }).from(schema.weeks).groupBy(schema.weeks.storeId)).map((w) => [w.storeId, w.first]))
  // Schedules, payroll and evaluations are only expected of a shop once it's on Crew.
  const onCrew = (storeId: number, date: string) => (firstWeeks.get(storeId) ?? '9999') <= date
  const [grades, evals, raises, adminWeeks, late, payLate, people] = await Promise.all([
    covered.length ? shopGrades(db, covered, { range: p.range, compare: p.compare }) : { shops: [] },
    db.select().from(schema.shopEvaluations).where(gte(schema.shopEvaluations.visitDate, `${(p.compare.from < p.range.from ? p.compare.from : p.range.from).slice(0, 7)}-01`)),
    db.select().from(schema.raiseRequests),
    db.select().from(schema.adminTimeWeeks),
    db.select().from(schema.scheduleNotices).where(eq(schema.scheduleNotices.kind, 'late')),
    db.select().from(schema.payPeriodNotices).where(eq(schema.payPeriodNotices.kind, 'late')),
    db.select().from(schema.users),
  ])
  const ms = (d: string, end = false) => zonedToUtc(end ? addDays(d, 1) : d, 0, 'America/Chicago')
  const mondays = (r: DateRange) => {
    const out: string[] = []
    for (let d = mondayOf(r.from) < r.from ? addDays(mondayOf(r.from), 7) : mondayOf(r.from); d <= r.to && d <= today; d = addDays(d, 7)) out.push(d)
    return out
  }
  const paydays = (r: DateRange) => {
    const out: string[] = []
    for (let d = r.from; d <= r.to && d <= today; d = addDays(d, 1)) if (isPayday(d, settings.payroll)) out.push(d)
    return out
  }
  const rowFor = (regionalId: number, ids: number[], r: DateRange, current: boolean) => {
    const inShops = (sid: number | null) => sid != null && ids.includes(sid)
    const from = ms(r.from)
    const to = ms(r.to, true)
    const weeks = mondays(r)
    const days = paydays(r)
    const shopPeople = people.filter((u) => inShops(u.storeId))
    const left = shopPeople.filter((u) => u.leftDate && u.leftDate >= r.from && u.leftDate <= r.to)
    return regionalRow(
      {
        shopIds: ids,
        evaluationDue: (storeId, month) => month >= EVALUATIONS_SINCE && onCrew(storeId, `${month}-01`),
        shopScores: ids.map((id) => {
          const g = grades.shops.find((x) => x.storeId === id)
          return g == null || g.isNew ? null : current ? g.score : g.score != null && g.change != null ? g.score - g.change : null
        }),
        evaluations: evals.filter((e) => inShops(e.storeId)).map((e) => ({ storeId: e.storeId, visitDate: e.visitDate, byThem: e.evaluatorId === regionalId })),
        raises: raises.filter((x) => inShops(x.storeId) && ((x.decidedAt != null && x.decidedAt >= from && x.decidedAt < to) || (current && x.status === 'pending'))),
        adminWeeks: adminWeeks.filter((w) => w.approvedBy === regionalId && w.approvedAt >= from && w.approvedAt < to),
        scheduleWeeks: ids.reduce((t, id) => t + weeks.filter((w) => onCrew(id, w)).length, 0),
        schedulesLate: late.filter((n) => inShops(n.storeId) && weeks.includes(n.weekStart) && onCrew(n.storeId, n.weekStart)).length,
        payPeriods: ids.reduce((t, id) => t + days.filter((d) => onCrew(id, d)).length, 0),
        payrollLate: payLate.filter((n) => inShops(n.storeId) && days.includes(n.payday) && onCrew(n.storeId, n.payday)).length,
        hired: shopPeople.filter((u) => u.hireDate && u.hireDate >= r.from && u.hireDate <= r.to).length,
        left: left.length,
        leftEarly: left.filter((u) => u.hireDate && daysBetween(u.hireDate, u.leftDate!) <= EARLY_LEAVER_DAYS).length,
        bench: current ? shopPeople.filter((u) => u.active && u.benchRole != null && u.benchRole === u.role).length : 0,
      },
      r,
      today,
      now,
    )
  }
  const rows = regionals.map((u) => {
    const ids = shopsOf.get(u.id) ?? []
    return { id: u.id, name: displayName(u), shops: stores.filter((s) => ids.includes(s.id)).map((s) => s.name), now: rowFor(u.id, ids, p.range, true), before: rowFor(u.id, ids, p.compare, false) }
  })
  return c.json({ range: p.range, compare: p.compare, names: p.names, rows, recs: regionalRecs(rows.map((r) => ({ name: r.name, row: r.now }))) })
})

/** Printing a report tab (Shops, Managers, Payroll, Orders) is audit-logged, like the other printouts. */
reportRoutes.post('/printed', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  if (user.access !== 'admin' && user.access !== 'regional') fail(403, 'Regional managers and admins only.')
  const b = (await c.req.json().catch(() => ({}))) as { report?: string; storeIds?: number[]; range?: { from?: string; to?: string }; compare?: { from?: string; to?: string } }
  const report = ['shops', 'managers', 'payroll', 'orders', 'labor', 'events', 'owner-overview', 'owner-shops', 'owner-shop', 'owner-leaders', 'owner-letter', 'regionals'].includes(b.report ?? '') ? b.report! : 'unknown'
  const mine = new Set(await myManagedStoreIds(db, user))
  const storeIds = (Array.isArray(b.storeIds) ? b.storeIds : []).filter((id) => mine.has(id))
  const r = (x: { from?: string; to?: string } | undefined) => (x && isValidDate(x.from) && isValidDate(x.to) ? { from: x.from, to: x.to } : null)
  await audit(db, user, { action: 'print', entity: 'report', after: { report, storeIds, range: r(b.range), compare: r(b.compare) } })
  return c.json({ ok: true })
})

/** Printing or downloading an owner report is audit-logged with the shops it covered. */
reportRoutes.post('/owner/printed', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  if (user.access !== 'admin' && user.access !== 'regional') fail(403, 'Regional managers and admins only.')
  const b = (await c.req.json().catch(() => ({}))) as { storeIds?: number[]; kind?: string }
  const ids = new Set(await myManagedStoreIds(db, user))
  const storeIds = (b.storeIds ?? []).filter((id) => ids.has(id))
  await audit(db, user, { action: 'print', entity: 'owner_report', after: { storeIds, kind: b.kind === 'csv' ? 'csv' : 'print' } })
  return c.json({ ok: true })
})
