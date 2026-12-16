// Covering for the store manager (docs/covering.md): name an Assistant Manager for set dates, list, end early.
import { Hono } from 'hono'
import { and, asc, eq, gte, isNull } from 'drizzle-orm'
import * as schema from '../db/schema'
import { audit, body, displayName, fail, intParam, loadSettings, requireManager, storeById, usersByIds, type AppEnv } from '../lib/core'
import { notify } from '../lib/sms'
import { fmtDate, todayIn } from '../../../shared/dates'
import { COVER_ROLES, coverProblem } from '../../../shared/covering'

export const coverRoutes = new Hono<AppEnv>()

/** Covers today and ahead at a store, plus who could cover. Store managers, regionals, admins. */
coverRoutes.get('/', async (c) => {
  const db = c.get('db')
  const storeId = intParam(c.req.query('storeId'), 'store')
  requireManager(c.get('user'), storeId)
  const store = await storeById(db, storeId)
  const today = todayIn(store.timezone)
  const rows = await db
    .select()
    .from(schema.covers)
    .where(and(eq(schema.covers.storeId, storeId), isNull(schema.covers.endedAt), gte(schema.covers.toDate, today)))
    .orderBy(asc(schema.covers.fromDate))
  const people = await db.select().from(schema.users).where(and(eq(schema.users.storeId, storeId), eq(schema.users.active, true)))
  const named = new Map((await usersByIds(db, [...rows.map((r) => r.userId), ...rows.map((r) => r.createdBy)])).map((u) => [u.id, displayName(u)]))
  return c.json({
    today,
    covers: rows.map((r) => ({ id: r.id, userId: r.userId, name: named.get(r.userId) ?? '', fromDate: r.fromDate, toDate: r.toDate, by: named.get(r.createdBy) ?? '', now: r.fromDate <= today })),
    candidates: people.filter((p) => p.role && COVER_ROLES.includes(p.role)).map((p) => ({ id: p.id, name: displayName(p) })),
  })
})

coverRoutes.post('/', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const b = await body<{ storeId: number; userId: number; fromDate: string; toDate: string }>(c)
  const storeId = intParam(String(b.storeId), 'store')
  requireManager(user, storeId)
  const store = await storeById(db, storeId)
  const person = (await usersByIds(db, [Number(b.userId)]))[0] ?? null
  const today = todayIn(store.timezone)
  const problem = coverProblem({ fromDate: b.fromDate, toDate: b.toDate, person, storeId }, today, (await loadSettings(db)).covering)
  if (problem) fail(422, problem)
  const [row] = await db
    .insert(schema.covers)
    .values({ storeId, userId: person!.id, fromDate: b.fromDate, toDate: b.toDate, createdBy: user.id, createdAt: Date.now() })
    .returning()
  await audit(db, user, { action: 'cover_add', entity: 'user', entityId: person!.id, storeId, after: { fromDate: row.fromDate, toDate: row.toDate } })
  const when = row.fromDate === row.toDate ? fmtDate(row.fromDate) : `${fmtDate(row.fromDate)} – ${fmtDate(row.toDate)}`
  await notify(c.env, db, [person!.id], 'covering', `You're covering for the store manager at ${store.name}, ${when}: approvals, the schedule, attendance and timesheets. It's in Crew.`)
  return c.json({ ok: true, id: row.id })
})

/** End a cover early, or remove one that hasn't started. */
coverRoutes.post('/:id/end', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const row = await db.query.covers.findFirst({ where: eq(schema.covers.id, intParam(c.req.param('id'))) })
  if (!row || row.endedAt != null) fail(404, 'That cover has already ended.')
  requireManager(user, row!.storeId)
  await db.update(schema.covers).set({ endedAt: Date.now(), endedBy: user.id }).where(eq(schema.covers.id, row!.id))
  await audit(db, user, { action: 'cover_end', entity: 'user', entityId: row!.userId, storeId: row!.storeId, before: { fromDate: row!.fromDate, toDate: row!.toDate } })
  return c.json({ ok: true })
})
