import { describe, expect, it } from 'vitest'
import { addDays } from '../shared/dates'
import { emptyCounts, type DrinkCounts } from '../shared/touchpointReports'
import { DEFAULT_TIMING, busierStation, busyPercent, peopleNeeded, measuredPace, mixFor, salesPerDrink, timingWith, workOf, workload, type ClockShift, type MixPull, type SalesHour } from '../shared/workload'

const counts = (c: Partial<DrinkCounts>): DrinkCounts => ({ ...emptyCounts(), ...c })
const pull = (id: number, from: string, to: string, c: Partial<DrinkCounts>, hourFrom: number | null = null, hourTo: number | null = null): MixPull => {
  const k = counts(c)
  return { id, from, to, hourFrom, hourTo, counts: k, total: Object.values(k).reduce((a, b) => a + b, 0) }
}

describe('station timing', () => {
  it('uses saved values over the defaults, ignoring bad ones', () => {
    expect(timingWith({ hot: 120, simple: 2, blend: 9999 })).toEqual({ ...DEFAULT_TIMING, hot: 120 })
  })

  it('adds up seconds per station; iced espresso counts at both', () => {
    const w = workOf(counts({ hot: 10, icedEspresso: 10, blended: 10, kidsHot: 2 }), DEFAULT_TIMING)
    expect(w.hotBar).toBe(10 * 90 + 10 * 60 + 2 * 60)
    expect(w.middle).toBe(10 * 30 + 10 * 90)
    expect(w.drinks).toBe(32)
  })
})

describe('drink mix per hour', () => {
  const week = pull(1, '2026-11-23', '2026-11-28', { hot: 10 })
  const morning = pull(2, '2026-11-23', '2026-11-28', { icedEspresso: 10 }, 5, 10)
  const older = pull(3, '2026-10-05', '2026-10-10', { blended: 10 })

  it('prefers an hour-window pull for its hours, then the whole-day pull', () => {
    expect(mixFor([week, morning, older], '2026-11-24', 7)!.id).toBe(2)
    expect(mixFor([week, morning, older], '2026-11-24', 12)!.id).toBe(1)
  })
  it('uses the nearest pull for dates no pull covers', () => {
    expect(mixFor([week, older], '2026-10-20', 12)!.id).toBe(3)
    expect(mixFor([week, older], '2026-11-20', 12)!.id).toBe(1)
  })
})

describe('sales per drink', () => {
  const m = pull(1, '2026-11-23', '2026-11-28', { hot: 600 })
  it('divides sales by drinks over the same dates', () => {
    const sales: SalesHour[] = [0, 1, 2, 3, 4, 5].map((i) => ({ date: addDays('2026-11-23', i), hour: 8, cents: 70000 }))
    expect(salesPerDrink(m, sales, new Set())).toBe(700)
  })
  it('scales drinks to the share of open days with sales, and skips closed days', () => {
    const half: SalesHour[] = [0, 1, 2].map((i) => ({ date: addDays('2026-11-23', i), hour: 8, cents: 70000 }))
    expect(salesPerDrink(m, half, new Set())).toBe(700) // 3 of 6 days: half the drinks
    // The week was imported and Thursday–Saturday had no sales: closed, so the drinks are all from Mon–Wed.
    const imported = new Set([0, 1, 2, 3, 4, 5].map((i) => addDays('2026-11-23', i)))
    expect(salesPerDrink(m, half, imported)).toBe(350)
  })
})

/** Four weeks of sales: Monday 7 AM is busy, other hours quiet. */
function fourWeeks(): SalesHour[] {
  const out: SalesHour[] = []
  for (let w = 0; w < 4; w++)
    for (let d = 0; d < 6; d++) {
      const date = addDays('2026-11-02', w * 7 + d)
      out.push({ date, hour: 7, cents: d === 0 ? 60000 : 20000 }, { date, hour: 12, cents: 10000 })
    }
  return out
}

describe('workload by weekday and hour', () => {
  const pulls = [pull(1, '2026-11-02', '2026-11-28', { hot: 300, blended: 300 })]
  const sales = fourWeeks()
  const imported = new Set(sales.map((s) => s.date))
  const w = workload(sales, pulls, DEFAULT_TIMING, 45, imported)!

  it('turns sales into drinks and minutes at each station', () => {
    // 24 days × (sales at 7 and 12) → sales per drink
    const total = 4 * (60000 + 5 * 20000 + 6 * 10000)
    const perDrink = total / 600
    expect(w.salesPerDrinkCents).toBe(Math.round(perDrink))
    const mon7 = w.cells.find((c) => c.weekday === 0 && c.hour === 7)!
    const drinks = 60000 / perDrink
    expect(mon7.drinks).toBeCloseTo(drinks)
    expect(mon7.hotBarMinutes).toBeCloseTo((drinks * 45) / 60) // half the drinks hot (90 s) → 45 s per drink
    expect(mon7.middleMinutes).toBeCloseTo((drinks * 45) / 60)
    expect(mon7.hotBarPeople).toBe(peopleNeeded(mon7.hotBarMinutes, 45))
    expect(mon7.hotBarBusy).toBe(busyPercent(mon7.hotBarMinutes, 45))
    expect(w.hours).toEqual([7, 12])
    expect(w.busiest[0]).toMatchObject({ weekday: 0, hour: 7 })
  })

  it('picks the busier station for the auto-scheduler', () => {
    const iced = workload(sales, [pull(1, '2026-11-02', '2026-11-28', { energy: 100 })], DEFAULT_TIMING, 45, imported)
    expect(busierStation(w, 0, 6, 9)).toBe('hot_bar') // tie goes to Hot Bar
    expect(busierStation(iced, 0, 6, 9)).toBe('middle')
    expect(busierStation(null, 0, 6, 9)).toBeNull()
  })

  it('caps people at what a station can use and marks the hour over capacity', () => {
    const mon7 = w.cells.find((c) => c.weekday === 0 && c.hour === 7)!
    const capped = workload(sales, pulls, DEFAULT_TIMING, 5, imported, { hotBar: 2, middle: 4 })! // 5 min per person: lots of people
    const c = capped.cells.find((x) => x.weekday === 0 && x.hour === 7)!
    expect(peopleNeeded(mon7.hotBarMinutes, 5)).toBeGreaterThan(2)
    expect(c.hotBarPeople).toBe(2)
    expect(c.hotBarOver).toBe(true)
    expect(mon7.hotBarOver).toBe(false) // no caps given: never over
    expect(capped.busiest.find((b) => b.station === 'Hot Bar')).toMatchObject({ people: 2, over: true })
  })

  it('needs drink mix and sales', () => {
    expect(workload([], pulls, DEFAULT_TIMING, 45, imported)).toBeNull()
    expect(workload(sales, [], DEFAULT_TIMING, 45, imported)).toBeNull()
  })
})

describe('measured pace', () => {
  // 10 days × 6 hours with a crew on the clock. Sales per drink is $5 (mix of 1 hot per drink, 90 s at Hot Bar).
  const sales: SalesHour[] = []
  const shifts: ClockShift[] = []
  for (let d = 0; d < 10; d++) {
    const date = addDays('2026-11-02', d + Math.floor(d / 6)) // skip Sundays
    for (let h = 6; h < 12; h++) sales.push({ date, hour: h, cents: (h === 7 ? 60 : 30) * 500 })
    shifts.push({ date, inMin: 5 * 60, outMin: 13 * 60 }, { date, inMin: 5 * 60, outMin: 13 * 60 }, { date, inMin: 6 * 60, outMin: 12 * 60 })
  }
  const drinks = sales.reduce((a, s) => a + s.cents, 0) / 500
  const pulls = [pull(1, '2026-11-02', '2026-11-12', { hot: drinks })]

  it('measures minutes of drink work per person besides Window at the busiest hours', () => {
    const p = measuredPace(sales, pulls, DEFAULT_TIMING, shifts, new Set())!
    // Busy hours: 7 AM, 60 drinks, 3 people → 60 × 90 s = 90 minutes ÷ (3 − 1) = 45
    expect(p.capacity).toBe(45)
    expect(p.busyDrinks).toBe(60)
    expect(p.days).toBe(10)
    expect(p.avgCrew).toBeCloseTo(3)
  })

  it('keeps it between 20 and 60 minutes', () => {
    const slow = { ...DEFAULT_TIMING, hot: 300 }
    expect(measuredPace(sales, pulls, slow, shifts, new Set())!.capacity).toBe(60)
  })

  it('needs at least 40 hours with crew on the clock', () => {
    expect(measuredPace(sales.slice(0, 30), pulls, DEFAULT_TIMING, shifts, new Set())).toBeNull()
  })
})

describe('whole people', () => {
  it("rounds up: any work needs someone, and anything over one person's hour needs another", () => {
    // 45 min = 100%, 45.5 ≈ 101%, 90 = 200%
    expect([0, 5, 22, 45, 45.5, 54, 90, 91].map((m) => peopleNeeded(m, 45))).toEqual([0, 1, 1, 1, 2, 2, 2, 3])
  })
  it("shows how busy that is, as a share of one person's hour", () => {
    expect([0, 15.75, 45, 54].map((m) => busyPercent(m, 45))).toEqual([0, 35, 100, 120])
  })
})
