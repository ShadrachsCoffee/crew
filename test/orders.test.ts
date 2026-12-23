import { describe, expect, it } from 'vitest'
import { zonedToUtc } from '../shared/dates'
import { pickListPdf } from '../worker/src/lib/pickListPdf'
import { DEFAULT_ORDER_SETTINGS as S, canSeeWarehouse, orderRoute, canPlaceOrders, deliveryAdjust, deliveryDatesBetween, describeDeliveryChange, describeChange, deliveryOptions, fmtDeadline, orderChanges, splitEmails, orderDeadline, orderEmail, orderSettings, orderStats, pastDeliveries, validEmail } from '../shared/orders'

const TZ = 'America/Chicago'
const at = (date: string, h: number, m = 0) => zonedToUtc(date, h * 60 + m, TZ)

describe('order deliveries and deadlines', () => {
  it('Tuesday orders are due Monday at noon, Friday orders Thursday at noon (store time)', () => {
    expect(orderDeadline('2026-12-22', S, TZ)).toBe(at('2026-12-21', 12)) // Tue → Mon 12 PM
    expect(orderDeadline('2026-12-18', S, TZ)).toBe(at('2026-12-17', 12)) // Fri → Thu 12 PM
  })

  it('offers the next Tuesdays and Fridays, after today', () => {
    // Tuesday Dec 15, 9 AM
    const opts = deliveryOptions(at('2026-12-15', 9), TZ, S)
    expect(opts.map((o) => o.date)).toEqual(['2026-12-18', '2026-12-22', '2026-12-25', '2026-12-29'])
    expect(opts.every((o) => !o.late)).toBe(true)
  })

  it('a delivery whose deadline passed can still be picked, marked late', () => {
    // Monday Dec 21, 2 PM: Tuesday's deadline (noon) has passed
    const opts = deliveryOptions(at('2026-12-21', 14), TZ, S)
    expect(opts[0]).toMatchObject({ date: '2026-12-22', late: true })
    expect(opts[1]).toMatchObject({ date: '2026-12-25', late: false })
    // At 11:59 AM it's still on time
    expect(deliveryOptions(at('2026-12-21', 11, 59), TZ, S)[0].late).toBe(false)
  })

  it('skips delivery days the store is closed', () => {
    const opts = deliveryOptions(at('2026-12-15', 9), TZ, S, 4, new Set(['2026-12-25']))
    expect(opts.map((o) => o.date)).toEqual(['2026-12-18', '2026-12-22', '2026-12-29', '2027-01-01'])
    expect(pastDeliveries('2026-12-07', at('2026-12-17', 13), TZ, S, new Set(['2026-12-11']))).toEqual(['2026-12-08', '2026-12-15', '2026-12-18'])
  })

  it('lists past deliveries whose deadline has passed', () => {
    expect(pastDeliveries('2026-12-07', at('2026-12-17', 13), TZ, S)).toEqual(['2026-12-08', '2026-12-11', '2026-12-15', '2026-12-18'])
    expect(pastDeliveries('2026-12-07', at('2026-12-17', 11), TZ, S)).toEqual(['2026-12-08', '2026-12-11', '2026-12-15'])
  })
})

describe('on-time stats', () => {
  it('counts each delivery once by its first order, and skipped deliveries separately', () => {
    const s = orderStats(['2026-12-08', '2026-12-11', '2026-12-15', '2026-12-18'], [
      { deliveryDate: '2026-12-08', sentAt: 1, late: false },
      { deliveryDate: '2026-12-08', sentAt: 5, late: true }, // a second, forgotten-items order doesn't make it late
      { deliveryDate: '2026-12-11', sentAt: 9, late: true },
      { deliveryDate: '2026-12-18', sentAt: 12, late: false },
    ])
    expect(s).toMatchObject({ deliveries: 4, onTime: 2, late: 1, none: 1, lastSentAt: 12 })
    expect(s.onTimeRate).toBeCloseTo(2 / 3)
    expect(orderStats(['2026-12-08'], []).onTimeRate).toBeNull()
  })
})

describe('order settings and email', () => {
  it('fills missing settings and rejects bad email addresses', () => {
    expect(orderSettings(null)).toEqual(S)
    expect(orderSettings({ emails: ['Order@example.com', 'me@example.com', 'nope', 'order@example.com'] }).emails).toEqual(['order@example.com', 'me@example.com'])
    expect(orderSettings({ email: 'warehouse@example.com' }).emails).toEqual(['warehouse@example.com']) // older single address
    expect(orderSettings({ email: 'nope' }).emails).toEqual([])
    expect(splitEmails('a@b.co, c@d.co;e@f.co\n')).toEqual(['a@b.co', 'c@d.co', 'e@f.co'])
    expect(validEmail(' a@b.co ')).toBe(true)
    expect(validEmail('a@b')).toBe(false)
  })

  it('writes a plain-text email grouped by category, flagging late orders', () => {
    const m = orderEmail(
      { storeName: 'Caraway Road', deliveryDate: '2026-12-22', sentBy: 'Ethan Moore', late: true, deadlineAt: at('2026-12-21', 12), note: 'Extra lids please', orderId: 7, lines: [{ name: 'Whole milk', unit: 'gallon', category: 'Dairy', quantity: 6 }, { name: 'Hot lids', unit: 'sleeve', category: 'Cups & lids', quantity: 2 }] },
      TZ,
    )
    expect(m.subject).toBe('Pick list: Caraway Road for Tue, Dec 22 (late)')
    expect(m.body).toContain('DAIRY\n[ ] 6  Whole milk (gallon)')
    expect(m.body).toContain('LATE: after the Mon, Dec 21 12:00 PM deadline')
    expect(m.body).toContain('Extra lids please')
  })
})

describe('changing a sent order', () => {
  const l = (productId: number, quantity: number, name = `P${productId}`) => ({ productId, quantity, name, unit: 'bag', category: 'Coffee' })
  it('lists added, changed and removed lines', () => {
    const c = orderChanges([l(1, 6), l(2, 2), l(3, 1)], [l(1, 6), l(2, 4), l(4, 3)])
    expect(c.map(describeChange)).toEqual(['P2 (bag): 2 → 4', 'Added 3 × P4 (bag)', 'Removed P3 (bag, was 1)'])
    expect(orderChanges([l(1, 6)], [l(1, 6)])).toEqual([])
  })

  it('emails an updated order with the changes first', () => {
    const m = orderEmail({ storeName: 'Hilltop', deliveryDate: '2026-12-18', sentBy: 'Sam Lee', late: false, deadlineAt: at('2026-12-17', 12), note: null, orderId: 9, lines: [l(1, 6, 'Colombian')], changes: [{ name: 'Colombian', unit: 'bag', from: 4, to: 6 }] }, TZ)
    expect(m.subject).toBe('Updated pick list: Hilltop for Fri, Dec 18')
    expect(m.body).toContain('changed by Sam Lee')
    expect(m.body).toContain('CHANGES\n  Colombian (bag): 4 → 6')
  })
})

describe('delivery-day changes and who can order (Dustin, Dec 15, 2026)', () => {
  const s = orderSettings({})
  it('moves, cancels and adds delivery days', () => {
    const adj = deliveryAdjust([
      { fromDate: '2026-12-25', toDate: '2026-12-24', note: 'Christmas' },
      { fromDate: '2027-01-01', toDate: null, note: null },
      { fromDate: null, toDate: '2026-12-30', note: 'Extra for New Year' },
    ])
    expect(deliveryDatesBetween('2026-12-21', '2027-01-02', s, adj)).toEqual(['2026-12-22', '2026-12-24', '2026-12-29', '2026-12-30'])
    expect(adj.notes.get('2026-12-24')).toBe('Moved from Fri, Dec 25: Christmas')
    expect(adj.notes.get('2026-12-30')).toBe('Extra delivery: Extra for New Year')
  })
  it('a Monday delivery is due Saturday (no Sundays)', () => {
    expect(fmtDeadline(orderDeadline('2026-12-21', s, TZ), TZ)).toBe('Sat, Dec 19 12:00 PM')
    expect(fmtDeadline(orderDeadline('2026-12-24', s, TZ), TZ)).toBe('Wed, Dec 23 12:00 PM')
  })
  it('describes a change for shops', () => {
    expect(describeDeliveryChange({ fromDate: '2026-12-25', toDate: '2026-12-24', note: 'Christmas' }, s, TZ)).toBe('Warehouse delivery moved from Fri, Dec 25 to Thu, Dec 24 (order by Wed, Dec 23 12:00 PM). Christmas')
    expect(describeDeliveryChange({ fromDate: '2027-01-01', toDate: null, note: null }, s, TZ)).toBe('No warehouse delivery on Fri, Jan 1.')
  })
  it('store managers always order; others by the switch, else assistant managers', () => {
    expect(canPlaceOrders({ access: 'manager', role: 'manager', canOrder: false })).toBe(true)
    expect(canPlaceOrders({ access: 'crew', role: 'assistant_manager', canOrder: null })).toBe(true)
    expect(canPlaceOrders({ access: 'crew', role: 'assistant_manager', canOrder: false })).toBe(false)
    expect(canPlaceOrders({ access: 'crew', role: 'shift_leader', canOrder: null })).toBe(false)
    expect(canPlaceOrders({ access: 'crew', role: 'shift_leader', canOrder: true })).toBe(true)
    expect(canPlaceOrders({ access: 'regional', role: null, canOrder: true })).toBe(false)
  })
  it('builds a printable pick list PDF', async () => {
    const bytes = await pickListPdf({ orderId: 1, storeName: 'Caraway Road', deliveryDate: '2026-12-22', sentBy: 'Ethan M', sentAt: Date.UTC(2026, 11, 21, 15), late: true, deadlineAt: Date.UTC(2026, 11, 21, 18), note: 'Peppermint → please', lines: [{ name: 'Colombian', unit: '14 oz bag', category: '14 oz bags', quantity: 6 }] }, TZ)
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-')
  })
})

describe('who sees the warehouse orders (Dec 23, 2026)', () => {
  const HQ = 16
  const s = orderSettings({ warehouseUserIds: [6, 6, 'x', 2] })
  const p = (over: object) => ({ id: 6, access: 'crew', storeId: HQ as number | null, ...over })
  it('cleans the saved list', () => {
    expect(s.warehouseUserIds).toEqual([2, 6])
    expect(orderSettings({}).warehouseUserIds).toEqual([])
  })
  it('is admins and the Headquarters people picked, not the owner', () => {
    expect(canSeeWarehouse(p({}), s, HQ)).toBe(true)
    expect(canSeeWarehouse(p({ id: 7 }), s, HQ)).toBe(false)
    expect(canSeeWarehouse(p({ id: 1, access: 'admin' }), s, HQ)).toBe(true)
    expect(canSeeWarehouse(p({ id: 1, access: 'admin', owner: true }), s, HQ)).toBe(false)
  })
  it('ends when they leave or move to a shop', () => {
    expect(canSeeWarehouse(p({ storeId: 3 }), s, HQ)).toBe(false)
    expect(canSeeWarehouse(p({ active: false }), s, HQ)).toBe(false)
    expect(canSeeWarehouse(p({ storeId: null }), s, null)).toBe(false)
  })
  it('knows how orders reach the warehouse', () => {
    expect(orderRoute(true, 1)).toBe('email')
    expect(orderRoute(false, 1)).toBe('page')
    expect(orderRoute(false, 0)).toBe('none')
  })
})
