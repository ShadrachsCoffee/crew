import { describe, expect, it } from 'vitest'
import { addDays } from '../shared/dates'
import { cashierDays, change, dayParts, fullyCovered, heat, laborByHour, partOf, positionMinutes, positionPeople, register, totals, type CashierRow, type ClockSpan, type SaleHour, type ScheduledShift } from '../shared/storeData'

const MON = '2026-11-02'

describe('cashier days from the shared database', () => {
  it('merges orders and drinks per cashier and drops cashiers with no orders', () => {
    const rows = cashierDays(
      [
        { business_date: MON, cashier_id: 'b', n: 10, cents: 9000, items: 14, food: 1, ring_n: 9, ring_s: 540 },
        { business_date: MON, cashier_id: 'a', n: 0, cents: 0, items: 0, food: 0, ring_n: 0, ring_s: 0 },
      ],
      [{ business_date: MON, cashier_id: 'b', drinks: 12, addon: 4 }],
    )
    expect(rows).toEqual([{ employeeId: 'b', orders: 10, salesCents: 9000, items: 14, drinks: 12, addonDrinks: 4, foodOrders: 1, ringOrders: 9, ringSecs: 540 }])
  })
})

describe('totals', () => {
  const sales: SaleHour[] = [
    { date: MON, hour: 7, cents: 50_000 },
    { date: MON, hour: 8, cents: 30_000 },
    { date: addDays(MON, 1), hour: 7, cents: 40_000 }, // no timecards that day
  ]
  const clock: ClockSpan[] = [{ userId: 1, date: MON, inMin: 7 * 60, outMin: 9 * 60 }]
  const cashiers: CashierRow[] = [{ date: MON, userId: 1, employeeId: 'x', orders: 80, salesCents: 80_000, items: 100, drinks: 90, addonDrinks: 30, foodOrders: 5, ringOrders: 80, ringSecs: 4800 }]

  it('compares labor only with sales on days that have timecards', () => {
    const t = totals(sales, cashiers, clock, new Map([[1, 1200]]), MON, addDays(MON, 5))
    expect(t.salesCents).toBe(120_000)
    expect(t.laborMinutes).toBe(120)
    expect(t.splhCents).toBe(40_000) // $800 on Monday ÷ 2 hours
    expect(t.laborCostCents).toBe(2400)
    expect(t.laborPct).toBe(3)
    expect(t.orders).toBe(80)
    expect(t.avgTicketCents).toBe(1000)
    expect(t).toMatchObject({ days: 2, clockDays: 1, registerDays: 1 })
    expect(fullyCovered(t, 'clockDays')).toBe(false)
  })

  it('has no orders or ticket without register data', () => {
    expect(totals(sales, [], clock, new Map(), MON, MON)).toMatchObject({ orders: null, avgTicketCents: null })
  })

  it('change is a percent with one decimal, null with nothing to compare', () => {
    expect(change(110, 100)).toBe(10)
    expect(change(5, 0)).toBeNull()
    expect(change(null, 100)).toBeNull()
  })
})

describe('busiest hours and day parts', () => {
  it('labor by hour splits a shift across hours', () => {
    const m = laborByHour([{ userId: 1, date: MON, inMin: 7 * 60 + 30, outMin: 9 * 60 }])
    expect(m.get(`${MON}|7`)).toBe(30)
    expect(m.get(`${MON}|8`)).toBe(60)
  })

  it('averages sales over the weekdays that had sales', () => {
    const cells = heat(
      [
        { date: MON, hour: 7, cents: 10_000 },
        { date: addDays(MON, 7), hour: 7, cents: 30_000 },
      ],
      [{ userId: 1, date: MON, inMin: 420, outMin: 480 }],
      MON,
      addDays(MON, 12),
    )
    expect(cells).toEqual([{ weekday: 0, hour: 7, avgSalesCents: 20_000, splhCents: 40_000 }])
  })

  it('day parts: open before 10, mid until 2, close after', () => {
    expect([partOf(9), partOf(10), partOf(13), partOf(14)]).toEqual(['open', 'mid', 'mid', 'close'])
    const rows = dayParts(
      [
        { date: MON, hour: 7, cents: 100_000 },
        { date: MON, hour: 15, cents: 20_000 },
      ],
      [
        { userId: 1, date: MON, inMin: 6 * 60, outMin: 10 * 60 },
        { userId: 2, date: MON, inMin: 6 * 60, outMin: 8 * 60 },
        { userId: 3, date: MON, inMin: 14 * 60, outMin: 18 * 60 },
      ],
      MON,
      MON,
    )
    expect(rows.map((r) => [r.part, r.splhCents, r.crew])).toEqual([
      ['open', 16_667, [1, 2]],
      ['close', 5000, [3]],
    ])
  })
})

describe('at the register', () => {
  const row = (userId: number, date: string, orders: number, salesCents: number): CashierRow => ({ date, userId, employeeId: `e${userId}`, orders, salesCents, items: orders, drinks: orders, addonDrinks: Math.round(orders / 4), foodOrders: 0, ringOrders: orders, ringSecs: orders * 60 })
  it('people with 50+ orders, by average ticket; the shop overall', () => {
    const r = register([row(1, MON, 60, 54_000), row(2, MON, 70, 70_000), row(3, MON, 20, 30_000)], MON, MON)
    expect(r.people.map((p) => [p.userId, p.avgTicketCents])).toEqual([
      [2, 1000],
      [1, 900],
    ])
    expect(r.shop).toMatchObject({ orders: 150, avgTicketCents: 1027, addonPct: 25.3, ringSecs: 60 })
  })
})

describe('people by position', () => {
  it('maps scheduled segments onto time on the clock', () => {
    const m = positionMinutes([{ userId: 1, date: MON, inMin: 6 * 60 + 15, outMin: 10 * 60 }], [{ userId: 1, date: MON, startMin: 6 * 60, segments: [{ position: 'window_left', minutes: 120 }, { position: 'hot_bar', minutes: 120 }] }])
    expect(m.get(`1|${MON}|6`)).toEqual(new Map([['window', 45]]))
    expect(m.get(`1|${MON}|8`)).toEqual(new Map([['hot_bar', 60]]))
  })

  it('rush pace tells a faster person from a slower one, and waits for 10 rush hours', () => {
    // Six weeks of Mondays, 7–9 AM is the rush. Two people take turns on Hot Bar; with Ann on, the hour sells more.
    const sales: SaleHour[] = []
    const clock: ClockSpan[] = []
    const scheduled: ScheduledShift[] = []
    for (let w = 0; w < 12; w++) {
      const date = addDays(MON, w * 7)
      const ann = w % 2 === 0
      const id = ann ? 1 : 2
      for (const h of [7, 8]) sales.push({ date, hour: h, cents: ann ? 60_000 : 40_000 })
      for (const h of [12, 13, 14]) sales.push({ date, hour: h, cents: 5000 })
      clock.push({ userId: id, date, inMin: 7 * 60, outMin: 15 * 60 })
      scheduled.push({ userId: id, date, startMin: 7 * 60, segments: [{ position: 'hot_bar', minutes: 480 }] })
    }
    const out = positionPeople(sales, clock, scheduled, MON, addDays(MON, 7 * 12))
    const [first, second] = out.hot_bar
    expect(first.userId).toBe(1)
    expect(first.rushHours).toBe(12)
    expect(first.pace).toBeGreaterThan(0.05)
    expect(second.pace).toBeLessThan(-0.05)

    const short = positionPeople(sales, clock, scheduled, MON, addDays(MON, 7 * 4))
    expect(short.hot_bar.every((p) => p.pace == null)).toBe(true)
  })
})
