// Manager report: trainee time and turnover per Store Manager. Regional managers (their stores) and admins only;
// store managers don't see it (it's about them).
import { Hono } from 'hono'
import { inArray } from 'drizzle-orm'
import * as schema from '../db/schema'
import { allStores, displayName, fail, loadSettings, myManagedStoreIds, type AppEnv } from '../lib/core'
import { shopReportFacts } from '../lib/shopReport'
import { shopGrades } from '../lib/shopGrades'
import { needsAttention, score, summaryText } from '../../../shared/shopReport'
import { averages, managerRows, type StatPerson } from '../../../shared/managerStats'
import { addDays, fmtDateLong, todayIn } from '../../../shared/dates'

export const reportRoutes = new Hono<AppEnv>()

reportRoutes.get('/managers', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  if (user.access !== 'admin' && user.access !== 'regional') fail(403, 'Regional managers and admins only.')
  const months = [3, 6, 12].includes(Number(c.req.query('months'))) ? Number(c.req.query('months')) : 12
  const ids = await myManagedStoreIds(db, user)
  const today = todayIn('America/Chicago')
  const from = addDays(today, -Math.round(months * 30.4))
  if (!ids.length) return c.json({ months, from, to: today, rows: [], averages: averages([]), stores: [] })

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
  return c.json({
    months,
    from,
    to: today,
    rows: rows.map((r) => ({ ...r, store: storeName.get(r.storeId) ?? '?' })),
    stores: byStore.map((r) => ({ ...r, store: storeName.get(r.storeId) ?? '?' })),
    averages: averages(rows),
    noManager: ids.filter((id) => !stints.some((s) => s.storeId === id && s.endDate == null)).map((id) => storeName.get(id) ?? '?'),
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
  const stores = (await allStores(db)).filter((s) => ids.has(s.id))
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
  const g = await shopGrades(db, stores)
  const name = new Map(stores.map((s) => [s.id, s.name]))
  return c.json({ ...g, shops: g.shops.map((s) => ({ ...s, store: name.get(s.storeId) ?? '?' })).sort((a, b) => (b.score ?? -1) - (a.score ?? -1)) })
})
