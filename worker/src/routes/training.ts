import { Hono } from 'hono'
import { and, asc, desc, eq, gt, inArray, isNull, lte } from 'drizzle-orm'
import * as schema from '../db/schema'
import { audit, body, displayName, fail, intParam, requireManager, storeById, usersByIds, type AppEnv, type CurrentUser, type DB } from '../lib/core'
import { daysBetween, fmtDateLong, isValidDate, todayIn } from '../../../shared/dates'
import { entryProblem, itemLabel, RESULT_LABEL, TRAINING_UNDO_DAYS, trainingStatus, type TrainingEntry, type TrainingKind, type TrainingResult } from '../../../shared/training'

/**
 * Training tracker (docs/training.md): Trainee progress only, never training content. Store managers (their shop),
 * regionals (their shops) and admins. Not covering Assistant Managers, and never your own.
 */
export const trainingRoutes = new Hono<AppEnv>()

type UserRow = typeof schema.users.$inferSelect

async function traineeFor(db: DB, viewer: CurrentUser, id: number): Promise<UserRow> {
  const u = await db.query.users.findFirst({ where: eq(schema.users.id, id) })
  if (!u || u.storeId == null) fail(404, 'Person not found.')
  if (u.id === viewer.id) fail(403, "You can't record your own training.")
  requireManager(viewer, u.storeId)
  return u
}

async function entriesOf(db: DB, userId: number) {
  return db.select().from(schema.trainingEntries).where(eq(schema.trainingEntries.userId, userId)).orderBy(asc(schema.trainingEntries.date), asc(schema.trainingEntries.id))
}

/** Shifts worked since Phase I passed (to today), for the critical-thinking window. */
async function shiftsSince(db: DB, userId: number, from: string | null, today: string) {
  if (!from) return 0
  const rows = await db
    .select({ id: schema.shifts.id })
    .from(schema.shifts)
    .where(and(eq(schema.shifts.userId, userId), gt(schema.shifts.date, from), lte(schema.shifts.date, today)))
  return rows.length
}

async function statusFor(db: DB, u: UserRow, today: string) {
  const rows = await entriesOf(db, u.id)
  const first = trainingStatus(rows, today)
  return { rows, status: trainingStatus(rows, today, await shiftsSince(db, u.id, first.phase1On, today)) }
}

/** One Trainee's training: status, entries, and the shop's possible trainers. */
trainingRoutes.get('/person/:id', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const u = await traineeFor(db, user, intParam(c.req.param('id')))
  const store = await storeById(db, u.storeId!)
  const today = todayIn(store.timezone)
  const { rows, status } = await statusFor(db, u, today)
  const names = new Map((await usersByIds(db, rows.flatMap((r) => [r.trainerId, r.createdBy]).filter((x): x is number => x != null))).map((p) => [p.id, displayName(p)]))
  const latest = rows.at(-1)
  const trainers = await db
    .select({ id: schema.users.id, firstName: schema.users.firstName, lastName: schema.users.lastName, role: schema.users.role })
    .from(schema.users)
    .where(and(eq(schema.users.storeId, u.storeId!), eq(schema.users.active, true)))
  return c.json({
    tracked: u.role === 'trainee' || rows.length > 0,
    status,
    entries: rows
      .map((r) => ({
        id: r.id,
        kind: r.kind,
        item: r.item,
        result: r.result,
        date: r.date,
        label: itemLabel(r.kind, r.item),
        resultLabel: RESULT_LABEL[r.result],
        trainer: r.trainerId ? (names.get(r.trainerId) ?? null) : null,
        note: r.note,
        by: names.get(r.createdBy) ?? null,
        // The latest entry can be removed by whoever recorded it, for TRAINING_UNDO_DAYS.
        canRemove: r.id === latest?.id && r.createdBy === user.id && daysBetween(r.date, today) <= TRAINING_UNDO_DAYS && Date.now() - r.createdAt <= TRAINING_UNDO_DAYS * 86_400_000,
      }))
      .reverse(),
    trainers: trainers
      .filter((t) => t.id !== u.id && t.role !== 'trainee')
      .map((t) => ({ id: t.id, name: displayName(t) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  })
})

/** Record a training shift, a test result, the Phase I evaluation or the Phase II decision. */
trainingRoutes.post('/person/:id', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const u = await traineeFor(db, user, intParam(c.req.param('id')))
  const store = await storeById(db, u.storeId!)
  const today = todayIn(store.timezone)
  const b = await body<{ kind: TrainingKind; item: string; result: TrainingResult; date: string; trainerId?: number | null; note?: string | null }>(c)
  if (!isValidDate(b.date) || b.date > today) fail(422, "Pick the date it happened (today or earlier).")
  const note = typeof b.note === 'string' ? b.note.trim().slice(0, 500) || null : null
  if (b.kind === 'phase2' && b.result === 'not_fit' && !note) fail(422, 'Add a note saying why.')
  if (b.trainerId != null) {
    const t = await db.query.users.findFirst({ where: eq(schema.users.id, b.trainerId) })
    if (!t || t.storeId !== u.storeId || t.id === u.id) fail(422, 'Pick a trainer from this shop.')
  }
  const rows = await entriesOf(db, u.id)
  const problem = entryProblem(rows, b)
  if (problem) fail(422, problem)
  const now = Date.now()
  const [row] = await db
    .insert(schema.trainingEntries)
    .values({ userId: u.id, storeId: u.storeId, kind: b.kind, item: b.item, result: b.result, date: b.date, trainerId: b.trainerId ?? null, note, createdBy: user.id, createdAt: now })
    .returning()
  await audit(db, user, { action: 'create', entity: 'training_entry', entityId: row.id, storeId: u.storeId, after: { userId: u.id, kind: b.kind, item: b.item, result: b.result, date: b.date } })

  if (b.kind === 'phase2' && b.result === 'ready') {
    // Ready for Barista: the raise check opens now instead of at 90 days (the promotion still goes to the regional).
    const msg = `Passed training on ${fmtDateLong(b.date)}: ready for Barista?`
    const open = await db.query.followUps.findFirst({ where: and(eq(schema.followUps.userId, u.id), eq(schema.followUps.kind, 'raise_check'), isNull(schema.followUps.doneAt)) })
    if (open) await db.update(schema.followUps).set({ dueDate: open.dueDate < today ? open.dueDate : today, note: `${msg} ${open.note}`.trim() }).where(eq(schema.followUps.id, open.id))
    else await db.insert(schema.followUps).values({ userId: u.id, storeId: u.storeId!, kind: 'raise_check', audience: 'manager', note: msg, dueDate: today, createdBy: user.id, createdAt: now })
  }
  if (b.kind === 'phase2' && b.result === 'not_fit') {
    await db.insert(schema.followUps).values({ userId: u.id, storeId: u.storeId!, kind: 'manual', audience: 'manager', note: `Training: not a fit (${note}). Talk it over with your regional manager.`, dueDate: today, createdBy: user.id, createdAt: now })
  }
  return c.json({ ok: true })
})

/** Remove the latest entry you recorded, within TRAINING_UNDO_DAYS. */
trainingRoutes.delete('/entry/:id', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const e = await db.query.trainingEntries.findFirst({ where: eq(schema.trainingEntries.id, intParam(c.req.param('id'))) })
  if (!e) fail(404, 'Entry not found.')
  await traineeFor(db, user, e.userId)
  const latest = (await db.select().from(schema.trainingEntries).where(eq(schema.trainingEntries.userId, e.userId)).orderBy(desc(schema.trainingEntries.date), desc(schema.trainingEntries.id)).limit(1))[0]
  if (latest.id !== e.id) fail(422, 'Only the latest entry can be removed.')
  if (e.createdBy !== user.id) fail(403, 'Only whoever recorded it can remove it.')
  if (Date.now() - e.createdAt > TRAINING_UNDO_DAYS * 86_400_000) fail(422, `Entries can be removed for ${TRAINING_UNDO_DAYS} days.`)
  if (e.kind === 'phase2') fail(422, 'The Phase II decision has already opened a follow-up; it can’t be removed here.')
  await db.delete(schema.trainingEntries).where(eq(schema.trainingEntries.id, e.id))
  await audit(db, user, { action: 'delete', entity: 'training_entry', entityId: e.id, storeId: e.storeId, before: { userId: e.userId, kind: e.kind, item: e.item, result: e.result, date: e.date }, after: null })
  return c.json({ ok: true })
})

/** Store dashboard: each Trainee in training and their next step. */
trainingRoutes.get('/store/:storeId', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const storeId = intParam(c.req.param('storeId'), 'storeId')
  requireManager(user, storeId)
  const store = await storeById(db, storeId)
  const today = todayIn(store.timezone)
  const people = (await db.select().from(schema.users).where(and(eq(schema.users.storeId, storeId), eq(schema.users.active, true), eq(schema.users.role, 'trainee')))).filter((p) => p.id !== user.id)
  if (!people.length) return c.json([])
  const all = await db.select().from(schema.trainingEntries).where(inArray(schema.trainingEntries.userId, people.map((p) => p.id)))
  const out = []
  for (const p of people) {
    const rows = all.filter((r) => r.userId === p.id) as TrainingEntry[]
    const first = trainingStatus(rows, today)
    const status = trainingStatus(rows, today, await shiftsSince(db, p.id, first.phase1On, today))
    if (status.phase === 3 || status.phase === 'not_fit') continue
    out.push({ userId: p.id, name: displayName(p), hireDate: p.hireDate, status })
  }
  return c.json(out.sort((a, b) => b.status.flags.length - a.status.flags.length || a.name.localeCompare(b.name)))
})
