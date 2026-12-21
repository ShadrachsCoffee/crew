import { trainingStatus } from '../../../shared/training'
import { storeWorkload } from '../lib/workload'
import { busierStation } from '../../../shared/workload'
import { Hono } from 'hono'
import { and, desc, eq, gte, inArray, lte } from 'drizzle-orm'
import * as schema from '../db/schema'
import { canSeeWages } from '../../../shared/rules'
import { audit, body, displayName, fail, intParam, loadSettings, requireManager, requireStoreWork, storeById, type AppEnv, type DB } from '../lib/core'
import { addDays, mondayOf, todayIn, weekDays, zonedToUtc, weekdayIndex } from '../../../shared/dates'
import { deadlineStatus } from '../../../shared/deadlines'
import { lastSchedulableDate } from '../../../shared/rules'
import { layoutPositions, shopLayout, stationCaps } from '../../../shared/shopLayout'
import { promosOn } from '../../../shared/promos'
import { autoRules, DEFAULT_AUTO_RULES, generateWeek, rulesSummary, validateRules, type AutoRules, type GenPerson, type GenSummary } from '../../../shared/autoSchedule'
import { positionPeople } from '../../../shared/storeData'
import type { Position } from '../../../shared/constants'
import { loadShopData } from '../lib/storeData'
import { calendarDays } from './calendar'
import { storeAvailability } from './availability'
import { promosFor } from '../lib/promos'
import { markEdited, shiftOut, weekParam } from './schedule'
import { runEdits } from '../lib/autoEdits'
import { hasSales, projectedWeek } from '../lib/sales'

/**
 * Auto-schedule (docs/auto-schedule.md): per-store switch and rules, Generate this week, Undo.
 * Store Managers (their store), Regional Managers (their stores) and Admins can use it and change the rules
 * (decided by Dustin, Dec 11, 2026). Every change and every run is audit-logged.
 */
export const autoScheduleRoutes = new Hono<AppEnv>()

type Store = typeof schema.stores.$inferSelect
type Run = typeof schema.autoScheduleRuns.$inferSelect

/** Running auto-schedule is schedule work a covering Assistant Manager may do; its rules stay with the manager (docs/covering.md). */
async function storeFor(db: DB, user: Parameters<typeof requireManager>[0], storeId: number, rules = false): Promise<Store> {
  if (rules) requireManager(user, storeId)
  else requireStoreWork(user, storeId)
  const store = await storeById(db, storeId)
  if (store.kind !== 'store') fail(404, 'Headquarters has no schedule.')
  return store
}

/** Labor cost reveals wages: only for those who can see them (not a covering Assistant Manager). */
function withoutWages(s: RunSummary, user: Parameters<typeof requireManager>[0], storeId: number): RunSummary {
  return canSeeWages(user, storeId) ? s : { ...s, laborCents: null, labor: s.labor ? { ...s.labor, costCents: null, pct: null } : s.labor }
}

async function settingsFor(db: DB, storeId: number) {
  const row = await db.query.autoScheduleSettings.findFirst({ where: eq(schema.autoScheduleSettings.storeId, storeId) })
  return { enabled: row?.enabled ?? false, autoDraft: row?.autoDraft ?? false, rules: autoRules(row?.rules) }
}

async function latestRun(db: DB, storeId: number, week: string): Promise<Run | undefined> {
  return db.query.autoScheduleRuns.findFirst({
    where: and(eq(schema.autoScheduleRuns.storeId, storeId), eq(schema.autoScheduleRuns.weekStart, week)),
    orderBy: desc(schema.autoScheduleRuns.id),
  })
}

export type RunSummary = GenSummary & { mode: 'replace' | 'fill'; removedCount: number; keptCount: number; published: boolean; day?: string | null; lockedCount?: number; auto?: boolean }

autoScheduleRoutes.get('/', async (c) => {
  const db = c.get('db')
  const storeId = intParam(c.req.query('storeId'), 'store')
  const store = await storeFor(db, c.get('user'), storeId)
  const week = weekParam(c.req.query('week'))
  const s = await settingsFor(db, storeId)
  const run = await latestRun(db, storeId, week)
  const by = run ? await db.query.users.findFirst({ where: eq(schema.users.id, run.createdBy) }) : null
  return c.json({
    enabled: s.enabled,
    autoDraft: s.autoDraft,
    rules: s.rules,
    defaults: DEFAULT_AUTO_RULES,
    summaryText: rulesSummary(s.rules),
    salesData: await hasSales(db, storeId, todayIn(store.timezone)), // labor target and busy days need Touchpoint sales
    lastRun: run
      ? { id: run.id, createdAt: run.createdAt, createdBy: by ? displayName(by) : '?', mode: run.mode, summary: withoutWages(run.summary as RunSummary, c.get('user'), storeId), undone: run.undoneAt != null, edits: run.undoneAt == null ? await runEdits(db, run) : null }
      : null,
  })
})

autoScheduleRoutes.put('/settings', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const b = await body<{ storeId: number; enabled?: boolean; autoDraft?: boolean; rules?: Partial<AutoRules> }>(c)
  const storeId = intParam(String(b.storeId), 'store')
  await storeFor(db, user, storeId, true)
  const before = await settingsFor(db, storeId)
  if (b.enabled !== undefined && typeof b.enabled !== 'boolean') fail(422, 'Pick on or off.')
  if (b.autoDraft !== undefined && typeof b.autoDraft !== 'boolean') fail(422, 'Pick on or off.')
  if (b.rules !== undefined) {
    const errors = validateRules(b.rules)
    if (errors.length) fail(422, errors[0])
  }
  const after = { enabled: b.enabled ?? before.enabled, autoDraft: b.autoDraft ?? before.autoDraft, rules: b.rules ? autoRules({ ...before.rules, ...b.rules }) : before.rules }
  const row = { enabled: after.enabled, autoDraft: after.autoDraft, rules: after.rules as unknown as Record<string, unknown>, updatedBy: user.id, updatedAt: Date.now() }
  await db.insert(schema.autoScheduleSettings).values({ storeId, ...row }).onConflictDoUpdate({ target: schema.autoScheduleSettings.storeId, set: row })
  await audit(db, user, { action: 'update', entity: 'auto_schedule', entityId: storeId, storeId, before, after })
  return c.json({ ...after, summaryText: rulesSummary(after.rules) })
})

const chunk = <T,>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n))

autoScheduleRoutes.post('/generate', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const b = await body<{ storeId: number; week: string; mode: 'replace' | 'fill'; date?: string | null }>(c)
  const storeId = intParam(String(b.storeId), 'store')
  const store = await storeFor(db, user, storeId)
  const week = weekParam(b.week)
  const mode = b.mode === 'fill' ? 'fill' : b.mode === 'replace' ? 'replace' : fail(422, 'Pick Replace or Fill the gaps.')
  const { enabled, rules } = await settingsFor(db, storeId)
  if (!enabled) fail(422, 'Turn auto-schedule on for this store first.')
  // One day instead of the whole week (requested by Dustin, Dec 16, 2026).
  const day = b.date == null || b.date === '' ? null : String(b.date)
  const r = await runGenerate(db, store, week, mode, day, rules, user, user.id)
  return c.json({ ...r, summary: withoutWages(r.summary, user, storeId) })
})

/** Generate a draft for a week (or one day of it), save it as a run, and audit it. `actor` is null for the automatic draft. */
export async function runGenerate(db: DB, store: Store, week: string, mode: 'replace' | 'fill', day: string | null, rules: AutoRules, actor: { id: number } | null, createdBy: number, auto = false) {
  const storeId = store.id
  const settings = await loadSettings(db)
  const today = todayIn(store.timezone)
  const days = weekDays(week)
  if (days[5] < today) fail(422, "Past weeks can't be changed.")
  if (days[0] > lastSchedulableDate(today, settings.scheduling.weeksAhead)) fail(422, `Schedules can only be built ${settings.scheduling.weeksAhead} weeks ahead.`)
  if (day != null && (!days.includes(day) || day < today)) fail(422, 'Pick a day from today on in this week.')

  const everyone = await db.select().from(schema.users).where(and(eq(schema.users.storeId, storeId), eq(schema.users.active, true)))
  // Trainees in Phase I of their training (docs/training.md §3) get training shifts by hand, never generated ones.
  const traineeIds = everyone.filter((p) => p.role === 'trainee').map((p) => p.id)
  const trainingRows = traineeIds.length ? await db.select().from(schema.trainingEntries).where(inArray(schema.trainingEntries.userId, traineeIds)) : []
  const inPhase1 = new Set(traineeIds.filter((id) => { const rows = trainingRows.filter((r) => r.userId === id); return rows.length > 0 && trainingStatus(rows, todayIn(store.timezone)).phase === 1 }))
  const people = everyone.filter((p) => !inPhase1.has(p.id))
  const ids = people.map((p) => p.id)
  const [hours, promos, avail, weekShifts, history, off, wk, sales] = await Promise.all([
    calendarDays(db, storeId, days),
    promosFor(db, storeId, days[0], days[5]),
    storeAvailability(db, storeId),
    db.select().from(schema.shifts).where(and(eq(schema.shifts.storeId, storeId), gte(schema.shifts.date, days[0]), lte(schema.shifts.date, days[5]))),
    ids.length ? db.select().from(schema.shifts).where(and(inArray(schema.shifts.userId, ids), gte(schema.shifts.date, addDays(week, -21)), lte(schema.shifts.date, addDays(week, -1)))) : Promise.resolve([]),
    ids.length
      ? db.select().from(schema.timeOff).where(and(inArray(schema.timeOff.userId, ids), inArray(schema.timeOff.status, ['approved', 'pending']), lte(schema.timeOff.startDate, days[5]), gte(schema.timeOff.endDate, days[0])))
      : Promise.resolve([]),
    db.query.weeks.findFirst({ where: and(eq(schema.weeks.storeId, storeId), eq(schema.weeks.weekStart, week)) }),
    projectedWeek(db, storeId, days),
  ])
  // Which station has more drink work during each day's midday shift (Station workload; null without drink data).
  const work = await storeWorkload(db, storeId)
  const middayStation = (date: string) => {
    const h = hours[date]
    if (!work || h.closed || h.open == null) return null
    return busierStation(work, weekdayIndex(date), Math.floor((h.open + 4 * 60) / 60), Math.ceil((h.open + 10 * 60) / 60))
  }
  // People needed at each station by the hour on that weekday, for staffing by the hour.
  const needOn = (date: string) => (work ? work.cells.filter((c) => c.weekday === weekdayIndex(date)).map((c) => ({ hour: c.hour, hotBar: c.hotBarPeople, middle: c.middlePeople })) : null)
  const salesOn = new Map(sales.days.map((d) => [d.date, d]))
  // Skill: hours and rush-hour pace at each position over the last 13 whole weeks (Store data's estimate).
  const skillTo = addDays(mondayOf(today), -2)
  const shop = await loadShopData(db, store, addDays(skillTo, -13 * 7 + 1), skillTo)
  const byPos = positionPeople(shop.sales, shop.clock, shop.scheduled, addDays(skillTo, -13 * 7 + 1), skillTo)
  const skills = new Map<number, NonNullable<GenPerson['skills']>>()
  for (const [pos, list] of Object.entries(byPos) as [Position, (typeof byPos)[Position]][])
    for (const x of list) skills.set(x.userId, { ...(skills.get(x.userId) ?? {}), [pos]: { minutes: x.minutes, pace: x.pace } })
  // Replace only touches today on (or the one day); earlier days stay as they are, and so do locked shifts.
  const removed = mode === 'replace' ? weekShifts.filter((s) => s.date >= today && !s.locked && (day == null || s.date === day)) : []
  const lockedCount = weekShifts.filter((s) => s.locked && s.date >= today && (day == null || s.date === day)).length
  const removedIds = new Set(removed.map((s) => s.id))
  const keep = weekShifts.filter((s) => !removedIds.has(s.id)).map((s) => shiftOut(s, store.timezone))
  const out = (s: typeof schema.shifts.$inferSelect) => shiftOut(s, store.timezone)

  const result = generateWeek({
    days: days.filter((date) => day == null || date === day).map((date) => ({ date, hours: hours[date], promos: promosOn(date, promos), sales: sales.weekCents != null ? { cents: salesOn.get(date)!.cents, level: salesOn.get(date)!.level } : null, middayStation: middayStation(date), need: needOn(date) })),
    today,
    people: people.map((p) => ({ id: p.id, name: displayName(p), role: p.role, wageCents: p.wageCents, availability: avail.availability[p.id] ?? null, preferences: avail.preferences[p.id] ?? null, skills: skills.get(p.id) })),
    positions: layoutPositions(shopLayout(store.layout)),
    approvedOff: off.filter((t) => t.status === 'approved'),
    pendingOff: off.filter((t) => t.status === 'pending'),
    keep,
    history: history.map(out),
    rules,
    limits: { weeklyMaxMinutes: settings.scheduling.weeklyOvertimeMinutes, maxShiftMinutes: settings.scheduling.maxShiftMinutes },
    seed: Date.now() >>> 0,
    weekSalesCents: sales.weekCents,
    caps: stationCaps(shopLayout(store.layout), settings.stationCaps),
  })

  for (const part of chunk([...removedIds], 90)) await db.delete(schema.shifts).where(inArray(schema.shifts.id, part))
  const now = Date.now()
  const createdIds: number[] = []
  for (const part of chunk(result.shifts, 10)) {
    const rows = await db
      .insert(schema.shifts)
      .values(part.map((s) => ({ storeId, userId: s.userId, date: s.date, startsAt: zonedToUtc(s.date, s.startMin, store.timezone), endsAt: zonedToUtc(s.date, s.endMin, store.timezone), segments: s.segments, note: s.note ?? null, source: 'auto' as const, createdAt: now })))
      .returning({ id: schema.shifts.id })
    createdIds.push(...rows.map((r) => r.id))
  }
  if (removed.length || createdIds.length) await markEdited(db, storeId, week, now)
  const summary: RunSummary = { ...result.summary, mode, removedCount: removed.length, keptCount: keep.length, published: wk?.status === 'published', day, lockedCount, auto }
  const [run] = await db
    .insert(schema.autoScheduleRuns)
    .values({ storeId, weekStart: week, mode, rules, removed, createdIds, summary, createdBy, createdAt: now })
    .returning()
  await audit(db, actor, { action: auto ? 'auto_schedule_draft' : 'auto_schedule', entity: 'week', entityId: week, storeId, before: { shifts: weekShifts.length, removed: removed.length }, after: { created: createdIds.length, unfilled: result.summary.unfilled.length, mode, day, rules } })
  return { runId: run.id, summary }
}


/** Undo the latest run for a week: remove what it made and put back what it replaced. */
autoScheduleRoutes.post('/undo', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const b = await body<{ runId: number }>(c)
  const run = (await db.query.autoScheduleRuns.findFirst({ where: eq(schema.autoScheduleRuns.id, intParam(String(b.runId), 'run')) })) ?? fail(404, 'Run not found.')
  const store = await storeFor(db, user, run.storeId)
  if (run.undoneAt) fail(422, 'That run was already undone.')
  if ((await latestRun(db, run.storeId, run.weekStart))?.id !== run.id) fail(422, 'Only the latest run for a week can be undone.')
  if (addDays(run.weekStart, 5) < todayIn(store.timezone)) fail(422, "Past weeks can't be changed.")
  for (const part of chunk(run.createdIds, 90)) await db.delete(schema.shifts).where(inArray(schema.shifts.id, part))
  const removed = run.removed as (typeof schema.shifts.$inferSelect)[]
  for (const part of chunk(removed, 8)) await db.insert(schema.shifts).values(part).onConflictDoNothing()
  await markEdited(db, run.storeId, run.weekStart)
  await db.update(schema.autoScheduleRuns).set({ undoneAt: Date.now(), undoneBy: user.id }).where(eq(schema.autoScheduleRuns.id, run.id))
  await audit(db, user, { action: 'auto_schedule_undo', entity: 'week', entityId: run.weekStart, storeId: run.storeId, before: { created: run.createdIds.length }, after: { restored: removed.length } })
  return c.json({ removed: run.createdIds.length, restored: removed.length })
})

// ---------------------------------------------------------------------------
// Draft waiting before the deadline (requested by Dustin, Dec 16, 2026)
// ---------------------------------------------------------------------------

/** The draft is made at 6 AM store time on the Monday before the week's Saturday 7 PM deadline. */
export const AUTO_DRAFT_DAYS_BEFORE_DEADLINE = 5
export const AUTO_DRAFT_MINUTES = 6 * 60

/**
 * For stores with auto-schedule and "draft ready" on: once it's time, generate the next week due if it's still empty
 * and was never generated. Nothing is published or texted; the manager reviews and publishes as usual.
 */
export async function autoDraftJob(db: DB, now = Date.now()) {
  const rows = await db.select().from(schema.autoScheduleSettings).where(and(eq(schema.autoScheduleSettings.enabled, true), eq(schema.autoScheduleSettings.autoDraft, true)))
  const settings = await loadSettings(db)
  let made = 0
  for (const row of rows) {
    try {
      const store = await storeById(db, row.storeId)
      if (store.kind !== 'store' || !store.active) continue
      const today = todayIn(store.timezone, now)
      const weeks = await db.select({ week: schema.weeks.weekStart, firstPublishedAt: schema.weeks.firstPublishedAt }).from(schema.weeks).where(and(eq(schema.weeks.storeId, store.id), gte(schema.weeks.weekStart, mondayOf(today))))
      const next = deadlineStatus(weeks, now, today, settings.scheduling, store.timezone, settings.scheduling.weeksAhead).next
      if (!next) continue
      const draftAt = zonedToUtc(addDays(next.date, -AUTO_DRAFT_DAYS_BEFORE_DEADLINE), AUTO_DRAFT_MINUTES, store.timezone)
      if (now < draftAt) continue
      const days = weekDays(next.week)
      const [existing, run] = await Promise.all([
        db.select({ id: schema.shifts.id }).from(schema.shifts).where(and(eq(schema.shifts.storeId, store.id), gte(schema.shifts.date, days[0]), lte(schema.shifts.date, days[5]))).limit(1),
        latestRun(db, store.id, next.week),
      ])
      if (existing.length || run) continue
      // The run is recorded under the store's manager (or an admin), and the summary says it was automatic.
      const owner =
        (await db.query.users.findFirst({ where: and(eq(schema.users.storeId, store.id), eq(schema.users.role, 'manager'), eq(schema.users.active, true)) })) ??
        (await db.query.users.findFirst({ where: and(eq(schema.users.access, 'admin'), eq(schema.users.active, true)) }))
      if (!owner) continue
      await runGenerate(db, store, next.week, 'replace', null, autoRules(row.rules), null, owner.id, true)
      made++
    } catch (e) {
      console.error('auto draft failed', row.storeId, e)
    }
  }
  return made
}
