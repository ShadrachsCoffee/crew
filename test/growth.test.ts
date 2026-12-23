import { describe, expect, it } from 'vitest'
import { managerRows, storeTurnover, stepDays, type StatPerson } from '../shared/managerStats'
import { directPromotionTo, promotionWage } from '../shared/promotions'

describe('store-level promotions', () => {
  it('only Trainee → Barista and Barista → Animal', () => {
    expect(directPromotionTo('trainee')).toBe('barista')
    expect(directPromotionTo('barista')).toBe('animal')
    expect(directPromotionTo('animal')).toBeNull()
    expect(directPromotionTo(null)).toBeNull()
  })

  it('wage rises to the starting wage, never down; unchanged when none is set', () => {
    const start = { barista: 1200, animal: 1300 }
    expect(promotionWage(1100, 'barista', start)).toBe(1200)
    expect(promotionWage(1250, 'barista', start)).toBe(1250)
    expect(promotionWage(null, 'animal', start)).toBe(1300)
    expect(promotionWage(1100, 'barista', { barista: null })).toBe(1100)
  })
})

const P = (id: number, o: Partial<StatPerson>): StatPerson => ({ id, name: `P${id}`, storeId: 1, role: 'barista', access: 'crew', hireDate: '2026-01-01', leftDate: null, leftReason: null, ...o })
const today = '2026-12-10'
const stint = [{ storeId: 1, userId: 99, name: 'M', startDate: '2020-01-01', endDate: null }]

describe('growth numbers', () => {
  it('Barista → Animal counts from becoming a Barista', () => {
    const changes = [
      { userId: 1, fromRole: 'trainee', toRole: 'barista', date: '2026-02-01' },
      { userId: 1, fromRole: 'barista', toRole: 'animal', date: '2026-08-01' },
    ]
    expect(stepDays([P(1, {})], changes, 'barista', 'animal')).toEqual([{ personId: 1, date: '2026-08-01', days: 181 }])
    // Hired as a Barista: counted from the hire date.
    expect(stepDays([P(2, { hireDate: '2026-03-01' })], [{ userId: 2, fromRole: 'barista', toRole: 'animal', date: '2026-06-01' }], 'barista', 'animal')[0].days).toBe(92)
  })

  it('leaders, early leavers among new hires, stalled people', () => {
    const people = [
      P(1, { role: 'shift_leader' }),
      P(2, { hireDate: '2026-05-01', leftDate: '2026-06-01' }), // hired and gone within 90 days
      P(3, { hireDate: '2026-04-01' }), // hired, stayed
      P(4, { hireDate: '2026-11-20', role: 'trainee' }), // too new to count
      P(5, { hireDate: '2026-06-01', role: 'trainee' }), // Trainee past 90 days
      P(6, { hireDate: '2025-01-01', role: 'barista' }), // Barista past 6 months
    ]
    const changes = [{ userId: 1, fromRole: 'animal', toRole: 'shift_leader', date: '2026-07-01' }]
    const [r] = managerRows(stint, people, changes, '2026-01-01', today, today)
    expect(r.growth.leaders).toBe(1)
    expect(r.growth.hires).toBe(5)
    expect(r.growth.hiresCounted).toBe(4) // P4 hired under 90 days ago
    expect(r.growth.hiresLeftEarly).toBe(1)
    expect(r.growth.stalledTrainees).toBe(1)
    expect(r.growth.stalledBaristas).toBe(2) // P3 and P6; P2 left
  })

  it("doesn't count a new hire who left before others hired that day could be judged", () => {
    const people = [P(1, { hireDate: '2026-11-01', leftDate: '2026-11-20' }), P(2, { hireDate: '2026-11-01' })]
    expect(managerRows(stint, people, [], '2026-09-10', today, today)[0].growth).toMatchObject({ hires: 2, hiresCounted: 0, hiresLeftEarly: 0 })
  })

  it('counts turnover one way everywhere', () => {
    const people = [1, 2, 3, 4].map((id) => P(id, {})).concat(P(5, { leftDate: '2026-07-01' }), P(6, { access: 'manager', leftDate: '2026-07-01' }))
    const [r] = managerRows([{ ...stint[0], userId: 0 }], people, [], '2026-01-01', today, today)
    expect(storeTurnover(people, 1, '2026-01-01', today)).toBeCloseTo(r.turnover.annualRate!, 6)
    expect(storeTurnover(people.slice(0, 2), 1, '2026-01-01', today)).toBeNull()
  })

  it('training phase times and retakes from the tracker', () => {
    const people = [P(1, { role: 'barista' })]
    const training = [
      { userId: 1, kind: 'shift', item: 'hot_bar_1', result: 'done', date: '2026-03-01' },
      { userId: 1, kind: 'test', item: 'hot_bar', result: 'retake', date: '2026-03-05' },
      { userId: 1, kind: 'test', item: 'hot_bar', result: 'passed', date: '2026-03-07' },
      { userId: 1, kind: 'phase1', item: 'phase1', result: 'passed', date: '2026-03-21' },
      { userId: 1, kind: 'phase2', item: 'phase2', result: 'ready', date: '2026-04-25' },
    ]
    const [r] = managerRows(stint, people, [], '2026-01-01', today, today, training)
    expect(r.growth.phase1MedianDays).toBe(20)
    expect(r.growth.phase2MedianDays).toBe(35)
    expect(r.growth).toMatchObject({ testsTaken: 2, retakes: 1, notFit: 0 })
  })
})
