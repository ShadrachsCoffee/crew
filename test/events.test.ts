import { describe, expect, it } from 'vitest'
import { byDate, edgeHours, eventResult, eventsRecs, typicalDates } from '../shared/events'
import type { ClockSpan, SaleHour } from '../shared/storeData'

// Fridays: Dec 11 (promo), Dec 4, Nov 27 (holiday, skipped), Nov 20, Nov 13, Nov 6
const sale = (date: string, hour: number, cents: number): SaleHour => ({ date, hour, cents })
const sales = [
  sale('2026-12-11', 7, 150_00),
  sale('2026-12-11', 8, 150_00),
  ...['2026-12-04', '2026-11-27', '2026-11-20', '2026-11-13', '2026-11-06'].flatMap((d) => [sale(d, 7, 100_00), sale(d, 8, 100_00)]),
]
const clock: ClockSpan[] = ['2026-12-11', '2026-12-04', '2026-11-20', '2026-11-13', '2026-11-06'].map((d) => ({ userId: 1, date: d, inMin: 420, outMin: 540 }))
const wages = new Map([[1, 1500]])
const days = byDate(sales, clock, wages, [], [])
const skip = new Set(['2026-12-11', '2026-11-27'])

describe('promo days against a typical day', () => {
  it('uses the same weekday in the 4 weeks before, skipping other events', () => {
    expect(typicalDates('2026-12-11', days, skip)).toEqual(['2026-12-04', '2026-11-20', '2026-11-13', '2026-11-06'])
  })
  it('compares sales, labor and the rush window', () => {
    const r = eventResult(['2026-12-11'], days, skip, sales, { startMin: 420, endMin: 480 })
    expect(r.salesCents).toBe(300_00)
    expect(r.typicalCents).toBe(200_00)
    expect(r.changePct).toBe(50)
    expect(r.laborPct).toBe(10)
    expect(r.typicalLaborPct).toBe(15)
    expect(r.rush).toEqual({ salesCents: 150_00, typicalCents: 100_00, changePct: 50 })
  })
  it('a closed day counts what a typical day sells', () => {
    const r = eventResult(['2026-11-27'], days, skip, sales)
    expect(r.typicalCents).toBe(200_00)
  })
})

describe('opening and closing hours', () => {
  it('averages the first and last open hour of each weekday', () => {
    const e = edgeHours(sales, clock, wages, [{ weekday: 4, isOpen: true, openMin: 420, closeMin: 540 }], '2026-11-01', '2026-12-12', skip)
    expect(e[0].open).toEqual({ hour: 7, avgSalesCents: 100_00, avgLaborCents: 15_00, days: 4 })
    expect(e[0].close?.hour).toBe(8)
  })
})

describe('recommendations', () => {
  it('flags a promo that did not lift sales and a costly hour', () => {
    const flat = eventResult(['2026-12-04'], days, new Set(['2026-12-04']), sales)
    const r = eventsRecs([{ store: 'Hilltop', promos: [{ name: 'Free shot Friday', result: flat }], edges: [{ weekday: 4, open: null, close: { hour: 20, avgSalesCents: 40_00, avgLaborCents: 30_00, days: 6 } }] }])
    expect(r.map((x) => x.text).join(' ')).toContain('"Free shot Friday" sold $200, only 0% over')
    expect(r.map((x) => x.text).join(' ')).toContain('closing hour on Fri (8p–9p) sells $40')
  })
})
