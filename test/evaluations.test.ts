import { describe, expect, it } from 'vitest'
import { EVAL_ITEMS, carScore, evalLetter, evalProblem, evalsDue, lastDayOfMonth, parseCarTime, scoreEval } from '../shared/evaluations'

describe('shop evaluation scoring', () => {
  it("uses the owner's letter scale", () => {
    expect(evalLetter(4.5)).toBe('A')
    expect(evalLetter(4.4)).toBe('B')
    expect(evalLetter(3.5)).toBe('B')
    expect(evalLetter(2.5)).toBe('C')
    expect(evalLetter(2.4)).toBe('F')
  })
  it('averages scored items, leaves out N/A, grades each category and lists the 1s', () => {
    const r = scoreEval({ lb_present: 5, lb_moving: 4, time_in_line: null, boards: 1, clean: 3, charts: 4, building: 2 }, ['lb_present', 'lb_moving', 'building'])
    expect(r.scored).toBe(6)
    expect(r.total).toBe(19)
    expect(r.average).toBe(3.2)
    expect(r.letter).toBe('C')
    const lb = r.categories.find((c) => c.key === 'linebusting')!
    expect(lb.average).toBe(3.3)
    expect(lb.grade).toBe(3)
    expect(r.categories.find((c) => c.key === 'health')!.grade).toBe(4) // 3.5 rounds up
    expect(r.categories.find((c) => c.key === 'culture')!.grade).toBeNull()
    expect(r.ones).toEqual(['boards'])
    expect(r.stars).toEqual([]) // lb_present can't be starred; lb_moving and building weren't 5s
  })
  it('checks entries', () => {
    expect(evalProblem({})).toBe('Score at least one item.')
    expect(evalProblem({ clean: 6 })).toBe('Scores are 1 to 5, or N/A.')
    expect(evalProblem({ nope: 3 })).toContain('Unknown item')
    expect(evalProblem({ clean: 3 })).toBeNull()
  })
  it('every item has its 1, 3 and 5 described and a unique key', () => {
    expect(new Set(EVAL_ITEMS.map((i) => i.key)).size).toBe(EVAL_ITEMS.length)
    for (const i of EVAL_ITEMS) expect(i.one && i.three && i.five).toBeTruthy()
  })
})

describe('timed cars', () => {
  it('reads m:ss, minutes or seconds', () => {
    expect(parseCarTime('3:45')).toBe(225)
    expect(parseCarTime('3.5')).toBe(210)
    expect(parseCarTime('200')).toBe(200)
    expect(parseCarTime('')).toBeNull()
    expect(parseCarTime('abc')).toBeNull()
  })
  it('scores the average', () => {
    expect(carScore(170)).toBe(5)
    expect(carScore(240)).toBe(4)
    expect(carScore(300)).toBe(3)
    expect(carScore(390)).toBe(2)
    expect(carScore(391)).toBe(1)
  })
})

describe('one evaluation per shop each month', () => {
  const evals = [
    { id: 1, storeId: 1, visitDate: '2026-11-10', letter: 'B', average: 4 },
    { id: 2, storeId: 1, visitDate: '2026-12-03', letter: 'A', average: 4.6 },
    { id: 3, storeId: 2, visitDate: '2026-10-20', letter: 'C', average: 3 },
  ]
  it('marks done, due and missed', () => {
    const d = evalsDue([1, 2, 3], evals, '2026-12-21', new Map([[3, '2026-12-01']]))
    expect(d[0]).toMatchObject({ doneThisMonth: true, missedLastMonth: false, dueDate: '2026-12-31', last: { id: 2 } })
    expect(d[1]).toMatchObject({ doneThisMonth: false, missedLastMonth: true, last: { id: 3 } })
    expect(d[2]).toMatchObject({ doneThisMonth: false, missedLastMonth: false, last: null })
  })
  it('knows month ends', () => {
    expect(lastDayOfMonth('2027-02-10')).toBe('2027-02-28')
    expect(lastDayOfMonth('2028-02-10')).toBe('2028-02-29')
  })
})
