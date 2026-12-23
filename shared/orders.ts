/**
 * Warehouse orders (docs/orders.md). Pure rules: delivery days, deadlines, on-time stats and the order email.
 *
 * Decided by Dustin, Dec 15, 2026: deliveries are Tuesday and Friday; orders are due Monday 12:00 PM (for Tuesday)
 * and Thursday 12:00 PM (for Friday), store time. Late orders are allowed but marked late, and regional managers see
 * who orders on time. Orders go straight to the warehouse (no approval). Admins keep the product list.
 */
import { addDays, fmtDate, fmtTimeIn, utcToZoned, weekdayIndex, zonedToUtc } from './dates'

export interface OrderSettings {
  emails: string[] // warehouse addresses (order@ and Dustin); set by an admin
  deliveryWeekdays: number[] // Monday = 0: [1, 4] = Tuesday and Friday
  deadlineDaysBefore: number // 1: the day before delivery...
  deadlineMinutes: number // ...at 12:00 PM store time
  storeIdsOff: number[] // shops that don't order from the warehouse (franchises such as Conway; decided by Dustin, Dec 15, 2026)
  warehouseUserIds: number[] // Headquarters people who see and print the shops' orders (Dustin, Dec 23, 2026); admins always do
}

/** How orders reach the warehouse: by email, on the Warehouse page (someone at Headquarters is assigned), or not yet. */
export type OrderRoute = 'email' | 'page' | 'none'

export const orderRoute = (emailReady: boolean, viewers: number): OrderRoute => (emailReady ? 'email' : viewers > 0 ? 'page' : 'none')

/**
 * Who can open the Warehouse page: admins (not the owner), and the people at Headquarters an admin picked. Someone
 * who leaves or moves to a shop loses it without anyone having to untick them.
 */
export function canSeeWarehouse(p: { id: number; access: string; storeId: number | null; owner?: boolean; active?: boolean }, s: OrderSettings, hqId: number | null): boolean {
  if (p.owner || p.access === 'owner' || p.active === false) return false
  return p.access === 'admin' || (hqId != null && p.storeId === hqId && s.warehouseUserIds.includes(p.id))
}

export const DEFAULT_ORDER_SETTINGS: OrderSettings = { emails: [], deliveryWeekdays: [1, 4], deadlineDaysBefore: 1, deadlineMinutes: 12 * 60, storeIdsOff: [], warehouseUserIds: [] }

export function orderSettings(v: unknown): OrderSettings {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<OrderSettings>
  const d = DEFAULT_ORDER_SETTINGS
  return {
    emails: Array.isArray(o.emails) ? [...new Set(o.emails.filter((e): e is string => typeof e === 'string' && validEmail(e)).map((e) => e.trim().toLowerCase()))] : typeof (o as { email?: unknown }).email === 'string' && validEmail((o as { email: string }).email) ? [(o as { email: string }).email.trim().toLowerCase()] : d.emails,
    deliveryWeekdays: Array.isArray(o.deliveryWeekdays) && o.deliveryWeekdays.length && o.deliveryWeekdays.every((x) => Number.isInteger(x) && x >= 0 && x <= 5) ? [...new Set(o.deliveryWeekdays)].sort() : d.deliveryWeekdays,
    deadlineDaysBefore: Number.isInteger(o.deadlineDaysBefore) && o.deadlineDaysBefore! >= 0 && o.deadlineDaysBefore! <= 6 ? o.deadlineDaysBefore! : d.deadlineDaysBefore,
    deadlineMinutes: Number.isInteger(o.deadlineMinutes) && o.deadlineMinutes! >= 0 && o.deadlineMinutes! < 24 * 60 ? o.deadlineMinutes! : d.deadlineMinutes,
    storeIdsOff: Array.isArray(o.storeIdsOff) ? [...new Set(o.storeIdsOff.filter((x) => Number.isInteger(x)))].sort((a, b) => a - b) : d.storeIdsOff,
    warehouseUserIds: Array.isArray(o.warehouseUserIds) ? [...new Set(o.warehouseUserIds.filter((x) => Number.isInteger(x)))].sort((a, b) => a - b) : d.warehouseUserIds,
  }
}

export const validEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim()) && s.trim().length <= 200

/**
 * When an order for this delivery date is due (UTC ms): the day before at noon. Shops are closed Sundays, so a
 * Monday delivery (only after an Admin moves one there) is due Saturday.
 */
export function orderDeadline(deliveryDate: string, s: OrderSettings, tz: string): number {
  let day = addDays(deliveryDate, -s.deadlineDaysBefore)
  if (weekdayIndex(day) === 6) day = addDays(day, -1)
  return zonedToUtc(day, s.deadlineMinutes, tz)
}

/**
 * Delivery days an Admin moved, cancelled or added (delivery_changes; Dustin, Dec 15, 2026). `off`: regular days
 * that don't happen; `extra`: days that do instead; `notes`: why, shown to shops.
 */
export interface DeliveryAdjust {
  off: Set<string>
  extra: Set<string>
  notes: Map<string, string>
}

export const NO_ADJUST: DeliveryAdjust = { off: new Set(), extra: new Set(), notes: new Map() }

export function deliveryAdjust(changes: { fromDate: string | null; toDate: string | null; note: string | null }[]): DeliveryAdjust {
  const a: DeliveryAdjust = { off: new Set(), extra: new Set(), notes: new Map() }
  for (const c of changes) {
    if (c.fromDate) a.off.add(c.fromDate)
    if (c.toDate) {
      a.extra.add(c.toDate)
      a.notes.set(c.toDate, `${c.fromDate ? `Moved from ${fmtDate(c.fromDate, true)}` : 'Extra delivery'}${c.note ? `: ${c.note}` : ''}`)
    }
  }
  return a
}

/** How a delivery-day change reads for shops (alerts) and admins. */
export function describeDeliveryChange(c: { fromDate: string | null; toDate: string | null; note: string | null }, s: OrderSettings, tz: string): string {
  const due = (d: string) => `order by ${fmtDeadline(orderDeadline(d, s, tz), tz)}`
  const text = c.fromDate && c.toDate ? `Warehouse delivery moved from ${fmtDate(c.fromDate, true)} to ${fmtDate(c.toDate, true)} (${due(c.toDate)}).` : c.fromDate ? `No warehouse delivery on ${fmtDate(c.fromDate, true)}.` : `Extra warehouse delivery on ${fmtDate(c.toDate!, true)} (${due(c.toDate!)}).`
  return c.note ? `${text} ${c.note}` : text
}

export const isDeliveryDay = (date: string, s: OrderSettings, adj: DeliveryAdjust = NO_ADJUST) => adj.extra.has(date) || (s.deliveryWeekdays.includes(weekdayIndex(date)) && !adj.off.has(date))

export interface DeliveryOption {
  date: string
  deadlineAt: number
  late: boolean // its deadline has passed: an order still goes, marked late
  note?: string // moved or extra delivery
}

/** Delivery-day dates from `from` to `to` (to check against the store calendar for closures). */
export function deliveryDatesBetween(from: string, to: string, s: OrderSettings, adj: DeliveryAdjust = NO_ADJUST): string[] {
  const out: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) if (isDeliveryDay(d, s, adj)) out.push(d)
  return out
}

/** The next deliveries an order can be for: after today, the soonest first. No delivery on days the store is closed. */
export function deliveryOptions(now: number, tz: string, s: OrderSettings, count = 4, closed: Set<string> = new Set(), adj: DeliveryAdjust = NO_ADJUST): DeliveryOption[] {
  const today = utcToZoned(now, tz).date
  const out: DeliveryOption[] = []
  for (let d = addDays(today, 1); out.length < count && d <= addDays(today, 28); d = addDays(d, 1)) {
    if (!isDeliveryDay(d, s, adj) || closed.has(d)) continue
    const deadlineAt = orderDeadline(d, s, tz)
    out.push({ date: d, deadlineAt, late: now > deadlineAt, ...(adj.notes.has(d) ? { note: adj.notes.get(d) } : {}) })
  }
  return out
}

/** Delivery dates whose deadline has passed, from `from` up to now (for the on-time report). */
export function pastDeliveries(from: string, now: number, tz: string, s: OrderSettings, closed: Set<string> = new Set(), adj: DeliveryAdjust = NO_ADJUST): string[] {
  const today = utcToZoned(now, tz).date
  const out: string[] = []
  for (let d = from; d <= addDays(today, 7); d = addDays(d, 1)) if (isDeliveryDay(d, s, adj) && !closed.has(d) && orderDeadline(d, s, tz) < now) out.push(d)
  return out
}

/** Who can place a shop's warehouse orders: its Store Manager always; others by the manager's switch in Team, else Assistant Managers. */
export function canPlaceOrders(u: { access: string; role: string | null; canOrder: boolean | null }): boolean {
  if (u.access === 'manager') return true
  if (u.access !== 'crew') return false
  return u.canOrder ?? u.role === 'assistant_manager'
}

export interface StoreOrderStats {
  deliveries: number // deliveries in the period whose deadline has passed
  onTime: number
  late: number
  none: number // no order sent for that delivery
  onTimeRate: number | null // on time ÷ deliveries ordered for (null when none)
  avgMinutesLate: number | null // how late the late ones were, on average
  lastSentAt: number | null
}

/** On time = sent by the deadline for its delivery. A delivery with several orders counts once, by its first order. */
export function orderStats(deliveries: string[], sent: { deliveryDate: string; sentAt: number; late: boolean; deadlineAt?: number | null }[]): StoreOrderStats {
  let onTime = 0
  let late = 0
  let none = 0
  const lateBy: number[] = []
  for (const d of deliveries) {
    const first = sent.filter((o) => o.deliveryDate === d).sort((a, b) => a.sentAt - b.sentAt)[0]
    if (!first) none++
    else if (first.late) {
      late++
      if (first.deadlineAt != null) lateBy.push((first.sentAt - first.deadlineAt) / 60_000)
    } else onTime++
  }
  return { deliveries: deliveries.length, onTime, late, none, onTimeRate: onTime + late ? onTime / (onTime + late) : null, avgMinutesLate: lateBy.length ? Math.round(lateBy.reduce((a, b) => a + b, 0) / lateBy.length) : null, lastSentAt: sent.length ? Math.max(...sent.map((o) => o.sentAt)) : null }
}

/** "25 min", "2 h 10 min", "1 day 3 h". */
export function fmtLateBy(minutes: number): string {
  const m = Math.max(0, Math.round(minutes))
  if (m < 60) return `${m} min`
  if (m < 24 * 60) return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`
  const d = Math.floor(m / 1440)
  const h = Math.floor((m % 1440) / 60)
  return `${d} day${d === 1 ? '' : 's'}${h ? ` ${h} h` : ''}`
}

export const fmtDeadline = (ms: number, tz: string) => `${fmtDate(utcToZoned(ms, tz).date, true)} ${fmtTimeIn(ms, tz)}`

export interface OrderLine {
  name: string
  unit: string
  category: string | null
  quantity: number
}

/** Split "a@x.com, b@y.com" (commas, semicolons, spaces or new lines). */
export const splitEmails = (s: string) => s.split(/[\s,;]+/).map((e) => e.trim()).filter(Boolean)

export interface LineChange {
  name: string
  unit: string
  from: number // 0 = added
  to: number // 0 = removed
}

/** What changed between two versions of an order, in the new order's order, removed lines last. */
export function orderChanges(before: (OrderLine & { productId: number })[], after: (OrderLine & { productId: number })[]): LineChange[] {
  const old = new Map(before.map((l) => [l.productId, l]))
  const out: LineChange[] = []
  for (const l of after) {
    const was = old.get(l.productId)?.quantity ?? 0
    if (was !== l.quantity) out.push({ name: l.name, unit: l.unit, from: was, to: l.quantity })
  }
  const now = new Set(after.map((l) => l.productId))
  for (const l of before) if (!now.has(l.productId)) out.push({ name: l.name, unit: l.unit, from: l.quantity, to: 0 })
  return out
}

export const describeChange = (c: LineChange) => (c.from === 0 ? `Added ${c.to} × ${c.name} (${c.unit})` : c.to === 0 ? `Removed ${c.name} (${c.unit}, was ${c.from})` : `${c.name} (${c.unit}): ${c.from} → ${c.to}`)

/**
 * The email the warehouse gets: the pick list it builds the order from (Dustin, Dec 15, 2026). Plain text, one line per
 * item with a box to tick, grouped by section. With `changes`, it's an updated pick list with the changes first.
 */
export function orderEmail(o: { storeName: string; deliveryDate: string; sentBy: string; sentAt?: number; late: boolean; deadlineAt: number; note: string | null; lines: OrderLine[]; orderId: number; changes?: LineChange[]; noteChanged?: boolean }, tz: string) {
  const update = !!o.changes
  const subject = `${update ? 'Updated pick list' : 'Pick list'}: ${o.storeName} for ${fmtDate(o.deliveryDate, true)}${o.late ? ' (late)' : ''}`
  const byCat = new Map<string, OrderLine[]>()
  for (const l of o.lines) byCat.set(l.category ?? 'Other', [...(byCat.get(l.category ?? 'Other') ?? []), l])
  const width = Math.max(...o.lines.map((l) => String(l.quantity).length), 1)
  const units = o.lines.reduce((a, l) => a + l.quantity, 0)
  const body = [
    `${update ? 'UPDATED PICK LIST' : 'PICK LIST'} · ${o.storeName}`,
    `Deliver: ${fmtDate(o.deliveryDate, true)}`,
    `Order #${o.orderId} · ${update ? 'changed' : 'sent'} by ${o.sentBy}${o.sentAt ? `, ${fmtDeadline(o.sentAt, tz)}` : ''}`,
    ...(o.late ? [`LATE: after the ${fmtDeadline(o.deadlineAt, tz)} deadline`] : []),
    '',
    ...(update ? ['CHANGES', ...o.changes!.map((c) => `  ${describeChange(c)}`), ...(o.noteChanged ? ['  Note changed'] : []), '', 'WHOLE ORDER NOW', ''] : []),
    ...[...byCat.entries()].flatMap(([cat, lines]) => [cat.toUpperCase(), ...lines.map((l) => `[ ] ${String(l.quantity).padStart(width)}  ${l.name} (${l.unit})`), '']),
    ...(o.note ? ['NOTE FROM THE SHOP', o.note, ''] : []),
    `${o.lines.length} item${o.lines.length === 1 ? '' : 's'} · ${units} total`,
    'Sent from Crew.',
  ].join('\n')
  return { subject, body }
}

export const MAX_ORDER_QTY = 999
export const ORDER_NOTE_MAX = 1000
