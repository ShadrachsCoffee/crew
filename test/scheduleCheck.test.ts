import { describe, expect, it } from 'vitest'
import { scheduleIssues, type CheckInput } from '../shared/scheduleCheck'
import { dayHours } from '../shared/calendar'
import { weekDays } from '../shared/dates'
import type { Availability } from '../shared/availability'

const WEEK = '2027-01-04'
const days = weekDays(WEEK)
const regular = [0, 1, 2, 3, 4, 5].map(() => ({ isOpen: true, openMin: 6 * 60, closeMin: 18 * 60 }))
const avail: Availability = { days: [0, 1, 2, 3, 4, 5].map(() => ({ on: true, windows: [{ from: 5 * 60, to: 14 * 60 }], maxMinutes: 8 * 60 })), weekMinutes: 30 * 60 }
const shift = (id: number, userId: number, date: string, s: number, e: number, position = 'window') => ({ id, userId, date, startMin: s * 60, endMin: e * 60, segments: [{ position, minutes: (e - s) * 60 }] })
const input = (o: Partial<CheckInput> = {}): CheckInput => ({
  days,
  today: WEEK,
  positions: ['window'],
  people: [{ id: 1, name: 'Ann Lee', firstName: 'Ann' }, { id: 2, name: 'Bo Ray', firstName: 'Bo' }],
  shifts: days.map((d, i) => shift(i + 1, 1, d, 6, 12)),
  timeOff: [],
  availability: { 1: avail, 2: avail },
  dayHours: Object.fromEntries(days.map((d) => [d, dayHours(d, regular, [])])),
  hoursLimits: { minutesBeforeOpen: 60, minutesAfterClose: 60 },
  overtimeMinutes: 40 * 60,
  ...o,
})

describe('check before publishing', () => {
  it('a clean week has nothing to look at', () => {
    expect(scheduleIssues(input())).toEqual([])
  })
  it('finds short shifts, long days, outside availability, asked-off days, overtime and uncovered positions', () => {
    const shifts = [
      ...days.slice(1).map((d, i) => shift(i + 1, 1, d, 6, 12)), // Monday has nobody on Window
      shift(20, 2, days[1], 6, 8), // short
      shift(21, 2, days[1], 9, 16), // 9 h that day, and past 2 PM availability
      shift(22, 2, days[2], 6, 12),
      shift(23, 1, days[3], 14, 17), // Ann: 9 h that day, outside availability; 33 h in the week
    ]
    const r = scheduleIssues(input({ shifts, overtimeMinutes: 32 * 60, timeOff: [{ userId: 2, startDate: days[2], endDate: days[2], status: 'pending' }] }))
    const kinds = r.map((x) => x.kind)
    expect(kinds).toContain('uncovered')
    expect(kinds).toContain('short')
    expect(kinds.filter((k) => k === 'long_day').length).toBe(2)
    expect(kinds).toContain('availability')
    expect(kinds).toContain('asked_off')
    expect(r.find((x) => x.kind === 'overtime')!.text).toBe('Ann Lee: 33h this week, over 32h')
  })
})
