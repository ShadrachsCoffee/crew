import { describe, expect, it } from 'vitest'
import { birthdayIn, birthdaysOn, birthdayText, parseBirthday } from '../shared/birthdays'
import { weekDays } from '../shared/dates'

describe('birthdays', () => {
  it('keeps month and day only, and rejects days a month never has', () => {
    expect(parseBirthday('03-07')).toBe('03-07')
    expect(parseBirthday(' 02-29 ')).toBe('02-29')
    expect(parseBirthday('02-30')).toBeNull()
    expect(parseBirthday('04-31')).toBeNull()
    expect(parseBirthday('13-01')).toBeNull()
    expect(parseBirthday('1990-03-07')).toBeNull()
    expect(parseBirthday(307)).toBeNull()
  })

  it('celebrates Feb 29 birthdays on Feb 28 outside leap years', () => {
    expect(birthdayIn('02-29', 2027)).toBe('2027-02-28')
    expect(birthdayIn('02-29', 2028)).toBe('2028-02-29')
    expect(birthdayIn('12-17', 2026)).toBe('2026-12-17')
  })

  it("finds the week's birthdays, and moves a Sunday birthday to Saturday", () => {
    const days = weekDays('2026-12-14') // Mon Dec 14 – Sat Dec 19
    const people = [
      { id: 1, birthday: '12-17' },
      { id: 2, birthday: '12-20' }, // Sunday: shown Saturday
      { id: 3, birthday: '12-13' }, // the Sunday before: last week
      { id: 4, birthday: null },
      { id: 5, birthday: '06-01' },
    ]
    expect(birthdaysOn(people, days).map((b) => [b.date, b.person.id])).toEqual([
      ['2026-12-17', 1],
      ['2026-12-19', 2],
    ])
  })

  it('handles a week across New Year', () => {
    const days = weekDays('2026-12-28') // Mon Dec 28 – Sat Jan 2
    expect(birthdaysOn([{ birthday: '01-01' }, { birthday: '01-03' }], days).map((b) => b.date)).toEqual(['2027-01-01', '2027-01-02'])
  })

  it('reads as a date', () => {
    expect(birthdayText('03-07')).toBe('March 7')
  })
})
