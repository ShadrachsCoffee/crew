import { describe, expect, it } from 'vitest'
import { rankCandidates, type CandidateInput } from '../shared/candidates'
import type { Availability } from '../shared/availability'

const days = (from: number, to: number): Availability => ({ days: [0, 1, 2, 3, 4, 5].map(() => ({ on: true, windows: [{ from: from * 60, to: to * 60 }], maxMinutes: 8 * 60 })), weekMinutes: 30 * 60 })
const person = (id: number, name: string) => ({ id, name, firstName: name, role: 'barista' as const })
const base = (o: Partial<CandidateInput> = {}): CandidateInput => ({
  people: [person(1, 'Ann'), person(2, 'Bo'), person(3, 'Cy'), person(4, 'Di')],
  shifts: [],
  timeOff: [],
  availability: { 1: days(5, 22), 2: days(13, 22), 3: days(5, 22), 4: days(5, 22) },
  preferences: {},
  overtimeMinutes: 40 * 60,
  date: '2027-01-04',
  startMin: 7 * 60,
  endMin: 11 * 60,
  position: 'hot_bar',
  ...o,
})

describe('who can work this', () => {
  it('puts good fits first, then warnings, then people who can’t', () => {
    const r = rankCandidates(base({ timeOff: [{ userId: 3, startDate: '2027-01-04', endDate: '2027-01-04', status: 'approved' }] }))
    expect(r.map((c) => [c.name, c.fit])).toEqual([
      ['Ann', 'good'],
      ['Di', 'good'],
      ['Bo', 'warn'],
      ['Cy', 'blocked'],
    ])
    expect(r.find((c) => c.name === 'Bo')!.notes.some((n) => n.text.startsWith('Outside availability'))).toBe(true)
  })

  it('favors people under their wanted hours and their favorite position', () => {
    const shifts = [0, 1, 2, 3].map((i) => ({ id: 10 + i, userId: 1, date: `2027-01-0${5 + i}`, startMin: 6 * 60, endMin: 13 * 60 }))
    const r = rankCandidates(base({ shifts, preferences: { 4: { positions: { window: 'ok', hot_bar: 'like', middle: 'ok', line_buster: 'ok', floater: 'ok' }, time: 'any' } } }))
    expect(r[0].name).toBe('Di')
    expect(r[0].notes.some((n) => n.text === 'Favorite: Hot Bar')).toBe(true)
  })

  it('blocks overlaps, allows a second shift that day, and warns past 8 hours or 40 a week', () => {
    const shifts = [
      { id: 1, userId: 1, date: '2027-01-04', startMin: 9 * 60, endMin: 12 * 60 },
      { id: 2, userId: 4, date: '2027-01-04', startMin: 12 * 60, endMin: 17 * 60 },
    ]
    const r = rankCandidates(base({ shifts }))
    expect(r.find((c) => c.name === 'Ann')!.fit).toBe('blocked')
    const di = r.find((c) => c.name === 'Di')!
    expect(di.fit).toBe('warn') // 5h + 4h = 9h that day
    expect(di.notes.map((n) => n.text)).toContain('9h that day')
    // Editing Ann's own shift doesn't count it against her
    expect(rankCandidates(base({ shifts, ignoreShiftId: 1 })).find((c) => c.name === 'Ann')!.fit).toBe('good')
  })
})
