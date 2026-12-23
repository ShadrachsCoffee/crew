import { Hono } from 'hono'
import { and, asc, desc, eq, gt, gte, inArray, lt, sql } from 'drizzle-orm'
import * as schema from '../db/schema'
import { allStores, audit, body, displayName, fail, intParam, myManagedStoreIds, pickStores, requireAccess, usersByIds, type AppEnv, type CurrentUser, type DB, type Env } from '../lib/core'
import { reportPeriods } from '../lib/reportPeriods'
import { orderRecs } from '../../../shared/reportRecs'
import { sendEmail } from '../lib/email'
import { pickListPdf, pickListsPdf, toBase64, type PickList } from '../lib/pickListPdf'
import { calendarDays, sendAlerts } from './calendar'
import { hqStore } from './hq'
import { addDays, fmtDate, isValidDate, todayIn, weekdayIndex } from '../../../shared/dates'

const fmtDay = (d: string) => fmtDate(d, true)
import { canOverseeStore } from '../../../shared/rules'
import { canPlaceOrders, canSeeWarehouse, orderRoute, deliveryAdjust, describeDeliveryChange, deliveryDatesBetween, deliveryOptions, isDeliveryDay, MAX_ORDER_QTY, type DeliveryAdjust, type LineChange, ORDER_NOTE_MAX, orderChanges, orderDeadline, orderEmail, orderSettings, orderStats, pastDeliveries, validEmail, type OrderSettings } from '../../../shared/orders'

/**
 * Warehouse orders (docs/orders.md). Only a shop's Store Manager and Assistant Managers place or change its orders.
 * Regional Managers see the order report for their stores; Admins keep the product list (add, retire) and can view
 * every order, as can the Headquarters people they pick (view and print; Dustin, Dec 23, 2026). Orders go straight to
 * the warehouse (decided by Dustin, Dec 15, 2026).
 */
export const orderRoutes = new Hono<AppEnv>()

const TZ = 'America/Chicago'
type Order = typeof schema.orders.$inferSelect

/**
 * Stores this person can order for: only their own shop (Dustin, Dec 15, 2026). The Store Manager always can; others
 * as the manager sets in Team (default: Assistant Managers). Regional Managers and Admins don't place orders.
 */
export async function orderStoreIds(db: DB, user: CurrentUser): Promise<number[]> {
  if (!user.storeId || (user.access !== 'manager' && user.access !== 'crew')) return []
  const off = (await loadOrderSettings(db)).storeIdsOff
  const store = (await allStores(db)).find((s) => s.id === user.storeId && s.kind === 'store' && !off.includes(s.id))
  if (!store) return []
  if (user.access === 'manager') return (await myManagedStoreIds(db, user)).includes(store.id) ? [store.id] : []
  const me = (await usersByIds(db, [user.id]))[0]
  return me?.active && canPlaceOrders(me) ? [store.id] : []
}

export async function requireOrderStore(db: DB, user: CurrentUser, storeId: number) {
  if (!(await orderStoreIds(db, user)).includes(storeId)) fail(403, "You can't order for that store.")
  return (await allStores(db)).find((s) => s.id === storeId)!
}

/** Delivery days the store is closed (store calendar), so they're neither offered nor counted as missed. */
async function closedDeliveryDays(db: DB, storeId: number, from: string, to: string, s: OrderSettings, adj: DeliveryAdjust): Promise<Set<string>> {
  const days = await calendarDays(db, storeId, deliveryDatesBetween(from, to, s, adj))
  return new Set(Object.values(days).filter((d) => d.closed).map((d) => d.date))
}

async function storeDeliveries(db: DB, store: { id: number; timezone: string }, s: OrderSettings, now = Date.now()) {
  const today = todayIn(store.timezone)
  const adj = await loadAdjust(db)
  return deliveryOptions(now, store.timezone, s, 4, await closedDeliveryDays(db, store.id, today, addDays(today, 28), s, adj), adj)
}

/** Delivery days moved, cancelled or added by an Admin. */
async function loadAdjust(db: DB): Promise<DeliveryAdjust> {
  return deliveryAdjust(await db.select().from(schema.deliveryChanges))
}

export async function loadOrderSettings(db: DB): Promise<OrderSettings> {
  const row = await db.query.settings.findFirst({ where: eq(schema.settings.key, 'orders') })
  return orderSettings(row?.value)
}

/** People at Headquarters who can be picked to see the orders (admins see them anyway). */
async function hqPeople(db: DB) {
  const hq = await hqStore(db)
  if (!hq) return []
  const rows = await db.select().from(schema.users).where(and(eq(schema.users.storeId, hq.id), eq(schema.users.active, true), inArray(schema.users.access, ['crew', 'regional'])))
  return rows.sort((a, b) => a.firstName.localeCompare(b.firstName)).map((u) => ({ id: u.id, name: displayName(u) }))
}

const emailReady = (env: Env, s: OrderSettings) => s.emails.length > 0 && !!env.RESEND_API_KEY && !!env.EMAIL_FROM

/** How orders reach the warehouse right now: email, the Warehouse page, or neither yet. */
async function routeNow(env: Env, db: DB, s: OrderSettings) {
  return orderRoute(emailReady(env, s), (await hqPeople(db)).filter((p) => s.warehouseUserIds.includes(p.id)).length)
}

/** Admins, and the Headquarters people they picked: may this person open the Warehouse page? */
export async function seesWarehouse(db: DB, user: CurrentUser, s?: OrderSettings): Promise<boolean> {
  return canSeeWarehouse(user, s ?? (await loadOrderSettings(db)), (await hqStore(db))?.id ?? null)
}

async function requireWarehouse(db: DB, user: CurrentUser, s: OrderSettings) {
  if (!(await seesWarehouse(db, user, s))) fail(403, 'An admin chooses who sees the warehouse orders.')
}

async function withItems(db: DB, list: Order[]) {
  if (!list.length) return []
  const items = await db.select().from(schema.orderItems).where(inArray(schema.orderItems.orderId, list.map((o) => o.id)))
  const now = Date.now()
  const people = new Map((await usersByIds(db, list.flatMap((o) => [o.createdBy, o.sentBy, o.deliveredBy, o.changedBy]).filter((x): x is number => x != null))).map((u) => [u.id, displayName(u)]))
  return list.map((o) => ({
    id: o.id,
    storeId: o.storeId,
    deliveryDate: o.deliveryDate,
    status: o.status,
    note: o.note,
    late: !!o.late,
    deadlineAt: o.deadlineAt,
    sentAt: o.sentAt,
    sentBy: o.sentBy ? (people.get(o.sentBy) ?? '?') : null,
    deliveredAt: o.deliveredAt,
    deliveredBy: o.deliveredBy ? (people.get(o.deliveredBy) ?? '?') : null,
    emailStatus: o.emailStatus,
    emailError: o.emailError,
    emailSentAt: o.emailSentAt,
    changedAt: o.changedAt,
    changedBy: o.changedBy ? (people.get(o.changedBy) ?? '?') : null,
    // A sent order can be changed as often as needed until its deadline (Dustin, Dec 15, 2026).
    changeable: o.status === 'sent' && !o.late && o.deadlineAt != null && now <= o.deadlineAt,
    items: items.filter((i) => i.orderId === o.id).map((i) => ({ productId: i.productId, quantity: i.quantity, name: i.name, unit: i.unit, category: i.category })),
  }))
}

/**
 * Email the pick list to the warehouse: a short text body plus the printable PDF (Dustin, Dec 15, 2026). Replies go
 * to the shop's email when it has one. Records how it went on the order so the Warehouse page can show and resend it.
 */
async function emailPickList(env: Env, db: DB, order: Order, store: { name: string; timezone: string; email: string | null }, p: { sentBy: string; sentAt: number; changes?: LineChange[]; noteChanged?: boolean }) {
  const s = await loadOrderSettings(db)
  const fresh = (await db.query.orders.findFirst({ where: eq(schema.orders.id, order.id) }))!
  const pick = await pickListFor(db, fresh, store, p)
  const mail = orderEmail({ storeName: store.name, deliveryDate: fresh.deliveryDate, sentBy: p.sentBy, sentAt: p.sentAt, late: !!fresh.late, deadlineAt: fresh.deadlineAt!, note: fresh.note, lines: pick.lines, orderId: fresh.id, changes: p.changes, noteChanged: p.noteChanged }, store.timezone)
  let result: { status: 'sent' | 'not_configured' | 'failed'; error?: string } = { status: 'not_configured' }
  if (s.emails.length) {
    const pdf = toBase64(await pickListPdf(pick, store.timezone))
    result = await sendEmail(env, s.emails, mail.subject, mail.body, { replyTo: store.email, attachments: [{ filename: pickListFilename(store.name, fresh.deliveryDate, fresh.id), content: pdf }] })
  }
  await db
    .update(schema.orders)
    .set({ emailTo: s.emails.join(', ') || null, emailStatus: result.status, emailError: result.error ?? null, ...(result.status === 'sent' ? { emailSentAt: Date.now() } : {}) })
    .where(eq(schema.orders.id, order.id))
  return { result, mail }
}

const pickListFilename = (store: string, date: string, id: number) => `pick-list-${store.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${date}-${id}.pdf`

async function pickListFor(db: DB, o: Order, store: { name: string }, p?: { sentBy: string; sentAt: number; changes?: LineChange[] }): Promise<PickList> {
  const lines = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, o.id))
  const sort = new Map((await db.select({ id: schema.products.id, sortOrder: schema.products.sortOrder }).from(schema.products)).map((x) => [x.id, x.sortOrder]))
  lines.sort((a, b) => (sort.get(a.productId) ?? 0) - (sort.get(b.productId) ?? 0))
  const who = p?.sentBy ?? displayName((await usersByIds(db, [o.changedBy ?? o.sentBy!]))[0] ?? { firstName: '?', lastName: '' })
  const adj = await loadAdjust(db)
  return {
    orderId: o.id,
    storeName: store.name,
    deliveryDate: o.deliveryDate,
    sentBy: who,
    sentAt: p?.sentAt ?? o.changedAt ?? o.sentAt!,
    late: !!o.late,
    deadlineAt: o.deadlineAt!,
    note: o.note,
    lines,
    changes: p?.changes,
    deliveryNote: adj.notes.get(o.deliveryDate),
  }
}

/** The order (sent or delivered) for the shop that placed it, or for an Admin; to print, also for whoever sees the Warehouse page. */
async function viewableOrder(db: DB, user: CurrentUser, id: number, printing = false) {
  const order = (await db.query.orders.findFirst({ where: eq(schema.orders.id, id) })) ?? fail(404, 'Order not found.')
  if (user.access !== 'admin' && !(printing && (await seesWarehouse(db, user)))) await requireOrderStore(db, user, order.storeId)
  if (order.status === 'draft') fail(422, 'Send the order first.')
  return { order, store: (await allStores(db)).find((x) => x.id === order.storeId)! }
}

// ---- Place order ----

orderRoutes.get('/', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const storeId = intParam(c.req.query('storeId'), 'store')
  const store = await requireOrderStore(db, user, storeId)
  const s = await loadOrderSettings(db)
  const [products, draft, sent] = await Promise.all([
    db.select().from(schema.products).where(eq(schema.products.active, true)).orderBy(asc(schema.products.sortOrder), asc(schema.products.name)),
    db.query.orders.findFirst({ where: and(eq(schema.orders.storeId, storeId), eq(schema.orders.status, 'draft')) }),
    db.select().from(schema.orders).where(and(eq(schema.orders.storeId, storeId), inArray(schema.orders.status, ['sent', 'delivered']))).orderBy(desc(schema.orders.sentAt)).limit(20),
  ])
  return c.json({
    store: { id: store.id, name: store.name, timezone: store.timezone },
    products: products.map((p) => ({ id: p.id, name: p.name, unit: p.unit, category: p.category })),
    deliveries: await storeDeliveries(db, store, s),
    draft: draft ? (await withItems(db, [draft]))[0] : null,
    recent: await withItems(db, sent),
    route: await routeNow(c.env, db, s),
  })
})

/** What the shop hears after sending: with the Warehouse page in use, no email set up isn't a problem to show. */
async function sentAnswer(env: Env, db: DB, s: OrderSettings, status: 'sent' | 'not_configured' | 'failed', mail: { subject: string; body: string }) {
  const reached = status === 'sent' || (status === 'not_configured' && (await routeNow(env, db, s)) === 'page')
  return { reached, emailStatus: status, email: reached ? null : mail }
}

/** Check the lines of an order against the active product list. */
export async function parseItems(db: DB, items: unknown) {
  if (!Array.isArray(items)) fail(422, 'Add at least one item.')
  const wanted = new Map<number, number>()
  for (const it of items as { productId: number; quantity: number }[]) {
    if (!Number.isInteger(it?.productId) || !Number.isInteger(it?.quantity) || it.quantity < 0 || it.quantity > MAX_ORDER_QTY) fail(422, `Quantities must be whole numbers up to ${MAX_ORDER_QTY}.`)
    if (it.quantity > 0) wanted.set(it.productId, it.quantity)
  }
  const products = (wanted.size ? await db.select().from(schema.products).where(inArray(schema.products.id, [...wanted.keys()])) : []).filter((p) => p.active)
  if (products.length !== wanted.size) fail(422, "Some items aren't on the product list anymore. Refresh and try again.")
  products.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
  return { wanted, products }
}

async function replaceItems(db: DB, orderId: number, wanted: Map<number, number>, products: (typeof schema.products.$inferSelect)[]) {
  await db.delete(schema.orderItems).where(eq(schema.orderItems.orderId, orderId))
  const rows = products.map((p) => ({ orderId, productId: p.id, quantity: wanted.get(p.id)!, name: p.name, unit: p.unit, category: p.category, costCents: p.costCents }))
  for (let i = 0; i < rows.length; i += 10) await db.insert(schema.orderItems).values(rows.slice(i, i + 10))
  return rows
}

/** Save the store's draft (one per store). Empty draft = discard. */
orderRoutes.put('/draft', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const b = await body<{ storeId: number; deliveryDate: string; note?: string | null; items: { productId: number; quantity: number }[] }>(c)
  const storeId = intParam(String(b.storeId), 'store')
  const store = await requireOrderStore(db, user, storeId)
  const s = await loadOrderSettings(db)
  const options = await storeDeliveries(db, store, s)
  if (!options.some((o) => o.date === b.deliveryDate)) fail(422, 'Pick one of the upcoming delivery days.')
  const note = typeof b.note === 'string' ? b.note.trim().slice(0, ORDER_NOTE_MAX) || null : null
  const { wanted, products } = await parseItems(db, b.items)
  const existing = await db.query.orders.findFirst({ where: and(eq(schema.orders.storeId, storeId), eq(schema.orders.status, 'draft')) })
  if (!wanted.size && !note) {
    if (existing) await db.batch([db.delete(schema.orderItems).where(eq(schema.orderItems.orderId, existing.id)), db.delete(schema.orders).where(eq(schema.orders.id, existing.id))])
    return c.json({ draft: null })
  }
  const now = Date.now()
  const id = existing
    ? (await db.update(schema.orders).set({ deliveryDate: b.deliveryDate, note, updatedAt: now }).where(eq(schema.orders.id, existing.id)).returning())[0].id
    : (await db.insert(schema.orders).values({ storeId, deliveryDate: b.deliveryDate, note, createdBy: user.id, createdAt: now }).returning())[0].id
  await replaceItems(db, id, wanted, products)
  const saved = await db.query.orders.findFirst({ where: eq(schema.orders.id, id) })
  return c.json({ draft: (await withItems(db, [saved!]))[0] })
})

/** Send the draft to the warehouse. Late orders go too, marked late. */
orderRoutes.post('/:id/send', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const order = (await db.query.orders.findFirst({ where: eq(schema.orders.id, intParam(c.req.param('id'), 'order')) })) ?? fail(404, 'Order not found.')
  const store = await requireOrderStore(db, user, order.storeId)
  if (order.status !== 'draft') fail(422, 'That order was already sent.')
  const s = await loadOrderSettings(db)
  const now = Date.now()
  if (!(await storeDeliveries(db, store, s, now)).some((o) => o.date === order.deliveryDate)) fail(422, "That delivery day has passed or the store is closed. Pick another one.")
  const items = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, order.id)).orderBy(asc(schema.orderItems.id))
  if (!items.length) fail(422, 'Add at least one item.')
  const deadlineAt = orderDeadline(order.deliveryDate, s, store.timezone)
  const late = now > deadlineAt
  const sentBy = displayName((await usersByIds(db, [user.id]))[0])
  await db.update(schema.orders).set({ status: 'sent', sentBy: user.id, sentAt: now, deadlineAt, late }).where(eq(schema.orders.id, order.id))
  const { result, mail } = await emailPickList(c.env, db, order, store, { sentBy, sentAt: now })
  await audit(db, user, { action: 'send', entity: 'order', entityId: order.id, storeId: store.id, after: { deliveryDate: order.deliveryDate, late, items: items.length, email: result.status } })
  return c.json({ ok: true, late, ...(await sentAnswer(c.env, db, s, result.status, mail)) })
})

/** Change a sent order: as often as needed until its deadline. The warehouse gets an "Updated order" email. */
orderRoutes.put('/:id{[0-9]+}', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const order = (await db.query.orders.findFirst({ where: eq(schema.orders.id, intParam(c.req.param('id'), 'order')) })) ?? fail(404, 'Order not found.')
  const store = await requireOrderStore(db, user, order.storeId)
  if (order.status !== 'sent') fail(422, order.status === 'draft' ? 'Send the order first.' : 'That order was already delivered.')
  const now = Date.now()
  if (order.late || order.deadlineAt == null || now > order.deadlineAt) fail(422, 'The deadline for this delivery has passed, so the order can’t be changed. Send another order for anything else (it will be marked late).')
  const b = await body<{ note?: string | null; items: { productId: number; quantity: number }[] }>(c)
  const note = typeof b.note === 'string' ? b.note.trim().slice(0, ORDER_NOTE_MAX) || null : null
  const { wanted, products } = await parseItems(db, b.items)
  if (!wanted.size) fail(422, 'An order needs at least one item. Remove everything only by telling the warehouse.')
  const before = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, order.id))
  const after = products.map((p) => ({ productId: p.id, quantity: wanted.get(p.id)!, name: p.name, unit: p.unit, category: p.category })).sort((x, y) => products.findIndex((p) => p.id === x.productId) - products.findIndex((p) => p.id === y.productId))
  const changes = orderChanges(before, after)
  const noteChanged = note !== order.note
  if (!changes.length && !noteChanged) fail(422, 'Nothing changed.')
  const rows = await replaceItems(db, order.id, wanted, products)
  await db.update(schema.orders).set({ note, changedAt: now, changedBy: user.id, updatedAt: now }).where(eq(schema.orders.id, order.id))
  const changedBy = displayName((await usersByIds(db, [user.id]))[0])
  const { result, mail } = await emailPickList(c.env, db, order, store, { sentBy: changedBy, sentAt: now, changes, noteChanged })
  await audit(db, user, { action: 'change', entity: 'order', entityId: order.id, storeId: store.id, before: { note: order.note, items: before.map((i) => ({ productId: i.productId, quantity: i.quantity })) }, after: { note, items: rows.map((i) => ({ productId: i.productId, quantity: i.quantity })), email: result.status } })
  return c.json({ ok: true, changes: changes.length, ...(await sentAnswer(c.env, db, await loadOrderSettings(db), result.status, mail)) })
})

/** The printable pick list (PDF) for an order: the shop that placed it, an Admin, or whoever sees the Warehouse page. */
orderRoutes.get('/:id{[0-9]+}/pdf', async (c) => {
  const db = c.get('db')
  const { order, store } = await viewableOrder(db, c.get('user'), intParam(c.req.param('id'), 'order'), true)
  const bytes = await pickListPdf(await pickListFor(db, order, store), store.timezone)
  return new Response(bytes, { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${pickListFilename(store.name, order.deliveryDate, order.id)}"`, 'Cache-Control': 'no-store' } })
})

/** Send the pick list email again (it failed, or the warehouse lost it): the shop that placed it, or an Admin. */
orderRoutes.post('/:id{[0-9]+}/resend', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const { order, store } = await viewableOrder(db, user, intParam(c.req.param('id'), 'order'))
  const p = await pickListFor(db, order, store)
  const { result } = await emailPickList(c.env, db, order, store, { sentBy: p.sentBy, sentAt: p.sentAt })
  await audit(db, user, { action: 'resend', entity: 'order', entityId: order.id, storeId: order.storeId, after: { email: result.status, error: result.error ?? null } })
  if (result.status === 'not_configured') fail(422, 'Email isn’t set up yet: add the warehouse addresses on Products, and the email service keys.')
  if (result.status === 'failed') fail(422, `The email didn’t go: ${result.error ?? 'unknown error'}. Try again, or print the PDF.`)
  return c.json({ ok: true })
})

orderRoutes.post('/:id/delivered', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const order = (await db.query.orders.findFirst({ where: eq(schema.orders.id, intParam(c.req.param('id'), 'order')) })) ?? fail(404, 'Order not found.')
  await requireOrderStore(db, user, order.storeId)
  if (order.status !== 'sent') fail(422, order.status === 'delivered' ? 'Already marked delivered.' : 'Send the order first.')
  await db.update(schema.orders).set({ status: 'delivered', deliveredBy: user.id, deliveredAt: Date.now() }).where(eq(schema.orders.id, order.id))
  await audit(db, user, { action: 'delivered', entity: 'order', entityId: order.id, storeId: order.storeId })
  return c.json({ ok: true })
})

// ---- Products and the warehouse email (Admins) ----

orderRoutes.get('/products', async (c) => {
  requireAccess(c.get('user'), 'admin')
  const db = c.get('db')
  const [products, s, stores] = await Promise.all([db.select().from(schema.products).orderBy(asc(schema.products.sortOrder), asc(schema.products.name)), loadOrderSettings(db), allStores(db)])
  return c.json({ products, settings: s, stores: stores.filter((x) => x.kind === 'store').map((x) => ({ id: x.id, name: x.name, email: x.email })), people: await hqPeople(db), emailReady: !!(c.env.RESEND_API_KEY && c.env.EMAIL_FROM) })
})

function parseProduct(b: Record<string, unknown>) {
  const name = typeof b.name === 'string' ? b.name.trim() : ''
  const unit = typeof b.unit === 'string' ? b.unit.trim() : ''
  const category = typeof b.category === 'string' && b.category.trim() ? b.category.trim() : null
  if (!name || name.length > 80) fail(422, 'Name the product (up to 80 characters).')
  if (!unit || unit.length > 30) fail(422, 'Give the unit it comes in, like case, bag or each.')
  if (category && category.length > 40) fail(422, 'Category is up to 40 characters.')
  const costCents = b.costCents == null || b.costCents === '' ? null : Number(b.costCents)
  if (costCents != null && (!Number.isInteger(costCents) || costCents < 0 || costCents > 10_000_00)) fail(422, 'Cost must be a dollar amount.')
  const sortOrder = Number.isInteger(b.sortOrder) ? (b.sortOrder as number) : 0
  return { name, unit, category, costCents, sortOrder, active: b.active === undefined ? true : !!b.active }
}

orderRoutes.post('/products', async (c) => {
  const user = c.get('user')
  requireAccess(user, 'admin')
  const db = c.get('db')
  const p = parseProduct(await body(c))
  // A new product goes at the end of its section (or a new section at the end), not the top of the list.
  const all = await db.select({ category: schema.products.category, sortOrder: schema.products.sortOrder }).from(schema.products)
  const same = all.filter((x) => x.category === p.category)
  const last = Math.max(0, ...(same.length ? same : all).map((x) => x.sortOrder))
  if (same.length) await db.update(schema.products).set({ sortOrder: sql`${schema.products.sortOrder} + 1` }).where(gt(schema.products.sortOrder, last))
  const [row] = await db.insert(schema.products).values({ ...p, sortOrder: last + 1, createdAt: Date.now() }).returning()
  await audit(db, user, { action: 'create', entity: 'product', entityId: row.id, after: p })
  return c.json(row)
})

orderRoutes.put('/products/:id', async (c) => {
  const user = c.get('user')
  requireAccess(user, 'admin')
  const db = c.get('db')
  const id = intParam(c.req.param('id'), 'product')
  const before = (await db.query.products.findFirst({ where: eq(schema.products.id, id) })) ?? fail(404, 'Product not found.')
  const p = { ...parseProduct(await body(c)), sortOrder: before.sortOrder }
  const [row] = await db.update(schema.products).set({ ...p, updatedAt: Date.now() }).where(eq(schema.products.id, id)).returning()
  await audit(db, user, { action: 'update', entity: 'product', entityId: id, before, after: p })
  return c.json(row)
})

orderRoutes.put('/settings', async (c) => {
  const user = c.get('user')
  requireAccess(user, 'admin')
  const db = c.get('db')
  const b = await body<{ emails?: string[]; storeIdsOff?: number[]; warehouseUserIds?: number[] }>(c)
  const before = await loadOrderSettings(db)
  const after = { ...before }
  if (b.emails !== undefined) {
    if (!Array.isArray(b.emails) || b.emails.length > 5) fail(422, 'Up to 5 addresses.')
    const bad = b.emails.find((e) => typeof e !== 'string' || !validEmail(e))
    if (bad !== undefined) fail(422, `“${bad}” doesn’t look like an email address.`)
    after.emails = [...new Set(b.emails.map((e) => e.trim().toLowerCase()))]
  }
  if (b.storeIdsOff !== undefined) {
    const ids = new Set((await allStores(db)).filter((x) => x.kind === 'store').map((x) => x.id))
    if (!Array.isArray(b.storeIdsOff) || b.storeIdsOff.some((x) => !ids.has(x))) fail(422, 'Unknown store.')
    after.storeIdsOff = [...new Set(b.storeIdsOff)].sort((x, y) => x - y)
  }
  if (b.warehouseUserIds !== undefined) {
    const ids = new Set((await hqPeople(db)).map((x) => x.id))
    if (!Array.isArray(b.warehouseUserIds)) fail(422, 'Pick people at Headquarters.')
    // Someone picked earlier who has since left Headquarters just drops off.
    if (b.warehouseUserIds.some((x) => !ids.has(x) && !before.warehouseUserIds.includes(x))) fail(422, 'Pick people at Headquarters.')
    after.warehouseUserIds = [...new Set(b.warehouseUserIds.filter((x) => ids.has(x)))].sort((x, y) => x - y)
  }
  await db.insert(schema.settings).values({ key: 'orders', value: after }).onConflictDoUpdate({ target: schema.settings.key, set: { value: after } })
  await audit(db, user, { action: 'update', entity: 'settings', entityId: 'orders', before, after })
  return c.json(after)
})

// ---- On-time report (Regional Managers: their stores; Admins: all) ----

orderRoutes.get('/report', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  requireAccess(user, 'admin', 'regional')
  const weeks = [4, 8, 13].includes(Number(c.req.query('weeks'))) ? Number(c.req.query('weeks')) : 8
  const p = reportPeriods((k) => c.req.query(k))
  const s = await loadOrderSettings(db)
  const stores = pickStores((await allStores(db)).filter((x) => x.kind === 'store' && canOverseeStore(user, x.id) && !s.storeIdsOff.includes(x.id)), c.req.query('storeIds'))
  const now = Date.now()
  // A chosen period (Reports dates), else the last 4, 8 or 13 weeks; the compare period loads with it.
  const from = p.range?.from ?? addDays(todayIn(TZ), -weeks * 7)
  const to = p.range?.to ?? todayIn(TZ)
  const lo = p.compare && p.compare.from < from ? p.compare.from : from
  const sent = stores.length
    ? await db.select().from(schema.orders).where(and(inArray(schema.orders.storeId, stores.map((x) => x.id)), inArray(schema.orders.status, ['sent', 'delivered']), gte(schema.orders.deliveryDate, lo)))
    : []
  const adj = await loadAdjust(db)
  const closed = await Promise.all(stores.map((st) => closedDeliveryDays(db, st.id, lo, todayIn(st.timezone), s, adj)))
  // Deliveries before a shop's first order in Crew aren't counted: it wasn't ordering through Crew yet.
  const firsts = stores.length
    ? new Map(
        (await db.select({ storeId: schema.orders.storeId, first: sql<string>`min(${schema.orders.deliveryDate})` }).from(schema.orders).where(and(inArray(schema.orders.storeId, stores.map((x) => x.id)), inArray(schema.orders.status, ['sent', 'delivered']))).groupBy(schema.orders.storeId)).map((r) => [r.storeId, r.first]),
      )
    : new Map<number, string>()
  const people = new Map((await usersByIds(db, [...new Set(sent.map((o) => o.sentBy!).filter(Boolean))])).map((u) => [u.id, displayName(u)]))
  const itemCount = new Map<number, number>()
  for (let i = 0; i < sent.length; i += 90) {
    const ids = sent.slice(i, i + 90).map((o) => o.id)
    for (const r of await db.select({ orderId: schema.orderItems.orderId }).from(schema.orderItems).where(inArray(schema.orderItems.orderId, ids))) itemCount.set(r.orderId, (itemCount.get(r.orderId) ?? 0) + 1)
  }
  const rows = stores
    .map((st, i) => {
      const all = sent.filter((o) => o.storeId === st.id)
      const mine = all.filter((o) => o.deliveryDate >= from && o.deliveryDate <= to)
      const statsFor = (a: string, b: string) =>
        orderStats(
          pastDeliveries(a, now, st.timezone, s, closed[i], adj).filter((d) => d <= b && firsts.has(st.id) && d >= firsts.get(st.id)!),
          all.filter((o) => o.deliveryDate >= a && o.deliveryDate <= b).map((o) => ({ deliveryDate: o.deliveryDate, sentAt: o.sentAt!, late: !!o.late, deadlineAt: o.deadlineAt })),
        )
      const stats = statsFor(from, to)
      const b = p.compare ? statsFor(p.compare.from, p.compare.to) : null
      const before = b ? { onTime: b.onTime, late: b.late, none: b.none, onTimeRate: b.onTimeRate, avgMinutesLate: b.avgMinutesLate } : null
      const recent = [...mine]
        .sort((a, b) => b.deliveryDate.localeCompare(a.deliveryDate) || b.sentAt! - a.sentAt!)
        .slice(0, 10)
        .map((o) => ({ id: o.id, deliveryDate: o.deliveryDate, status: o.status, sentAt: o.sentAt!, sentBy: people.get(o.sentBy!) ?? '?', deadlineAt: o.deadlineAt!, late: !!o.late, items: itemCount.get(o.id) ?? 0, changedAt: o.changedAt }))
      return { storeId: st.id, store: st.name, timezone: st.timezone, ...stats, before, orders: mine.length, changedByShop: mine.filter((o) => o.changedAt).length, recent }
    })
    .sort((a, b) => (a.onTimeRate ?? 2) - (b.onTimeRate ?? 2) || a.store.localeCompare(b.store))
  return c.json({ weeks, from, to, compare: p.compare ?? null, names: p.names, recs: orderRecs(rows, p.compare ? p.names : undefined), rows, settings: { deliveryWeekdays: s.deliveryWeekdays, deadlineDaysBefore: s.deadlineDaysBefore, deadlineMinutes: s.deadlineMinutes } })
})

// ---- Warehouse (Admins and the Headquarters people they pick, view and print only): every shop's order for a delivery and the combined pick list ----

/** Every order for one delivery in one PDF, each shop on its own page. */
orderRoutes.get('/warehouse/pdf', async (c) => {
  const db = c.get('db')
  await requireWarehouse(db, c.get('user'), await loadOrderSettings(db))
  const date = c.req.query('date') ?? ''
  if (!isValidDate(date)) fail(422, 'Pick a delivery day.')
  const stores = new Map((await allStores(db)).map((x) => [x.id, x]))
  const list = await db.select().from(schema.orders).where(and(eq(schema.orders.deliveryDate, date), inArray(schema.orders.status, ['sent', 'delivered']))).orderBy(asc(schema.orders.sentAt))
  if (!list.length) fail(404, 'No orders for that delivery.')
  const picks: PickList[] = []
  for (const o of list) picks.push(await pickListFor(db, o, stores.get(o.storeId)!))
  const bytes = await pickListsPdf(picks, `Pick lists - ${fmtDay(date)}`, TZ)
  return new Response(bytes, { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="pick-lists-${date}.pdf"`, 'Cache-Control': 'no-store' } })
})

orderRoutes.get('/warehouse', async (c) => {
  const db = c.get('db')
  const s = await loadOrderSettings(db)
  await requireWarehouse(db, c.get('user'), s)
  const route = await routeNow(c.env, db, s)
  const today = todayIn(TZ)
  const adj = await loadAdjust(db)
  const stores = (await allStores(db)).filter((x) => x.kind === 'store' && !s.storeIdsOff.includes(x.id))
  const from = addDays(today, -21)
  const to = addDays(today, 14)
  const closed = new Map(await Promise.all(stores.map(async (st) => [st.id, await closedDeliveryDays(db, st.id, from, to, s, adj)] as const)))
  const ordered = new Set((await db.selectDistinct({ d: schema.orders.deliveryDate }).from(schema.orders).where(and(gte(schema.orders.deliveryDate, from), inArray(schema.orders.status, ['sent', 'delivered'])))).map((r) => r.d))
  // A day every shop is closed (Christmas) isn't a delivery, unless an order was already in for it.
  const dates = deliveryDatesBetween(from, to, s, adj).filter((d) => ordered.has(d) || stores.some((st) => !closed.get(st.id)!.has(d)))
  const q = c.req.query('date')
  const date = q && (isDeliveryDay(q, s, adj) || dates.includes(q)) ? q : (dates.find((d) => d > today) ?? dates[dates.length - 1])
  const list = await db.select().from(schema.orders).where(and(eq(schema.orders.deliveryDate, date), inArray(schema.orders.status, ['sent', 'delivered']))).orderBy(asc(schema.orders.sentAt))
  const orders = (await withItems(db, list)).map((o) => ({ ...o, store: stores.find((x) => x.id === o.storeId)?.name ?? '?' }))
  const pick = new Map<number, { productId: number; name: string; unit: string; category: string | null; quantity: number; stores: number }>()
  for (const o of orders)
    for (const i of o.items) {
      const p = pick.get(i.productId) ?? { productId: i.productId, name: i.name, unit: i.unit, category: i.category, quantity: 0, stores: 0 }
      p.quantity += i.quantity
      p.stores++
      pick.set(i.productId, p)
    }
  const sort = new Map((await db.select({ id: schema.products.id, sortOrder: schema.products.sortOrder }).from(schema.products)).map((p) => [p.id, p.sortOrder]))
  return c.json({
    date,
    dates,
    deadlineAt: orderDeadline(date, s, TZ),
    orders,
    pickList: [...pick.values()].sort((a, b) => (sort.get(a.productId) ?? 0) - (sort.get(b.productId) ?? 0)),
    noOrder: stores.filter((x) => !closed.get(x.id)!.has(date) && !orders.some((o) => o.storeId === x.id)).map((x) => x.name),
    deliveryNote: adj.notes.get(date) ?? null,
    route,
    // On the page only, an order that was never emailed isn't a problem; one whose email failed is.
    emailFailed: orders.filter((o) => o.emailStatus === 'failed' || (o.emailStatus !== 'sent' && route !== 'page')).length,
  })
})

// ---- Delivery days (Admins): move, cancel or add one; shops get an alert like special hours (Dustin, Dec 15, 2026) ----

orderRoutes.get('/deliveries', async (c) => {
  const db = c.get('db')
  requireAccess(c.get('user'), 'admin')
  const s = await loadOrderSettings(db)
  const today = todayIn(TZ)
  const changes = await db.select().from(schema.deliveryChanges).orderBy(desc(schema.deliveryChanges.createdAt))
  const adj = deliveryAdjust(changes)
  const people = new Map((await usersByIds(db, [...new Set(changes.map((x) => x.createdBy))])).map((u) => [u.id, displayName(u)]))
  // Regular days coming up (8 weeks), for the "move or cancel" picker.
  const upcoming = deliveryDatesBetween(addDays(today, 1), addDays(today, 56), s, adj)
  const counts = new Map<string, number>()
  for (const o of upcoming.length ? await db.select({ deliveryDate: schema.orders.deliveryDate }).from(schema.orders).where(and(inArray(schema.orders.deliveryDate, upcoming), inArray(schema.orders.status, ['sent', 'delivered']))) : [])
    counts.set(o.deliveryDate, (counts.get(o.deliveryDate) ?? 0) + 1)
  return c.json({
    upcoming: upcoming.map((d) => ({ date: d, deadlineAt: orderDeadline(d, s, TZ), orders: counts.get(d) ?? 0, note: adj.notes.get(d) ?? null })),
    changes: changes
      .filter((x) => (x.toDate ?? x.fromDate!) >= addDays(today, -14) || (x.fromDate ?? '') >= addDays(today, -14))
      .map((x) => ({ ...x, by: people.get(x.createdBy) ?? '?', text: describeDeliveryChange(x, s, TZ), past: (x.toDate ?? x.fromDate!) <= today && (x.fromDate ?? x.toDate!) <= today })),
  })
})

/** Shops that order (for alerts): every local shop not switched off. */
async function orderingStoreIds(db: DB, s: OrderSettings) {
  return (await allStores(db)).filter((x) => x.kind === 'store' && x.active && !s.storeIdsOff.includes(x.id)).map((x) => x.id)
}

orderRoutes.post('/deliveries', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  requireAccess(user, 'admin')
  const b = await body<{ fromDate?: string | null; toDate?: string | null; note?: string | null }>(c)
  const s = await loadOrderSettings(db)
  const adj = await loadAdjust(db)
  const today = todayIn(TZ)
  const fromDate = b.fromDate || null
  const toDate = b.toDate || null
  const note = typeof b.note === 'string' ? b.note.trim().slice(0, 200) || null : null
  if (!fromDate && !toDate) fail(422, 'Pick the delivery day to move or cancel, or a day to add.')
  if (fromDate && (!isValidDate(fromDate) || fromDate <= today || !isDeliveryDay(fromDate, s, adj))) fail(422, 'Pick an upcoming delivery day.')
  if (toDate) {
    if (!isValidDate(toDate) || toDate <= today) fail(422, 'Pick a day after today.')
    if (weekdayIndex(toDate) === 6) fail(422, 'Shops are closed Sundays.')
    if (isDeliveryDay(toDate, s, adj)) fail(422, 'There’s already a delivery that day.')
    if (toDate > addDays(today, 90)) fail(422, 'Pick a day in the next 90 days.')
  }
  // Orders already sent for a day that's moving go with it; a cancelled day can't strand orders.
  const affected = fromDate ? await db.select().from(schema.orders).where(and(eq(schema.orders.deliveryDate, fromDate), inArray(schema.orders.status, ['draft', 'sent']))) : []
  const sentCount = affected.filter((o) => o.status === 'sent').length
  if (fromDate && !toDate && sentCount) fail(422, `${sentCount} shop${sentCount === 1 ? ' has' : 's have'} already ordered for that day. Move it to another day instead, so their orders go with it.`)
  const now = Date.now()
  const [row] = await db.insert(schema.deliveryChanges).values({ fromDate, toDate, note, createdBy: user.id, createdAt: now }).returning()
  if (toDate && affected.length) {
    // Deadline follows the new day; a sent order keeps its on-time/late mark.
    for (const o of affected) await db.update(schema.orders).set({ deliveryDate: toDate, ...(o.status === 'sent' ? { deadlineAt: orderDeadline(toDate, s, TZ) } : {}), updatedAt: now }).where(eq(schema.orders.id, o.id))
  }
  const text = describeDeliveryChange(row, s, TZ)
  await sendAlerts(c, db, user, await orderingStoreIds(db, s), 'delivery', text, toDate ?? fromDate, false)
  await audit(db, user, { action: 'create', entity: 'delivery_change', entityId: row.id, after: { ...row, ordersMoved: toDate ? affected.length : 0 } })
  return c.json({ ok: true, text, ordersMoved: toDate ? affected.length : 0 })
})

/** Undo a delivery-day change (before the day). Orders moved to the new day move back. */
orderRoutes.delete('/deliveries/:id', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  requireAccess(user, 'admin')
  const row = (await db.query.deliveryChanges.findFirst({ where: eq(schema.deliveryChanges.id, intParam(c.req.param('id'))) })) ?? fail(404, 'Change not found.')
  const today = todayIn(TZ)
  if ((row.toDate && row.toDate <= today) || (row.fromDate && row.fromDate <= today)) fail(422, 'That day has come; it can’t be undone.')
  const s = await loadOrderSettings(db)
  const onNew = row.toDate ? await db.select().from(schema.orders).where(and(eq(schema.orders.deliveryDate, row.toDate), inArray(schema.orders.status, ['draft', 'sent']))) : []
  if (!row.fromDate && onNew.some((o) => o.status === 'sent')) fail(422, 'Shops have already ordered for that extra delivery, so it can’t be removed.')
  await db.delete(schema.deliveryChanges).where(eq(schema.deliveryChanges.id, row.id))
  const now = Date.now()
  if (row.fromDate) for (const o of onNew) await db.update(schema.orders).set({ deliveryDate: row.fromDate, ...(o.status === 'sent' ? { deadlineAt: orderDeadline(row.fromDate, s, TZ) } : {}), updatedAt: now }).where(eq(schema.orders.id, o.id))
  const text = row.fromDate ? `Warehouse delivery back on ${fmtDay(row.fromDate)} as usual${row.toDate ? ` (not ${fmtDay(row.toDate)})` : ''}.` : `The extra warehouse delivery on ${fmtDay(row.toDate!)} is off.`
  await sendAlerts(c, db, user, await orderingStoreIds(db, s), 'delivery', text, row.fromDate ?? row.toDate, false)
  await audit(db, user, { action: 'delete', entity: 'delivery_change', entityId: row.id, before: row })
  return c.json({ ok: true })
})

// ---- The shop's own email (Admins): the warehouse's replies to a pick list go there ----

orderRoutes.put('/stores/:id/email', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  requireAccess(user, 'admin')
  const id = intParam(c.req.param('id'), 'store')
  const store = (await allStores(db)).find((x) => x.id === id && x.kind === 'store') ?? fail(404, 'Store not found.')
  const b = await body<{ email?: string | null }>(c)
  const email = typeof b.email === 'string' && b.email.trim() ? b.email.trim().toLowerCase() : null
  if (email && !validEmail(email)) fail(422, `“${email}” doesn’t look like an email address.`)
  await db.update(schema.stores).set({ email }).where(eq(schema.stores.id, id))
  await audit(db, user, { action: 'update', entity: 'store', entityId: id, storeId: id, before: { email: store.email }, after: { email } })
  return c.json({ ok: true })
})

/**
 * Hourly: orders still "sent" after their delivery day are marked delivered (Dustin, Dec 15, 2026: automatically).
 * deliveredBy stays empty, meaning "by Crew".
 */
export async function orderDeliveredJob(db: DB) {
  const today = todayIn(TZ)
  const due = await db.select({ id: schema.orders.id, deliveryDate: schema.orders.deliveryDate }).from(schema.orders).where(and(eq(schema.orders.status, 'sent'), lt(schema.orders.deliveryDate, today)))
  if (!due.length) return
  const now = Date.now()
  for (let i = 0; i < due.length; i += 90)
    await db.update(schema.orders).set({ status: 'delivered', deliveredAt: now }).where(inArray(schema.orders.id, due.slice(i, i + 90).map((o) => o.id)))
}
