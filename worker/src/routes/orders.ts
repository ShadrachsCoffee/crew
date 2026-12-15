import { Hono } from 'hono'
import { and, asc, desc, eq, gte, inArray } from 'drizzle-orm'
import * as schema from '../db/schema'
import { allStores, audit, body, displayName, fail, intParam, myManagedStoreIds, requireAccess, usersByIds, type AppEnv, type CurrentUser, type DB } from '../lib/core'
import { sendEmail } from '../lib/email'
import { calendarDays } from './calendar'
import { addDays, todayIn } from '../../../shared/dates'
import { canOverseeStore } from '../../../shared/rules'
import { deliveryDatesBetween, deliveryOptions, isDeliveryDay, MAX_ORDER_QTY, ORDER_NOTE_MAX, orderChanges, orderDeadline, orderEmail, orderSettings, orderStats, pastDeliveries, validEmail, type OrderSettings } from '../../../shared/orders'

/**
 * Warehouse orders (docs/orders.md). Only a shop's Store Manager and Assistant Managers place its orders. Regional
 * Managers see the order report for their stores; Admins (the warehouse) keep the product list, see every order and
 * can change the items on any order. Orders go straight to the warehouse (decided by Dustin, Dec 15, 2026).
 */
export const orderRoutes = new Hono<AppEnv>()

const TZ = 'America/Chicago'
type Order = typeof schema.orders.$inferSelect

/**
 * Stores this person can order for: only the Store Manager's or Assistant Manager's own shop (Dustin, Dec 15, 2026).
 * Regional Managers and Admins don't place orders. Assistant Managers are Crew access, so their role is checked here.
 */
export async function orderStoreIds(db: DB, user: CurrentUser): Promise<number[]> {
  if (!user.storeId || (user.access !== 'manager' && user.access !== 'crew')) return []
  const off = (await loadOrderSettings(db)).storeIdsOff
  const store = (await allStores(db)).find((s) => s.id === user.storeId && s.kind === 'store' && !off.includes(s.id))
  if (!store) return []
  if (user.access === 'manager') return (await myManagedStoreIds(db, user)).includes(store.id) ? [store.id] : []
  const me = (await usersByIds(db, [user.id]))[0]
  return me?.active && me.role === 'assistant_manager' ? [store.id] : []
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
  const now = Date.now()
  const people = new Map((await usersByIds(db, list.flatMap((o) => [o.createdBy, o.sentBy, o.deliveredBy, o.changedBy, o.warehouseChangedBy]).filter((x): x is number => x != null))).map((u) => [u.id, displayName(u)]))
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
    changedAt: o.changedAt,
    changedBy: o.changedBy ? (people.get(o.changedBy) ?? '?') : null,
    warehouseChangedAt: o.warehouseChangedAt,
    warehouseChangedBy: o.warehouseChangedBy ? (people.get(o.warehouseChangedBy) ?? '?') : null,
    warehouseChanges: o.warehouseChanges ?? [],
    // A sent order can be changed as often as needed until its deadline (Dustin, Dec 15, 2026).
    changeable: o.status === 'sent' && !o.late && o.deadlineAt != null && now <= o.deadlineAt,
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
    emailReady: s.emails.length > 0,
  })
})

/** Check the lines of an order against the active product list (`keep`: products allowed even if retired). */
async function parseItems(db: DB, items: unknown, keep: number[] = []) {
  if (!Array.isArray(items)) fail(422, 'Add at least one item.')
  const wanted = new Map<number, number>()
  for (const it of items as { productId: number; quantity: number }[]) {
    if (!Number.isInteger(it?.productId) || !Number.isInteger(it?.quantity) || it.quantity < 0 || it.quantity > MAX_ORDER_QTY) fail(422, `Quantities must be whole numbers up to ${MAX_ORDER_QTY}.`)
    if (it.quantity > 0) wanted.set(it.productId, it.quantity)
  }
  const products = (wanted.size ? await db.select().from(schema.products).where(inArray(schema.products.id, [...wanted.keys()])) : []).filter((p) => p.active || keep.includes(p.id))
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
  const mail = orderEmail({ storeName: store.name, deliveryDate: order.deliveryDate, sentBy, sentAt: now, late, deadlineAt, note: order.note, lines: items, orderId: order.id }, store.timezone)
  const result = s.emails.length ? await sendEmail(c.env, s.emails, mail.subject, mail.body) : { status: 'not_configured' as const }
  await db.update(schema.orders).set({ status: 'sent', sentBy: user.id, sentAt: now, deadlineAt, late, emailTo: s.emails.join(', ') || null, emailStatus: result.status }).where(eq(schema.orders.id, order.id))
  await audit(db, user, { action: 'send', entity: 'order', entityId: order.id, storeId: store.id, after: { deliveryDate: order.deliveryDate, late, items: items.length, email: result.status } })
  return c.json({ ok: true, late, emailStatus: result.status, email: result.status === 'sent' ? null : mail })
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
  const s = await loadOrderSettings(db)
  const changedBy = displayName((await usersByIds(db, [user.id]))[0])
  const mail = orderEmail({ storeName: store.name, deliveryDate: order.deliveryDate, sentBy: changedBy, sentAt: now, late: false, deadlineAt: order.deadlineAt, note, lines: rows, orderId: order.id, changes, noteChanged }, store.timezone)
  const result = s.emails.length ? await sendEmail(c.env, s.emails, mail.subject, mail.body) : { status: 'not_configured' as const }
  await db.update(schema.orders).set({ emailStatus: result.status }).where(eq(schema.orders.id, order.id))
  await audit(db, user, { action: 'change', entity: 'order', entityId: order.id, storeId: store.id, before: { note: order.note, items: before.map((i) => ({ productId: i.productId, quantity: i.quantity })) }, after: { note, items: rows.map((i) => ({ productId: i.productId, quantity: i.quantity })), email: result.status } })
  return c.json({ ok: true, changes: changes.length, emailStatus: result.status, email: result.status === 'sent' ? null : mail })
})

orderRoutes.post('/:id/delivered', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const order = (await db.query.orders.findFirst({ where: eq(schema.orders.id, intParam(c.req.param('id'), 'order')) })) ?? fail(404, 'Order not found.')
  if (user.access !== 'admin') await requireOrderStore(db, user, order.storeId)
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
  const b = await body<{ emails?: string[]; storeIdsOff?: number[] }>(c)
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
  const people = new Map((await usersByIds(db, [...new Set(sent.map((o) => o.sentBy!).filter(Boolean))])).map((u) => [u.id, displayName(u)]))
  const itemCount = new Map<number, number>()
  for (let i = 0; i < sent.length; i += 90) {
    const ids = sent.slice(i, i + 90).map((o) => o.id)
    for (const r of await db.select({ orderId: schema.orderItems.orderId }).from(schema.orderItems).where(inArray(schema.orderItems.orderId, ids))) itemCount.set(r.orderId, (itemCount.get(r.orderId) ?? 0) + 1)
  }
  const rows = stores
    .map((st, i) => {
      const mine = sent.filter((o) => o.storeId === st.id)
      const stats = orderStats(pastDeliveries(from, now, st.timezone, s, closed[i]), mine.map((o) => ({ deliveryDate: o.deliveryDate, sentAt: o.sentAt!, late: !!o.late, deadlineAt: o.deadlineAt })))
      const recent = [...mine]
        .sort((a, b) => b.deliveryDate.localeCompare(a.deliveryDate) || b.sentAt! - a.sentAt!)
        .slice(0, 10)
        .map((o) => ({ id: o.id, deliveryDate: o.deliveryDate, status: o.status, sentAt: o.sentAt!, sentBy: people.get(o.sentBy!) ?? '?', deadlineAt: o.deadlineAt!, late: !!o.late, items: itemCount.get(o.id) ?? 0, changedAt: o.changedAt, warehouseChanges: o.warehouseChanges ?? [] }))
      return { storeId: st.id, store: st.name, timezone: st.timezone, ...stats, orders: mine.length, changedByShop: mine.filter((o) => o.changedAt).length, changedByWarehouse: mine.filter((o) => o.warehouseChangedAt).length, recent }
    })
    .sort((a, b) => (a.onTimeRate ?? 2) - (b.onTimeRate ?? 2) || a.store.localeCompare(b.store))
  return c.json({ weeks, from, rows, settings: { deliveryWeekdays: s.deliveryWeekdays, deadlineDaysBefore: s.deadlineDaysBefore, deadlineMinutes: s.deadlineMinutes } })
})

// ---- Warehouse (Admins): every shop's order for a delivery, the pick list, and short items ----

orderRoutes.get('/warehouse', async (c) => {
  const db = c.get('db')
  requireAccess(c.get('user'), 'admin')
  const s = await loadOrderSettings(db)
  const today = todayIn(TZ)
  const dates = deliveryDatesBetween(addDays(today, -21), addDays(today, 14), s)
  const q = c.req.query('date')
  const date = q && isDeliveryDay(q, s) ? q : (dates.find((d) => d > today) ?? dates[dates.length - 1])
  const stores = (await allStores(db)).filter((x) => x.kind === 'store' && !s.storeIdsOff.includes(x.id))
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
    noOrder: stores.filter((x) => !orders.some((o) => o.storeId === x.id)).map((x) => x.name),
    products: (await db.select().from(schema.products).where(eq(schema.products.active, true)).orderBy(asc(schema.products.sortOrder))).map((p) => ({ id: p.id, name: p.name, unit: p.unit, category: p.category })),
  })
})

/**
 * The warehouse (an Admin) changes the items on an order, any time after it's sent: out of something, a substitute,
 * a quantity fix. No email (the warehouse made the change); the shop sees what changed on its order. Changes add up,
 * so the shop always sees its original quantity → what's coming.
 */
orderRoutes.put('/:id{[0-9]+}/warehouse', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  requireAccess(user, 'admin')
  const order = (await db.query.orders.findFirst({ where: eq(schema.orders.id, intParam(c.req.param('id'), 'order')) })) ?? fail(404, 'Order not found.')
  if (order.status === 'draft') fail(422, 'That order hasn’t been sent.')
  const b = await body<{ items: { productId: number; quantity: number }[] }>(c)
  const before = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, order.id))
  const { wanted, products } = await parseItems(db, b.items, before.map((i) => i.productId))
  const after = products.map((p) => ({ productId: p.id, quantity: wanted.get(p.id)!, name: p.name, unit: p.unit, category: p.category }))
  const changes = orderChanges(before, after)
  if (!changes.length) fail(422, 'Nothing changed.')
  // Add up with earlier warehouse changes: keep each line's first "from", drop lines back where they started.
  const merged = new Map((order.warehouseChanges ?? []).map((x) => [`${x.name}|${x.unit}`, { ...x }]))
  for (const ch of changes) {
    const k = `${ch.name}|${ch.unit}`
    const prev = merged.get(k)
    merged.set(k, { ...ch, from: prev ? prev.from : ch.from })
  }
  const warehouseChanges = [...merged.values()].filter((x) => x.from !== x.to)
  await replaceItems(db, order.id, wanted, products)
  const now = Date.now()
  await db.update(schema.orders).set({ warehouseChangedAt: now, warehouseChangedBy: user.id, warehouseChanges, updatedAt: now }).where(eq(schema.orders.id, order.id))
  await audit(db, user, { action: 'warehouse_change', entity: 'order', entityId: order.id, storeId: order.storeId, before: before.map((i) => ({ productId: i.productId, quantity: i.quantity })), after: after.map((i) => ({ productId: i.productId, quantity: i.quantity })) })
  return c.json({ ok: true, changes: changes.length })
})
