import { Hono } from 'hono'
import { and, desc, eq, gte, inArray, isNull, lte, ne, or } from 'drizzle-orm'
import * as schema from '../db/schema'
import { allStores, audit, body, displayName, fail, intParam, pickStores, requireAccess, usersByIds, type AppEnv, type CurrentUser, type DB } from '../lib/core'
import { reportPeriods } from '../lib/reportPeriods'
import type { DateRange } from '../../../shared/reportRange'
import { addDays, isValidDate, todayIn } from '../../../shared/dates'
import { canOverseeStore } from '../../../shared/rules'
import { MAX_ORDER_QTY } from '../../../shared/orders'
import { MAX_UNIT_COST_CENTS, TRANSFER_CONFIRM_DAYS, TRANSFER_NOTE_MAX, transfersCsv, transferStats, transferValueCents, validTransferDate, type TransferStatus } from '../../../shared/transfers'
import { loadOrderSettings, orderStoreIds, parseItems, requireOrderStore } from './orders'

/**
 * Transfers between shops (docs/orders.md §3; built Dec 15, 2026). The people who place a shop's warehouse orders
 * record product they gave another local shop and confirm what came in. "Doesn't match" goes to the Regional Manager
 * (no text; regionals are never texted) and Admins, who sort it out with a note. A transfer with a product that has
 * no cost waits for an Admin to price it and push it through; Regional Managers only see the values in reports
 * (Dustin, Dec 15, 2026).
 */
export const transferRoutes = new Hono<AppEnv>()

const TZ = 'America/Chicago'
type Transfer = typeof schema.transfers.$inferSelect

/** Local shops that trade (the same shops that order from the warehouse). */
async function tradingStores(db: DB) {
  const off = (await loadOrderSettings(db)).storeIdsOff
  return (await allStores(db)).filter((s) => s.kind === 'store' && s.active && !off.includes(s.id))
}

async function withLines(db: DB, list: Transfer[]) {
  if (!list.length) return []
  const items: (typeof schema.transferItems.$inferSelect)[] = []
  for (let i = 0; i < list.length; i += 90) items.push(...(await db.select().from(schema.transferItems).where(inArray(schema.transferItems.transferId, list.slice(i, i + 90).map((t) => t.id)))))
  const stores = new Map((await allStores(db)).map((s) => [s.id, s.name]))
  const people = new Map((await usersByIds(db, [...new Set(list.flatMap((t) => [t.createdBy, t.answeredBy, t.resolvedBy, t.pricedBy]).filter((x): x is number => x != null))])).map((u) => [u.id, displayName(u)]))
  const today = todayIn(TZ)
  return list.map((t) => {
    const lines = items.filter((i) => i.transferId === t.id)
    return {
    id: t.id,
    fromStoreId: t.fromStoreId,
    fromStore: stores.get(t.fromStoreId) ?? '?',
    toStoreId: t.toStoreId,
    toStore: stores.get(t.toStoreId) ?? '?',
    status: t.status,
    transferDate: t.transferDate,
    note: t.note,
    createdBy: people.get(t.createdBy) ?? '?',
    createdAt: t.createdAt,
    answeredBy: t.answeredBy ? (people.get(t.answeredBy) ?? '?') : null,
    answeredAt: t.answeredAt,
    mismatchNote: t.mismatchNote,
    resolvedBy: t.resolvedBy ? (people.get(t.resolvedBy) ?? '?') : null,
    resolvedAt: t.resolvedAt,
    resolveNote: t.resolveNote,
    overdue: t.status === 'sent' && t.transferDate < addDays(today, -TRANSFER_CONFIRM_DAYS),
    pricedAt: t.pricedAt,
    pricedBy: t.pricedAt ? (t.pricedBy ? (people.get(t.pricedBy) ?? '?') : 'product prices') : null,
    valueCents: t.status === 'cancelled' ? null : transferValueCents(lines),
    items: lines.map((i) => ({ productId: i.productId, quantity: i.quantity, receivedQuantity: i.receivedQuantity, name: i.name, unit: i.unit, category: i.category, costCents: i.costCents })),
    }
  })
}

async function getTransfer(db: DB, id: number) {
  return (await db.query.transfers.findFirst({ where: eq(schema.transfers.id, id) })) ?? fail(404, 'Transfer not found.')
}

const note = (v: unknown, max = TRANSFER_NOTE_MAX) => (typeof v === 'string' ? v.trim().slice(0, max) || null : null)

/** Transfers waiting for this person's shop to confirm (nav count). */
export async function transfersWaiting(db: DB, user: CurrentUser): Promise<number> {
  const ids = await orderStoreIds(db, user)
  if (!ids.length) return 0
  return (await db.select({ id: schema.transfers.id }).from(schema.transfers).where(and(inArray(schema.transfers.toStoreId, ids), eq(schema.transfers.status, 'sent')))).length
}

/** "Doesn't match" transfers a Regional Manager or Admin still has to sort out (nav count). */
/** Transfers waiting for an Admin to price (nav count for Admins). */
export async function transfersToPrice(db: DB, user: CurrentUser): Promise<number> {
  if (user.access !== 'admin') return 0
  return (await db.select({ id: schema.transfers.id }).from(schema.transfers).where(and(isNull(schema.transfers.pricedAt), ne(schema.transfers.status, 'cancelled')))).length
}

export async function transferIssues(db: DB, user: CurrentUser): Promise<number> {
  if (user.access !== 'admin' && user.access !== 'regional') return 0
  const open = await db.select({ fromStoreId: schema.transfers.fromStoreId, toStoreId: schema.transfers.toStoreId }).from(schema.transfers).where(eq(schema.transfers.status, 'mismatch'))
  return open.filter((t) => canOverseeStore(user, t.toStoreId) || canOverseeStore(user, t.fromStoreId)).length
}

// ---- The shop's page ----

transferRoutes.get('/', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const storeId = intParam(c.req.query('storeId'), 'store')
  const store = await requireOrderStore(db, user, storeId)
  const [stores, products, list] = await Promise.all([
    tradingStores(db),
    db.select().from(schema.products).where(eq(schema.products.active, true)),
    db
      .select()
      .from(schema.transfers)
      .where(and(or(eq(schema.transfers.fromStoreId, storeId), eq(schema.transfers.toStoreId, storeId)), gte(schema.transfers.transferDate, addDays(todayIn(store.timezone), -90))))
      .orderBy(desc(schema.transfers.transferDate), desc(schema.transfers.createdAt))
      .limit(100),
  ])
  products.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
  return c.json({
    store: { id: store.id, name: store.name, timezone: store.timezone },
    today: todayIn(store.timezone),
    stores: stores.filter((s) => s.id !== storeId).map((s) => ({ id: s.id, name: s.name })),
    products: products.map((p) => ({ id: p.id, name: p.name, unit: p.unit, category: p.category })),
    transfers: await withLines(db, list),
  })
})

/** Record product this shop gave another shop. */
transferRoutes.post('/', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const b = await body<{ storeId: number; toStoreId: number; transferDate: string; note?: string | null; items: { productId: number; quantity: number }[] }>(c)
  const store = await requireOrderStore(db, user, intParam(String(b.storeId), 'store'))
  const to = (await tradingStores(db)).find((s) => s.id === b.toStoreId && s.id !== store.id) ?? fail(422, 'Pick the shop it went to.')
  const today = todayIn(store.timezone)
  if (!isValidDate(b.transferDate)) fail(422, 'Pick the day it went.')
  const bad = validTransferDate(b.transferDate, today)
  if (bad) fail(422, bad)
  const { wanted, products } = await parseItems(db, b.items)
  if (!wanted.size) fail(422, 'Add at least one item.')
  const now = Date.now()
  // Every product has a cost: priced already. Otherwise an Admin prices it.
  const priced = products.every((p) => p.costCents != null)
  const [t] = await db.insert(schema.transfers).values({ fromStoreId: store.id, toStoreId: to.id, transferDate: b.transferDate, note: note(b.note), createdBy: user.id, createdAt: now, pricedAt: priced ? now : null }).returning()
  const rows = products.map((p) => ({ transferId: t.id, productId: p.id, quantity: wanted.get(p.id)!, name: p.name, unit: p.unit, category: p.category, costCents: p.costCents }))
  for (let i = 0; i < rows.length; i += 10) await db.insert(schema.transferItems).values(rows.slice(i, i + 10))
  await audit(db, user, { action: 'create', entity: 'transfer', entityId: t.id, storeId: store.id, after: { to: to.id, transferDate: t.transferDate, note: t.note, items: rows.map((r) => ({ productId: r.productId, quantity: r.quantity })) } })
  return c.json({ ok: true, id: t.id })
})

/** The sending shop takes it back before the other shop answers (recorded by mistake). */
transferRoutes.post('/:id{[0-9]+}/cancel', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const t = await getTransfer(db, intParam(c.req.param('id'), 'transfer'))
  await requireOrderStore(db, user, t.fromStoreId)
  if (t.status !== 'sent') fail(422, 'The other shop already answered, so it can’t be cancelled.')
  await db.update(schema.transfers).set({ status: 'cancelled', cancelledAt: Date.now() }).where(eq(schema.transfers.id, t.id))
  await audit(db, user, { action: 'cancel', entity: 'transfer', entityId: t.id, storeId: t.fromStoreId, before: { status: t.status }, after: { status: 'cancelled' } })
  return c.json({ ok: true })
})

/** The receiving shop: everything arrived. */
transferRoutes.post('/:id{[0-9]+}/confirm', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const t = await getTransfer(db, intParam(c.req.param('id'), 'transfer'))
  await requireOrderStore(db, user, t.toStoreId)
  if (t.status !== 'sent') fail(422, 'That transfer was already answered.')
  await db.update(schema.transfers).set({ status: 'confirmed', answeredBy: user.id, answeredAt: Date.now() }).where(eq(schema.transfers.id, t.id))
  await audit(db, user, { action: 'confirm', entity: 'transfer', entityId: t.id, storeId: t.toStoreId, before: { status: t.status }, after: { status: 'confirmed' } })
  return c.json({ ok: true })
})

/** The receiving shop: what arrived doesn't match. Goes to the Regional Manager. */
transferRoutes.post('/:id{[0-9]+}/mismatch', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const t = await getTransfer(db, intParam(c.req.param('id'), 'transfer'))
  await requireOrderStore(db, user, t.toStoreId)
  if (t.status !== 'sent') fail(422, 'That transfer was already answered.')
  const b = await body<{ note?: string; received?: { productId: number; quantity: number }[] }>(c)
  const why = note(b.note) ?? fail(422, 'Say what didn’t match.')
  const lines = await db.select().from(schema.transferItems).where(eq(schema.transferItems.transferId, t.id))
  const received = new Map<number, number>()
  for (const r of Array.isArray(b.received) ? b.received : []) {
    if (!lines.some((l) => l.productId === r?.productId)) fail(422, 'Unknown item on that transfer.')
    if (!Number.isInteger(r.quantity) || r.quantity < 0 || r.quantity > MAX_ORDER_QTY) fail(422, `Quantities must be whole numbers up to ${MAX_ORDER_QTY}.`)
    received.set(r.productId, r.quantity)
  }
  const now = Date.now()
  await db.batch([
    db.update(schema.transfers).set({ status: 'mismatch', answeredBy: user.id, answeredAt: now, mismatchNote: why }).where(eq(schema.transfers.id, t.id)),
    ...lines.map((l) => db.update(schema.transferItems).set({ receivedQuantity: received.get(l.productId) ?? l.quantity }).where(eq(schema.transferItems.id, l.id))),
  ] as never)
  await audit(db, user, { action: 'mismatch', entity: 'transfer', entityId: t.id, storeId: t.toStoreId, before: { status: t.status }, after: { status: 'mismatch', note: why, received: Object.fromEntries(received) } })
  return c.json({ ok: true })
})

/** A Regional Manager (either shop) or Admin sorts out a mismatch, with a note. */
transferRoutes.post('/:id{[0-9]+}/resolve', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  requireAccess(user, 'admin', 'regional')
  const t = await getTransfer(db, intParam(c.req.param('id'), 'transfer'))
  if (!canOverseeStore(user, t.toStoreId) && !canOverseeStore(user, t.fromStoreId)) fail(403, 'That transfer isn’t between your stores.')
  if (t.status !== 'mismatch') fail(422, 'Only a transfer that doesn’t match needs sorting out.')
  const why = note((await body<{ note?: string }>(c)).note) ?? fail(422, 'Add a note on how it was sorted out.')
  await db.update(schema.transfers).set({ status: 'resolved', resolvedBy: user.id, resolvedAt: Date.now(), resolveNote: why }).where(eq(schema.transfers.id, t.id))
  await audit(db, user, { action: 'resolve', entity: 'transfer', entityId: t.id, storeId: t.toStoreId, before: { status: t.status }, after: { status: 'resolved', note: why } })
  return c.json({ ok: true })
})

// ---- Pricing (Admins): transfers with a product that has no cost (Dustin, Dec 15, 2026) ----

transferRoutes.get('/pricing', async (c) => {
  const db = c.get('db')
  requireAccess(c.get('user'), 'admin')
  const show = c.req.query('show') === 'all' ? 'all' : 'unpriced'
  const list = await db
    .select()
    .from(schema.transfers)
    .where(show === 'all' ? and(ne(schema.transfers.status, 'cancelled'), gte(schema.transfers.transferDate, addDays(todayIn(TZ), -90))) : and(isNull(schema.transfers.pricedAt), ne(schema.transfers.status, 'cancelled')))
    .orderBy(desc(schema.transfers.transferDate))
    .limit(200)
  const full = await withLines(db, list)
  const ids = [...new Set(full.flatMap((t) => t.items.map((i) => i.productId)))]
  const costs = new Map((ids.length ? await db.select({ id: schema.products.id, costCents: schema.products.costCents }).from(schema.products).where(inArray(schema.products.id, ids)) : []).map((p) => [p.id, p.costCents]))
  return c.json({ show, transfers: full.map((t) => ({ ...t, items: t.items.map((i) => ({ ...i, productCostCents: costs.get(i.productId) ?? null })) })) })
})

/** Set the unit price of every line and push it through. Optionally save prices to products that have none. */
transferRoutes.post('/:id{[0-9]+}/price', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  requireAccess(user, 'admin')
  const t = await getTransfer(db, intParam(c.req.param('id'), 'transfer'))
  if (t.status === 'cancelled') fail(422, 'That transfer was cancelled.')
  const b = await body<{ lines: { productId: number; costCents: number }[]; saveToProducts?: boolean }>(c)
  const lines = await db.select().from(schema.transferItems).where(eq(schema.transferItems.transferId, t.id))
  const price = new Map<number, number>()
  for (const l of Array.isArray(b.lines) ? b.lines : []) {
    if (!Number.isInteger(l?.costCents) || l.costCents < 0 || l.costCents > MAX_UNIT_COST_CENTS) fail(422, 'Prices must be dollar amounts up to $1,000 a unit.')
    price.set(l.productId, l.costCents)
  }
  const missing = lines.find((l) => !price.has(l.productId))
  if (missing) fail(422, `Price every item (${missing.name} has none).`)
  const now = Date.now()
  const savedTo: number[] = []
  if (b.saveToProducts) {
    const products = await db.select().from(schema.products).where(inArray(schema.products.id, lines.map((l) => l.productId)))
    for (const p of products.filter((p) => p.costCents == null)) {
      await db.update(schema.products).set({ costCents: price.get(p.id)!, updatedAt: now }).where(eq(schema.products.id, p.id))
      savedTo.push(p.id)
    }
  }
  await db.batch([
    ...lines.map((l) => db.update(schema.transferItems).set({ costCents: price.get(l.productId)! }).where(eq(schema.transferItems.id, l.id))),
    db.update(schema.transfers).set({ pricedAt: now, pricedBy: user.id }).where(eq(schema.transfers.id, t.id)),
  ] as never)
  await audit(db, user, {
    action: 'price',
    entity: 'transfer',
    entityId: t.id,
    storeId: t.fromStoreId,
    before: { pricedAt: t.pricedAt, lines: lines.map((l) => ({ productId: l.productId, costCents: l.costCents })) },
    after: { lines: [...price].map(([productId, costCents]) => ({ productId, costCents })), productCostsSet: savedTo },
  })
  return c.json({ ok: true, productCostsSet: savedTo.length })
})

// ---- Report (Regional Managers: their stores; Admins: all). All shops, or one shop. ----

async function reportData(db: DB, user: CurrentUser, weeks: number, storeId: number | null, picked?: string, range?: DateRange) {
  // A chosen period (Reports dates) or the last few weeks. Open transfers show whenever they were recorded.
  const today = range?.to ?? todayIn(TZ)
  const from = range?.from ?? addDays(today, -weeks * 7)
  let stores = pickStores((await tradingStores(db)).filter((s) => canOverseeStore(user, s.id)), picked)
  const all = stores
  if (storeId != null) {
    stores = stores.filter((s) => s.id === storeId)
    if (!stores.length) fail(403, 'That store isn’t one of yours.')
  }
  const ids = stores.map((s) => s.id)
  if (!ids.length) return { weeks, from, today, all, stores, full: [] as Awaited<ReturnType<typeof withLines>> }
  const list = await db
    .select()
    .from(schema.transfers)
    .where(and(or(inArray(schema.transfers.fromStoreId, ids), inArray(schema.transfers.toStoreId, ids)), or(and(gte(schema.transfers.transferDate, from), lte(schema.transfers.transferDate, today)), inArray(schema.transfers.status, ['sent', 'mismatch']))))
    .orderBy(desc(schema.transfers.transferDate), desc(schema.transfers.createdAt))
  return { weeks, from, today, all, stores, full: await withLines(db, list) }
}

const reportWeeks = (v: string | undefined) => ([4, 8, 13, 26, 52].includes(Number(v)) ? Number(v) : 8)
const reportStore = (v: string | undefined) => (v && v !== 'all' ? intParam(v, 'store') : null)

transferRoutes.get('/report', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  requireAccess(user, 'admin', 'regional')
  const { weeks, from, today, all, stores, full } = await reportData(db, user, reportWeeks(c.req.query('weeks')), reportStore(c.req.query('storeId')), c.req.query('storeIds'), reportPeriods((k) => c.req.query(k)).range)
  const facts = full.map((t) => ({ fromStoreId: t.fromStoreId, toStoreId: t.toStoreId, status: t.status as TransferStatus, transferDate: t.transferDate, units: t.items.reduce((a, i) => a + (i.receivedQuantity ?? i.quantity), 0), valueCents: t.valueCents }))
  const rows = stores.map((s) => ({ storeId: s.id, store: s.name, ...transferStats(s.id, facts, today) }))
  rows.sort((a, b) => b.open - a.open || b.overdue - a.overdue || a.store.localeCompare(b.store))
  const inPeriod = full.filter((t) => t.transferDate >= from && t.transferDate <= today && t.status !== 'cancelled')
  // Totals between shops count each transfer once (a transfer between two of the viewer's shops is out for one and in
  // for the other).
  const totals = {
    transfers: inPeriod.length,
    units: facts.filter((f, i) => full[i].transferDate >= from && full[i].transferDate <= today && f.status !== 'cancelled').reduce((a, f) => a + f.units, 0),
    valueCents: inPeriod.reduce((a, t) => a + (t.valueCents ?? 0), 0),
    unpriced: inPeriod.filter((t) => t.valueCents == null).length,
    waiting: full.filter((t) => t.status === 'sent').length,
    open: full.filter((t) => t.status === 'mismatch').length,
  }
  return c.json({
    weeks,
    from,
    storeId: stores.length === 1 && all.length > 1 ? stores[0].id : null,
    stores: all.map((s) => ({ id: s.id, name: s.name })),
    totals,
    rows,
    // Needs a regional's eye: doesn't match (to sort out) and unconfirmed past the confirm window, oldest first.
    attention: full.filter((t) => t.status === 'mismatch' || t.overdue).sort((a, b) => a.transferDate.localeCompare(b.transferDate)),
    transfers: inPeriod.slice(0, 200),
  })
})

/** Every transfer line in the period (all shops or one), with prices and values, as a spreadsheet. */
transferRoutes.get('/report.csv', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  requireAccess(user, 'admin', 'regional')
  const { from, today, stores, full } = await reportData(db, user, reportWeeks(c.req.query('weeks')), reportStore(c.req.query('storeId')), c.req.query('storeIds'), reportPeriods((k) => c.req.query(k)).range)
  const name = stores.length === 1 ? stores[0].name.toLowerCase().replace(/[^a-z0-9]+/g, '-') : 'all-shops'
  const csv = transfersCsv(full.filter((t) => t.transferDate >= from && t.transferDate <= today && t.status !== 'cancelled').map((t) => ({ ...t, status: t.status as TransferStatus })))
  return new Response(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="transfers-${name}-${from}-to-${today}.csv"`, 'Cache-Control': 'no-store' } })
})
