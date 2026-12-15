import { describe, expect, it } from 'vitest'
import { describeDifference, transferDifferences, transfersCsv, transferStats, transferValueCents, validTransferDate } from '../shared/transfers'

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
    const t = (fromStoreId: number, toStoreId: number, status: 'sent' | 'confirmed' | 'mismatch' | 'resolved' | 'cancelled', transferDate: string, units = 2, valueCents: number | null = null) => ({ fromStoreId, toStoreId, status, transferDate, units, valueCents })
    const list = [t(1, 2, 'confirmed', '2026-12-01', 3, 4500), t(2, 1, 'sent', '2026-12-10', 2, 1000), t(3, 1, 'sent', '2026-12-14'), t(1, 3, 'mismatch', '2026-12-12'), t(1, 2, 'resolved', '2026-12-02', 2, 500), t(1, 2, 'cancelled', '2026-12-03', 9, 9999)]
    expect(transferStats(1, list, today)).toEqual({ sent: 3, received: 2, unitsOut: 7, unitsIn: 4, waiting: 2, overdue: 1, mismatches: 2, open: 1, valueOutCents: 5000, valueInCents: 1000, netCents: -4000, unpriced: 2 })
  })
  it('values a transfer by what arrived, only once every line has a price', () => {
    expect(transferValueCents([{ quantity: 3, receivedQuantity: 1, costCents: 1500 }, { quantity: 2, receivedQuantity: null, costCents: 100 }])).toBe(1700)
    expect(transferValueCents([{ quantity: 3, receivedQuantity: null, costCents: 1500 }, { quantity: 2, receivedQuantity: null, costCents: null }])).toBeNull()
  })
  it('downloads one row per line with prices and values', () => {
    const csv = transfersCsv([{ id: 7, transferDate: '2026-12-14', fromStore: 'Caraway Road', toStore: 'Hilltop', status: 'confirmed', createdBy: 'Ethan M', items: [{ name: 'Colombian', unit: '14 oz bag', quantity: 3, receivedQuantity: null, costCents: 1250 }] }])
    expect(csv.split('\n')[1]).toBe('7,2026-12-14,Caraway Road,Hilltop,Confirmed,Ethan M,Colombian,14 oz bag,3,3,12.50,37.50,37.50')
  })
})
