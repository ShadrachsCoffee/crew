import { describe, expect, it } from 'vitest'
import { zonedToUtc } from '../shared/dates'
import { analyzeOptionGroups, groupsFrom, type DrinkMix } from '../shared/touchpointReports'
import { feedDates, feedShifts, hashOf, matchEmployees, suggestFromOtherShops, type FeedEmployee, type FeedTimecard } from '../shared/touchpointFeed'

// Made-up people and IDs only: real Touchpoint data must never be committed (the repo is public).
const TZ = 'America/Chicago'
const at = (date: string, min: number) => zonedToUtc(date, min, TZ) / 1000
const EMP: FeedEmployee[] = [
  { employeeId: 'zz~a', firstName: 'Jordan', lastName: 'Sample' },
  { employeeId: 'zz~b', firstName: 'Riley', lastName: 'Example' },
  { employeeId: 'zz~c', firstName: 'Casey', lastName: 'Test' },
]
const card = (id: string, emp: string, date: string, inMin: number, out: number | null, outDate = date, role = 'Barista'): FeedTimecard => ({
  timecardId: id,
  employeeId: emp,
  role,
  businessDate: date,
  clockIn: at(date, inMin),
  clockOut: out == null ? null : at(outDate, out),
})

describe('Touchpoint feed: timecards', () => {
  const cards = [
    card('1', 'zz~a', '2026-12-07', 330, 810),
    card('2', 'zz~b', '2026-12-07', 360, 365, '2026-12-07', 'Shift Leader'), // 5 minutes: duplicate
    card('3', 'zz~c', '2026-12-07', 720, 360, '2026-12-08', 'Training Mode'), // ends the next day: missed clock-out
    card('4', 'zz~b', '2026-12-08', 300, null, '2026-12-08', 'Shift Leader'), // still on the clock
  ]
  const r = feedShifts(cards, EMP, TZ)

  it('turns timecards into shifts with names and roles', () => {
    expect(r.shifts.map((s) => [s.timecardId, s.name, s.role, s.minutes, s.outMs != null])).toEqual([
      ['1', 'Jordan Sample', 'barista', 480, true],
      ['3', 'Casey Test', 'trainee', 0, false],
      ['4', 'Riley Example', 'shift_leader', 0, false],
    ])
    expect(r.shifts[0].inMs).toBe(at('2026-12-07', 330) * 1000)
  })
  it('skips duplicates and flags missed clock-outs', () => {
    expect(r.duplicates).toBe(1)
    expect(r.flags).toHaveLength(1)
    expect(r.flags[0]).toMatchObject({ name: 'Casey Test', date: '2026-12-07' })
    expect(r.flags[0].text).toMatch(/missed clock-out/)
    expect(r.shifts.find((s) => s.timecardId === '3')!.missedOut).toBe(true)
  })
})

describe('Touchpoint feed: matching people', () => {
  const people = [
    { id: 1, firstName: 'Jordan', lastName: 'Sample', touchpointName: null, touchpointEmployeeId: null },
    { id: 2, firstName: 'Riley', lastName: 'Other', touchpointName: 'Riley Example', touchpointEmployeeId: null },
    { id: 3, firstName: 'Pat', lastName: 'Known', touchpointName: null, touchpointEmployeeId: 'zz~c' },
  ]
  it('uses the remembered ID, then a unique name, and remembers new name matches', () => {
    const m = matchEmployees(['zz~a', 'zz~b', 'zz~c', 'zz~d'], EMP, people)
    expect(Object.fromEntries(m.match)).toEqual({ 'zz~a': 1, 'zz~b': 2, 'zz~c': 3 })
    expect(m.learned).toEqual([
      { employeeId: 'zz~a', userId: 1 },
      { employeeId: 'zz~b', userId: 2 },
    ])
    expect(m.unmatched).toEqual(['zz~d'])
  })
  it("doesn't guess between two people with the same name", () => {
    const twins = [
      { id: 1, firstName: 'Jordan', lastName: 'Sample', touchpointName: null, touchpointEmployeeId: null },
      { id: 4, firstName: 'Jordan', lastName: 'Sample', touchpointName: null, touchpointEmployeeId: null },
    ]
    expect(matchEmployees(['zz~a'], EMP, twins).unmatched).toEqual(['zz~a'])
  })
})

describe('Touchpoint feed: people at more than one shop', () => {
  const moved = { id: 1, firstName: 'Jordan', lastName: 'Sample', touchpointName: null, touchpointEmployeeId: 'yy~old' }
  it('counts someone from another shop once they are matched here', () => {
    expect(Object.fromEntries(matchEmployees(['zz~b'], EMP, [], new Map([['zz~b', 7]])).match)).toEqual({ 'zz~b': 7 })
  })
  it('matches someone who moved here by name, though they still carry their old ID', () => {
    const m = matchEmployees(['zz~a'], EMP, [moved], new Map([['yy~old', 1]]))
    expect(Object.fromEntries(m.match)).toEqual({ 'zz~a': 1 })
    expect(m.learned).toEqual([{ employeeId: 'zz~a', userId: 1 }])
  })
  it('suggests an exact, unique, active name from another shop and never matches it alone', () => {
    const other = { ...moved, active: true }
    expect(matchEmployees(['zz~a'], EMP, []).unmatched).toEqual(['zz~a'])
    expect(suggestFromOtherShops('jordan sample', [other])).toBe(1)
    expect(suggestFromOtherShops('Jordan Sample', [other, { ...other, id: 2 }])).toBeNull()
    expect(suggestFromOtherShops('Jordan Sample', [{ ...other, active: false }])).toBeNull()
    expect(suggestFromOtherShops('', [other])).toBeNull()
  })
})

describe('Touchpoint feed: drink mix from order options', () => {
  it('counts the same groups as the All Options report', () => {
    const g = groupsFrom([
      { group: 'NM - Drink Style', choice: 'Iced', count: 30 },
      { group: 'NM - Drink Style', choice: 'Hot', count: 12 },
      { group: 'NM - Energy/Lemonade Drink Base', choice: 'Rad Shaddy', count: 10 },
      { group: 'NM - Sizes', choice: '32oz', count: 4 },
    ])
    const m = analyzeOptionGroups(g) as DrinkMix
    expect(m.counts).toMatchObject({ hot: 12, icedEspresso: 20, energy: 10 })
    expect(m.total).toBe(42)
    expect(m.size32).toBe(4)
  })
})

describe('Touchpoint feed: which days to read', () => {
  const today = '2026-12-16' // a Wednesday
  it('reads recent days and fills the backfill window, skipping Sundays, newest first', () => {
    const d = feedDates(today, '2026-12-15', [], 8)
    expect(d).toEqual(['2026-12-16', '2026-12-15', '2026-12-14', '2026-12-12', '2026-12-11', '2026-12-10', '2026-12-09', '2026-12-08'])
  })
  it('skips older days already read, unless their sales are now complete', () => {
    const done = ['2026-12-12', '2026-12-11', '2026-12-10'].map((date) => ({ date, salesComplete: date !== '2026-12-11' }))
    const d = feedDates(today, '2026-12-15', done, 6)
    expect(d).toEqual(['2026-12-16', '2026-12-15', '2026-12-14', '2026-12-11', '2026-12-09', '2026-12-08'])
  })
  it('hashes the same content the same way', () => {
    expect(hashOf([{ a: 1 }])).toBe(hashOf([{ a: 1 }]))
    expect(hashOf([{ a: 1 }])).not.toBe(hashOf([{ a: 2 }]))
  })
})
