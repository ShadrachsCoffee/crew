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

export interface TransferStoreStats {
  sent: number // transfers out (not cancelled)
  received: number // transfers in (not cancelled)
  unitsOut: number
  unitsIn: number
  waiting: number // in, not yet confirmed
  overdue: number // in, unconfirmed past TRANSFER_CONFIRM_DAYS
  mismatches: number // in or out, doesn't match (any time in the period)
  open: number // mismatches not sorted out yet
  costOutCents: number | null // once products have costs
  costInCents: number | null
}

/** Per-store transfer numbers for the report. `today` is the store date. */
export function transferStats(
  storeId: number,
  list: { fromStoreId: number; toStoreId: number; status: TransferStatus; transferDate: string; units: number; costCents: number | null }[],
  today: string,
): TransferStoreStats {
  const live = list.filter((t) => t.status !== 'cancelled')
  const out = live.filter((t) => t.fromStoreId === storeId)
  const inn = live.filter((t) => t.toStoreId === storeId)
  const cost = (xs: typeof live) => (xs.some((t) => t.costCents != null) ? xs.reduce((a, t) => a + (t.costCents ?? 0), 0) : null)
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
    costOutCents: cost(out),
    costInCents: cost(inn),
  }
}
