import { addDays, weekdayIndex } from './dates'

/**
 * Transfers between shops (docs/orders.md §3, built Dec 15, 2026). Products from the product list only; odd items go
 * in the note, like warehouse orders (Dustin, Dec 15, 2026).
 */
export type TransferStatus = 'sent' | 'confirmed' | 'mismatch' | 'resolved' | 'cancelled'

export const TRANSFER_STATUS_LABEL: Record<TransferStatus, string> = {
  sent: 'Waiting to confirm',
  confirmed: 'Confirmed',
  mismatch: "Doesn't match",
  resolved: 'Sorted out',
  cancelled: 'Cancelled',
}

/** How far back a transfer can be recorded (forgotten ones), in days. Never in the future. */
export const TRANSFER_BACKDATE_DAYS = 14
/** A transfer still unconfirmed after this many days shows as overdue to the receiving shop and on the report. */
export const TRANSFER_CONFIRM_DAYS = 3
export const TRANSFER_NOTE_MAX = 500

export function validTransferDate(date: string, today: string): string | null {
  if (date > today) return "A transfer can't be dated in the future."
  if (weekdayIndex(date) === 6) return 'Shops are closed Sundays. Pick the day it went.'
  if (date < addDays(today, -TRANSFER_BACKDATE_DAYS)) return `Record transfers within ${TRANSFER_BACKDATE_DAYS} days.`
  return null
}

export interface TransferLine {
  productId: number
  name: string
  unit: string
  quantity: number
  receivedQuantity: number | null
}

/** Lines where what arrived differs from what was sent ("Sent 6, arrived 4"). */
export function transferDifferences(lines: TransferLine[]): { name: string; unit: string; sent: number; arrived: number }[] {
  return lines.filter((l) => l.receivedQuantity != null && l.receivedQuantity !== l.quantity).map((l) => ({ name: l.name, unit: l.unit, sent: l.quantity, arrived: l.receivedQuantity! }))
}

export const describeDifference = (d: { name: string; unit: string; sent: number; arrived: number }) => `${d.name} (${d.unit}): sent ${d.sent}, arrived ${d.arrived}`

/**
 * What a transfer is worth: unit cost × what arrived (the receiving shop's count when it said it doesn't match, else
 * what was sent). Null until every line has a price; an Admin prices those (Dustin, Dec 15, 2026).
 */
export function transferValueCents(lines: { quantity: number; receivedQuantity: number | null; costCents: number | null }[]): number | null {
  if (!lines.length || lines.some((l) => l.costCents == null)) return null
  return lines.reduce((a, l) => a + l.costCents! * (l.receivedQuantity ?? l.quantity), 0)
}

export const MAX_UNIT_COST_CENTS = 100_000 // $1,000 a unit

export interface TransferStoreStats {
  sent: number // transfers out (not cancelled)
  received: number // transfers in (not cancelled)
  unitsOut: number
  unitsIn: number
  waiting: number // in, not yet confirmed
  overdue: number // in, unconfirmed past TRANSFER_CONFIRM_DAYS
  mismatches: number // in or out, doesn't match (any time in the period)
  open: number // mismatches not sorted out yet
  valueOutCents: number // priced transfers out
  valueInCents: number // priced transfers in
  netCents: number // in − out: what the shop gained from other shops
  unpriced: number // in or out, waiting for an Admin to price
}

/** Per-store transfer numbers for the report. `today` is the store date. */
export function transferStats(
  storeId: number,
  list: { fromStoreId: number; toStoreId: number; status: TransferStatus; transferDate: string; units: number; valueCents: number | null }[],
  today: string,
): TransferStoreStats {
  const live = list.filter((t) => t.status !== 'cancelled')
  const out = live.filter((t) => t.fromStoreId === storeId)
  const inn = live.filter((t) => t.toStoreId === storeId)
  const value = (xs: typeof live) => xs.reduce((a, t) => a + (t.valueCents ?? 0), 0)
  const mine = live.filter((t) => t.fromStoreId === storeId || t.toStoreId === storeId)
  return {
    sent: out.length,
    received: inn.length,
    unitsOut: out.reduce((a, t) => a + t.units, 0),
    unitsIn: inn.reduce((a, t) => a + t.units, 0),
    waiting: inn.filter((t) => t.status === 'sent').length,
    overdue: inn.filter((t) => t.status === 'sent' && t.transferDate < addDays(today, -TRANSFER_CONFIRM_DAYS)).length,
    mismatches: mine.filter((t) => t.status === 'mismatch' || t.status === 'resolved').length,
    open: mine.filter((t) => t.status === 'mismatch').length,
    valueOutCents: value(out),
    valueInCents: value(inn),
    netCents: value(inn) - value(out),
    unpriced: mine.filter((t) => t.valueCents == null).length,
  }
}

/** One row per transfer line, for the report download. */
export function transfersCsv(
  list: { id: number; transferDate: string; fromStore: string; toStore: string; status: TransferStatus; createdBy: string; items: { name: string; unit: string; quantity: number; receivedQuantity: number | null; costCents: number | null }[] }[],
): string {
  const q = (v: string | number | null) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))
  const money = (c: number | null) => (c == null ? '' : (c / 100).toFixed(2))
  const rows = [['Transfer', 'Date', 'From', 'To', 'Status', 'Recorded by', 'Product', 'Unit', 'Sent', 'Arrived', 'Unit price', 'Line value', 'Transfer value']]
  for (const t of list) {
    const total = transferValueCents(t.items)
    for (const i of t.items) {
      const got = i.receivedQuantity ?? i.quantity
      rows.push([String(t.id), t.transferDate, t.fromStore, t.toStore, TRANSFER_STATUS_LABEL[t.status], t.createdBy, i.name, i.unit, String(i.quantity), String(got), money(i.costCents), money(i.costCents == null ? null : i.costCents * got), money(total)])
    }
  }
  return rows.map((r) => r.map(q).join(',')).join('\n') + '\n'
}
