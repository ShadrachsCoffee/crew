import { Hono } from 'hono'
import { and, eq, gte, inArray, lte, or } from 'drizzle-orm'
import * as schema from '../db/schema'
import { allStores, audit, body, displayName, fail, intParam, loadSettings, myManagedStoreIds, coveringOff, requireNotCoveringFor, requireStoreWork, storeById, usersByIds, type AppEnv, type CurrentUser, type DB } from '../lib/core'
import { canManageStore } from '../../../shared/rules'
import { notify } from '../lib/sms'
import { fmtDate, fmtMinutesOfDay, mondayOf, weekDays } from '../../../shared/dates'
import { checkTaker, isLeaderSpot, OPEN_STATUSES, pastCutoff, type SwapShift, type SwapStatus } from '../../../shared/shiftSwaps'
import type { Role } from '../../../shared/constants'
import { storeAvailability } from './availability'
import { markEdited, shiftOut, weekParam } from './schedule'

/**
 * Shift swaps (docs/shift-swaps.md, decided by Dustin, Dec 16, 2026): crew give away or trade their own shifts in
 * published weeks; the store manager approves. No open shifts.
 */
export const swapRoutes = new Hono<AppEnv>()

type Req = typeof schema.shiftRequests.$inferSelect
type ShiftRow = typeof schema.shifts.$inferSelect

// ---------------------------------------------------------------------------
// The week around a request: everyone's shifts, time off, availability and roles, so checks run in memory.
// ---------------------------------------------------------------------------

interface WeekCtx {
  store: typeof schema.stores.$inferSelect
  days: string[]
  shifts: (SwapShift & { storeId: number })[]
  roles: Map<number, Role | null>
  names: Map<number, string>
  timeOff: (typeof schema.timeOff.$inferSelect)[]
  availability: Awaited<ReturnType<typeof storeAvailability>>
  overtimeMinutes: number
}

async function weekCtx(db: DB, storeId: number, week: string): Promise<WeekCtx> {
  const store = await storeById(db, storeId)
  const days = weekDays(week)
  const team = await db.select().from(schema.users).where(and(eq(schema.users.storeId, storeId), eq(schema.users.active, true)))
  const atStore = await db.select().from(schema.shifts).where(and(eq(schema.shifts.storeId, storeId), gte(schema.shifts.date, days[0]), lte(schema.shifts.date, days[5])))
  const ids = [...new Set([...team.map((u) => u.id), ...atStore.map((s) => s.userId)])]
  const people = await usersByIds(db, ids)
  // Their shifts at any store that week (for the 8-hour day and 40-hour week).
  const theirs = ids.length ? await db.select().from(schema.shifts).where(and(inArray(schema.shifts.userId, ids), gte(schema.shifts.date, days[0]), lte(schema.shifts.date, days[5]))) : []
  const stores = new Map((await allStores(db)).map((s) => [s.id, s]))
  const [timeOff, availability, settings] = await Promise.all([
    ids.length
      ? db.select().from(schema.timeOff).where(and(inArray(schema.timeOff.userId, ids), inArray(schema.timeOff.status, ['approved', 'pending']), lte(schema.timeOff.startDate, days[5]), gte(schema.timeOff.endDate, days[0])))
      : Promise.resolve([]),
    storeAvailability(db, storeId),
    loadSettings(db),
  ])
  return {
    store,
    days,
    shifts: theirs.map((s) => toSwapShift(s, stores.get(s.storeId)?.timezone ?? store.timezone)),
    roles: new Map(people.map((p) => [p.id, p.role])),
    names: new Map(people.map((p) => [p.id, displayName(p)])),
    timeOff,
    availability,
    overtimeMinutes: settings.scheduling.weeklyOvertimeMinutes,
  }
}

function toSwapShift(s: ShiftRow, tz: string): SwapShift & { storeId: number } {
  const o = shiftOut(s, tz)
  return { id: s.id, storeId: s.storeId, userId: s.userId, date: s.date, startMin: o.startMin, endMin: o.endMin, startsAt: s.startsAt, segments: s.segments }
}

/** Can `takerId` take `shift` (giving up `giveUpId` in a trade)? */
function check(ctx: WeekCtx, shift: SwapShift & { storeId: number }, takerId: number, giveUpId?: number) {
  const dayShifts = ctx.shifts.filter((s) => s.storeId === shift.storeId && s.date === shift.date)
  const giveUp = giveUpId != null ? ctx.shifts.find((s) => s.id === giveUpId) : undefined
  return checkTaker({
    giveUpMinutes: giveUp ? giveUp.endMin - giveUp.startMin : 0,
    shift,
    role: ctx.roles.get(takerId) ?? null,
    ownShifts: ctx.shifts.filter((s) => s.userId === takerId && s.id !== giveUpId && s.id !== shift.id),
    timeOff: ctx.timeOff.filter((t) => t.userId === takerId).map((t) => ({ startDate: t.startDate, endDate: t.endDate, status: t.status as 'approved' | 'pending' })),
    availability: ctx.availability.availability[takerId] ?? null,
    preferences: ctx.availability.preferences[takerId] ?? null,
    // In a trade, the giver's own other shift doesn't count as "another leader on".
    leaderSpot: isLeaderSpot(shift, ctx.roles.get(shift.userId) ?? null, dayShifts.filter((s) => s.id !== giveUpId), (id) => ctx.roles.get(id) ?? null),
    overtimeMinutes: ctx.overtimeMinutes,
  })
}

/** Both sides of a request: the taker of the main shift, and for a trade the giver taking the teammate's shift. */
function checkRequest(ctx: WeekCtx, r: Req) {
  const main = ctx.shifts.find((s) => s.id === r.shiftId)
  const target = r.targetShiftId != null ? ctx.shifts.find((s) => s.id === r.targetShiftId) : undefined
  if (!main || main.userId !== r.fromUserId) return null
  if (r.kind === 'trade' && (!target || target.userId !== r.toUserId)) return null
  const to = r.toUserId != null ? check(ctx, main, r.toUserId, target?.id) : null
  const from = target ? check(ctx, target, r.fromUserId, main.id) : null
  return { main, target, to, from }
}

const shiftText = (s: SwapShift) => `${fmtDate(s.date, true)} ${fmtMinutesOfDay(s.startMin)}–${fmtMinutesOfDay(s.endMin)}`

async function weekPublished(db: DB, storeId: number, date: string) {
  const wk = await db.query.weeks.findFirst({ where: and(eq(schema.weeks.storeId, storeId), eq(schema.weeks.weekStart, mondayOf(date))) })
  return wk?.status === 'published'
}

/** Open requests whose shift has started become Expired; ones whose shift changed hands or is gone become Cancelled. */
async function tidy(db: DB, rows: Req[], now = Date.now()): Promise<Req[]> {
  const open = rows.filter((r) => OPEN_STATUSES.includes(r.status as SwapStatus))
  if (!open.length) return rows
  const ids = [...new Set(open.flatMap((r) => [r.shiftId, ...(r.targetShiftId != null ? [r.targetShiftId] : [])]))]
  const shifts = new Map((await db.select().from(schema.shifts).where(inArray(schema.shifts.id, ids))).map((s) => [s.id, s]))
  const out: Req[] = []
  for (const r of rows) {
    let status = r.status as SwapStatus
    if (OPEN_STATUSES.includes(status)) {
      const main = shifts.get(r.shiftId)
      const target = r.targetShiftId != null ? shifts.get(r.targetShiftId) : undefined
      if (!main || main.userId !== r.fromUserId || (r.kind === 'trade' && (!target || target.userId !== r.toUserId))) status = 'cancelled'
      else if (r.startsAt <= now) status = 'expired'
      if (status !== r.status) await db.update(schema.shiftRequests).set({ status }).where(eq(schema.shiftRequests.id, r.id))
    }
    out.push({ ...r, status })
  }
  return out
}

/** Cancel open requests on these shifts (the manager edited, moved or deleted them). */
export async function cancelSwapsFor(db: DB, shiftIds: number[]) {
  if (!shiftIds.length) return
  await db
    .update(schema.shiftRequests)
    .set({ status: 'cancelled' })
    .where(and(inArray(schema.shiftRequests.status, OPEN_STATUSES), or(inArray(schema.shiftRequests.shiftId, shiftIds), inArray(schema.shiftRequests.targetShiftId, shiftIds))))
}

async function getReq(db: DB, id: number): Promise<Req> {
  const r = await db.query.shiftRequests.findFirst({ where: eq(schema.shiftRequests.id, id) })
  if (!r) fail(404, 'Request not found.')
  return (await tidy(db, [r]))[0]
}

function requireStatus(r: Req, ...s: SwapStatus[]) {
  if (!s.includes(r.status as SwapStatus)) fail(422, r.status === 'expired' ? 'That shift has started.' : r.status === 'cancelled' ? 'That request was cancelled.' : 'That request has already moved on.')
}

/** `showNote`: the reason is for the store manager (and the person who wrote it) only, never teammates. */
function out(ctx: WeekCtx, r: Req, viewer: number, showNote: boolean) {
  const c = checkRequest(ctx, r)
  return {
    id: r.id,
    kind: r.kind,
    status: r.status,
    note: showNote ? r.note : null,
    decisionNote: r.decisionNote,
    fromUserId: r.fromUserId,
    fromName: ctx.names.get(r.fromUserId) ?? '',
    toUserId: r.toUserId,
    toName: r.toUserId != null ? (ctx.names.get(r.toUserId) ?? '') : null,
    shift: c?.main ?? null,
    target: c?.target ?? null,
    // What the manager needs: each side's blocks, warnings and hours that week before and after.
    to: c?.to ?? null,
    from: c?.from ?? null,
    mine: r.fromUserId === viewer,
    createdAt: r.createdAt,
  }
}

// ---------------------------------------------------------------------------
// Crew
// ---------------------------------------------------------------------------

/** My requests this week, shifts I can pick up, and trades asked of me. */
swapRoutes.get('/mine', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const week = weekParam(c.req.query('week'))
  if (user.storeId == null) return c.json({ requests: [], pickups: [] })
  const days = weekDays(week)
  const store = await storeById(db, user.storeId)
  if (store.kind !== 'store') return c.json({ requests: [], pickups: [] })
  const ctx = await weekCtx(db, store.id, week)
  const weekShiftIds = ctx.shifts.filter((s) => s.storeId === store.id).map((s) => s.id)
  const rows = weekShiftIds.length
    ? await tidy(db, await db.select().from(schema.shiftRequests).where(and(eq(schema.shiftRequests.storeId, store.id), inArray(schema.shiftRequests.shiftId, weekShiftIds))))
    : []
  const requests = rows.filter((r) => r.fromUserId === user.id || r.toUserId === user.id).map((r) => out(ctx, r, user.id, r.fromUserId === user.id))
  // Shifts given away that I could take (only those I can work; the shift's still theirs until approved).
  const pickups = rows
    .filter((r) => r.kind === 'give' && r.status === 'offered' && r.fromUserId !== user.id)
    .flatMap((r) => {
      const shift = ctx.shifts.find((s) => s.id === r.shiftId)
      if (!shift || !days.includes(shift.date)) return []
      const ck = check(ctx, shift, user.id)
      return ck.blocked.length ? [] : [{ id: r.id, fromName: ctx.names.get(r.fromUserId) ?? '', shift, warnings: ck.warnings.map(forMe) }]
    })
  return c.json({ requests, pickups })
})

/** Teammates' shifts this week that could be traded for one of mine, with why not when they can't. */
swapRoutes.get('/trade-options', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const shiftId = intParam(c.req.query('shiftId'), 'shift')
  const mine = await ownShift(db, user, shiftId)
  const ctx = await weekCtx(db, mine.storeId, mondayOf(mine.date))
  const me = ctx.shifts.find((s) => s.id === mine.id)!
  const now = Date.now()
  const busy = await openShiftIds(db, mine.storeId)
  const options = ctx.shifts
    .filter((s) => s.storeId === mine.storeId && s.userId !== user.id && !pastCutoff(s.startsAt, now))
    .map((s) => {
      const them = check(ctx, me, s.userId, s.id)
      const us = check(ctx, s, user.id, me.id)
      const why = busy.has(s.id) ? ['Already in another request'] : [...us.blocked.map((x) => `You: ${x}`), ...them.blocked.map((x) => `${firstName(ctx, s.userId)}: ${x}`)]
      return { shift: s, name: ctx.names.get(s.userId) ?? '', ok: why.length === 0, why }
    })
    .sort((a, b) => Number(b.ok) - Number(a.ok) || a.shift.date.localeCompare(b.shift.date) || a.shift.startMin - b.shift.startMin)
  return c.json({ options })
})

/** Warnings are written for the manager ("their availability"); reword them for the person picking up. */
const forMe = (w: string) =>
  w
    .replace('Outside their availability', 'Outside your availability')
    .replace('Marked that day unavailable', 'You marked that day unavailable')
    .replace('Asked for that day off', 'You asked for that day off')
    .replace('Would rather not work', "You'd rather not work")

const firstName = (ctx: WeekCtx, id: number) => (ctx.names.get(id) ?? '').split(' ')[0]

async function openShiftIds(db: DB, storeId: number): Promise<Set<number>> {
  const rows = await tidy(db, await db.select().from(schema.shiftRequests).where(and(eq(schema.shiftRequests.storeId, storeId), inArray(schema.shiftRequests.status, OPEN_STATUSES))))
  return new Set(rows.filter((r) => OPEN_STATUSES.includes(r.status as SwapStatus)).flatMap((r) => [r.shiftId, ...(r.targetShiftId != null ? [r.targetShiftId] : [])]))
}

/** One of my own shifts at my store, in a published week, not within 12 hours. */
async function ownShift(db: DB, user: CurrentUser, shiftId: number): Promise<ShiftRow> {
  const s = await db.query.shifts.findFirst({ where: eq(schema.shifts.id, shiftId) })
  if (!s || s.userId !== user.id) fail(404, 'Shift not found.')
  if (s.storeId !== user.storeId) fail(422, 'Only shifts at your own store can be swapped.')
  if (!(await weekPublished(db, s.storeId, s.date))) fail(422, "This week isn't published yet.")
  if (pastCutoff(s.startsAt, Date.now())) fail(422, 'This shift starts within 12 hours. Call your manager instead.')
  return s
}

swapRoutes.post('/', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const b = await body<{ kind: 'give' | 'trade'; shiftId: number; targetShiftId?: number; note?: string }>(c)
  const kind = b.kind === 'give' || b.kind === 'trade' ? b.kind : fail(422, 'Pick Give away or Trade.')
  const shift = await ownShift(db, user, intParam(String(b.shiftId), 'shift'))
  // Why they want to swap: required, seen only by the store manager (decided by Dustin, Dec 16, 2026).
  const note = String(b.note ?? '').trim().slice(0, 300)
  if (!note) fail(422, 'Say why you want to swap it. Only your manager sees this.')
  const busy = await openShiftIds(db, shift.storeId)
  if (busy.has(shift.id)) fail(422, 'This shift is already in a request.')
  let target: ShiftRow | undefined
  if (kind === 'trade') {
    target = await db.query.shifts.findFirst({ where: eq(schema.shifts.id, intParam(String(b.targetShiftId), 'shift')) })
    if (!target || target.storeId !== shift.storeId || target.userId === user.id) fail(422, "Pick a teammate's shift at your store.")
    if (mondayOf(target.date) !== mondayOf(shift.date)) fail(422, 'Trades are within the same week.')
    if (pastCutoff(target.startsAt, Date.now())) fail(422, 'That shift starts within 12 hours.')
    if (busy.has(target.id)) fail(422, 'That shift is already in another request.')
    const ctx = await weekCtx(db, shift.storeId, mondayOf(shift.date))
    const me = ctx.shifts.find((s) => s.id === shift.id)!
    const them = ctx.shifts.find((s) => s.id === target!.id)!
    const a = check(ctx, them, user.id, me.id)
    if (a.blocked.length) fail(422, `You can't take that shift: ${a.blocked[0].toLowerCase()}.`)
    const z = check(ctx, me, target.userId, them.id)
    if (z.blocked.length) fail(422, `${firstName(ctx, target.userId)} can't take your shift: ${z.blocked[0].toLowerCase()}.`)
  }
  const [row] = await db
    .insert(schema.shiftRequests)
    .values({
      storeId: shift.storeId,
      kind,
      shiftId: shift.id,
      fromUserId: user.id,
      targetShiftId: target?.id ?? null,
      toUserId: target?.userId ?? null,
      status: kind === 'give' ? 'offered' : 'asked',
      note,
      startsAt: Math.min(shift.startsAt, target?.startsAt ?? Infinity),
      createdAt: Date.now(),
    })
    .returning()
  return c.json({ id: row.id })
})

/** Pick up a shift someone gave away. It then waits for the store manager. */
swapRoutes.post('/:id/pickup', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const r = await getReq(db, intParam(c.req.param('id')))
  if (r.kind !== 'give' || r.storeId !== user.storeId || r.fromUserId === user.id) fail(404, 'Request not found.')
  requireStatus(r, 'offered')
  const shift = (await db.query.shifts.findFirst({ where: eq(schema.shifts.id, r.shiftId) }))!
  const ctx = await weekCtx(db, r.storeId, mondayOf(shift.date))
  const ck = check(ctx, ctx.shifts.find((s) => s.id === r.shiftId)!, user.id)
  if (ck.blocked.length) fail(422, `You can't take this shift: ${ck.blocked[0].toLowerCase()}.`)
  // Only if still up for grabs: the first person to tap wins.
  const done = await db
    .update(schema.shiftRequests)
    .set({ status: 'waiting', toUserId: user.id, claimedAt: Date.now() })
    .where(and(eq(schema.shiftRequests.id, r.id), eq(schema.shiftRequests.status, 'offered')))
    .returning()
  if (!done.length) fail(422, 'Someone else just picked it up.')
  return c.json({ ok: true })
})

/** The person who picked it up lets it go: it's up for grabs again. */
swapRoutes.post('/:id/release', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const r = await getReq(db, intParam(c.req.param('id')))
  if (r.kind !== 'give' || r.toUserId !== user.id) fail(404, 'Request not found.')
  requireStatus(r, 'waiting')
  await db.update(schema.shiftRequests).set({ status: 'offered', toUserId: null, claimedAt: null }).where(eq(schema.shiftRequests.id, r.id))
  return c.json({ ok: true })
})

/** The teammate accepts a trade: it then waits for the store manager. */
swapRoutes.post('/:id/accept', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const r = await getReq(db, intParam(c.req.param('id')))
  if (r.kind !== 'trade' || r.toUserId !== user.id) fail(404, 'Request not found.')
  requireStatus(r, 'asked')
  const shift = (await db.query.shifts.findFirst({ where: eq(schema.shifts.id, r.shiftId) }))!
  const ctx = await weekCtx(db, r.storeId, mondayOf(shift.date))
  const c2 = checkRequest(ctx, r)
  const blocked = [...(c2?.to?.blocked ?? []), ...(c2?.from?.blocked ?? [])]
  if (!c2 || blocked.length) fail(422, `This trade can't happen now: ${(blocked[0] ?? 'the shifts changed').toLowerCase()}.`)
  await db.update(schema.shiftRequests).set({ status: 'waiting', claimedAt: Date.now() }).where(eq(schema.shiftRequests.id, r.id))
  return c.json({ ok: true })
})

swapRoutes.post('/:id/decline', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const r = await getReq(db, intParam(c.req.param('id')))
  if (r.kind !== 'trade' || r.toUserId !== user.id) fail(404, 'Request not found.')
  requireStatus(r, 'asked')
  await db.update(schema.shiftRequests).set({ status: 'declined', decidedAt: Date.now() }).where(eq(schema.shiftRequests.id, r.id))
  return c.json({ ok: true })
})

/** The person giving the shift away (or asking for the trade) takes it back, any time before the manager decides. */
swapRoutes.post('/:id/cancel', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const r = await getReq(db, intParam(c.req.param('id')))
  if (r.fromUserId !== user.id) fail(404, 'Request not found.')
  requireStatus(r, ...OPEN_STATUSES)
  await db.update(schema.shiftRequests).set({ status: 'cancelled' }).where(eq(schema.shiftRequests.id, r.id))
  return c.json({ ok: true })
})

// ---------------------------------------------------------------------------
// Store manager (and regionals and admins for their stores)
// ---------------------------------------------------------------------------

/** Requests waiting for a decision at a store. A manager's own request is left to their regional or an admin. */
export async function swapsToApprove(db: DB, user: CurrentUser, storeIds: number[]) {
  if (!storeIds.length) return []
  const rows = await tidy(db, await db.select().from(schema.shiftRequests).where(and(inArray(schema.shiftRequests.storeId, storeIds), eq(schema.shiftRequests.status, 'waiting'))))
  const off = user.coverStoreId ? await coveringOff(db, user, user.coverStoreId) : new Set<number>()
  return rows.filter((r) => r.status === 'waiting' && r.fromUserId !== user.id && r.toUserId !== user.id && !off.has(r.fromUserId) && !(r.toUserId != null && off.has(r.toUserId)))
}

swapRoutes.get('/', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const storeId = intParam(c.req.query('storeId'), 'store')
  requireStoreWork(user, storeId)
  const rows = await swapsToApprove(db, user, [storeId])
  const byWeek = new Map<string, Req[]>()
  const shiftWeeks = rows.length ? await db.select({ id: schema.shifts.id, date: schema.shifts.date }).from(schema.shifts).where(inArray(schema.shifts.id, rows.map((r) => r.shiftId))) : []
  for (const r of rows) {
    const w = mondayOf(shiftWeeks.find((s) => s.id === r.shiftId)!.date)
    byWeek.set(w, [...(byWeek.get(w) ?? []), r])
  }
  const items = []
  for (const [week, rs] of byWeek) {
    const ctx = await weekCtx(db, storeId, week)
    items.push(...rs.map((r) => out(ctx, r, user.id, true)))
  }
  items.sort((a, b) => (a.shift?.startsAt ?? 0) - (b.shift?.startsAt ?? 0))
  return c.json({ requests: items })
})

async function decidable(db: DB, user: CurrentUser, id: number) {
  const r = await getReq(db, id)
  requireStoreWork(user, r.storeId)
  await requireNotCoveringFor(db, user, r.storeId, [r.fromUserId, r.toUserId])
  if (r.fromUserId === user.id || r.toUserId === user.id) fail(403, canManageStore(user, r.storeId) ? 'Your own swap goes to your Regional Manager.' : 'Your own swap goes to your store manager.')
  requireStatus(r, 'waiting')
  return r
}

swapRoutes.post('/:id/approve', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const r = await decidable(db, user, intParam(c.req.param('id')))
  const main = (await db.query.shifts.findFirst({ where: eq(schema.shifts.id, r.shiftId) }))!
  const ctx = await weekCtx(db, r.storeId, mondayOf(main.date))
  const ck = checkRequest(ctx, r)
  const blocked = [...(ck?.to?.blocked ?? []).map((x) => `${firstName(ctx, r.toUserId!)}: ${x}`), ...(ck?.from?.blocked ?? []).map((x) => `${firstName(ctx, r.fromUserId)}: ${x}`)]
  if (!ck || blocked.length) fail(422, `Can't approve: ${blocked[0] ?? 'the shifts changed'}. Deny it instead.`)
  const now = Date.now()
  await db.update(schema.shifts).set({ userId: r.toUserId! }).where(eq(schema.shifts.id, r.shiftId))
  if (r.kind === 'trade') await db.update(schema.shifts).set({ userId: r.fromUserId }).where(eq(schema.shifts.id, r.targetShiftId!))
  await db.update(schema.shiftRequests).set({ status: 'approved', decidedBy: user.id, decidedAt: now }).where(eq(schema.shiftRequests.id, r.id))
  // Any other open request on these shifts no longer makes sense.
  await db
    .update(schema.shiftRequests)
    .set({ status: 'cancelled' })
    .where(
      and(
        inArray(schema.shiftRequests.status, OPEN_STATUSES),
        or(inArray(schema.shiftRequests.shiftId, [r.shiftId, ...(r.targetShiftId ? [r.targetShiftId] : [])]), inArray(schema.shiftRequests.targetShiftId, [r.shiftId, ...(r.targetShiftId ? [r.targetShiftId] : [])])),
      ),
    )
  await markEdited(db, r.storeId, main.date, now)
  await audit(db, user, {
    action: 'approve',
    entity: 'shift_swap',
    entityId: r.id,
    storeId: r.storeId,
    before: { shiftId: r.shiftId, userId: r.fromUserId, ...(r.kind === 'trade' ? { targetShiftId: r.targetShiftId, targetUserId: r.toUserId } : {}) },
    after: { shiftId: r.shiftId, userId: r.toUserId, ...(r.kind === 'trade' ? { targetShiftId: r.targetShiftId, targetUserId: r.fromUserId } : {}) },
  })
  const fromFirst = firstName(ctx, r.fromUserId)
  const toFirst = firstName(ctx, r.toUserId!)
  if (r.kind === 'give') {
    await notify(c.env, db, [r.fromUserId], 'shift_swap', `Approved: ${toFirst} is taking your ${shiftText(ck.main)} shift.`)
    await notify(c.env, db, [r.toUserId!], 'shift_swap', `Approved: you're working ${fromFirst}'s ${shiftText(ck.main)} shift.`)
  } else {
    await notify(c.env, db, [r.fromUserId], 'shift_swap', `Trade approved: you now work ${shiftText(ck.target!)} instead of ${shiftText(ck.main)}.`)
    await notify(c.env, db, [r.toUserId!], 'shift_swap', `Trade approved: you now work ${shiftText(ck.main)} instead of ${shiftText(ck.target!)}.`)
  }
  return c.json({ ok: true })
})

swapRoutes.post('/:id/deny', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const r = await decidable(db, user, intParam(c.req.param('id')))
  const b = await body<{ note?: string }>(c)
  const note = String(b.note ?? '').trim().slice(0, 300)
  if (!note) fail(422, 'Add a note saying why.')
  const main = (await db.query.shifts.findFirst({ where: eq(schema.shifts.id, r.shiftId) }))!
  const store = await storeById(db, r.storeId)
  const ms = toSwapShift(main, store.timezone)
  await db.update(schema.shiftRequests).set({ status: 'denied', decidedBy: user.id, decidedAt: Date.now(), decisionNote: note }).where(eq(schema.shiftRequests.id, r.id))
  await audit(db, user, { action: 'deny', entity: 'shift_swap', entityId: r.id, storeId: r.storeId, before: { status: 'waiting' }, after: { status: 'denied' }, reason: note })
  const what = r.kind === 'give' ? `giving away ${shiftText(ms)}` : `trading ${shiftText(ms)}`
  await notify(c.env, db, [r.fromUserId, r.toUserId!], 'shift_swap', `Not approved: ${what}. Your manager said: ${note}`)
  return c.json({ ok: true })
})

/** How many requests wait for this person's decision (nav count). */
export async function swapsWaiting(db: DB, user: CurrentUser): Promise<number> {
  if (user.access === 'crew') return user.coverStoreId ? (await swapsToApprove(db, user, [user.coverStoreId])).length : 0
  return (await swapsToApprove(db, user, await myManagedStoreIds(db, user))).length
}
