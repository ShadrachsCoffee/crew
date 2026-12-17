import { describe, expect, it } from 'vitest'
import { bandScore, chainScore, DEFAULT_SHOP_GRADES, gradeShops, letterOf, overall } from '../shared/shopGrades'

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
    expect(overall([{ weight: 30, score: 100 }, { weight: 20, score: null }, { weight: 20, score: 50 }])).toBe(80)
  })
})

describe('gradeShops', () => {
  const shop = (storeId: number, now: Record<string, number | null>, prev: Record<string, number | null> = now, isNew = false) => ({ storeId, isNew, now, prev })
  it('grades turnover as part of People and leaves out missing numbers', () => {
    const [g] = gradeShops([shop(1, { turnoverPct: 60, earlyLossPct: null })])
    const people = g.areas.find((a) => a.area === 'people')!
    expect(people.score).toBe(100)
    expect(people.measures.find((m) => m.key === 'earlyLossPct')!.score).toBeNull()
    expect(g.letter).toBe('A') // only People has data, so it carries the whole grade
  })
  it('shows New shops without a grade', () => {
    const [g] = gradeShops([shop(1, { turnoverPct: 200 }, {}, true)])
    expect(g).toMatchObject({ isNew: true, letter: null, trend: null })
  })
  it('compares like with like for the trend arrow', () => {
    // The earlier period has no Reliability numbers: a weak reliability score now mustn't read as slipping.
    const [g] = gradeShops([shop(1, { turnoverPct: 60, onTimePct: 85 }, { turnoverPct: 150 })])
    expect(g.trend).toBe('up')
  })
  it('uses admin weights', () => {
    const t = { ...DEFAULT_SHOP_GRADES, weights: { people: 0, sales: 0, cost: 0, reliability: 100, followThrough: 0 } }
    const [g] = gradeShops([shop(1, { turnoverPct: 60, onTimePct: 91 })], t)
    expect(g.score).toBe(50)
  })
})
