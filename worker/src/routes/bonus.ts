// The owner's Shop Bonus Program as a monthly score (docs/shop-bonus.md, Dec 21, 2026). Regionals (their shops) and
// admins see every team shop's score card and the team standings; store managers see their own shop's card and the
// standings. Labor rate comes from Touchpoint timecards and sales (or a grade a regional sets, with a note); the other
// four categories come from the month's shop evaluation; fines from the evaluation and the fine and complaint log.
// Rules in shared/bonus.ts. Every change is audit-logged.
import { Hono } from 'hono'
import { and, eq, gte, inArray, isNull, lte } from 'drizzle-orm'
import * as schema from '../db/schema'
import { allStores, audit, body, displayName, fail, intParam, loadSettings, myManagedStoreIds, storeById, usersByIds, type AppEnv, type CurrentUser, type DB } from '../lib/core'
import { canManageStore } from '../../../shared/rules'
import { addDays, isValidDate, todayIn } from '../../../shared/dates'
import { loadShopData } from '../lib/storeData'
import { totals, fullyCovered } from '../../../shared/storeData'
import { autoRules } from '../../../shared/autoSchedule'
import {
  BONUS_CATEGORIES,
  bonusScore,
  bonusTeams,
  combineGrades,
  complaintFined,
  isMonth,
  laborGrade,
  monthRange,
  normalizeBonusSettings,
  quarterMonths,
  teamStandings,
  type BonusCategory,
  type BonusFine,
  type BonusFineKind,
  type BonusSettings,
} from '../../../shared/bonus'
import { payoutEstimate } from '../../../shared/ownerInsights'

export const bonusRoutes = new Hono<AppEnv>()

const overseer = (u: CurrentUser) => u.access === 'admin' || u.access === 'regional'
type Store = typeof schema.stores.$inferSelect

async function setup(db: DB, user: CurrentUser) {
  const settings = await loadSettings(db)
  const s = normalizeBonusSettings(settings.bonus)
  const stores = await allStores(db)
  const teams = bonusTeams(s, stores)
  return { settings, s, stores, teams, teamIds: new Set(teams.flatMap((t) => t.storeIds)) }
}

/** Which team shops this person sees in full: a regional's own, every one for admins, a store manager's own shop. */
async function visibleIds(db: DB, user: CurrentUser, teamIds: Set<number>): Promise<number[]> {
  if (overseer(user)) return (await myManagedStoreIds(db, user)).filter((id) => teamIds.has(id))
  if (user.access === 'manager' && user.storeId != null && teamIds.has(user.storeId) && canManageStore(user, user.storeId)) return [user.storeId]
  return []
}

/** One shop's month: labor, evaluation grades, fines, score. */
export async function shopMonth(db: DB, store: Store, month: string, s: BonusSettings, settings: Awaited<ReturnType<typeof loadSettings>>, today: string) {
  const { from, to } = monthRange(month)
  const until = to < today ? to : addDays(today, -1) // the month so far: through yesterday
  const [evals, fines, set, auto] = await Promise.all([
    db.select().from(schema.shopEvaluations).where(and(eq(schema.shopEvaluations.storeId, store.id), gte(schema.shopEvaluations.visitDate, from), lte(schema.shopEvaluations.visitDate, to))),
    db.select().from(schema.shopFines).where(and(eq(schema.shopFines.storeId, store.id), gte(schema.shopFines.date, from), lte(schema.shopFines.date, to), isNull(schema.shopFines.removedAt))),
    db.select().from(schema.shopBonusGrades).where(and(eq(schema.shopBonusGrades.storeId, store.id), eq(schema.shopBonusGrades.month, month))),
    db.select().from(schema.autoScheduleSettings).where(eq(schema.autoScheduleSettings.storeId, store.id)),
  ])
  // Labor rate: the month's labor % (timecards × wages ÷ sales) against the shop's labor target.
  const rules = autoRules(auto[0]?.rules)
  const targetPct = rules.laborTargetOn ? rules.laborTargetPct : settings.shopGrades.laborTargetPct
  let laborPct: number | null = null
  let covered = false
  if (from <= until) {
    const data = await loadShopData(db, store, from, until)
    const t = totals(data.sales, data.cashiers, data.clock, data.wages, from, until)
    laborPct = t.laborPct
    covered = fullyCovered(t, 'clockDays')
  }
  const fromData = laborPct != null && covered ? laborGrade(laborPct, targetPct, s) : null
  const setRow = set.find((r) => r.category === 'labor')
  const labor = {
    pct: laborPct,
    targetPct,
    covered,
    dataGrade: fromData,
    set: setRow ? { grade: setRow.grade, note: setRow.note, setBy: setRow.setBy, setAt: setRow.setAt } : null,
    grade: setRow ? setRow.grade : fromData,
  }
  const grades: Partial<Record<BonusCategory, number | null>> = { labor: labor.grade }
  for (const c of BONUS_CATEGORIES) if (c.key !== 'labor') grades[c.key] = combineGrades(evals.map((e) => e.categories.find((x) => x.key === c.key)?.grade))
  const fineList: BonusFine[] = []
  for (const e of evals) for (const f of e.fines) if (f.kind === 'phone' || f.kind === 'dress') fineList.push({ kind: f.kind, count: f.count })
  for (const f of fines) if (f.kind !== 'complaint' || complaintFined({ outcome: f.outcome ?? 'open', dueDate: f.dueDate ?? f.date }, today)) fineList.push({ kind: f.kind, count: 1 })
  const score = bonusScore(grades, fineList, s)
  return { labor, evals, fines, score, openComplaints: fines.filter((f) => f.kind === 'complaint' && f.outcome === 'open').length }
}

bonusRoutes.get('/', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const { settings, s, stores, teams, teamIds } = await setup(db, user)
  const ids = await visibleIds(db, user, teamIds)
  if (!overseer(user) && !ids.length) fail(403, "Your shop isn't in the bonus program.")
  const today = todayIn('America/Chicago')
  const month = isMonth(c.req.query('month')) ? (c.req.query('month') as string) : today.slice(0, 7)
  const quarter = c.req.query('view') === 'quarter'
  const months = quarter ? quarterMonths(month).filter((m) => m <= today.slice(0, 7)) : [month]
  // Standings use every team shop (it's a competition); details only for the shops this person sees.
  const byMonth = await Promise.all(
    months.map(async (m) => {
      const rows = await Promise.all(
        stores.filter((st) => teamIds.has(st.id)).map(async (st) => [st.id, await shopMonth(db, st, m, s, settings, today)] as const),
      )
      const map = new Map(rows)
      return { month: m, map, standings: teamStandings(teams, new Map(rows.map(([id, r]) => [id, { final: r.score.final, complete: r.score.complete }]))) }
    }),
  )
  const name = new Map(stores.map((st) => [st.id, st.name]))
  const shopOut = (id: number, r: Awaited<ReturnType<typeof shopMonth>>) => ({
    storeId: id,
    store: name.get(id) ?? '',
    team: teams.find((t) => t.storeIds.includes(id))?.name ?? null,
    score: r.score,
    labor: { pct: r.labor.pct, targetPct: r.labor.targetPct, covered: r.labor.covered, grade: r.labor.grade, set: !!r.labor.set },
    evaluations: r.evals.map((e) => ({ id: e.id, visitDate: e.visitDate })),
    openComplaints: r.openComplaints,
  })
  // Payout estimates for the quarter (docs/shop-bonus.md §6): regionals, admins and the owner, once amounts are set.
  let payouts: { storeId: number; avgScore: number | null; monthsWon: number; estimate: ReturnType<typeof payoutEstimate> }[] | null = null
  if (quarter && overseer(user) && (Object.keys(s.payouts).length || s.winnerExtraCents)) {
    const people = await db.select().from(schema.users).where(eq(schema.users.active, true))
    const qStart = `${quarterMonths(month)[0]}-01`
    payouts = ids.map((id) => {
      const finals = byMonth.map((b) => b.map.get(id)?.score).filter((x) => x?.complete).map((x) => x!.final)
      const team = teams.find((t) => t.storeIds.includes(id))?.name
      const monthsWon = byMonth.filter((b) => b.standings.some((t) => t.winner && t.name === team)).length
      const avgScore = finals.length ? finals.reduce((t, x) => t + x, 0) / finals.length : null
      const crew = people.filter((u) => u.storeId === id && u.role != null).map((u) => ({ role: u.role, hireDate: u.hireDate }))
      return { storeId: id, avgScore, monthsWon, estimate: payoutEstimate(avgScore, crew, s.payouts, monthsWon, s.winnerExtraCents, qStart) }
    })
  }
  return c.json({
    today,
    month,
    payouts,
    view: quarter ? 'quarter' : 'month',
    canEdit: overseer(user) && !user.owner, // the regionals enter fines and labor grades, not the owner
    isAdmin: user.access === 'admin',
    settings: s,
    months: byMonth.map((b) => ({
      month: b.month,
      standings: b.standings.map((t) => ({ ...t, shops: t.shops.map((x) => ({ ...x, store: name.get(x.storeId) ?? '' })) })),
      shops: ids.filter((id) => b.map.has(id)).map((id) => shopOut(id, b.map.get(id)!)),
    })),
  })
})

bonusRoutes.get('/shop/:storeId', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const storeId = intParam(c.req.param('storeId'), 'storeId')
  const { settings, s, teams, teamIds } = await setup(db, user)
  if (!(await visibleIds(db, user, teamIds)).includes(storeId)) fail(403, "You don't have access to that shop's bonus.")
  const store = await storeById(db, storeId)
  const today = todayIn(store.timezone)
  const month = isMonth(c.req.query('month')) ? (c.req.query('month') as string) : today.slice(0, 7)
  const r = await shopMonth(db, store, month, s, settings, today)
  // Removed fines too, so nobody wonders where one went.
  const { from, to } = monthRange(month)
  const removed = await db.select().from(schema.shopFines).where(and(eq(schema.shopFines.storeId, storeId), gte(schema.shopFines.date, from), lte(schema.shopFines.date, to)))
  const peopleList = await usersByIds(db, [...new Set([...removed.flatMap((f) => [f.createdBy, f.outcomeBy, f.removedBy]), r.labor.set?.setBy].filter((x): x is number => x != null))])
  const people = new Map(peopleList.map((u) => [u.id, u]))
  const who = (id: number | null | undefined) => (id == null ? null : people.get(id) ? displayName(people.get(id)!) : 'Someone')
  return c.json({
    today,
    month,
    store: { id: store.id, name: store.name },
    team: teams.find((t) => t.storeIds.includes(storeId))?.name ?? null,
    canEdit: overseer(user) && !user.owner, // the regionals enter fines and labor grades, not the owner
    canComplaint: canManageStore(user, storeId) && !user.owner,
    settings: s,
    score: r.score,
    labor: { ...r.labor, set: r.labor.set ? { ...r.labor.set, by: who(r.labor.set.setBy) } : null },
    evaluations: r.evals.map((e) => ({ id: e.id, visitDate: e.visitDate, letter: e.letter, average: e.average, categories: e.categories, fines: e.fines })),
    fines: removed
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
      .map((f) => ({
        id: f.id,
        date: f.date,
        kind: f.kind,
        note: f.note,
        dueDate: f.dueDate,
        outcome: f.outcome,
        outcomeNote: f.outcomeNote,
        outcomeBy: who(f.outcomeBy),
        fined: f.removedAt == null && (f.kind !== 'complaint' || complaintFined({ outcome: f.outcome ?? 'open', dueDate: f.dueDate ?? f.date }, today)),
        createdBy: who(f.createdBy),
        removed: f.removedAt ? { by: who(f.removedBy), reason: f.removedReason } : null,
        canRemove: f.removedAt == null && !user.owner && (overseer(user) || f.createdBy === user.id),
      })),
  })
})

// ---- fines and complaints ----

bonusRoutes.post('/shop/:storeId/fines', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const storeId = intParam(c.req.param('storeId'), 'storeId')
  const { s, teamIds } = await setup(db, user)
  if (!teamIds.has(storeId)) fail(422, "That shop isn't in the bonus program.")
  const b = await body<{ kind?: string; date?: string; note?: string }>(c)
  const kind = b.kind as BonusFineKind
  if (!['phone', 'dress', 'complaint'].includes(kind)) fail(422, 'Pick what happened.')
  // Phone and dress code fines: the regional or an admin. Complaints: the store manager too.
  if (kind === 'complaint' ? !canManageStore(user, storeId) : !(overseer(user) && canManageStore(user, storeId))) fail(403, "You can't log that for this shop.")
  const store = await storeById(db, storeId)
  const today = todayIn(store.timezone)
  const date = b.date ?? today
  if (!isValidDate(date) || date > today) fail(422, 'Pick a date that has happened.')
  if (date < addDays(today, -62)) fail(422, 'That date is too long ago.')
  const note = (b.note ?? '').trim().slice(0, 1000)
  if (!note) fail(422, kind === 'complaint' ? 'Say what the customer complained about.' : 'Say what you saw.')
  const [row] = await db
    .insert(schema.shopFines)
    .values({ storeId, date, kind, note, dueDate: kind === 'complaint' ? addDays(date, s.complaintDays) : null, outcome: kind === 'complaint' ? 'open' : null, createdBy: user.id, createdAt: Date.now() })
    .returning()
  await audit(db, user, { action: 'create', entity: 'shop_fine', entityId: row.id, storeId, after: { kind, date, note, dueDate: row.dueDate } })
  return c.json({ id: row.id })
})

bonusRoutes.put('/fines/:id/outcome', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const id = intParam(c.req.param('id'))
  const [f] = await db.select().from(schema.shopFines).where(eq(schema.shopFines.id, id))
  if (!f || f.kind !== 'complaint' || f.removedAt) fail(404, 'Complaint not found.')
  if (!canManageStore(user, f.storeId)) fail(403, "You can't update that complaint.")
  const b = await body<{ outcome?: string; note?: string }>(c)
  if (b.outcome !== 'won_back' && b.outcome !== 'not_won_back' && b.outcome !== 'open') fail(422, 'Pick won back or not.')
  // Reopening a closed complaint is for the regional or an admin.
  if (b.outcome === 'open' && !overseer(user)) fail(403, 'Only the regional can reopen a complaint.')
  const note = (b.note ?? '').trim().slice(0, 1000)
  if (b.outcome !== 'open' && !note) fail(422, 'Say how it was followed up.')
  const patch = b.outcome === 'open' ? { outcome: 'open' as const, outcomeNote: null, outcomeBy: null, outcomeAt: null } : { outcome: b.outcome as 'won_back' | 'not_won_back', outcomeNote: note, outcomeBy: user.id, outcomeAt: Date.now() }
  await db.update(schema.shopFines).set(patch).where(eq(schema.shopFines.id, id))
  await audit(db, user, { action: 'update', entity: 'shop_fine', entityId: id, storeId: f.storeId, before: { outcome: f.outcome, outcomeNote: f.outcomeNote }, after: { outcome: patch.outcome, outcomeNote: patch.outcomeNote } })
  return c.json({ ok: true })
})

bonusRoutes.delete('/fines/:id', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const id = intParam(c.req.param('id'))
  const [f] = await db.select().from(schema.shopFines).where(eq(schema.shopFines.id, id))
  if (!f || f.removedAt) fail(404, 'Not found.')
  if (!canManageStore(user, f.storeId) || !(overseer(user) || f.createdBy === user.id)) fail(403, "You can't remove that.")
  const b = await body<{ reason?: string }>(c)
  const reason = (b.reason ?? '').trim().slice(0, 500)
  if (!reason) fail(422, 'Say why it should be removed.')
  await db.update(schema.shopFines).set({ removedAt: Date.now(), removedBy: user.id, removedReason: reason }).where(eq(schema.shopFines.id, id))
  await audit(db, user, { action: 'delete', entity: 'shop_fine', entityId: id, storeId: f.storeId, before: f, reason })
  return c.json({ ok: true })
})

// ---- labor rate grade set by hand ----

bonusRoutes.put('/shop/:storeId/labor', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const storeId = intParam(c.req.param('storeId'), 'storeId')
  if (!overseer(user) || !canManageStore(user, storeId)) fail(403, 'Only the regional or an admin can set a grade.')
  const b = await body<{ month?: string; grade?: number | null; note?: string }>(c)
  if (!isMonth(b.month)) fail(422, 'Pick a month.')
  const month = b.month as string
  const [before] = await db.select().from(schema.shopBonusGrades).where(and(eq(schema.shopBonusGrades.storeId, storeId), eq(schema.shopBonusGrades.month, month), eq(schema.shopBonusGrades.category, 'labor')))
  if (b.grade == null) {
    if (before) await db.delete(schema.shopBonusGrades).where(eq(schema.shopBonusGrades.id, before.id))
    await audit(db, user, { action: 'delete', entity: 'shop_bonus_grade', entityId: before?.id ?? null, storeId, before: before ?? null, after: { month, category: 'labor', grade: null } })
    return c.json({ ok: true })
  }
  if (!Number.isInteger(b.grade) || b.grade < 1 || b.grade > 5) fail(422, 'The grade must be 1 to 5.')
  const note = (b.note ?? '').trim().slice(0, 1000)
  if (!note) fail(422, 'Say why you are setting the grade.')
  const values = { storeId, month, category: 'labor' as const, grade: b.grade, note, setBy: user.id, setAt: Date.now() }
  await db.insert(schema.shopBonusGrades).values(values).onConflictDoUpdate({ target: [schema.shopBonusGrades.storeId, schema.shopBonusGrades.month, schema.shopBonusGrades.category], set: { grade: values.grade, note, setBy: user.id, setAt: values.setAt } })
  await audit(db, user, { action: before ? 'update' : 'create', entity: 'shop_bonus_grade', storeId, before: before ?? null, after: values })
  return c.json({ ok: true })
})

// ---- settings (admins) ----

bonusRoutes.put('/settings', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  if (user.access !== 'admin') fail(403, 'Only admins can change the bonus rules.')
  const b = await body<Record<string, unknown>>(c)
  const before = normalizeBonusSettings((await loadSettings(db)).bonus)
  const after = normalizeBonusSettings({ ...before, ...b })
  const shopIds = new Set((await allStores(db)).map((st) => st.id))
  after.teams = after.teams.map((t) => ({ ...t, storeIds: t.storeIds.filter((x) => shopIds.has(x)) }))
  await db.insert(schema.settings).values({ key: 'bonus', value: after }).onConflictDoUpdate({ target: schema.settings.key, set: { value: after } })
  await audit(db, user, { action: 'update', entity: 'settings', entityId: 'bonus', before, after })
  return c.json({ ok: true })
})

/** Open complaints at this person's shops, for the menu count. */
export async function openComplaintsCount(db: DB, user: CurrentUser): Promise<number> {
  const ids = overseer(user) ? await myManagedStoreIds(db, user) : user.access === 'manager' && user.storeId != null && canManageStore(user, user.storeId) ? [user.storeId] : []
  if (!ids.length) return 0
  const rows = await db
    .select({ id: schema.shopFines.id })
    .from(schema.shopFines)
    .where(and(inArray(schema.shopFines.storeId, ids), eq(schema.shopFines.kind, 'complaint'), eq(schema.shopFines.outcome, 'open'), isNull(schema.shopFines.removedAt)))
  return rows.length
}
