import { describe, expect, it } from 'vitest'
import { finishTimeWindow, hqPersonStatus, periodForPayday } from '../shared/payroll'
import { DEFAULT_SETTINGS } from '../shared/constants'

const s = DEFAULT_SETTINGS.payroll
const p = periodForPayday('2027-01-22', s) // Jan 4 – 17, due Tue Jan 19 12 PM

describe('HQ: finish your time', () => {
  it('shows from the Monday after the period until the deadline, then past until payday', () => {
    expect(p.start).toBe('2027-01-04')
    expect(p.deadlineDate).toBe('2027-01-19')
    expect(finishTimeWindow(p, '2027-01-17', 600, s)).toBeNull()
    expect(finishTimeWindow(p, '2027-01-18', 600, s)).toBe('open')
    expect(finishTimeWindow(p, '2027-01-19', 11 * 60, s)).toBe('open')
    expect(finishTimeWindow(p, '2027-01-19', 12 * 60, s)).toBe('past')
    expect(finishTimeWindow(p, '2027-01-22', 600, s)).toBe('past')
    expect(finishTimeWindow(p, '2027-01-23', 600, s)).toBeNull()
  })
})

describe('HQ: each person for the approver', () => {
  const w = (workedMinutes: number, approved = false, needsFix = false) => ({ workedMinutes, approved, needsFix })
  it('a missing clock-out comes first, then ready, then approved', () => {
    expect(hqPersonStatus([w(600, true), w(300, false, true)])).toBe('missing')
    expect(hqPersonStatus([w(600, true), w(300)])).toBe('ready')
    expect(hqPersonStatus([w(600, true), w(0)])).toBe('approved')
    expect(hqPersonStatus([w(0), w(0)])).toBe('no_hours')
  })
})
