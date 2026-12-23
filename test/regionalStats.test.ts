import { describe, expect, it } from 'vitest'
import { median, monthsIn, regionalRecs, regionalRow, type RegionalInput } from '../shared/regionalStats'

const base: RegionalInput = { shopIds: [1, 2], shopScores: [80, null], evaluations: [], raises: [], adminWeeks: [], scheduleWeeks: 0, schedulesLate: 0, payPeriods: 0, payrollLate: 0, left: 0, leftEarly: 0, hired: 0, bench: 0 }
const range = { from: '2026-10-01', to: '2026-12-31' }
const DAY = 86_400_000

describe('regional manager report', () => {
  it('counts the months a period touches, up to today', () => {
    expect(monthsIn(range, '2026-12-21')).toEqual(['2026-10', '2026-11'])
    expect(monthsIn({ from: '2026-12-01', to: '2026-12-31' }, '2026-12-21')).toEqual([])
    expect(monthsIn({ from: '2026-09-21', to: '2026-12-19' }, '2026-12-21')).toEqual(['2026-09', '2026-10', '2026-11'])
    expect(monthsIn(range, '2027-01-05')).toEqual(['2026-10', '2026-11', '2026-12'])
  })
  it('expects one evaluation per shop per month; a second visit the same month does not count twice', () => {
    const r = regionalRow({ ...base, evaluations: [
      { storeId: 1, visitDate: '2026-10-05', byThem: true },
      { storeId: 1, visitDate: '2026-10-20', byThem: false },
      { storeId: 2, visitDate: '2026-11-03', byThem: true },
    ] }, range, '2026-12-21', 0)
    expect(r.evaluations).toEqual({ done: 2, expected: 4, pct: 2 / 4, byThem: 2 })
  })
  it('expects nothing of a shop before it was on Crew', () => {
    const r = regionalRow({ ...base, evaluationDue: (id, m) => id === 1 && m >= '2026-11' }, range, '2026-12-21', 0)
    expect(r.evaluations).toMatchObject({ done: 0, expected: 1 })
    expect(regionalRow({ ...base, evaluationDue: () => false }, range, '2026-12-21', 0).evaluations.pct).toBeNull()
  })
  it('averages only graded shops', () => {
    expect(regionalRow(base, range, '2026-12-21', 0).grade).toBe(80)
  })
  it('measures how long raise requests wait', () => {
    const now = Date.parse('2026-12-21T12:00:00Z')
    const r = regionalRow({ ...base, raises: [
      { createdAt: now - 10 * DAY, decidedAt: now - 8 * DAY, status: 'approved' },
      { createdAt: now - 10 * DAY, decidedAt: now - 6 * DAY, status: 'denied' },
      { createdAt: now - 9 * DAY, decidedAt: null, status: 'pending' },
    ] }, range, '2026-12-21', now)
    expect(r.raises).toEqual({ decided: 2, medianDays: 3, waiting: 1, oldestDays: 9 })
  })
  it('recommends from the numbers', () => {
    const r = regionalRow({ ...base, evaluations: [{ storeId: 1, visitDate: '2026-11-02', byThem: true }] }, range, '2026-12-21', 0)
    expect(regionalRecs([{ name: 'Nathan', row: r }])[0]).toEqual({ store: 'Nathan', text: expect.stringContaining('Evaluated 1 of 4 shop-months (25%)') })
  })
  it('median', () => {
    expect(median([])).toBeNull()
    expect(median([3, 1, 2])).toBe(2)
    expect(median([4, 1, 2, 3])).toBe(2.5)
  })
})
