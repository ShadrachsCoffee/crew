import { describe, expect, it } from 'vitest'
import { bandScore, chainScore, DEFAULT_SHOP_GRADES, gradeShops, letterOf, overall, shortHandedPct } from '../shared/shopGrades'

describe('shop grade scoring', () => {
  it('scores a band either way round', () => {
    expect(bandScore(60, [60, 150])).toBe(100)
    expect(bandScore(105, [60, 150])).toBe(50)
    expect(bandScore(200, [60, 150])).toBe(0)
    expect(bandScore(97, [97, 85])).toBe(100)
    expect(bandScore(91, [97, 85])).toBe(50)
    expect(bandScore(80, [97, 85])).toBe(0)
  })
  it('scores against the other shops by rank, top tenth to bottom tenth', () => {
    const all = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
    expect(chainScore(11, all, 'higher')).toBe(100)
    expect(chainScore(1, all, 'higher')).toBe(0)
    expect(chainScore(6, all, 'higher')).toBe(50)
    expect(chainScore(1, all, 'lower')).toBe(100)
    expect(chainScore(5, [5, 6], 'higher')).toBeNull() // too few shops
  })
  it('letters at 90 / 80 / 70 / 60', () => {
    expect([95, 85, 75, 65, 50, null].map(letterOf)).toEqual(['A', 'B', 'C', 'D', 'F', null])
  })
  it('shares out the weight of areas with no data', () => {
    const a = (...scores: (number | null)[]) => [30, 20, 20, 15, 15].map((weight, i) => ({ weight, score: scores[i] }))
    expect(overall(a(100, 50, null, 50, 50))).toBe(68.8)
    expect(overall(a(100, 50, null, null, 50))).toBeNull() // 3 of 5 areas is too little for a grade
  })
})

describe('gradeShops', () => {
  const shop = (storeId: number, now: Record<string, number | null>, prev: Record<string, number | null> = now, isNew = false) => ({ storeId, isNew, now, prev })
  it('grades turnover as part of People and leaves out missing numbers', () => {
    const [g] = gradeShops([shop(1, { turnoverPct: 60, earlyLossPct: null, laborOverPts: 0, onTimePct: 97 })])
    const people = g.areas.find((a) => a.area === 'people')!
    expect(people.score).toBe(100)
    expect(people.measures.find((m) => m.key === 'earlyLossPct')!.score).toBeNull()
    expect(g).toMatchObject({ score: null, letter: null, change: null }) // 3 of the 5 areas
    expect(gradeShops([shop(1, { turnoverPct: 60, laborOverPts: 0, onTimePct: 97, lateSchedules: 0 })])[0].letter).toBe('A')
  })
  it('shows New shops without a grade', () => {
    const [g] = gradeShops([shop(1, { turnoverPct: 200 }, {}, true)])
    expect(g).toMatchObject({ isNew: true, letter: null, trend: null })
  })
  it('compares like with like for the trend arrow', () => {
    // The earlier period has no late payroll number: a bad one now mustn't read as slipping.
    const same = { laborOverPts: 0, onTimePct: 97, lateSchedules: 0 }
    const [g] = gradeShops([shop(1, { ...same, turnoverPct: 60, latePayroll: 2 }, { ...same, turnoverPct: 150 })])
    expect(g).toMatchObject({ trend: 'up', change: 37.5 })
  })
  it("doesn't compare with a period that has too little data", () => {
    const [g] = gradeShops([shop(1, { turnoverPct: 60, laborOverPts: 0, onTimePct: 97, lateSchedules: 0 }, { turnoverPct: 150 })])
    expect(g).toMatchObject({ letter: 'A', trend: null, change: null })
  })
  it('uses admin weights', () => {
    const t = { ...DEFAULT_SHOP_GRADES, weights: { people: 0, sales: 0, cost: 0, reliability: 100, followThrough: 0 } }
    const [g] = gradeShops([shop(1, { turnoverPct: 60, onTimePct: 91 })], t)
    expect(g.score).toBe(50)
  })
})

describe('short-handed rush hours', () => {
  // Weekday 0 only; 7 and 8 AM are the busiest of 10 hours, so they're the rush (30% of 10 = 3 cells: 7, 8, 9).
  const cells = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14].map((hour) => ({ weekday: 0, hour, drinks: hour >= 7 && hour <= 9 ? 100 - hour : 10, hotBarPeople: 2, middlePeople: 1 }))
  const mondays = Array.from({ length: 10 }, (_, i) => `2026-11-${String(2 + i).padStart(2, '0')}`) // treated as weekday 0 below
  const sales = mondays.flatMap((date) => [7, 8, 9, 12].map((hour) => ({ date, hour })))
  it('counts rush hours with fewer people on than needed (+1 for Window)', () => {
    const labor = new Map<string, number>()
    mondays.forEach((d, i) => [7, 8, 9].forEach((h) => labor.set(`${d}|${h}`, (i < 3 ? 3 : 4) * 60))) // need 4: short on 3 of 10 days
    expect(shortHandedPct(cells, sales, labor, () => 0)).toBe(30)
  })
  it('allows 15 minutes of slack and needs 20 rush hours', () => {
    const labor = new Map(mondays.flatMap((d) => [7, 8, 9].map((h) => [`${d}|${h}`, 3.8 * 60] as [string, number])))
    expect(shortHandedPct(cells, sales, labor, () => 0)).toBe(0)
    expect(shortHandedPct(cells, sales.slice(0, 20), labor, () => 0)).toBeNull() // 15 rush hours
  })
})
