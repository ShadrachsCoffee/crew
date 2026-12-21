// Monthly shop evaluations (docs/shop-evaluations.md, Dec 21, 2026). Regional managers (their shops) and admins print
// the sheet, evaluate, and enter the results; store managers read their own shop's. Each is audit-logged; any item
// scored 1 makes a follow-up for the store manager. Rules in shared/evaluations.ts.
import { Hono } from 'hono'
import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
import * as schema from '../db/schema'
import { allStores, audit, displayName, fail, loadSettings, myManagedStoreIds, storeById, usersByIds, type AppEnv, type DB, type CurrentUser } from '../lib/core'
import { canManageStore } from '../../../shared/rules'
import { addDays, fmtDate, isValidDate, todayIn, utcToZoned } from '../../../shared/dates'
import { normalizeBonusSettings } from '../../../shared/bonus'
import { EVAL_START, ITEM_BY_KEY, evalProblem, evalsDue, scoreEval, type FineKind, type Scores } from '../../../shared/evaluations'

export const evaluationRoutes = new Hono<AppEnv>()

const overseer = (u: CurrentUser) => u.access === 'admin' || u.access === 'regional'

/** Shops this person evaluates: a regional's own shops, every shop for admins. */
async function evalStores(db: DB, user: CurrentUser) {
  if (!overseer(user)) return []
  const ids = new Set(await myManagedStoreIds(db, user))
  return (await allStores(db)).filter((s) => ids.has(s.id))
}

/** Shops not evaluated yet this month, for the menu count and Needs you. */
export async function evalsDueCount(db: DB, user: CurrentUser): Promise<number> {
  const stores = await evalStores(db, user)
  if (!stores.length) return 0
  const today = todayIn('America/Chicago')
  const month = today.slice(0, 7)
  const rows = await db.select({ storeId: schema.shopEvaluations.storeId, visitDate: schema.shopEvaluations.visitDate }).from(schema.shopEvaluations).where(inArray(schema.shopEvaluations.storeId, stores.map((s) => s.id)))
  const done = new Set(rows.filter((r) => r.visitDate.startsWith(month)).map((r) => r.storeId))
  return stores.filter((s) => !done.has(s.id)).length
}

async function currentManager(db: DB, storeId: number) {
  const [stint] = await db
    .select({ userId: schema.storeManagers.userId })
    .from(schema.storeManagers)
    .where(and(eq(schema.storeManagers.storeId, storeId), isNull(schema.storeManagers.endDate)))
    .orderBy(desc(schema.storeManagers.startDate))
    .limit(1)
  if (!stint) return null
  const [u] = await usersByIds(db, [stint.userId])
  return u && u.active ? u : null
}

const summary = (e: typeof schema.shopEvaluations.$inferSelect) => ({
  id: e.id,
  storeId: e.storeId,
  visitDate: e.visitDate,
  letter: e.letter,
  average: e.average,
  categories: e.categories,
  ones: Object.values(e.scores).filter((v) => v === 1).length,
  fines: e.fines.reduce((a, f) => a + f.count, 0),
  announced: e.announced,
  evaluatorId: e.evaluatorId,
})

// The list: for regionals and admins, this month's due list for their shops and recent evaluations; for a store
// manager, their own shop's evaluations.
evaluationRoutes.get('/', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const today = todayIn('America/Chicago')
  if (overseer(user)) {
    const stores = await evalStores(db, user)
    const ids = stores.map((s) => s.id)
    const evals = ids.length ? await db.select().from(schema.shopEvaluations).where(inArray(schema.shopEvaluations.storeId, ids)).orderBy(desc(schema.shopEvaluations.visitDate), desc(schema.shopEvaluations.id)) : []
    // Evaluations start in Crew Dec 2026: nobody missed a month before that, or before the shop was added.
    const since = new Map(stores.map((s) => [s.id, EVAL_START]))
    const due = evalsDue(ids, evals.map((e) => ({ id: e.id, storeId: e.storeId, visitDate: e.visitDate, letter: e.letter, average: e.average })), today, since)
    const people = new Map((await usersByIds(db, evals.map((e) => e.evaluatorId))).map((u) => [u.id, displayName(u)]))
    const name = new Map(stores.map((s) => [s.id, s.name]))
    return c.json({
      canEvaluate: true,
      today,
      due: due.map((d) => ({ ...d, store: name.get(d.storeId) ?? '?' })),
      evals: evals.slice(0, 200).map((e) => ({ ...summary(e), store: name.get(e.storeId) ?? '?', evaluator: people.get(e.evaluatorId) ?? '?' })),
    })
  }
  if (user.access !== 'manager' || user.storeId == null) fail(403, "You don't have access to that.")
  const store = await storeById(db, user.storeId)
  const evals = await db.select().from(schema.shopEvaluations).where(eq(schema.shopEvaluations.storeId, store.id)).orderBy(desc(schema.shopEvaluations.visitDate), desc(schema.shopEvaluations.id))
  const people = new Map((await usersByIds(db, evals.map((e) => e.evaluatorId))).map((u) => [u.id, displayName(u)]))
  return c.json({ canEvaluate: false, today, due: [], evals: evals.map((e) => ({ ...summary(e), store: store.name, evaluator: people.get(e.evaluatorId) ?? '?' })) })
})

// What Crew fills in on the printed sheet: the manager, who's on the schedule that day and at which positions, items
// that scored 1 or 2 last time (to check again) and the shop's open evaluation follow-ups.
evaluationRoutes.get('/sheet', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const storeId = Number(c.req.query('storeId'))
  const date = c.req.query('date') ?? todayIn('America/Chicago')
  if (!isValidDate(date)) fail(400, 'Pick a date.')
  const stores = await evalStores(db, user)
  const store = stores.find((s) => s.id === storeId)
  if (!store) fail(403, "You don't have access to that store.")
  const [manager, shifts, [last], open] = await Promise.all([
    currentManager(db, store.id),
    db.select().from(schema.shifts).where(and(eq(schema.shifts.storeId, store.id), eq(schema.shifts.date, date))),
    db.select().from(schema.shopEvaluations).where(eq(schema.shopEvaluations.storeId, store.id)).orderBy(desc(schema.shopEvaluations.visitDate), desc(schema.shopEvaluations.id)).limit(1),
    db.select().from(schema.followUps).where(and(eq(schema.followUps.storeId, store.id), eq(schema.followUps.kind, 'shop_eval'), isNull(schema.followUps.doneAt))),
  ])
  const people = new Map((await usersByIds(db, shifts.map((s) => s.userId))).map((u) => [u.id, u]))
  const leaders = await db.select().from(schema.users).where(and(eq(schema.users.storeId, store.id), eq(schema.users.active, true), inArray(schema.users.role, ['manager', 'assistant_manager', 'shift_leader'])))
  return c.json({
    store: { id: store.id, name: store.name },
    date,
    manager: manager ? { id: manager.id, name: displayName(manager) } : null,
    leaders: leaders.map((u) => ({ id: u.id, name: displayName(u), role: u.role })),
    shifts: shifts
      .map((s) => ({ name: people.get(s.userId) ? displayName(people.get(s.userId)!) : '?', role: people.get(s.userId)?.role ?? null, startMin: utcToZoned(s.startsAt, store.timezone).minutes, endMin: utcToZoned(s.endsAt, store.timezone).minutes, positions: [...new Set(s.segments.map((x) => x.position))] }))
      .sort((a, b) => a.startMin - b.startMin || a.name.localeCompare(b.name)),
    lastVisit: last ? { id: last.id, date: last.visitDate, letter: last.letter, low: Object.entries(last.scores).filter(([, v]) => v != null && v <= 2).map(([k, v]) => ({ key: k, label: ITEM_BY_KEY.get(k)?.label ?? k, score: v, note: last.itemNotes[k] ?? null })) } : null,
    openFollowUps: open.map((f) => ({ id: f.id, note: f.note, dueDate: f.dueDate })),
  })
})

evaluationRoutes.get('/:id', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const e = await db.query.shopEvaluations.findFirst({ where: eq(schema.shopEvaluations.id, Number(c.req.param('id'))) })
  if (!e) fail(404, 'Evaluation not found.')
  if (!canManageStore(user, e.storeId)) fail(403, "You don't have access to that.")
  const settings = await loadSettings(db)
  const store = await storeById(db, e.storeId)
  const people = new Map((await usersByIds(db, [e.evaluatorId, ...(e.managerOnDutyId ? [e.managerOnDutyId] : [])])).map((u) => [u.id, displayName(u)]))
  const followUps = await db.select().from(schema.followUps).where(and(eq(schema.followUps.storeId, e.storeId), eq(schema.followUps.kind, 'shop_eval'), eq(schema.followUps.triggerDate, `eval:${e.id}`)))
  const editable = overseer(user) && ((user.access === 'admin' && !user.owner) || user.id === e.evaluatorId) && Date.now() - e.createdAt <= settings.evaluations.editDays * 86_400_000
  return c.json({
    ...e,
    store: store.name,
    evaluator: people.get(e.evaluatorId) ?? '?',
    managerOnDutyName: e.managerOnDutyId ? (people.get(e.managerOnDutyId) ?? e.managerOnDuty) : e.managerOnDuty,
    result: scoreEval(e.scores, e.stars),
    finePoints: normalizeBonusSettings(settings.bonus).finePoints,
    followUps: followUps.map((f) => ({ id: f.id, note: f.note, dueDate: f.dueDate, done: f.doneAt != null })),
    canEdit: editable,
  })
})

interface Body {
  storeId: number
  visitDate: string
  visitMin?: number | null
  announced?: boolean
  managerOnDutyId?: number | null
  managerOnDuty?: string | null
  carsInLine?: number | null
  carSeconds?: number[]
  scores: Scores
  stars?: string[]
  itemNotes?: Record<string, string>
  fines?: { kind: FineKind; count: number }[]
  doingWell?: string | null
  mustImprove?: string | null
  improveBy?: string | null
  notes?: string | null
}

const clean = (s: string | null | undefined, max = 2000) => {
  const t = (s ?? '').trim().slice(0, max)
  return t || null
}

function values(b: Body, today: string) {
  if (!isValidDate(b.visitDate) || b.visitDate > today) fail(400, "Pick the visit's date (today or earlier).")
  const problem = evalProblem(b.scores ?? {})
  if (problem) fail(400, problem)
  if (b.improveBy && !isValidDate(b.improveBy)) fail(400, 'Pick a date for "by when".')
  const r = scoreEval(b.scores, b.stars ?? [])
  return {
    visitDate: b.visitDate,
    visitMin: b.visitMin != null && Number.isInteger(b.visitMin) && b.visitMin >= 0 && b.visitMin < 1440 ? b.visitMin : null,
    announced: !!b.announced,
    managerOnDutyId: b.managerOnDutyId ?? null,
    managerOnDuty: clean(b.managerOnDuty, 80),
    carsInLine: b.carsInLine != null && Number.isInteger(b.carsInLine) && b.carsInLine >= 0 && b.carsInLine < 100 ? b.carsInLine : null,
    carSeconds: (b.carSeconds ?? []).filter((x) => Number.isFinite(x) && x > 0 && x < 3600).slice(0, 6).map(Math.round),
    scores: b.scores,
    stars: r.stars,
    itemNotes: Object.fromEntries(Object.entries(b.itemNotes ?? {}).filter(([k, v]) => ITEM_BY_KEY.has(k) && v?.trim()).map(([k, v]) => [k, v.trim().slice(0, 300)])),
    fines: (b.fines ?? []).filter((f) => (f.kind === 'phone' || f.kind === 'dress') && Number.isInteger(f.count) && f.count > 0 && f.count < 50),
    doingWell: clean(b.doingWell),
    mustImprove: clean(b.mustImprove),
    improveBy: b.improveBy || null,
    notes: clean(b.notes),
    average: r.average,
    letter: r.letter,
    categories: r.categories.map((x) => ({ key: x.key, average: x.average, grade: x.grade })),
    ones: r.ones,
  }
}

/** A follow-up for the store manager for each item newly scored 1 (owner's sheet: within 7 days, whatever the average). */
async function followUpsForOnes(db: DB, user: CurrentUser, evalId: number, storeId: number, visitDate: string, ones: string[], notes: Record<string, string>, days: number) {
  if (!ones.length) return 0
  const manager = await currentManager(db, storeId)
  if (!manager) return 0
  const now = Date.now()
  await db.insert(schema.followUps).values(
    ones.map((k) => ({
      userId: manager.id,
      storeId,
      kind: 'shop_eval' as const,
      audience: 'manager' as const,
      note: `Shop evaluation on ${fmtDate(visitDate, true)}: "${ITEM_BY_KEY.get(k)?.label ?? k}" scored 1.${notes[k] ? ` ${/[.!?]$/.test(notes[k]) ? notes[k] : `${notes[k]}.`}` : ''} Fix it within ${days} days; it's checked again at the next visit.`,
      dueDate: addDays(visitDate, days),
      triggerDate: `eval:${evalId}`,
      createdBy: user.id,
      createdAt: now,
    })),
  )
  return ones.length
}

evaluationRoutes.post('/', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const b = await c.req.json<Body>()
  const stores = await evalStores(db, user)
  if (!stores.some((s) => s.id === Number(b.storeId))) fail(403, "You don't evaluate that shop.")
  const settings = await loadSettings(db)
  const { ones, ...v } = values(b, todayIn('America/Chicago'))
  const [row] = await db
    .insert(schema.shopEvaluations)
    .values({ ...v, storeId: Number(b.storeId), evaluatorId: user.id, createdAt: Date.now() })
    .returning()
  const made = await followUpsForOnes(db, user, row.id, row.storeId, row.visitDate, ones, row.itemNotes, settings.evaluations.followUpDays)
  await audit(db, user, { action: 'create', entity: 'shop_evaluation', entityId: row.id, storeId: row.storeId, after: { visitDate: row.visitDate, letter: row.letter, average: row.average, categories: row.categories, fines: row.fines, followUps: made } })
  return c.json({ id: row.id, followUps: made })
})

evaluationRoutes.put('/:id', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const id = Number(c.req.param('id'))
  const e = await db.query.shopEvaluations.findFirst({ where: eq(schema.shopEvaluations.id, id) })
  if (!e) fail(404, 'Evaluation not found.')
  const stores = await evalStores(db, user)
  if (!stores.some((s) => s.id === e.storeId)) fail(403, "You don't evaluate that shop.")
  const settings = await loadSettings(db)
  if ((user.access !== 'admin' || user.owner) && user.id !== e.evaluatorId) fail(403, 'Only the person who did the evaluation (or an admin) can correct it.')
  if (Date.now() - e.createdAt > settings.evaluations.editDays * 86_400_000) fail(409, `Evaluations can be corrected for ${settings.evaluations.editDays} days.`)
  const b = await c.req.json<Body>()
  const { ones, ...v } = values({ ...b, storeId: e.storeId }, todayIn('America/Chicago'))
  await db.update(schema.shopEvaluations).set({ ...v, updatedAt: Date.now() }).where(eq(schema.shopEvaluations.id, id))
  const before = new Set(Object.entries(e.scores).filter(([, x]) => x === 1).map(([k]) => k))
  const made = await followUpsForOnes(db, user, id, e.storeId, v.visitDate, ones.filter((k) => !before.has(k)), v.itemNotes, settings.evaluations.followUpDays)
  await audit(db, user, { action: 'update', entity: 'shop_evaluation', entityId: id, storeId: e.storeId, before: { visitDate: e.visitDate, scores: e.scores, letter: e.letter, fines: e.fines }, after: { visitDate: v.visitDate, scores: v.scores, letter: v.letter, fines: v.fines, followUps: made } })
  return c.json({ id, followUps: made })
})

/** Printing a sheet (blank or filled) is logged like the other printouts. */
evaluationRoutes.post('/printed', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const b = await c.req.json<{ storeId: number; evaluationId?: number | null }>()
  if (!canManageStore(user, Number(b.storeId))) fail(403, "You don't have access to that store.")
  await audit(db, user, { action: 'print', entity: 'shop_evaluation', entityId: b.evaluationId ?? null, storeId: Number(b.storeId), after: { sheet: b.evaluationId ? 'filled' : 'blank' } })
  return c.json({ ok: true })
})
