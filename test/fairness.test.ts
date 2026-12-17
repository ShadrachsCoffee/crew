import { describe, expect, it } from 'vitest'
import { fairnessAverage, fairnessCounts } from '../shared/fairness'

const s = (userId: number, date: string, a: number, b: number) => ({ userId, date, startMin: a * 60, endMin: b * 60 })

describe('fairness counts', () => {
  it('counts opens and closes against each day’s own shifts, and Saturdays once per day', () => {
    const shifts = [
      s(1, '2027-01-04', 5.5, 13.5), // opens Monday
      s(2, '2027-01-04', 10, 18.5), // closes Monday
      s(3, '2027-01-04', 7, 11),
      s(1, '2027-01-09', 6.5, 14.5), // Saturday open
      s(2, '2027-01-09', 9, 17.5), // Saturday close
      s(2, '2027-01-09', 6.5, 8), // a second Saturday shift doesn't count twice
    ]
    const c = fairnessCounts(shifts)
    expect(c.get(1)).toEqual({ opens: 2, closes: 0, saturdays: 1 })
    expect(c.get(2)).toEqual({ opens: 1, closes: 2, saturdays: 1 })
    expect(c.get(3)).toEqual({ opens: 0, closes: 0, saturdays: 0 })
    expect(fairnessAverage(c).closes).toBeCloseTo(2 / 3)
  })
})
