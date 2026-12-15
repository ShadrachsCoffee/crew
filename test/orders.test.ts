import { describe, expect, it } from 'vitest'
import { zonedToUtc } from '../shared/dates'
import { DEFAULT_ORDER_SETTINGS as S, describeChange, deliveryOptions, orderChanges, splitEmails, orderDeadline, orderEmail, orderSettings, orderStats, pastDeliveries, validEmail } from '../shared/orders'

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
