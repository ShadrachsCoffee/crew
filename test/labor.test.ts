import { describe, expect, it } from 'vitest'
import { laborRecs, leaks, overtime, payByRole, raiseCost, shortOfWanted, wholeWeeks, type LaborShop } from '../shared/labor'
import { totals, wagesOverTime, type ClockSpan } from '../shared/storeData'
import { addDays } from '../shared/dates'
import { shareOvertime } from '../shared/rules'
import { DEFAULT_SETTINGS } from '../shared/constants'

const span = (userId: number, date: string, inMin: number, outMin: number): ClockSpan => ({ userId, date, inMin, outMin })
const wages = new Map([
  [1, 1200],
  [2, 1500],
])

describe('schedule vs actual', () => {
  it('counts early, late and unscheduled time beyond 5 minutes, at each wage', () => {
    const l = leaks(
      [span(1, '2026-12-07', 350, 840), span(2, '2026-12-07', 600, 900), span(2, '2026-12-08', 600, 720)],
      [
        { userId: 1, date: '2026-12-07', startMin: 360, endMin: 840 }, // 10 early, on time out
        { userId: 2, date: '2026-12-07', startMin: 597, endMin: 870 }, // 3 late in (ignored), 30 late out
      ],
      wages,
      '2026-12-07',
      '2026-12-12',
    )
    expect(l.earlyMin).toBe(10)
    expect(l.lateMin).toBe(30)
    expect(l.unscheduledMin).toBe(120) // user 2 on the 8th, no shift
    expect(l.extraCents).toBe(200 + 3750)
    expect(l.people[0]).toEqual({ userId: 2, minutes: 150, cents: 3750 })
  })
  it('only counts scheduled hours on days with timecards', () => {
    const l = leaks([span(1, '2026-12-07', 360, 840)], [{ userId: 1, date: '2026-12-07', startMin: 360, endMin: 840 }, { userId: 1, date: '2026-12-09', startMin: 360, endMin: 840 }], wages, '2026-12-07', '2026-12-12')
    expect(l.scheduledMin).toBe(480)
  })
})

describe('overtime', () => {
  it('counts hours over 40 in whole Mon–Sun weeks at 1.5×', () => {
    const days = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11']
    const o = overtime(
      days.map((d) => span(1, d, 300, 840)), // 9 hours × 5 = 45
      wages,
      '2026-12-07',
      '2026-12-12',
    )
    expect(o.minutes).toBe(300)
    expect(o.cents).toBe(Math.round(5 * 1200 * 1.5))
    expect(overtime(days.map((d) => span(1, d, 300, 840)), wages, '2026-12-08', '2026-12-12').minutes).toBe(0) // week cut off
  })
})

describe('working at two shops', () => {
  const days = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10']
  it('counts both shops toward 40 hours', () => {
    const here = days.map((d) => span(1, d, 360, 840)) // 32 hours
    const away = [span(1, '2026-12-11', 360, 960)] // 10 hours
    expect(overtime(here, wages, '2026-12-07', '2026-12-12').minutes).toBe(0)
    expect(overtime(here, wages, '2026-12-07', '2026-12-12', away).minutes).toBe(120)
  })
  it("shares a week's overtime so the shops add up to it once", () => {
    const h = [{ storeId: 1, minutes: 32 * 60 }, { storeId: 2, minutes: 10 * 60 }]
    expect(shareOvertime(h, 1, 1, DEFAULT_SETTINGS)).toBe(120)
    expect(shareOvertime(h, 1, 2, DEFAULT_SETTINGS)).toBe(0)
    expect(shareOvertime([{ storeId: 1, minutes: 60 }, { storeId: 2, minutes: 45 * 60 }], 1, 1, DEFAULT_SETTINGS)).toBe(60)
    expect(shareOvertime([{ storeId: 1, minutes: 60 }, { storeId: 2, minutes: 45 * 60 }], 1, 2, DEFAULT_SETTINGS)).toBe(300)
  })
})

describe('wages at the time', () => {
  it('costs hours before a raise at the old wage', () => {
    const w = wagesOverTime(new Map([[1, 1500]]), [{ userId: 1, date: '2026-12-09', fromCents: 1200 }, { userId: 1, date: '2026-10-01', fromCents: 1000 }])
    expect([w.get(1, '2026-09-01'), w.get(1, '2026-11-01'), w.get(1, '2026-12-09'), w.get(1)]).toEqual([1000, 1200, 1500, 1500])
    const clock = [span(1, '2026-12-08', 360, 420), span(1, '2026-12-09', 360, 420)]
    expect(totals([], [], clock, w, '2026-12-07', '2026-12-12').laborCostCents).toBe(2700)
  })
})

describe('hours against what people want', () => {
  it('lists people under 75% of their wanted hours', () => {
const mon = ['2026-12-07', '2026-12-14']
    // Someone else working every day makes both weeks whole.
    const clock = [...mon.flatMap((m) => [0, 1, 2, 3, 4].map((i) => span(4, addDays(m, i), 0, 60))), ...mon.flatMap((m) => [span(1, m, 360, 600), span(2, m, 0, 1200)])]
    const r = shortOfWanted(clock, new Map([[1, 1200], [2, 1200], [3, 300]]), new Set([1, 2, 3]), '2026-12-07', '2026-12-19')
    expect(r).toEqual([{ userId: 1, wantedMin: 1200, gotMin: 240 }])
  })
})

describe('pay and raises', () => {
  it('compares pay by role with the role wage', () => {
    const p = payByRole([{ role: 'barista', wageCents: 1100 }, { role: 'barista', wageCents: 1300 }, { role: 'trainee', wageCents: 1000 }], { barista: 1200 })
    expect(p.find((x) => x.role === 'barista')).toMatchObject({ people: 2, avgCents: 1200, belowRoleWage: 1 })
  })
  it('totals what raises add in a year', () => {
    const r = raiseCost([{ userId: 1, date: '2026-12-01', fromCents: 1000, toCents: 1100, promotion: true }], new Map([[1, 1200]]))
    expect(r).toEqual({ count: 1, promotions: 1, avgPct: 10, yearlyCents: 100 * 20 * 52 })
  })
})

describe('labor recommendations', () => {
  it('names off-schedule labor and overtime with their numbers', () => {
    const shop: LaborShop = { store: 'Hilltop', leaks: { scheduledMin: 0, clockedMin: 0, earlyMin: 600, lateMin: 1200, unscheduledMin: 0, extraCents: 400_00, days: 20, people: [] }, overtime: { minutes: 600, cents: 180_00, people: [{ userId: 1, weeks: 2, minutes: 600, cents: 180_00 }] }, short: 0, laborCostCents: 5_000_00, pay: [] }
    const r = laborRecs([shop], 'Q3 2026')
    expect(r[0].text).toContain('$400 of labor in Q3 2026')
    expect(r[1].text).toContain('10 hours of overtime cost about $180')
  })
})

describe('short of hours, new hires', () => {
  it('counts only weeks since the hire date', () => {
    const c = ['2026-11-30', '2026-12-07', '2026-12-14'].map((d) => ({ userId: 9, date: d, inMin: 360, outMin: 360 + 800 }))
    const filler = ['2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14'].flatMap((d) => [0, 1, 2, 3, 4].map((i) => ({ userId: 8, date: addDays(d, i), inMin: 360, outMin: 420 })))
    const all = [...c, ...filler]
    expect(shortOfWanted(all, new Map([[9, 900]]), new Set([9]), '2026-11-23', '2026-12-19')).toHaveLength(1)
    expect(shortOfWanted(all, new Map([[9, 900]]), new Set([9]), '2026-11-23', '2026-12-19', new Map([[9, '2026-11-30']]))).toHaveLength(0)
  })
  it('leaves out weeks the feed only has part of', () => {
    const whole = ['2026-12-07', '2026-12-14'].flatMap((d) => [0, 1, 2, 3, 4].map((i) => span(1, addDays(d, i), 360, 600)))
    const part = [span(1, '2026-12-21', 360, 480), span(1, '2026-12-22', 360, 480)]
    expect(wholeWeeks([...whole, ...part], '2026-12-07', '2026-12-26')).toEqual(['2026-12-07', '2026-12-14'])
    // 20 hours a week in the whole weeks: not short, though the 2-day week would drag the average down.
    expect(shortOfWanted([...whole, ...part], new Map([[1, 1500]]), new Set([1]), '2026-12-07', '2026-12-26')).toEqual([])
  })
})
