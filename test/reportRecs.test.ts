import { describe, expect, it } from 'vitest'
import { managerRecs, orderRecs, type ManagerRecRow, type OrderRecRow, topReportRecs } from '../shared/reportRecs'

const mrow = (store: string, o: { days?: number | null; grads?: number; rate?: number | null; left?: number; early?: [number, number]; stalled?: [number, number] } = {}): ManagerRecRow => ({
  store,
  trainee: { medianDays: o.days ?? 44, graduated: o.grads ?? 8 },
  turnover: { annualRate: o.rate ?? 0.5, avgTeam: 12, left: o.left ?? 5 },
  growth: { hiresLeftEarly: o.early?.[0] ?? 1, hiresCounted: o.early?.[1] ?? 10, stalledTrainees: o.stalled?.[0] ?? 0, stalledBaristas: o.stalled?.[1] ?? 0 },
})
const avg = { traineeMedianDays: 44, annualRate: 0.5, hiresLeftEarly: 10, hiresCounted: 100 }

describe('Manager report recommendations', () => {
  it('names shops well behind the average, with the numbers', () => {
    const r = managerRecs([mrow('Hilltop', { days: 60 }), mrow('Oxford')], avg)
    expect(r).toHaveLength(1)
    expect(r[0].store).toBe('Hilltop')
    expect(r[0].text).toContain('60 days')
    expect(r[0].text).toContain('44 across your shops')
  })
  it('leaves out small gaps and small samples', () => {
    expect(managerRecs([mrow('A', { days: 50 }), mrow('B', { days: 90, grads: 2 })], avg)).toEqual([])
  })
  it('flags early losses, turnover and stalled people; at most 3', () => {
    const r = managerRecs([mrow('A', { days: 70, early: [4, 8], rate: 0.9, stalled: [2, 2] })], avg)
    expect(r).toHaveLength(3)
  })
  it('compares with the earlier period', () => {
    const names = { now: 'Q3 2026', before: 'Q2 2026' }
    const r = managerRecs([mrow('A', { days: 50 })], { ...avg, traineeMedianDays: 48 }, { rows: [mrow('A', { days: 30 })], names })
    expect(r[0].text).toContain('in Q3 2026, up from 30 in Q2 2026')
  })
})

const orow = (store: string, o: Partial<OrderRecRow> = {}): OrderRecRow => ({ store, deliveries: 17, onTime: 17, late: 0, none: 0, onTimeRate: 1, avgMinutesLate: null, ...o })

describe('Order report recommendations', () => {
  it('flags shops often late', () => {
    const r = orderRecs([orow('Hilltop', { onTime: 10, late: 7, onTimeRate: 10 / 17, avgMinutesLate: 291 }), orow('Oxford')])
    expect(r).toHaveLength(1)
    expect(r[0].text).toContain('7 of 17 orders were sent late, about 4.9 hours late')
  })
  it('flags skipped deliveries', () => {
    expect(orderRecs([orow('A', { onTime: 14, none: 3 })])[0].text).toContain('3 of 17 deliveries')
  })
  it('compares with the earlier period', () => {
    const r = orderRecs([orow('A', { onTime: 14, late: 3, onTimeRate: 14 / 17, before: { onTime: 17, late: 0, onTimeRate: 1 } })], { now: 'Q3 2026', before: 'Q2 2026' })
    expect(r[0].text).toContain('from 100% in Q2 2026 to 82.4% in Q3 2026')
  })
})

import { callouts, followThroughRecs, worstDay } from '../shared/reportRecs'

describe('follow-through and call-outs', () => {
  it('flags raise checks mostly waited on', () => {
    const r = followThroughRecs([{ store: 'A', reviews: 2, coaching: 1, warnings: 0, raiseDecided: 1, raiseWaited: 4, followUpsDone: 10, followUpsOnTime: 9 }])
    expect(r[0].text).toContain('4 of 5 raise checks were put off')
  })
  it('finds a weekday with twice the usual no clock-ins', () => {
    const shifts = [0, 1, 2, 3, 4, 5].flatMap((weekday) => Array.from({ length: 20 }, () => ({ date: '', weekday, startMin: 360, checked: true })))
    const flags = [...Array(5).fill({ weekday: 0, kind: 'no_show' }), { weekday: 2, kind: 'no_show' }, { weekday: 3, kind: 'no_show' }]
    const c = callouts(shifts, flags, [])
    expect(worstDay(c.rows)?.weekday).toBe(0)
    expect(c.parts.find((p) => p.part === 'open')?.shifts).toBe(120)
  })
})

describe('the same advice at several shops', () => {
  it('is one line naming the other shops', () => {
    const r = (store: string, key: string, priority: number) => ({ store, key, priority, text: `${store} ${key}` })
    const top = topReportRecs([r('A', 'x', 1), r('B', 'x', 3), r('C', 'x', 2), r('A', 'y', 1.5)])
    expect(top.map((t) => [t.store, t.key, t.alsoAt])).toEqual([['B', 'x', ['C', 'A']], ['A', 'y', undefined]])
  })
})
