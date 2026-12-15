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
}

export const DEFAULT_ORDER_SETTINGS: OrderSettings = { emails: [], deliveryWeekdays: [1, 4], deadlineDaysBefore: 1, deadlineMinutes: 12 * 60, storeIdsOff: [] }

export function orderSettings(v: unknown): OrderSettings {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<OrderSettings>
  const d = DEFAULT_ORDER_SETTINGS
  return {
    emails: Array.isArray(o.emails) ? [...new Set(o.emails.filter((e): e is string => typeof e === 'string' && validEmail(e)).map((e) => e.trim().toLowerCase()))] : typeof (o as { email?: unknown }).email === 'string' && validEmail((o as { email: string }).email) ? [(o as { email: string }).email.trim().toLowerCase()] : d.emails,
    deliveryWeekdays: Array.isArray(o.deliveryWeekdays) && o.deliveryWeekdays.length && o.deliveryWeekdays.every((x) => Number.isInteger(x) && x >= 0 && x <= 5) ? [...new Set(o.deliveryWeekdays)].sort() : d.deliveryWeekdays,
    deadlineDaysBefore: Number.isInteger(o.deadlineDaysBefore) && o.deadlineDaysBefore! >= 0 && o.deadlineDaysBefore! <= 6 ? o.deadlineDaysBefore! : d.deadlineDaysBefore,
    deadlineMinutes: Number.isInteger(o.deadlineMinutes) && o.deadlineMinutes! >= 0 && o.deadlineMinutes! < 24 * 60 ? o.deadlineMinutes! : d.deadlineMinutes,
    storeIdsOff: Array.isArray(o.storeIdsOff) ? [...new Set(o.storeIdsOff.filter((x) => Number.isInteger(x)))].sort((a, b) => a - b) : d.storeIdsOff,
  }
}

export const validEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim()) && s.trim().length <= 200

/** When an order for this delivery date is due (UTC ms). */
export function orderDeadline(deliveryDate: string, s: OrderSettings, tz: string): number {
  return zonedToUtc(addDays(deliveryDate, -s.deadlineDaysBefore), s.deadlineMinutes, tz)
}

export const isDeliveryDay = (date: string, s: OrderSettings) => s.deliveryWeekdays.includes(weekdayIndex(date))

export interface DeliveryOption {
  date: string
  deadlineAt: number
  late: boolean // its deadline has passed: an order still goes, marked late
}

/** Delivery-day dates from `from` to `to` (to check against the store calendar for closures). */
export function deliveryDatesBetween(from: string, to: string, s: OrderSettings): string[] {
  const out: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) if (isDeliveryDay(d, s)) out.push(d)
  return out
}

/** The next deliveries an order can be for: after today, the soonest first. No delivery on days the store is closed. */
export function deliveryOptions(now: number, tz: string, s: OrderSettings, count = 4, closed: Set<string> = new Set()): DeliveryOption[] {
  const today = utcToZoned(now, tz).date
  const out: DeliveryOption[] = []
  for (let d = addDays(today, 1); out.length < count && d <= addDays(today, 28); d = addDays(d, 1)) {
    if (!isDeliveryDay(d, s) || closed.has(d)) continue
    const deadlineAt = orderDeadline(d, s, tz)
    out.push({ date: d, deadlineAt, late: now > deadlineAt })
  }
  return out
}

/** Delivery dates whose deadline has passed, from `from` up to now (for the on-time report). */
export function pastDeliveries(from: string, now: number, tz: string, s: OrderSettings, closed: Set<string> = new Set()): string[] {
  const today = utcToZoned(now, tz).date
  const out: string[] = []
  for (let d = from; d <= addDays(today, 7); d = addDays(d, 1)) if (isDeliveryDay(d, s) && !closed.has(d) && orderDeadline(d, s, tz) < now) out.push(d)
  return out
}

export interface StoreOrderStats {
  deliveries: number // deliveries in the period whose deadline has passed
  onTime: number
  late: number
  none: number // no order sent for that delivery
  onTimeRate: number | null // on time ÷ deliveries ordered for (null when none)
  lastSentAt: number | null
}

/** On time = sent by the deadline for its delivery. A delivery with several orders counts once, by its first order. */
export function orderStats(deliveries: string[], sent: { deliveryDate: string; sentAt: number; late: boolean }[]): StoreOrderStats {
  let onTime = 0
  let late = 0
  let none = 0
  for (const d of deliveries) {
    const first = sent.filter((o) => o.deliveryDate === d).sort((a, b) => a.sentAt - b.sentAt)[0]
    if (!first) none++
    else if (first.late) late++
    else onTime++
  }
  return { deliveries: deliveries.length, onTime, late, none, onTimeRate: onTime + late ? onTime / (onTime + late) : null, lastSentAt: sent.length ? Math.max(...sent.map((o) => o.sentAt)) : null }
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

/** The email the warehouse gets. Plain text so it reads anywhere. With `changes`, it's an updated order. */
export function orderEmail(o: { storeName: string; deliveryDate: string; sentBy: string; late: boolean; deadlineAt: number; note: string | null; lines: OrderLine[]; orderId: number; changes?: LineChange[]; noteChanged?: boolean }, tz: string) {
  const update = !!o.changes
  const subject = `${update ? 'Updated order' : 'Order'}: ${o.storeName} for ${fmtDate(o.deliveryDate, true)}${o.late ? ' (late)' : ''}`
  const byCat = new Map<string, OrderLine[]>()
  for (const l of o.lines) byCat.set(l.category ?? 'Other', [...(byCat.get(l.category ?? 'Other') ?? []), l])
  const body = [
    `${o.storeName}: ${update ? 'updated ' : ''}order #${o.orderId} for delivery ${fmtDate(o.deliveryDate, true)}`,
    `${update ? 'Changed' : 'Sent'} by ${o.sentBy}${o.late ? `, after the ${fmtDeadline(o.deadlineAt, tz)} deadline` : ''}`,
    '',
    ...(update ? ['Changes:', ...o.changes!.map((c) => `  ${describeChange(c)}`), ...(o.noteChanged ? ['  Note changed'] : []), '', 'The whole order now:', ''] : []),
    ...[...byCat.entries()].flatMap(([cat, lines]) => [cat, ...lines.map((l) => `  ${l.quantity} × ${l.name} (${l.unit})`), '']),
    ...(o.note ? ['Note:', o.note, ''] : []),
    'Sent from Crew.',
  ].join('\n')
  return { subject, body }
}

export const MAX_ORDER_QTY = 999
export const ORDER_NOTE_MAX = 1000
