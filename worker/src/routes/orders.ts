import { Hono } from 'hono'
import { and, asc, desc, eq, gte, inArray } from 'drizzle-orm'
import * as schema from '../db/schema'
import { allStores, audit, body, displayName, fail, intParam, myManagedStoreIds, requireAccess, usersByIds, type AppEnv, type CurrentUser, type DB } from '../lib/core'
import { sendEmail } from '../lib/email'
import { calendarDays } from './calendar'
import { addDays, todayIn } from '../../../shared/dates'
import { canOverseeStore } from '../../../shared/rules'
import { deliveryDatesBetween, deliveryOptions, MAX_ORDER_QTY, ORDER_NOTE_MAX, orderDeadline, orderEmail, orderSettings, orderStats, pastDeliveries, validEmail, type OrderSettings } from '../../../shared/orders'

/**
 * Warehouse orders (docs/orders.md). Store Managers and Assistant Managers order for their store; Regional Managers
 * (their stores) and Admins can order for any of theirs and see the on-time report. Admins keep the product list and
 * the warehouse email. Orders go straight to the warehouse (decided by Dustin, Dec 15, 2026).
 */
export const orderRoutes = new Hono<AppEnv>()

const TZ = 'America/Chicago'
type Order = typeof schema.orders.$inferSelect

/** Stores this person can order for. Assistant Managers are Crew access, so their store is added here only. */
export async function orderStoreIds(db: DB, user: CurrentUser): Promise<number[]> {
  const off = (await loadOrderSettings(db)).storeIdsOff
  const stores = (await allStores(db)).filter((s) => s.kind === 'store' && !off.includes(s.id))
  const ids = new Set((await myManagedStoreIds(db, user)).filter((id) => stores.some((s) => s.id === id)))
  if (user.storeId && stores.some((s) => s.id === user.storeId)) {
    const me = (await usersByIds(db, [user.id]))[0]
    if (me?.active && me.role === 'assistant_manager') ids.add(user.storeId)
  }
  return [...ids]
}

async function requireOrderStore(db: DB, user: CurrentUser, storeId: number) {
  if (!(await orderStoreIds(db, user)).includes(storeId)) fail(403, "You can't order for that store.")
  return (await allStores(db)).find((s) => s.id === storeId)!
}

/** Delivery days the store is closed (store calendar), so they're neither offered nor counted as missed. */
async function closedDeliveryDays(db: DB, storeId: number, from: string, to: string, s: OrderSettings): Promise<Set<string>> {
  const days = await calendarDays(db, storeId, deliveryDatesBetween(from, to, s))
  return new Set(Object.values(days).filter((d) => d.closed).map((d) => d.date))
}

async function storeDeliveries(db: DB, store: { id: number; timezone: string }, s: OrderSettings, now = Date.now()) {
  const today = todayIn(store.timezone)
  return deliveryOptions(now, store.timezone, s, 4, await closedDeliveryDays(db, store.id, today, addDays(today, 28), s))
}

async function loadOrderSettings(db: DB): Promise<OrderSettings> {
  const row = await db.query.settings.findFirst({ where: eq(schema.settings.key, 'orders') })
  return orderSettings(row?.value)
}

async function withItems(db: DB, list: Order[]) {
  if (!list.length) return []
  const items = await db.select().from(schema.orderItems).where(inArray(schema.orderItems.orderId, list.map((o) => o.id)))
  const people = new Map((await usersByIds(db, list.flatMap((o) => [o.createdBy, o.sentBy, o.deliveredBy]).filter((x): x is number => x != null))).map((u) => [u.id, displayName(u)]))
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
    items: items.filter((i) => i.orderId === o.id).map((i) => ({ productId: i.productId, quantity: i.quantity, name: i.name, unit: i.unit, category: i.category })),
  }))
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
    emailReady: !!s.email,
  })
})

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
  if (!Array.isArray(b.items)) fail(422, 'Add at least one item.')
  const wanted = new Map<number, number>()
  for (const it of b.items) {
    if (!Number.isInteger(it?.productId) || !Number.isInteger(it?.quantity) || it.quantity < 0 || it.quantity > MAX_ORDER_QTY) fail(422, `Quantities must be whole numbers up to ${MAX_ORDER_QTY}.`)
    if (it.quantity > 0) wanted.set(it.productId, it.quantity)
  }
  const products = wanted.size ? await db.select().from(schema.products).where(and(inArray(schema.products.id, [...wanted.keys()]), eq(schema.products.active, true))) : []
  if (products.length !== wanted.size) fail(422, "Some items aren't on the product list anymore. Refresh and try again.")
  const existing = await db.query.orders.findFirst({ where: and(eq(schema.orders.storeId, storeId), eq(schema.orders.status, 'draft')) })
  if (!wanted.size && !note) {
    if (existing) await db.batch([db.delete(schema.orderItems).where(eq(schema.orderItems.orderId, existing.id)), db.delete(schema.orders).where(eq(schema.orders.id, existing.id))])
    return c.json({ draft: null })
  }
  const now = Date.now()
  const id = existing
    ? (await db.update(schema.orders).set({ deliveryDate: b.deliveryDate, note, updatedAt: now }).where(eq(schema.orders.id, existing.id)).returning())[0].id
    : (await db.insert(schema.orders).values({ storeId, deliveryDate: b.deliveryDate, note, createdBy: user.id, createdAt: now }).returning())[0].id
  await db.delete(schema.orderItems).where(eq(schema.orderItems.orderId, id))
  const rows = products.map((p) => ({ orderId: id, productId: p.id, quantity: wanted.get(p.id)!, name: p.name, unit: p.unit, category: p.category, costCents: p.costCents }))
  for (let i = 0; i < rows.length; i += 10) await db.insert(schema.orderItems).values(rows.slice(i, i + 10))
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
  const items = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, order.id))
  if (!items.length) fail(422, 'Add at least one item.')
  const deadlineAt = orderDeadline(order.deliveryDate, s, store.timezone)
  const late = now > deadlineAt
  const sentBy = displayName((await usersByIds(db, [user.id]))[0])
  const mail = orderEmail({ storeName: store.name, deliveryDate: order.deliveryDate, sentBy, late, deadlineAt, note: order.note, lines: items, orderId: order.id }, store.timezone)
  const result = s.email ? await sendEmail(c.env, s.email, mail.subject, mail.body) : { status: 'not_configured' as const }
  await db.update(schema.orders).set({ status: 'sent', sentBy: user.id, sentAt: now, deadlineAt, late, emailTo: s.email, emailStatus: result.status }).where(eq(schema.orders.id, order.id))
  await audit(db, user, { action: 'send', entity: 'order', entityId: order.id, storeId: store.id, after: { deliveryDate: order.deliveryDate, late, items: items.length, email: result.status } })
  return c.json({ ok: true, late, emailStatus: result.status, email: result.status === 'sent' ? null : mail })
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
  return c.json({ products, settings: s, stores: stores.filter((x) => x.kind === 'store').map((x) => ({ id: x.id, name: x.name })), emailReady: !!(c.env.RESEND_API_KEY && c.env.EMAIL_FROM) })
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
  const [row] = await db.insert(schema.products).values({ ...p, createdAt: Date.now() }).returning()
  await audit(db, user, { action: 'create', entity: 'product', entityId: row.id, after: p })
  return c.json(row)
})

orderRoutes.put('/products/:id', async (c) => {
  const user = c.get('user')
  requireAccess(user, 'admin')
  const db = c.get('db')
  const id = intParam(c.req.param('id'), 'product')
  const before = (await db.query.products.findFirst({ where: eq(schema.products.id, id) })) ?? fail(404, 'Product not found.')
  const p = parseProduct(await body(c))
  const [row] = await db.update(schema.products).set({ ...p, updatedAt: Date.now() }).where(eq(schema.products.id, id)).returning()
  await audit(db, user, { action: 'update', entity: 'product', entityId: id, before, after: p })
  return c.json(row)
})

orderRoutes.put('/settings', async (c) => {
  const user = c.get('user')
  requireAccess(user, 'admin')
  const db = c.get('db')
  const b = await body<{ email?: string | null; storeIdsOff?: number[] }>(c)
  const before = await loadOrderSettings(db)
  const after = { ...before }
  if (b.email !== undefined) {
    const email = typeof b.email === 'string' && b.email.trim() ? b.email.trim() : null
    if (email && !validEmail(email)) fail(422, 'That email address doesn’t look right.')
    after.email = email
  }
  if (b.storeIdsOff !== undefined) {
    const ids = new Set((await allStores(db)).filter((x) => x.kind === 'store').map((x) => x.id))
    if (!Array.isArray(b.storeIdsOff) || b.storeIdsOff.some((x) => !ids.has(x))) fail(422, 'Unknown store.')
    after.storeIdsOff = [...new Set(b.storeIdsOff)].sort((x, y) => x - y)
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
  const s = await loadOrderSettings(db)
  const stores = (await allStores(db)).filter((x) => x.kind === 'store' && canOverseeStore(user, x.id) && !s.storeIdsOff.includes(x.id))
  const now = Date.now()
  const from = addDays(todayIn(TZ), -weeks * 7)
  const sent = stores.length
    ? await db.select().from(schema.orders).where(and(inArray(schema.orders.storeId, stores.map((x) => x.id)), inArray(schema.orders.status, ['sent', 'delivered']), gte(schema.orders.deliveryDate, from)))
    : []
  const closed = await Promise.all(stores.map((st) => closedDeliveryDays(db, st.id, from, todayIn(st.timezone), s)))
  const rows = stores
    .map((st, i) => {
      const mine = sent.filter((o) => o.storeId === st.id)
      const stats = orderStats(pastDeliveries(from, now, st.timezone, s, closed[i]), mine.map((o) => ({ deliveryDate: o.deliveryDate, sentAt: o.sentAt!, late: !!o.late })))
      const lateOrders = mine.filter((o) => o.late).sort((a, b) => b.sentAt! - a.sentAt!).slice(0, 5).map((o) => ({ id: o.id, deliveryDate: o.deliveryDate, sentAt: o.sentAt!, deadlineAt: o.deadlineAt! }))
      return { storeId: st.id, store: st.name, timezone: st.timezone, ...stats, lateOrders }
    })
    .sort((a, b) => (a.onTimeRate ?? 2) - (b.onTimeRate ?? 2) || a.store.localeCompare(b.store))
  return c.json({ weeks, from, rows, settings: { deliveryWeekdays: s.deliveryWeekdays, deadlineDaysBefore: s.deadlineDaysBefore, deadlineMinutes: s.deadlineMinutes } })
})
