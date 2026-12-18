import { describe, expect, it } from 'vitest'
import { compareRange, parseRange, presetRange, rangeName, yearEarlier } from '../shared/reportRange'

// Thursday, Dec 17, 2026
const today = '2026-12-17'

describe('report date presets', () => {
  it('week presets are whole Mon–Sat weeks ending last Saturday', () => {
    expect(presetRange('last-week', today)).toEqual({ from: '2026-12-07', to: '2026-12-12' })
    expect(presetRange('last-4', today)).toEqual({ from: '2026-11-16', to: '2026-12-12' })
    expect(presetRange('last-13', today)).toEqual({ from: '2026-09-14', to: '2026-12-12' })
  })
  it('quarters and years use the calendar', () => {
    expect(presetRange('last-quarter', today)).toEqual({ from: '2026-07-01', to: '2026-09-30' })
    expect(presetRange('this-quarter', today)).toEqual({ from: '2026-10-01', to: '2026-12-16' })
    expect(presetRange('ytd', today)).toEqual({ from: '2026-01-01', to: '2026-12-16' })
    expect(presetRange('last-year', today)).toEqual({ from: '2025-01-01', to: '2025-12-31' })
    expect(presetRange('last-quarter', '2026-02-10')).toEqual({ from: '2025-10-01', to: '2025-12-31' })
  })
  it('a period starting today still has a day', () => {
    expect(presetRange('this-quarter', '2026-10-01')).toEqual({ from: '2026-10-01', to: '2026-10-01' })
  })
})

describe('compare periods', () => {
  it('the period before keeps weekdays lined up for weeks', () => {
    expect(compareRange('previous', 'last-13', presetRange('last-13', today))).toEqual({ from: '2026-06-15', to: '2026-09-12' })
    expect(compareRange('previous', 'last-week', presetRange('last-week', today))).toEqual({ from: '2026-11-30', to: '2026-12-05' })
  })
  it('the quarter before, cut to the same length when this quarter is unfinished', () => {
    expect(compareRange('previous', 'last-quarter', { from: '2026-07-01', to: '2026-09-30' })).toEqual({ from: '2026-04-01', to: '2026-06-30' })
    expect(compareRange('previous', 'this-quarter', { from: '2026-10-01', to: '2026-12-16' })).toEqual({ from: '2026-07-01', to: '2026-09-15' })
  })
  it('same time last year: 52 weeks back for weeks, the calendar date for quarters', () => {
    expect(compareRange('last-year', 'last-week', { from: '2026-12-07', to: '2026-12-12' })).toEqual({ from: '2025-12-08', to: '2025-12-13' })
    expect(compareRange('last-year', 'last-quarter', { from: '2026-07-01', to: '2026-09-30' })).toEqual({ from: '2025-07-01', to: '2025-09-30' })
    expect(compareRange('previous', 'ytd', { from: '2026-01-01', to: '2026-12-16' })).toEqual({ from: '2025-01-01', to: '2025-12-16' })
    expect(yearEarlier('2028-02-29')).toBe('2027-02-28')
  })
  it('custom compare dates are used as given', () => {
    expect(compareRange('custom', 'last-quarter', { from: '2026-07-01', to: '2026-09-30' }, { from: '2026-01-01', to: '2026-03-31' })).toEqual({ from: '2026-01-01', to: '2026-03-31' })
  })
})

describe('period names', () => {
  it('names quarters, years and weeks', () => {
    expect(rangeName({ from: '2026-07-01', to: '2026-09-30' })).toBe('Q3 2026')
    expect(rangeName({ from: '2025-01-01', to: '2025-12-31' })).toBe('2025')
    expect(rangeName({ from: '2026-12-07', to: '2026-12-12' })).toBe('Week of Dec 7, 2026')
    expect(rangeName({ from: '2026-09-14', to: '2026-12-12' })).toBe('Sep 14 – Dec 12, 2026')
    expect(rangeName({ from: '2025-12-01', to: '2026-01-10' })).toBe('Dec 1, 2025 – Jan 10, 2026')
  })
})

describe('checking dates from the screen', () => {
  it('blank means the usual period', () => expect(parseRange(undefined, undefined, today)).toBeNull())
  it('refuses bad or too long periods', () => {
    expect(() => parseRange('2026-12-10', '2026-12-01', today)).toThrow()
    expect(() => parseRange('2024-01-01', '2026-01-01', today)).toThrow()
    expect(() => parseRange('2026-13-01', '2026-12-01', today)).toThrow()
    expect(() => parseRange('2027-01-01', '2027-01-05', today)).toThrow()
  })
  it('cuts an end date in the future to today', () => expect(parseRange('2026-12-01', '2026-12-31', today)).toEqual({ from: '2026-12-01', to: today }))
})
