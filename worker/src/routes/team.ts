import { Hono } from 'hono'
import { and, asc, desc, eq, gte, inArray, isNull, lte, ne, or } from 'drizzle-orm'
import * as schema from '../db/schema'
import {
  allStores,
  audit,
  auditRow,
  body,
  displayName,
  fail,
  hashPin,
  intParam,
  loadSettings,
  myManagedStoreIds,
  requireManager,
  storeById,
  usersByIds,
  type AppEnv,
  type CurrentUser,
  type DB,
} from '../lib/core'
import { ACCESS, LEFT_REASONS, ROLE_LABEL, ROLES, type Role } from '../../../shared/constants'
import { addDays, daysBetween, fmtTimeIn, isValidDate, normalizePhone, todayIn, zonedToUtc } from '../../../shared/dates'
import { benchTarget, FOLLOW_UP_KIND_LABEL, gradeSinceOf, reviewCountsForCheck, timingFor, validateWait, waitStreak } from '../../../shared/followups'
import { closeRaiseCheck, raiseCheckAfterDenial, readyOnRaiseCheck, reviewMissingForCheck, syncAutoFollowUps, waitOnRaiseCheck } from '../lib/followups'
import { roleChangeRow, syncStoreManagers } from '../lib/history'
import {
  canDecideRaise,
  canEditPayAndRole,
  canManageStore,
  canOverseeStore,
  canRecommendRaise,
  canSeeWages,
  buildSessions,
  growthSchedule,
  dueState,
  isValidPin,
  shiftMinutes,
} from '../../../shared/rules'
import { hqStore } from './hq'
import { canPlaceOrders } from '../../../shared/orders'
import { latestReviews } from './people'

import { parseBirthday } from '../../../shared/birthdays'
import { directPromotionTo, promotionWage } from '../../../shared/promotions'

type UserRow = typeof schema.users.$inferSelect

export function publicPerson(u: UserRow, viewer: CurrentUser, today: string, settings: Awaited<ReturnType<typeof loadSettings>>) {
  const wages = u.storeId != null ? canSeeWages(viewer, u.storeId) : viewer.access === 'admin'
  return {
    id: u.id,
    firstName: u.firstName,
    lastName: u.lastName,
    name: displayName(u),
    phone: u.phone,
    access: u.access,
    role: u.role,
    storeId: u.storeId,
    hireDate: u.hireDate,
    birthday: u.birthday,
    bio: u.bio,
    photoAt: u.photoAt,
    lastReviewDate: u.lastReviewDate,
    lastRaiseDate: wages ? u.lastRaiseDate : null,
    wageCents: wages ? u.wageCents : null,
    hasPin: !!u.pinHash,
    // Warehouse orders: the manager's switch (null = by role) and what it comes to.
    canOrder: u.canOrder,
    orders: canPlaceOrders(u),
    active: u.active,
    ...(wages ? growthSchedule(u, settings, today) : {}),
  }
}

async function getPerson(db: DB, id: number) {
  const u = await db.query.users.findFirst({ where: eq(schema.users.id, id) })
  if (!u) fail(404, 'Person not found.')
  return u
}

function requireCanManagePerson(viewer: CurrentUser, u: UserRow) {
  if (viewer.access === 'admin') return
  if (u.storeId == null || !canManageStore(viewer, u.storeId)) fail(403, "You don't have access to that person.")
}

export const teamRoutes = new Hono<AppEnv>()

teamRoutes.get('/', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const storeId = c.req.query('storeId')
  const includeInactive = c.req.query('inactive') === '1'
  const settings = await loadSettings(db)
  const today = todayIn('America/Chicago')
  let rows: UserRow[]
  if (storeId === 'admins') {
    if (user.access !== 'admin') fail(403, 'Admins only.')
    // Headquarters: admins, regional managers and HQ staff (Dec 21, 2026).
    const hq = await hqStore(db)
    const atHq = hq ? or(inArray(schema.users.access, ['owner', 'admin', 'regional']), eq(schema.users.storeId, hq.id)) : inArray(schema.users.access, ['owner', 'admin', 'regional'])
    rows = await db
      .select()
      .from(schema.users)
      .where(includeInactive ? atHq : and(atHq, eq(schema.users.active, true)))
      .orderBy(asc(schema.users.firstName))
  } else {
    const sid = intParam(storeId, 'store')
    requireManager(user, sid)
    rows = await db
      .select()
      .from(schema.users)
      .where(includeInactive ? eq(schema.users.storeId, sid) : and(eq(schema.users.storeId, sid), eq(schema.users.active, true)))
      .orderBy(asc(schema.users.firstName))
  }
  const regional = await db.select().from(schema.regionalStores)
  // "Raise" on the team list is the next raise check: an open one's date (a Wait moves it), else when one comes due.
  const openChecks =
    storeId === 'admins'
      ? []
      : await db.select().from(schema.followUps).where(and(eq(schema.followUps.storeId, intParam(storeId, 'store')), eq(schema.followUps.kind, 'raise_check'), isNull(schema.followUps.doneAt)))
  return c.json(
    rows
      .sort((a, b) => ROLES.indexOf(b.role ?? 'trainee') - ROLES.indexOf(a.role ?? 'trainee') || a.firstName.localeCompare(b.firstName))
      .map((u) => {
        const out = { ...publicPerson(u, user, today, settings), regionalStoreIds: regional.filter((r) => r.userId === u.id).map((r) => r.storeId) }
        const check = openChecks.find((f) => f.userId === u.id)
        if (check && 'nextRaise' in out) Object.assign(out, { nextRaise: check.dueDate, raiseDue: dueState(check.dueDate, today, settings.reviews.dueSoonDays) })
        return out
      }),
  )
})

/** There is only one owner (Dustin, Dec 21, 2026). */
async function requireNoOtherOwner(db: DB, exceptId?: number) {
  const owners = await db.select().from(schema.users).where(and(eq(schema.users.access, 'owner'), eq(schema.users.active, true)))
  const other = owners.find((o) => o.id !== exceptId)
  if (other) fail(409, `${displayName(other)} is already set as the owner. Change their access first.`)
}

teamRoutes.post('/', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const b = await body<{ firstName: string; lastName: string; phone: string; role: Role; storeId: number; atHq?: boolean; wageCents?: number; hireDate?: string; access?: string }>(c)
  const phone = normalizePhone(String(b.phone ?? ''))
  if (!b.firstName?.trim() || !b.lastName?.trim()) fail(422, 'Enter a first and last name.')
  if (!phone) fail(422, 'Enter a 10-digit phone number.')
  const access = (b.access ?? 'crew') as UserRow['access']
  if (!ACCESS.includes(access)) fail(422, 'Unknown access level.')
  if (access !== 'crew' && access !== 'manager' && user.access !== 'admin') fail(403, 'Only admins can add admins and regional managers.')
  // Headquarters (Dustin, Dec 21, 2026): admins, the owner, regional managers and HQ staff (the accountant and others)
  // are assigned to Headquarters. Only admins add people there; HQ staff are Crew access with no shop role.
  const hq = await hqStore(db)
  if (access === 'owner') await requireNoOtherOwner(db)
  const atHq = access === 'owner' || access === 'admin' || access === 'regional' || !!b.atHq
  if (atHq && !hq) fail(422, 'There is no Headquarters location yet.')
  if (b.atHq && user.access !== 'admin') fail(403, 'Only admins add people at Headquarters.')
  if (b.atHq && access === 'manager') fail(422, "Headquarters isn't a shop, so it has no store manager.")
  const storeId = atHq ? hq!.id : intParam(String(b.storeId), 'store')
  if (!atHq) requireManager(user, storeId)
  const role = atHq ? null : (b.role ?? null)
  if (role != null && !ROLES.includes(role)) fail(422, 'Unknown role.')
  // Store managers can add new hires but not other managers.
  if (user.access === 'manager' && (access !== 'crew' || role === 'manager' || role === 'assistant_manager'))
    fail(403, 'Your regional manager adds managers and assistant managers.')
  if (b.hireDate && !isValidDate(b.hireDate)) fail(422, 'Invalid hire date.')
  if (b.wageCents != null && (!Number.isInteger(b.wageCents) || b.wageCents < 0 || b.wageCents > 10_000)) fail(422, 'Enter a valid wage.')
  const existing = await db.query.users.findFirst({ where: eq(schema.users.phone, phone) })
  if (existing) fail(409, `That phone number already belongs to ${displayName(existing)}.`)

  const [created] = await db
    .insert(schema.users)
    .values({
      firstName: b.firstName.trim(),
      lastName: b.lastName.trim(),
      phone,
      access,
      role,
      storeId,
      wageCents: b.wageCents ?? null,
      hireDate: b.hireDate ?? todayIn('America/Chicago'),
      createdAt: Date.now(),
    })
    .returning()
  await audit(db, user, { action: 'create', entity: 'user', entityId: created.id, storeId, after: { ...created, pinHash: undefined } })
  if (access === 'manager') await syncStoreManagers(db, [storeId])
  return c.json({ id: created.id })
})

teamRoutes.patch('/:id', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const u = await getPerson(db, intParam(c.req.param('id')))
  requireCanManagePerson(user, u)
  const b = await body<Partial<{ firstName: string; lastName: string; phone: string; hireDate: string; birthday: string | null; active: boolean; role: Role | null; wageCents: number | null; access: UserRow['access']; storeId: number | null; regionalStoreIds: number[]; reason: string; canOrder: boolean | null; leftDate: string; leftReason: string; leftNote: string }>>(c)
  const settings = await loadSettings(db)
  const patch: Partial<UserRow> = {}
  if (b.firstName !== undefined) patch.firstName = String(b.firstName).trim() || fail(422, 'First name is required.')
  if (b.lastName !== undefined) patch.lastName = String(b.lastName).trim() || fail(422, 'Last name is required.')
  if (b.phone !== undefined) {
    const p = normalizePhone(String(b.phone))
    if (!p) fail(422, 'Enter a 10-digit phone number.')
    const other = await db.query.users.findFirst({ where: eq(schema.users.phone, p) })
    if (other && other.id !== u.id) fail(409, `That phone number already belongs to ${displayName(other)}.`)
    patch.phone = p
  }
  if (b.canOrder !== undefined) {
    // Who can place the shop's warehouse orders (Dustin, Dec 15, 2026): the store manager's call, per person.
    if (u.access !== 'crew' || u.storeId == null) fail(422, 'Only shop crew are switched on or off; the Store Manager can always order.')
    patch.canOrder = b.canOrder === null ? null : !!b.canOrder
  }
  if (b.hireDate !== undefined) {
    if (!isValidDate(b.hireDate)) fail(422, 'Invalid hire date.')
    patch.hireDate = b.hireDate
  }
  if (b.birthday !== undefined) {
    // Month and day only, no year (shared/birthdays.ts). Empty clears it.
    patch.birthday = b.birthday === null || b.birthday === '' ? null : (parseBirthday(b.birthday) ?? fail(422, 'Pick a month and day for the birthday.'))
  }
  if (b.active !== undefined && !!b.active !== u.active) {
    if (u.id === user.id) fail(422, "You can't deactivate yourself.")
    patch.active = !!b.active
    if (!b.active) {
      // Last day and reason feed turnover on the manager report.
      const today = todayIn('America/Chicago')
      const last = b.leftDate ?? today
      if (!isValidDate(last) || last > today) fail(422, 'Pick their last day (today or earlier).')
      if (u.hireDate && last < u.hireDate) fail(422, 'Their last day is before their hire date.')
      if (!b.leftReason || !(LEFT_REASONS as readonly string[]).includes(b.leftReason)) fail(422, 'Pick why they left.')
      patch.leftDate = last
      patch.leftReason = b.leftReason as UserRow['leftReason']
      patch.leftNote = b.leftNote?.trim() || null
    } else {
      patch.leftDate = null
      patch.leftReason = null
      patch.leftNote = null
    }
  }

  const hq = await hqStore(db)
  if (b.role != null && b.role !== u.role && hq && (b.storeId ?? u.storeId) === hq.id) fail(422, "People at Headquarters don't have a shop role.")
  const payChange = b.role !== undefined && b.role !== u.role || b.wageCents !== undefined && b.wageCents !== u.wageCents
  if (payChange) {
    const sid = u.storeId
    if (!(user.access === 'admin' || (sid != null && canEditPayAndRole(user, sid))))
      fail(403, 'Store managers recommend raises and promotions instead of changing them directly.')
    if (b.role != null && !ROLES.includes(b.role)) fail(422, 'Unknown role.')
    if (b.wageCents != null && (!Number.isInteger(b.wageCents) || b.wageCents < 0 || b.wageCents > 10_000)) fail(422, 'Enter a valid wage.')
    if (user.access === 'regional' && settings.approvals.regionalChangesNeedAdmin) {
      // Open question 7: when on, a regional's direct change becomes a request for an admin.
      const [req] = await db
        .insert(schema.raiseRequests)
        .values({
          userId: u.id,
          storeId: sid!,
          requestedBy: user.id,
          fromRole: u.role,
          toRole: b.role !== undefined ? b.role : u.role,
          fromWageCents: u.wageCents,
          toWageCents: b.wageCents !== undefined ? b.wageCents : u.wageCents,
          note: b.reason?.trim() || 'Change by regional manager',
          status: 'awaiting_admin',
          createdAt: Date.now(),
        })
        .returning()
      await audit(db, user, { action: 'request', entity: 'raise_request', entityId: req.id, storeId: sid, after: req })
      await closeRaiseCheck(db, u, user, 'recommended', req.note, req.id)
    } else {
      if (b.role !== undefined) patch.role = b.role
      if (b.wageCents !== undefined && b.wageCents !== u.wageCents) {
        patch.wageCents = b.wageCents
        patch.lastRaiseDate = todayIn('America/Chicago')
      }
      // A new role or wage starts a new period for raise checks.
      patch.gradeSince = todayIn('America/Chicago')
      await closeRaiseCheck(db, u, user, 'raised', b.reason?.trim() || 'Role or wage changed.')
    }
  }
  if (b.access !== undefined && b.access !== u.access) {
    if (user.access !== 'admin') fail(403, 'Only admins change access levels.')
    if (!ACCESS.includes(b.access)) fail(422, 'Unknown access level.')
    if (u.id === user.id) fail(422, "You can't change your own access.")
    patch.access = b.access
    // Admins and regional managers belong to Headquarters (Dec 21, 2026).
    if (b.access === 'owner') await requireNoOtherOwner(db, u.id)
    if ((b.access === 'owner' || b.access === 'admin' || b.access === 'regional') && hq && u.storeId !== hq.id) {
      b.storeId = hq.id
    }
    if (b.access === 'manager' && hq && (b.storeId ?? u.storeId) === hq.id) fail(422, 'Pick their shop: Headquarters has no store manager.')
  }
  if (b.storeId != null && hq && b.storeId === hq.id && b.storeId !== u.storeId && user.access !== 'admin') fail(403, 'Only admins move people to Headquarters.')
  if (b.storeId !== undefined && b.storeId !== u.storeId) {
    if (b.storeId != null) {
      // Moving someone needs access to both stores.
      requireManager(user, b.storeId)
      if (user.access === 'manager') fail(403, 'Your regional manager moves people between stores.')
    }
    patch.storeId = b.storeId
    patch.pinHash = null // PINs are unique per store
  }

  if (payChange && user.access === 'regional' && settings.approvals.regionalChangesNeedAdmin && Object.keys(patch).length === 0)
    return c.json({ ok: true, awaitingAdmin: true })
  const ops: Promise<unknown>[] = []
  if (Object.keys(patch).length) {
    await db.update(schema.users).set(patch).where(eq(schema.users.id, u.id))
    if (patch.role !== undefined && patch.role !== u.role) await db.insert(schema.roleChanges).values(roleChangeRow(u, u.role, patch.role, user.id))
    if (patch.access !== undefined || patch.storeId !== undefined || patch.active !== undefined) await syncStoreManagers(db, [u.storeId, patch.storeId])
    const before: Record<string, unknown> = {}
    const after: Record<string, unknown> = {}
    for (const k of Object.keys(patch) as (keyof UserRow)[]) {
      if (k === 'pinHash') continue
      before[k] = u[k]
      after[k] = patch[k]
    }
    ops.push(audit(db, user, { action: 'update', entity: 'user', entityId: u.id, storeId: u.storeId, before, after, reason: b.reason ?? null }))
  }
  if (b.regionalStoreIds !== undefined) {
    if (user.access !== 'admin') fail(403, 'Only admins assign regional stores.')
    const before = (await db.select().from(schema.regionalStores).where(eq(schema.regionalStores.userId, u.id))).map((r) => r.storeId)
    const ids = [...new Set(b.regionalStoreIds.map(Number))]
    await db.batch([
      db.delete(schema.regionalStores).where(eq(schema.regionalStores.userId, u.id)),
      ...ids.map((storeId) => db.insert(schema.regionalStores).values({ userId: u.id, storeId })),
      db.insert(schema.auditLog).values(auditRow(user, { action: 'update', entity: 'regional_stores', entityId: u.id, before, after: ids })),
    ] as never)
  }
  await Promise.all(ops)
  return c.json({ ok: true })
})

/** Set or reset an employee's clock-in PIN. Omit `pin` to generate one. */
/** The wage per role admins set (Settings → Rules), for anyone who sees wages: new-hire and recommendation forms start from it. */
teamRoutes.get('/role-wages', async (c) => {
  const user = c.get('user')
  if (!['admin', 'regional', 'manager'].includes(user.access)) fail(403, 'Managers only.')
  return c.json((await loadSettings(c.get('db'))).approvals.startingWageCents)
})

/** What a direct promotion would do (for the Promote button): new role, wage before and after, the starting wage. */
teamRoutes.get('/:id/promote', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const u = await db.query.users.findFirst({ where: eq(schema.users.id, intParam(c.req.param('id'))) })
  if (!u || !u.active || u.storeId == null) fail(404, 'Person not found.')
  requireManager(user, u.storeId)
  const toRole = u.id === user.id ? null : directPromotionTo(u.role as Role | null)
  if (!toRole) return c.json({ toRole: null })
  const settings = await loadSettings(db)
  const wages = canSeeWages(user, u.storeId)
  return c.json({
    toRole,
    fromWageCents: wages ? u.wageCents : null,
    toWageCents: wages ? promotionWage(u.wageCents, toRole, settings.approvals.startingWageCents) : null,
    startingCents: wages ? (settings.approvals.startingWageCents[toRole] ?? null) : null,
  })
})

/**
 * Promote Trainee → Barista or Barista → Animal directly (shared/promotions.ts): store managers (their shop), regionals,
 * admins. Not covering Assistant Managers. The wage rises to the new role's starting wage if it's below it.
 */
teamRoutes.post('/:id/promote', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const u = await db.query.users.findFirst({ where: eq(schema.users.id, intParam(c.req.param('id'))) })
  if (!u || !u.active || u.storeId == null) fail(404, 'Person not found.')
  requireManager(user, u.storeId)
  if (u.id === user.id) fail(403, "You can't promote yourself.")
  const toRole = directPromotionTo(u.role as Role | null) ?? fail(422, 'Only Trainees and Baristas are promoted here. Recommend other promotions to your regional manager.')
  const b = await body<{ reason?: string }>(c)
  const reason = b.reason?.trim()
  if (!reason) fail(422, 'Add a short note on why they are ready.')
  const pending = await db.query.raiseRequests.findFirst({ where: and(eq(schema.raiseRequests.userId, u.id), inArray(schema.raiseRequests.status, ['pending', 'awaiting_admin'])) })
  if (pending) fail(409, 'A recommendation for this person is waiting with your regional manager.')
  const store = await storeById(db, u.storeId)
  const today = todayIn(store.timezone)
  const noReview = await reviewMissingForCheck(db, u, today)
  if (noReview) fail(422, noReview)
  const settings = await loadSettings(db)
  const wage = promotionWage(u.wageCents, toRole, settings.approvals.startingWageCents)
  const patch: Partial<UserRow> = { role: toRole, gradeSince: today, benchRole: null }
  if (wage !== u.wageCents) {
    patch.wageCents = wage
    patch.lastRaiseDate = today
  }
  await db.update(schema.users).set(patch).where(eq(schema.users.id, u.id))
  await db.insert(schema.roleChanges).values(roleChangeRow(u, u.role, toRole, user.id, today))
  await audit(db, user, { action: 'promote', entity: 'user', entityId: u.id, storeId: u.storeId, before: { role: u.role, wageCents: u.wageCents }, after: { role: toRole, wageCents: wage }, reason })
  await closeRaiseCheck(db, u, user, 'raised', `Promoted to ${ROLE_LABEL[toRole]}. ${reason}`)
  return c.json({ ok: true, role: toRole, wageCents: canSeeWages(user, u.storeId) ? wage : null })
})

teamRoutes.post('/:id/pin', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const u = await getPerson(db, intParam(c.req.param('id')))
  requireCanManagePerson(user, u)
  if (u.storeId == null) fail(422, 'Only people with a home store clock in.')
  const b = await body<{ pin?: string }>(c).catch(() => ({}) as { pin?: string })
  let pin = b.pin
  if (pin != null && !isValidPin(pin)) fail(422, 'PINs are 4 to 6 digits.')
  for (let attempt = 0; attempt < 30; attempt++) {
    const candidate = pin ?? String(1000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000))
    const hash = await hashPin(c.env, u.storeId, candidate)
    const taken = await db.query.users.findFirst({ where: and(eq(schema.users.storeId, u.storeId), eq(schema.users.pinHash, hash)) })
    if (taken && taken.id !== u.id) {
      if (pin) fail(409, 'Someone at this store already uses that PIN. Pick another.')
      continue
    }
    await db.update(schema.users).set({ pinHash: hash }).where(eq(schema.users.id, u.id))
    await audit(db, user, { action: 'reset_pin', entity: 'user', entityId: u.id, storeId: u.storeId })
    return c.json({ pin: candidate })
  }
  fail(409, 'Could not find a free PIN. Try entering one.')
})

// ---------------------------------------------------------------------------
// Follow-ups
// ---------------------------------------------------------------------------

export const followUpRoutes = new Hono<AppEnv>()

followUpRoutes.get('/', async (c) => {
  const db = c.get('db')
  const sid = intParam(c.req.query('storeId'), 'store')
  const user = c.get('user')
  requireManager(user, sid)
  // Automatic follow-ups (check-ins, late clock-ins, raise checks) are created as they come due.
  await syncAutoFollowUps(db, [sid])
  // A store manager's own raise check is for their regional manager.
  const mineOnly = user.access === 'manager'
  const rows = await db
    .select({ f: schema.followUps, firstName: schema.users.firstName, lastName: schema.users.lastName, role: schema.users.role })
    .from(schema.followUps)
    .innerJoin(schema.users, eq(schema.users.id, schema.followUps.userId))
    .where(c.req.query('all') === '1' ? eq(schema.followUps.storeId, sid) : and(eq(schema.followUps.storeId, sid), isNull(schema.followUps.doneAt)))
    .orderBy(asc(schema.followUps.dueDate))
  return c.json(rows.filter((r) => !mineOnly || r.f.audience === 'manager').map((r) => ({ ...r.f, name: `${r.firstName} ${r.lastName}`, role: r.role, auto: r.f.kind !== 'manual' })))
})

followUpRoutes.post('/', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const b = await body<{ userId: number; note: string; dueDate: string }>(c)
  const u = await getPerson(db, intParam(String(b.userId), 'person'))
  requireCanManagePerson(user, u)
  if (!b.note?.trim()) fail(422, 'Add a note.')
  if (!isValidDate(b.dueDate)) fail(422, 'Pick a due date.')
  const [row] = await db
    .insert(schema.followUps)
    .values({ userId: u.id, storeId: u.storeId!, kind: 'manual', note: b.note.trim(), dueDate: b.dueDate, createdBy: user.id, createdAt: Date.now() })
    .returning()
  return c.json(row)
})

followUpRoutes.post('/:id/done', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const id = intParam(c.req.param('id'))
  const b = await body<{ outcome?: string }>(c).catch(() => ({}) as { outcome?: string })
  const f = await db.query.followUps.findFirst({ where: eq(schema.followUps.id, id) })
  if (!f) fail(404, 'Not found.')
  requireFollowUp(user, f)
  if (f.doneAt) fail(409, 'That follow-up is already done.')
  if (f.kind === 'raise_check') fail(422, 'A raise check is closed by recommending a raise or promotion, or by choosing Wait.')
  const outcome = b.outcome?.trim() || null
  await db.update(schema.followUps).set({ doneAt: Date.now(), doneBy: user.id, outcome }).where(eq(schema.followUps.id, id))
  // A finished repeating check-in (Trainee 2 weeks, role 2 months) schedules the next one.
  if (f.kind === 'role_checkin' || f.kind === 'trainee_checkin') await syncAutoFollowUps(db, [f.storeId])
  return c.json({ ok: true })
})

/** Raise check: wait and look again on a later date. */
followUpRoutes.post('/:id/wait', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const id = intParam(c.req.param('id'))
  const b = await body<{ nextDate: string; note: string }>(c)
  const f = await db.query.followUps.findFirst({ where: eq(schema.followUps.id, id) })
  if (!f) fail(404, 'Not found.')
  requireFollowUp(user, f)
  if (f.kind !== 'raise_check') fail(422, 'Only raise checks can wait.')
  if (f.doneAt) fail(409, 'That raise check is already decided.')
  const [p, store, settings] = await Promise.all([getPerson(db, f.userId), db.query.stores.findFirst({ where: eq(schema.stores.id, f.storeId) }), loadSettings(db)])
  const today = todayIn(store?.timezone ?? 'America/Chicago')
  const why = validateWait(b.nextDate ?? '', b.note ?? '', today, timingFor(settings.followUps, p.role)?.maxWaitDays ?? 180)
  if (why) fail(422, why)
  const noReview = await reviewMissingForCheck(db, p, today)
  if (noReview) fail(422, noReview)
  const r = await waitOnRaiseCheck(db, f, p, user, b.nextDate, b.note.trim())
  return c.json({ ok: true, nextId: r.next.id, waits: r.waits })
})

/** Raise check: ready for the next role, waiting for a spot (Animals and up). Puts them on the leadership bench. */
followUpRoutes.post('/:id/ready', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const b = await body<{ note: string }>(c)
  const f = await db.query.followUps.findFirst({ where: eq(schema.followUps.id, intParam(c.req.param('id'))) })
  if (!f) fail(404, 'Not found.')
  requireFollowUp(user, f)
  if (f.kind !== 'raise_check') fail(422, 'Only raise checks can be closed this way.')
  if (f.doneAt) fail(409, 'That raise check is already decided.')
  const [p, store, settings] = await Promise.all([getPerson(db, f.userId), db.query.stores.findFirst({ where: eq(schema.stores.id, f.storeId) }), loadSettings(db)])
  if (!timingFor(settings.followUps, p.role)?.bench || !benchTarget(p.role)) fail(422, `"Ready, waiting for a spot" is for Animals and leadership.`)
  if (!b.note?.trim()) fail(422, 'Add a note: why are they ready?')
  const today = todayIn(store?.timezone ?? 'America/Chicago')
  const noReview = await reviewMissingForCheck(db, p, today)
  if (noReview) fail(422, noReview)
  const r = await readyOnRaiseCheck(db, f, p, user, b.note.trim(), today)
  return c.json({ ok: true, nextId: r.next.id })
})

/** Store managers act on their store's follow-ups; a store manager's own raise check belongs to the regional. */
function requireFollowUp(user: CurrentUser, f: { storeId: number; audience: 'manager' | 'regional' }) {
  requireManager(user, f.storeId)
  if (f.audience === 'regional' && user.access === 'manager') fail(403, 'Your regional manager handles that one.')
}

/** What a manager needs in front of them for the conversation. */
followUpRoutes.get('/:id/summary', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const id = intParam(c.req.param('id'))
  const f = await db.query.followUps.findFirst({ where: eq(schema.followUps.id, id) })
  if (!f) fail(404, 'Not found.')
  requireFollowUp(user, f)
  const [p, store, settings] = await Promise.all([getPerson(db, f.userId), db.query.stores.findFirst({ where: eq(schema.stores.id, f.storeId) }), loadSettings(db)])
  const tz = store?.timezone ?? 'America/Chicago'
  const today = todayIn(tz)
  const from90 = addDays(today, -90)
  const from28 = addDays(today, -28)
  const [lates, shifts, punches, prefs, history, flags] = await Promise.all([
    db
      .select()
      .from(schema.attendanceFlags)
      .where(and(eq(schema.attendanceFlags.userId, p.id), gte(schema.attendanceFlags.date, from90), ne(schema.attendanceFlags.status, 'disregarded')))
      .orderBy(desc(schema.attendanceFlags.date)),
    db.select().from(schema.shifts).where(and(eq(schema.shifts.userId, p.id), gte(schema.shifts.date, from28), lte(schema.shifts.date, addDays(today, 14)))),
    db
      .select()
      .from(schema.punches)
      .where(and(eq(schema.punches.userId, p.id), isNull(schema.punches.deletedAt), gte(schema.punches.at, zonedToUtc(from28, 0, tz)), lte(schema.punches.at, zonedToUtc(today, 0, tz)))),
    db.query.preferences.findFirst({ where: eq(schema.preferences.userId, p.id) }),
    db
      .select({ f: schema.followUps, firstName: schema.users.firstName, lastName: schema.users.lastName })
      .from(schema.followUps)
      .leftJoin(schema.users, eq(schema.users.id, schema.followUps.doneBy))
      .where(and(eq(schema.followUps.userId, p.id), ne(schema.followUps.id, f.id)))
      .orderBy(desc(schema.followUps.dueDate))
      .limit(6),
    db.select().from(schema.touchpointFlags).where(and(eq(schema.touchpointFlags.userId, p.id), gte(schema.touchpointFlags.date, from28))).orderBy(desc(schema.touchpointFlags.date)),
  ])
  const past = shifts.filter((s) => s.date < today)
  const { sessions } = buildSessions(punches, Date.now())
  const g = growthSchedule(p, settings, today)
  // Raise checks: time at the current role and wage, Waits in a row, and what changed since.
  let raise = null
  if (f.kind === 'raise_check') {
    const since = gradeSinceOf([p.gradeSince, p.hireDate, p.lastRaiseDate])
    const checks = await db
      .select({ decision: schema.followUps.decision, doneAt: schema.followUps.doneAt, createdAt: schema.followUps.createdAt })
      .from(schema.followUps)
      .where(and(eq(schema.followUps.userId, p.id), eq(schema.followUps.kind, 'raise_check')))
    const lastReq = await db.query.raiseRequests.findFirst({ where: eq(schema.raiseRequests.userId, p.id), orderBy: desc(schema.raiseRequests.createdAt) })
    raise = {
      gradeSince: since,
      daysInGrade: since ? daysBetween(since, today) : null,
      wageCents: canSeeWages(user, f.storeId) ? p.wageCents : null,
      waitsInARow: waitStreak(checks, since ? zonedToUtc(since, 0, tz) : 0),
      waitChoices: settings.followUps.raiseWaitChoices,
      maxWaitDays: timingFor(settings.followUps, p.role)?.maxWaitDays ?? 180,
      benchFor: timingFor(settings.followUps, p.role)?.bench ? benchTarget(p.role) : null,
      onBench: !!p.benchRole && p.benchRole === p.role,
      needsReview: !!timingFor(settings.followUps, p.role)?.reviewWithCheck,
      reviewDone: reviewCountsForCheck((await db.query.reviews.findFirst({ where: eq(schema.reviews.userId, p.id), orderBy: desc(schema.reviews.date) }))?.date ?? null, f.dueDate, today),
      reviewAreas: settings.reviews.areas,
      canRecommend: !canRecommendRaise(user, p),
      canEditPay: user.access === 'admin' || canEditPayAndRole(user, f.storeId),
      lastRequest: lastReq ? { status: lastReq.status, createdAt: lastReq.createdAt, toRole: lastReq.toRole, toWageCents: canSeeWages(user, f.storeId) ? lastReq.toWageCents : null, decisionNote: lastReq.decisionNote } : null,
    }
  }
  return c.json({
    raise,
    followUp: { ...f, label: FOLLOW_UP_KIND_LABEL[f.kind] },
    person: {
      id: p.id,
      name: displayName(p),
      role: p.role,
      hireDate: p.hireDate,
      daysEmployed: p.hireDate ? daysBetween(p.hireDate, today) : null,
      lastRaiseDate: p.lastRaiseDate,
      nextReview: g.nextReview,
      // The open raise check's date when there is one (a Wait moves it).
      nextRaise: (await db.query.followUps.findFirst({ where: and(eq(schema.followUps.userId, p.id), eq(schema.followUps.kind, 'raise_check'), isNull(schema.followUps.doneAt)) }))?.dueDate ?? g.nextRaise,
    },
    attendance: {
      late30: lates.filter((l) => l.kind === 'late' && l.date >= addDays(today, -30)).length,
      late90: lates.filter((l) => l.kind === 'late').length,
      noShow90: lates.filter((l) => l.kind === 'no_show').length,
      lates: lates.slice(0, 8).map((l) => ({ date: l.date, kind: l.kind, minutesLate: l.minutesLate, scheduled: fmtTimeIn(l.scheduledAt, tz), clockedIn: l.clockInAt == null ? null : fmtTimeIn(l.clockInAt, tz), status: l.status })),
    },
    hours: {
      // Last 4 weeks, through yesterday
      scheduledMinutes: past.reduce((n, s) => n + shiftMinutes(s), 0),
      // Only completed shifts: a missing clock-out isn't counted as hours.
      workedMinutes: sessions.filter((s) => !s.open).reduce((n, s) => n + s.workedMinutes, 0),
      shiftsScheduled: past.length,
      shiftsWorked: sessions.filter((s) => !s.open).length,
      missingClockOuts: sessions.filter((s) => s.open).length,
      upcomingShifts: shifts.filter((s) => s.date >= today).length,
    },
    timecardFlags: flags.map((x) => ({ date: x.date, kind: x.kind, text: x.text })),
    preferences: prefs ? { favorites: Object.entries(prefs.positions).filter(([, v]) => v === 'like').map(([k]) => k), avoid: Object.entries(prefs.positions).filter(([, v]) => v === 'avoid').map(([k]) => k), time: prefs.time } : null,
    history: history.map((h) => ({ id: h.f.id, kind: h.f.kind, decision: h.f.decision, label: FOLLOW_UP_KIND_LABEL[h.f.kind], note: h.f.note, dueDate: h.f.dueDate, doneAt: h.f.doneAt, outcome: h.f.outcome, doneBy: h.firstName ? `${h.firstName} ${h.lastName}` : null })),
  })
})

// ---------------------------------------------------------------------------
// Raise & promotion requests
// ---------------------------------------------------------------------------

export const raiseRoutes = new Hono<AppEnv>()

raiseRoutes.get('/', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const storeIds = await myManagedStoreIds(db, user)
  if (storeIds.length === 0) return c.json([])
  const status = c.req.query('status')
  const rows = await db
    .select()
    .from(schema.raiseRequests)
    .where(inArray(schema.raiseRequests.storeId, storeIds))
    .orderBy(desc(schema.raiseRequests.createdAt))
    .limit(200)
  const ids = [...new Set(rows.flatMap((r) => [r.userId, r.requestedBy, r.decidedBy ?? r.userId]))]
  const people = new Map((await usersByIds(db, ids)).map((u) => [u.id, u]))
  const stores = new Map((await allStores(db)).map((s) => [s.id, s.name]))
  const settings = await loadSettings(db)
  // The latest written review sits next to each request (docs/team-records.md §2).
  const reviews = await latestReviews(db, rows.map((r) => r.userId))
  return c.json(
    rows
      .filter((r) => !status || r.status === status)
      .map((r) => {
        const p = people.get(r.userId)
        return {
          ...r,
          name: p ? displayName(p) : '?',
          storeName: stores.get(r.storeId),
          hireDate: p?.hireDate,
          requestedByName: people.get(r.requestedBy) ? displayName(people.get(r.requestedBy)!) : '?',
          decidedByName: r.decidedBy && people.get(r.decidedBy) ? displayName(people.get(r.decidedBy)!) : null,
          canDecide: canDecideRaise(user, r, settings),
          latestReview: r.userId === user.id ? null : (reviews.get(r.userId) ?? null),
        }
      }),
  )
})

raiseRoutes.post('/', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const b = await body<{ userId: number; toRole?: Role | null; toWageCents?: number | null; note: string }>(c)
  const u = await getPerson(db, intParam(String(b.userId), 'person'))
  const why = canRecommendRaise(user, u)
  if (why) fail(403, why)
  if (!b.note?.trim()) fail(422, 'A note explaining why is required.')
  const toRole = b.toRole ?? u.role
  const toWage = b.toWageCents ?? u.wageCents
  if (toRole != null && !ROLES.includes(toRole)) fail(422, 'Unknown role.')
  if (toWage != null && (!Number.isInteger(toWage) || toWage < 0 || toWage > 10_000)) fail(422, 'Enter a valid wage.')
  if (toRole === u.role && toWage === u.wageCents) fail(422, 'Pick a new role, a new wage, or both.')
  if (user.access === 'manager' && toRole === 'manager') fail(403, 'Promotions to Manager are handled by the regional manager.')
  const pending = await db.query.raiseRequests.findFirst({ where: and(eq(schema.raiseRequests.userId, u.id), inArray(schema.raiseRequests.status, ['pending', 'awaiting_admin'])) })
  if (pending) fail(409, 'There is already a pending request for this person.')
  const noReview = await reviewMissingForCheck(db, u, todayIn((await db.query.stores.findFirst({ where: eq(schema.stores.id, u.storeId!) }))?.timezone ?? 'America/Chicago'))
  if (noReview) fail(422, noReview)
  const [row] = await db
    .insert(schema.raiseRequests)
    .values({ userId: u.id, storeId: u.storeId!, requestedBy: user.id, fromRole: u.role, toRole, fromWageCents: u.wageCents, toWageCents: toWage, note: b.note.trim(), createdAt: Date.now() })
    .returning()
  await audit(db, user, { action: 'request', entity: 'raise_request', entityId: row.id, storeId: u.storeId, after: row })
  await closeRaiseCheck(db, u, user, 'recommended', row.note, row.id)
  // No text: the regional manager sees it under Raise approvals (regionals are never texted).
  return c.json(row)
})

raiseRoutes.post('/:id/decide', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const id = intParam(c.req.param('id'))
  const req = await db.query.raiseRequests.findFirst({ where: eq(schema.raiseRequests.id, id) })
  if (!req) fail(404, 'Request not found.')
  const settings = await loadSettings(db)
  if (!canDecideRaise(user, req, settings)) fail(403, "You can't decide this request.")
  const b = await body<{ approve: boolean; toRole?: Role | null; toWageCents?: number | null; note?: string }>(c)
  const u = await getPerson(db, req.userId)
  const now = Date.now()
  if (!b.approve) {
    if (!b.note?.trim()) fail(422, 'Add a note for the manager explaining the denial.')
    await db.update(schema.raiseRequests).set({ status: 'denied', decidedBy: user.id, decidedAt: now, decisionNote: b.note.trim() }).where(eq(schema.raiseRequests.id, id))
    await audit(db, user, { action: 'deny', entity: 'raise_request', entityId: id, storeId: req.storeId, before: { status: req.status }, after: { status: 'denied' }, reason: b.note })
    // Denied isn't the end: a new raise check so the manager looks again.
    await raiseCheckAfterDenial(db, u, displayName(user), b.note.trim())
    return c.json({ ok: true })
  }
  const toRole = b.toRole !== undefined ? b.toRole : req.toRole
  const toWage = b.toWageCents !== undefined ? b.toWageCents : req.toWageCents
  if (toRole != null && !ROLES.includes(toRole as Role)) fail(422, 'Unknown role.')
  if (toWage != null && (!Number.isInteger(toWage) || toWage < 0 || toWage > 10_000)) fail(422, 'Enter a valid wage.')
  // A regional's adjusted approval may still need an admin.
  const needsAdmin = user.access === 'regional' && settings.approvals.regionalChangesNeedAdmin && req.status === 'pending'
  if (needsAdmin) {
    await db.update(schema.raiseRequests).set({ status: 'awaiting_admin', toRole: toRole as Role | null, toWageCents: toWage, decisionNote: b.note?.trim() || null }).where(eq(schema.raiseRequests.id, id))
    await audit(db, user, { action: 'approve_pending_admin', entity: 'raise_request', entityId: id, storeId: req.storeId, before: req, after: { toRole, toWageCents: toWage } })
    return c.json({ ok: true, awaitingAdmin: true })
  }
  const today = todayIn('America/Chicago')
  const userPatch: Partial<UserRow> = { role: toRole as Role | null, wageCents: toWage, gradeSince: today }
  if (toWage !== u.wageCents) userPatch.lastRaiseDate = today
  await db.batch([
    db.update(schema.raiseRequests).set({ status: 'approved', decidedBy: user.id, decidedAt: now, toRole: toRole as Role | null, toWageCents: toWage, decisionNote: b.note?.trim() || null }).where(eq(schema.raiseRequests.id, id)),
    db.update(schema.users).set(userPatch).where(eq(schema.users.id, u.id)),
    ...(toRole !== u.role ? [db.insert(schema.roleChanges).values(roleChangeRow(u, u.role, toRole, user.id, today))] : []),
    db.insert(schema.auditLog).values(auditRow(user, { action: 'approve', entity: 'raise_request', entityId: id, storeId: req.storeId, before: { status: req.status }, after: { status: 'approved', toRole, toWageCents: toWage } })),
    db.insert(schema.auditLog).values(auditRow(user, { action: 'update', entity: 'user', entityId: u.id, storeId: u.storeId, before: { role: u.role, wageCents: u.wageCents, lastRaiseDate: u.lastRaiseDate }, after: userPatch, reason: `Raise request #${id}` })),
  ])
  return c.json({ ok: true })
})

export { canOverseeStore }
