import { describe, expect, it } from 'vitest'
import { describeDifference, transferDifferences, transferStats, validTransferDate } from '../shared/transfers'

describe('transfers between shops (docs/orders.md §3)', () => {
  const today = '2026-12-15' // a Tuesday
  it('dates: today or up to 14 days back, never the future or a Sunday', () => {
    expect(validTransferDate('2026-12-15', today)).toBeNull()
    expect(validTransferDate('2026-12-01', today)).toBeNull()
    expect(validTransferDate('2026-11-30', today)).toMatch(/within 14 days/)
    expect(validTransferDate('2026-12-16', today)).toMatch(/future/)
    expect(validTransferDate('2026-12-13', today)).toMatch(/Sundays/)
  })
  it('lists what arrived differently', () => {
    const d = transferDifferences([
      { productId: 1, name: 'Colombian', unit: '14 oz bag', quantity: 3, receivedQuantity: 1 },
      { productId: 2, name: 'Coke', unit: 'each', quantity: 2, receivedQuantity: 2 },
      { productId: 3, name: 'Matcha', unit: '1 lb bag', quantity: 1, receivedQuantity: null },
    ])
    expect(d.map(describeDifference)).toEqual(['Colombian (14 oz bag): sent 3, arrived 1'])
  })
  it('counts per shop: gave, got, waiting, overdue after 3 days, open mismatches; cancelled ignored', () => {
    const t = (fromStoreId: number, toStoreId: number, status: 'sent' | 'confirmed' | 'mismatch' | 'resolved' | 'cancelled', transferDate: string, units = 2, costCents: number | null = null) => ({ fromStoreId, toStoreId, status, transferDate, units, costCents })
    const list = [t(1, 2, 'confirmed', '2026-12-01', 3), t(2, 1, 'sent', '2026-12-10'), t(3, 1, 'sent', '2026-12-14'), t(1, 3, 'mismatch', '2026-12-12'), t(1, 2, 'resolved', '2026-12-02'), t(1, 2, 'cancelled', '2026-12-03', 9)]
    expect(transferStats(1, list, today)).toEqual({ sent: 3, received: 2, unitsOut: 7, unitsIn: 4, waiting: 2, overdue: 1, mismatches: 2, open: 1, costOutCents: null, costInCents: null })
    expect(transferStats(2, [t(1, 2, 'confirmed', '2026-12-01', 3, 1200)], today).costInCents).toBe(1200)
  })
})
