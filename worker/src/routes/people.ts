import { Hono } from 'hono'
import { and, desc, eq, gte, inArray, isNotNull, isNull, lte, ne } from 'drizzle-orm'
import * as schema from '../db/schema'
import { audit, body, displayName, fail, intParam, loadSettings, requireManager, storeById, usersByIds, type AppEnv, type CurrentUser, type DB } from '../lib/core'
import { ROLE_LABEL, type Role } from '../../../shared/constants'
import { addDays, daysBetween, isValidDate, todayIn, utcToZoned, zonedToUtc } from '../../../shared/dates'
import { benchTarget, FOLLOW_UP_KIND_LABEL } from '../../../shared/followups'
import { buildSessions, canManageStore, canSeeWages, dueState, shiftMinutes } from '../../../shared/rules'
import { canCorrect, COACHING_LABEL, coachingProblem, newHireChecklist, reviewProblem, type CoachingInput, type ReviewInput } from '../../../shared/teamRecords'
import { DAY_NAMES, dayText, normalizeDay, preferenceSummary, type Preferences } from '../../../shared/availability'
import { publicPerson } from './team'
import { personInsights } from '../lib/insights'
import { dismissUntil } from '../../../shared/insights'

/**
 * Team records (docs/team-records.md, requested by Dustin, Dec 16, 2026): one page per person, written reviews and
 * coaching notes. Store Managers (their store), Regional Managers (their stores) and Admins; never the employee, and
 * a store manager's own record is kept by their regional.
 */
export const peopleRoutes = new Hono<AppEnv>()

type UserRow = typeof schema.users.$inferSelect

export async function personFor(db: DB, viewer: CurrentUser, id: number): Promise<UserRow> {
  const u = await db.query.users.findFirst({ where: eq(schema.users.id, id) })
  if (!u) fail(404, 'Person not found.')
  if (u.id === viewer.id) fail(403, viewer.access === 'admin' ? 'Another admin keeps your record.' : 'Your regional manager keeps your record.')
  if (viewer.access !== 'admin' && (u.storeId == null || !canManageStore(viewer, u.storeId))) fail(403, "You don't have access to that person.")
  return u
}

const tzOf = async (db: DB, u: UserRow) => (u.storeId != null ? (await storeById(db, u.storeId)).timezone : 'America/Chicago')
const dateIn = (ms: number, tz: string) => utcToZoned(ms, tz).date
const money = (c: number | null) => (c == null ? '' : `$${(c / 100).toFixed(2)}`)

export interface HistoryItem {
  date: string
  at: number // for ordering within a day
  kind: 'hired' | 'role' | 'pay' | 'raise' | 'review' | 'coaching' | 'follow_up' | 'attendance' | 'time_off' | 'left'
  title: string
  detail?: string | null
  by?: string | null
  review?: unknown
  coaching?: unknown
}

/**
 * The leadership bench (Dec 16, 2026): Animals and leaders a manager marked "Ready, waiting for a spot" at a raise
 * check, per store. Regionals see their stores, admins all, store managers their own. Only while still in that role.
 */
peopleRoutes.get('/bench', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  if (!['admin', 'regional', 'manager'].includes(user.access)) fail(403, 'Managers only.')
  const rows = (await db.select().from(schema.users).where(and(eq(schema.users.active, true), isNotNull(schema.users.benchRole)))).filter(
    (u) => u.benchRole === u.role && u.storeId != null && u.id !== user.id && canManageStore(user, u.storeId),
  )
  const stores = new Map((await db.select().from(schema.stores)).map((s) => [s.id, s.name]))
  const leaders = await db.select({ storeId: schema.users.storeId, role: schema.users.role }).from(schema.users).where(and(eq(schema.users.active, true), inArray(schema.users.role, ['shift_leader', 'assistant_manager', 'manager'])))
  return c.json(
    rows
      .map((u) => ({
        id: u.id,
        name: displayName(u),
        storeId: u.storeId,
        storeName: stores.get(u.storeId!) ?? '',
        role: u.role,
        readyFor: benchTarget(u.role as Role),
        since: u.benchSince,
        note: u.benchNote,
        // How many already hold the role they're ready for at that store (2–3 Shift Leaders is typical).
        holdingTarget: leaders.filter((l) => l.storeId === u.storeId && l.role === benchTarget(u.role as Role)).length,
      }))
      .sort((a, b) => a.storeName.localeCompare(b.storeName) || (a.since ?? '').localeCompare(b.since ?? '')),
  )
})

/** Got it on a weekly suggestion: hidden at that shop for settings.insights.dismissDays. */
peopleRoutes.post('/suggestions/dismiss', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const b = await body<{ storeId: number; key: string }>(c)
  const storeId = intParam(String(b.storeId), 'store')
  requireManager(user, storeId)
  if (!b.key || typeof b.key !== 'string' || b.key.length > 100) fail(422, 'Unknown suggestion.')
  const store = await storeById(db, storeId)
  const settings = await loadSettings(db)
  await db.insert(schema.suggestionDismissals).values({ storeId, key: b.key, until: dismissUntil(todayIn(store.timezone), settings.insights), by: user.id, createdAt: Date.now() })
  return c.json({ ok: true })
})

/** Facts, readiness for the next role, suggested review ratings and sentences (docs/team-insights.md). */
/**
 * Find a person by name (the owner's search, Dec 21, 2026; regionals and admins too): people at the shops this person
 * oversees, current and former. Opens their page.
 */
peopleRoutes.get('/search', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  if (user.access !== 'admin' && user.access !== 'regional') fail(403, 'Regional managers, admins and the owner only.')
  const q = (c.req.query('q') ?? '').trim().toLowerCase()
  if (q.length < 2) return c.json([])
  const stores = new Map((await db.select().from(schema.stores)).map((s) => [s.id, s]))
  const words = q.split(/\s+/)
  const rows = (await db.select().from(schema.users))
    .filter((u) => u.storeId != null && stores.get(u.storeId)?.kind !== 'hq' && canManageStore(user, u.storeId))
    .filter((u) => words.every((w) => `${u.firstName} ${u.lastName}`.toLowerCase().includes(w)))
    .sort((a, b) => Number(b.active) - Number(a.active) || a.firstName.localeCompare(b.firstName))
    .slice(0, 12)
  return c.json(rows.map((u) => ({ id: u.id, name: displayName(u), role: u.role ? ROLE_LABEL[u.role as Role] : null, storeName: stores.get(u.storeId!)?.name ?? null, active: u.active })))
})

peopleRoutes.get('/:id/insights', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const u = await personFor(db, user, intParam(c.req.param('id')))
  return c.json(await personInsights(db, u, todayIn(await tzOf(db, u))))
})

/** Take someone off the leadership bench (not ready after all). */
peopleRoutes.delete('/:id/bench', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const u = await personFor(db, user, intParam(c.req.param('id')))
  if (!u.benchRole) return c.json({ ok: true })
  const b = await body<{ note?: string }>(c).catch(() => ({}) as { note?: string })
  await db.update(schema.users).set({ benchRole: null, benchSince: null, benchNote: null }).where(eq(schema.users.id, u.id))
  await audit(db, user, { action: 'bench_remove', entity: 'user', entityId: u.id, storeId: u.storeId, before: { benchRole: u.benchRole, benchSince: u.benchSince, benchNote: u.benchNote }, after: null, reason: b.note?.trim() || null })
  return c.json({ ok: true })
})

peopleRoutes.get('/:id', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const u = await personFor(db, user, intParam(c.req.param('id')))
  const settings = await loadSettings(db)
  const tz = await tzOf(db, u)
  const today = todayIn(tz)
  const now = Date.now()
  const wages = u.storeId != null ? canSeeWages(user, u.storeId) : user.access === 'admin'
  const from28 = addDays(today, -28)
  const [roles, raises, reviews, notes, followUps, attLog, flags, timeOff, shifts, punches, avail, prefs, regional, payAudit, firstShift] = await Promise.all([
    db.select().from(schema.roleChanges).where(eq(schema.roleChanges.userId, u.id)),
    db.select().from(schema.raiseRequests).where(eq(schema.raiseRequests.userId, u.id)),
    db.select().from(schema.reviews).where(eq(schema.reviews.userId, u.id)).orderBy(desc(schema.reviews.date)),
    db.select().from(schema.coachingNotes).where(eq(schema.coachingNotes.userId, u.id)).orderBy(desc(schema.coachingNotes.date)),
    db.select().from(schema.followUps).where(eq(schema.followUps.userId, u.id)),
    db.select().from(schema.attendanceLog).where(eq(schema.attendanceLog.userId, u.id)),
    db.select().from(schema.attendanceFlags).where(and(eq(schema.attendanceFlags.userId, u.id), gte(schema.attendanceFlags.date, addDays(today, -90)), ne(schema.attendanceFlags.status, 'disregarded'))),
    db.select().from(schema.timeOff).where(and(eq(schema.timeOff.userId, u.id), eq(schema.timeOff.status, 'approved'))),
    db.select().from(schema.shifts).where(and(eq(schema.shifts.userId, u.id), gte(schema.shifts.date, from28), lte(schema.shifts.date, addDays(today, 14)))),
    db.select().from(schema.punches).where(and(eq(schema.punches.userId, u.id), isNull(schema.punches.deletedAt), gte(schema.punches.at, zonedToUtc(from28, 0, tz)), lte(schema.punches.at, zonedToUtc(today, 0, tz)))),
    db.query.availability.findFirst({ where: eq(schema.availability.userId, u.id) }),
    db.query.preferences.findFirst({ where: eq(schema.preferences.userId, u.id) }),
    db.select().from(schema.regionalStores).where(eq(schema.regionalStores.userId, u.id)),
    wages ? db.select().from(schema.auditLog).where(and(eq(schema.auditLog.entity, 'user'), eq(schema.auditLog.entityId, String(u.id)), eq(schema.auditLog.action, 'update'))) : Promise.resolve([]),
    db.query.shifts.findFirst({ where: eq(schema.shifts.userId, u.id) }),
  ])
  const peopleIds = [...raises.flatMap((r) => [r.requestedBy, r.decidedBy ?? r.requestedBy]), ...reviews.map((r) => r.createdBy), ...notes.map((n) => n.createdBy), ...followUps.flatMap((f) => (f.doneBy ? [f.doneBy] : [])), ...attLog.map((a) => a.createdBy), ...payAudit.flatMap((a) => (a.actorId ? [a.actorId] : []))]
  const names = new Map((await usersByIds(db, peopleIds)).map((p) => [p.id, displayName(p)]))
  const who = (id: number | null | undefined) => (id ? (names.get(id) ?? null) : null)

  const history: HistoryItem[] = []
  if (u.hireDate) history.push({ date: u.hireDate, at: 0, kind: 'hired', title: 'Hired' })
  for (const r of roles) {
    if (!r.fromRole) continue
    history.push({ date: r.date, at: r.createdAt, kind: 'role', title: `${ROLE_LABEL[r.fromRole as Role] ?? r.fromRole} → ${ROLE_LABEL[r.toRole as Role] ?? r.toRole ?? 'no role'}`, by: who(r.createdBy) })
  }
  for (const r of raises) {
    const change = [r.toRole !== r.fromRole ? `${ROLE_LABEL[r.fromRole as Role] ?? '—'} → ${ROLE_LABEL[r.toRole as Role] ?? '—'}` : null, wages && r.toWageCents !== r.fromWageCents ? `${money(r.fromWageCents)} → ${money(r.toWageCents)}` : null].filter(Boolean).join(', ')
    history.push({ date: dateIn(r.createdAt, tz), at: r.createdAt, kind: 'raise', title: `Raise or promotion recommended${change ? `: ${change}` : ''}`, detail: r.note, by: who(r.requestedBy) })
    if (r.decidedAt && (r.status === 'approved' || r.status === 'denied'))
      history.push({ date: dateIn(r.decidedAt, tz), at: r.decidedAt, kind: 'raise', title: r.status === 'approved' ? 'Raise or promotion approved' : 'Raise or promotion denied', detail: r.decisionNote, by: who(r.decidedBy) })
  }
  // Pay changed directly by a regional or admin (raise requests are already listed).
  for (const a of payAudit) {
    const before = (a.before ?? {}) as { wageCents?: number | null }
    const after = (a.after ?? {}) as { wageCents?: number | null }
    if (!('wageCents' in after) || after.wageCents === before.wageCents || String(a.reason ?? '').startsWith('Raise request')) continue
    history.push({ date: dateIn(a.at, tz), at: a.at, kind: 'pay', title: `Pay changed: ${money(before.wageCents ?? null)} → ${money(after.wageCents ?? null)}`, detail: a.reason, by: who(a.actorId) })
  }
  const reviewOut = (r: (typeof reviews)[number]) => ({ ...r, byName: who(r.createdBy), canCorrect: canCorrect(r, user.id, now) })
  for (const r of reviews) history.push({ date: r.date, at: r.createdAt, kind: 'review', title: 'Review', by: who(r.createdBy), review: reviewOut(r) })
  const noteOut = (n: (typeof notes)[number]) => ({ ...n, byName: who(n.createdBy), canCorrect: canCorrect(n, user.id, now) })
  for (const n of notes) history.push({ date: n.date, at: n.createdAt, kind: 'coaching', title: COACHING_LABEL[n.kind], by: who(n.createdBy), coaching: noteOut(n) })
  // A store manager never sees their own regional-only follow-ups, but they can't open their own page anyway.
  for (const f of followUps.filter((f) => f.doneAt)) {
    const decided = { wait: 'wait', recommended: 'recommended', raised: 'raised', ready: 'ready, waiting for a spot' }
    const label = f.kind === 'raise_check' ? `Raise check${f.decision ? `: ${decided[f.decision]}` : ''}` : FOLLOW_UP_KIND_LABEL[f.kind]
    history.push({ date: dateIn(f.doneAt!, tz), at: f.doneAt!, kind: 'follow_up', title: label, detail: [f.note, f.outcome ? `Outcome: ${f.outcome}` : null].filter(Boolean).join('\n'), by: who(f.doneBy) })
  }
  for (const a of attLog) {
    history.push({ date: a.date, at: a.createdAt, kind: 'attendance', title: a.kind === 'late' ? 'Late clock-in logged' : a.kind === 'no_show' ? 'No clock-in logged' : 'Attendance note', detail: [a.text, a.comment].filter(Boolean).join(' · '), by: who(a.createdBy) })
  }
  for (const t of timeOff) {
    history.push({ date: t.startDate, at: 0, kind: 'time_off', title: `Time off${t.endDate !== t.startDate ? ` through ${t.endDate}` : ''} (${t.type})`, detail: t.note })
  }
  if (u.leftDate) history.push({ date: u.leftDate, at: Number.MAX_SAFE_INTEGER, kind: 'left', title: `Left (${u.leftReason ?? 'other'})`, detail: u.leftNote })
  history.sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at)

  const past = shifts.filter((s) => s.date < today)
  const { sessions } = buildSessions(punches, now)
  const firstCheckIn = followUps.filter((f) => f.kind === 'trainee_checkin' || f.kind === 'new_hire_2w').sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0]
  const openCheck = followUps.find((f) => f.kind === 'raise_check' && !f.doneAt)
  const person = { ...publicPerson(u, user, today, settings), regionalStoreIds: regional.map((r) => r.storeId) }
  if (openCheck && 'nextRaise' in person) Object.assign(person, { nextRaise: openCheck.dueDate, raiseDue: dueState(openCheck.dueDate, today, settings.reviews.dueSoonDays) })

  return c.json({
    bench: u.benchRole && u.benchRole === u.role ? { readyFor: benchTarget(u.role as Role), since: u.benchSince, note: u.benchNote } : null,
    person: { ...person, storeName: u.storeId != null ? (await storeById(db, u.storeId)).name : null, daysEmployed: u.hireDate ? daysBetween(u.hireDate, today) : null, leftDate: u.leftDate, lastSignInAt: u.lastSignInAt },
    reviewAreas: settings.reviews.areas,
    checklist: newHireChecklist({
      hireDate: u.hireDate,
      today,
      signedIn: u.lastSignInAt != null,
      availabilitySet: !!avail,
      preferencesSet: !!prefs,
      firstShift: !!firstShift,
      firstCheckInDone: firstCheckIn ? firstCheckIn.doneAt != null : u.role === 'trainee' ? false : null,
    }),
    recent: {
      scheduledMinutes: past.reduce((n, s) => n + shiftMinutes(s), 0),
      workedMinutes: sessions.filter((s) => !s.open).reduce((n, s) => n + s.workedMinutes, 0),
      upcomingShifts: shifts.filter((s) => s.date >= today).length,
      late30: flags.filter((f) => f.kind === 'late' && f.date >= addDays(today, -30)).length,
      late90: flags.filter((f) => f.kind === 'late').length,
      noShow90: flags.filter((f) => f.kind === 'no_show').length,
    },
    openFollowUps: followUps
      .filter((f) => !f.doneAt && !(f.audience === 'regional' && user.access === 'manager'))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      .map((f) => ({ id: f.id, label: FOLLOW_UP_KIND_LABEL[f.kind], note: f.note, dueDate: f.dueDate, due: dueState(f.dueDate, today, 0) })),
    availability: avail ? { weekMinutes: avail.weekMinutes, days: avail.days.map((d, i) => ({ day: DAY_NAMES[i], text: dayText(normalizeDay(d)) })) } : null,
    preferences: prefs ? preferenceSummary({ positions: prefs.positions, time: prefs.time } as Preferences) : null,
    latestReview: reviews[0] ? reviewOut(reviews[0]) : null,
    history,
  })
})

// ---------------------------------------------------------------------------
// Reviews
// ---------------------------------------------------------------------------

function reviewFields(b: Partial<ReviewInput>) {
  return {
    date: String(b.date ?? ''),
    ratings: (b.ratings && typeof b.ratings === 'object' ? b.ratings : {}) as Record<string, number>,
    strengths: String(b.strengths ?? '').trim(),
    workOn: String(b.workOn ?? '').trim(),
    goals: String(b.goals ?? '').trim() || null,
    note: String(b.note ?? '').trim() || null,
  }
}

peopleRoutes.post('/:id/reviews', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const u = await personFor(db, user, intParam(c.req.param('id')))
  const settings = await loadSettings(db)
  const today = todayIn(await tzOf(db, u))
  const r = reviewFields(await body<Partial<ReviewInput>>(c))
  const why = reviewProblem(r, settings.reviews.areas, today)
  if (why) fail(422, why)
  const ratings = Object.fromEntries(settings.reviews.areas.map((a) => [a, r.ratings[a]]))
  const [row] = await db.insert(schema.reviews).values({ userId: u.id, storeId: u.storeId, ...r, ratings, createdBy: user.id, createdAt: Date.now() }).returning()
  // The latest review date drives when the next one is due.
  if (!u.lastReviewDate || r.date >= u.lastReviewDate) await db.update(schema.users).set({ lastReviewDate: r.date }).where(eq(schema.users.id, u.id))
  await audit(db, user, { action: 'create', entity: 'review', entityId: row.id, storeId: u.storeId, before: { lastReviewDate: u.lastReviewDate }, after: row })
  return c.json({ id: row.id })
})

peopleRoutes.put('/reviews/:rid', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const row = await db.query.reviews.findFirst({ where: eq(schema.reviews.id, intParam(c.req.param('rid'))) })
  if (!row) fail(404, 'Review not found.')
  const u = await personFor(db, user, row.userId)
  if (!canCorrect(row, user.id, Date.now())) fail(403, 'Only the person who wrote it can correct it, within 7 days.')
  const settings = await loadSettings(db)
  const today = todayIn(await tzOf(db, u))
  const r = reviewFields(await body<Partial<ReviewInput>>(c))
  const areas = Object.keys(row.ratings).length ? Object.keys(row.ratings) : settings.reviews.areas
  const why = reviewProblem(r, areas, today)
  if (why) fail(422, why)
  const ratings = Object.fromEntries(areas.map((a) => [a, r.ratings[a]]))
  const [after] = await db.update(schema.reviews).set({ ...r, ratings, updatedAt: Date.now() }).where(eq(schema.reviews.id, row.id)).returning()
  const latest = await db.query.reviews.findFirst({ where: eq(schema.reviews.userId, u.id), orderBy: desc(schema.reviews.date) })
  if (latest && latest.date !== u.lastReviewDate) await db.update(schema.users).set({ lastReviewDate: latest.date }).where(eq(schema.users.id, u.id))
  await audit(db, user, { action: 'update', entity: 'review', entityId: row.id, storeId: u.storeId, before: row, after })
  return c.json({ ok: true })
})

// ---------------------------------------------------------------------------
// Coaching notes
// ---------------------------------------------------------------------------

function noteFields(b: Partial<CoachingInput>): CoachingInput {
  return { kind: b.kind as CoachingInput['kind'], date: String(b.date ?? ''), what: String(b.what ?? '').trim(), agreed: String(b.agreed ?? '').trim(), checkInOn: b.checkInOn ? String(b.checkInOn) : null }
}

peopleRoutes.post('/:id/coaching', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const u = await personFor(db, user, intParam(c.req.param('id')))
  if (u.storeId == null) fail(422, 'Coaching notes are for people at a store.')
  const today = todayIn(await tzOf(db, u))
  const n = noteFields(await body<Partial<CoachingInput>>(c))
  const why = coachingProblem(n, today)
  if (why) fail(422, why)
  const now = Date.now()
  let followUpId: number | null = null
  if (n.checkInOn && isValidDate(n.checkInOn)) {
    const [f] = await db
      .insert(schema.followUps)
      .values({ userId: u.id, storeId: u.storeId, kind: 'manual', note: `Check in after ${COACHING_LABEL[n.kind].toLowerCase()} (${n.date}): ${n.agreed}`.slice(0, 500), dueDate: n.checkInOn, createdBy: user.id, createdAt: now })
      .returning()
    followUpId = f.id
  }
  const [row] = await db.insert(schema.coachingNotes).values({ userId: u.id, storeId: u.storeId, kind: n.kind, date: n.date, what: n.what, agreed: n.agreed, followUpId, createdBy: user.id, createdAt: now }).returning()
  await audit(db, user, { action: 'create', entity: 'coaching_note', entityId: row.id, storeId: u.storeId, after: row })
  return c.json({ id: row.id, followUpId })
})

peopleRoutes.put('/coaching/:nid', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const row = await db.query.coachingNotes.findFirst({ where: eq(schema.coachingNotes.id, intParam(c.req.param('nid'))) })
  if (!row) fail(404, 'Note not found.')
  const u = await personFor(db, user, row.userId)
  if (!canCorrect(row, user.id, Date.now())) fail(403, 'Only the person who wrote it can correct it, within 7 days.')
  const today = todayIn(await tzOf(db, u))
  const n = noteFields(await body<Partial<CoachingInput>>(c))
  const why = coachingProblem({ ...n, checkInOn: null }, today)
  if (why) fail(422, why)
  const [after] = await db.update(schema.coachingNotes).set({ kind: n.kind, date: n.date, what: n.what, agreed: n.agreed, updatedAt: Date.now() }).where(eq(schema.coachingNotes.id, row.id)).returning()
  await audit(db, user, { action: 'update', entity: 'coaching_note', entityId: row.id, storeId: u.storeId, before: row, after })
  return c.json({ ok: true })
})

/** The latest review per person, for raise approvals. Keyed by user id. */
export async function latestReviews(db: DB, userIds: number[]) {
  if (!userIds.length) return new Map<number, typeof schema.reviews.$inferSelect & { byName: string | null }>()
  const rows = await db.select().from(schema.reviews).where(inArray(schema.reviews.userId, [...new Set(userIds)])).orderBy(desc(schema.reviews.date), desc(schema.reviews.createdAt))
  const latest = new Map<number, (typeof rows)[number]>()
  for (const r of rows) if (!latest.has(r.userId)) latest.set(r.userId, r)
  const names = new Map((await usersByIds(db, [...latest.values()].map((r) => r.createdBy))).map((p) => [p.id, displayName(p)]))
  return new Map([...latest].map(([k, r]) => [k, { ...r, byName: names.get(r.createdBy) ?? null }]))
}

// Printed check-in sheet (docs/shop-grades.md §4): personal data leaves Crew on paper, so each print is logged.
peopleRoutes.post('/:id/printed', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const u = await personFor(db, user, intParam(c.req.param('id')))
  await audit(db, user, { action: 'print', entity: 'user', entityId: u.id, storeId: u.storeId, reason: 'Check-in sheet printed' })
  return c.json({ ok: true })
})
