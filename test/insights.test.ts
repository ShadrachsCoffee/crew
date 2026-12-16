import { describe, expect, it } from 'vitest'
import { DEFAULT_INSIGHTS as S, dayBounds, managerSuggestions, personFacts, personTrends, readiness, shiftPositions, suggestRatings, suggestSentences, type FactInput, type InsightShift, type PersonFacts } from '../shared/insights'
import { addDays } from '../shared/dates'

const TODAY = '2026-12-16'
const H = 3_600_000
let nextId = 1
/** A shift on a day, starting at `start` (hours from midnight UTC, fine for these tests). */
function shift(userId: number, date: string, start: number, hours: number, ...positions: string[]): InsightShift {
  const t = Date.parse(date) + start * H
  const segs = positions.length > 1 ? positions.map((p) => ({ position: p, minutes: (hours * 60) / positions.length })) : [{ position: positions[0] ?? 'window', minutes: hours * 60 }]
  return { id: nextId++, userId, date, startsAt: t, endsAt: t + hours * H, segments: segs }
}
const base = (shifts: InsightShift[], over: Partial<FactInput> = {}): FactInput => ({
  today: TODAY,
  shifts,
  dayBounds: dayBounds(shifts),
  timecardsThrough: addDays(TODAY, -1),
  flags: [],
  missingClockOuts: 0,
  pickups90: 0,
  pickups30: 0,
  wantedWeekMinutes: null,
  latestReview: null,
  ...over,
})
/** n weekday shifts going back from yesterday, cycling positions. */
function many(userId: number, n: number, positions: string[], start = 9): InsightShift[] {
  return Array.from({ length: n }, (_, i) => shift(userId, addDays(TODAY, -1 - i), start, 6, positions[i % positions.length]))
}

describe('facts', () => {
  it('counts on time only on days a timecard import covers', () => {
    const ss = many(1, 10, ['window'])
    const f = personFacts(base(ss, { timecardsThrough: addDays(TODAY, -5), flags: [{ shiftId: ss[5].id, date: ss[5].date, kind: 'late' }] }))
    expect(f.shifts).toBe(10)
    expect(f.checked).toBe(6) // days -5 … -10
    expect(f.onTime).toBe(5)
    expect(f.onTimePct).toBe(83)
  })
  it('no timecards yet: no on-time figure', () => {
    expect(personFacts(base(many(1, 5, ['window']), { timecardsThrough: null })).onTimePct).toBeNull()
  })
  it('positions: Left/Right count as the base; a split shift counts each piece of an hour or more', () => {
    expect(shiftPositions(shift(1, TODAY, 9, 6, 'window_left'))).toEqual(['window'])
    expect(shiftPositions({ ...shift(1, TODAY, 9, 6), segments: [{ position: 'hot_bar', minutes: 330 }, { position: 'floater', minutes: 30 }] })).toEqual(['hot_bar'])
    const f = personFacts(base([...many(1, 4, ['window', 'hot_bar']), shift(1, addDays(TODAY, -20), 9, 6, 'middle')]))
    expect(f.positionsWorked).toEqual(['window', 'hot_bar']) // Middle once: not yet
  })
  it('opens and closes are the shop’s first start and last end that day', () => {
    const d = addDays(TODAY, -2)
    const opener = shift(1, d, 5, 8, 'window')
    const mid = shift(2, d, 9, 6, 'middle')
    const closer = shift(3, d, 14, 8, 'window')
    const all = [opener, mid, closer]
    expect(personFacts(base([opener], { dayBounds: dayBounds(all) })).opensOrCloses).toBe(1)
    expect(personFacts(base([mid], { dayBounds: dayBounds(all) })).opensOrCloses).toBe(0)
    expect(personFacts(base([closer], { dayBounds: dayBounds(all) })).opensOrCloses).toBe(1)
  })
  it('weekly hours average over the weeks the shop had a schedule', () => {
    // Two weeks scheduled in the last four (Mon–Wed of the weeks of Nov 30 and Dec 7), 24h each.
    const ss = [-9, -8, -7, -16, -15, -14].map((n) => addDays(TODAY, n)).map((d) => shift(1, d, 9, 8, 'window'))
    expect(personFacts(base(ss)).scheduledWeekMinutes).toBe(24 * 60)
  })
})

const facts = (over: Partial<PersonFacts>): PersonFacts => ({
  shifts: 60, checked: 60, onTime: 60, onTimePct: 100, lates: 0, noShows: 0, lates30: 0, latesPrior60: 0, missingClockOuts: 0,
  positions: { window: 10, hot_bar: 10, middle: 10, line_buster: 10, floater: 10 }, positionsWorked: ['window', 'hot_bar', 'middle', 'line_buster', 'floater'],
  opensOrCloses: 10, pickups90: 0, pickups30: 0, scheduledWeekMinutes: 1800, wantedWeekMinutes: 1800, latestReview: { date: '2026-12-01', avg: 3.25 }, ...over,
})
const SHOP = ['window', 'hot_bar', 'middle', 'line_buster', 'floater'] as const

describe('readiness', () => {
  it('an Animal who meets everything looks ready for Shift Leader', () => {
    const r = readiness('animal', facts({}), [...SHOP], S, TODAY)!
    expect(r.target).toBe('shift_leader')
    expect(r.items.every((x) => x.met)).toBe(true)
    expect(r.suggestion.kind).toBe('ready')
  })
  it('names the first thing missing', () => {
    const r = readiness('animal', facts({ positionsWorked: ['window', 'hot_bar', 'middle'] }), [...SHOP], S, TODAY)!
    expect(r.suggestion.kind).toBe('not_yet')
    expect(r.suggestion.text).toMatch(/every position/)
    expect(r.items.find((x) => x.key === 'positions')!.detail).toMatch(/not yet: Line Buster, Floater/)
  })
  it('"all positions" means the ones the shop uses', () => {
    expect(readiness('animal', facts({ positionsWorked: ['window', 'hot_bar', 'middle'] }), ['window', 'hot_bar', 'middle'], S, TODAY)!.suggestion.kind).toBe('ready')
  })
  it('no review in 6 months is not met; an old one doesn’t count', () => {
    expect(readiness('barista', facts({ latestReview: null }), [...SHOP], S, TODAY)!.items.find((x) => x.key === 'review')!.met).toBe(false)
    expect(readiness('barista', facts({ latestReview: { date: '2026-03-01', avg: 4 } }), [...SHOP], S, TODAY)!.items.find((x) => x.key === 'review')!.met).toBe(false)
  })
  it('too few timecards: attendance shows no data instead of failing', () => {
    const r = readiness('trainee', facts({ shifts: 25, checked: 3 }), [...SHOP], S, TODAY)!
    expect(r.items.find((x) => x.key === 'on_time')!.met).toBeNull()
    expect(r.suggestion.text).toMatch(/incomplete/)
  })
  it('fewer than 10 shifts: not enough data', () => {
    expect(readiness('barista', facts({ shifts: 6 }), [...SHOP], S, TODAY)!.suggestion.kind).toBe('no_data')
  })
  it('no next role for Managers', () => expect(readiness('manager', facts({}), [...SHOP], S, TODAY)).toBeNull())
})

describe('suggested ratings and sentences', () => {
  const areas = ['Speed', 'Quality', 'Teamwork', 'Reliability']
  it('reliability from on-time and missed clock-ins', () => {
    expect(suggestRatings(areas, facts({ onTime: 59, onTimePct: 98 })).Reliability.rating).toBe(4)
    expect(suggestRatings(areas, facts({ onTimePct: 94 })).Reliability.rating).toBe(3)
    expect(suggestRatings(areas, facts({ onTimePct: 86 })).Reliability.rating).toBe(2)
    expect(suggestRatings(areas, facts({ onTimePct: 70 })).Reliability.rating).toBe(1)
    expect(suggestRatings(areas, facts({ onTimePct: 99, noShows: 2 })).Reliability.rating).toBe(2)
    expect(suggestRatings(areas, facts({ checked: 4 })).Reliability.rating).toBeNull()
  })
  it('no ratings for Speed, Quality and Teamwork yet; other areas get nothing', () => {
    const r = suggestRatings([...areas, 'Attitude'], facts({ pickups90: 3 }))
    expect(r.Speed.rating).toBeNull()
    expect(r.Teamwork.why).toMatch(/Picked up 3/)
    expect(r.Attitude).toBeUndefined()
  })
  it('no pickups: nothing shown under Teamwork', () => {
    expect(suggestRatings(areas, facts({ pickups90: 0 })).Teamwork).toBeUndefined()
  })
  it('sentences from the facts', () => {
    const f = facts({ positionsWorked: ['window', 'hot_bar', 'middle'], lates: 3, opensOrCloses: 1, pickups90: 2 })
    const s = suggestSentences(f, [...SHOP], readiness('barista', f, [...SHOP], S, TODAY))
    expect(s.strengths.join(' ')).toMatch(/Works 3 positions/)
    expect(s.strengths.join(' ')).toMatch(/Picked up 2/)
    expect(s.workOn.join(' ')).toMatch(/Being on time: 3 late/)
    expect(s.workOn.join(' ')).toMatch(/Learning Line Buster, Floater/)
    expect(s.workOn.join(' ')).toMatch(/opening or closing/)
  })
})

describe('weekly suggestions', () => {
  const person = (id: number, over = {}) => ({ id, firstName: `P${id}`, name: `P${id} X`, role: 'barista' as const, gradeSince: '2026-09-01', benchRole: null, benchSince: null, ...over })
  const input = (over = {}) => ({
    today: TODAY,
    people: [person(1), person(2)],
    facts: new Map([[1, facts({})], [2, facts({})]]),
    likes: new Map(),
    recentShifts: [...many(1, 3, ['window', 'hot_bar']), ...many(2, 3, ['window', 'hot_bar'])],
    openLateFollowUps: new Set<number>(),
    waitsInARow: new Map(),
    shiftLeaders: 2,
    dismissed: new Set<string>(),
    ...over,
  })
  it('nothing to say about a steady crew (thanks aside)', () => {
    expect(managerSuggestions(input(), S).filter((x) => x.kind !== 'thanks')).toEqual([])
  })
  it('slipping attendance, unless a late follow-up is already open', () => {
    const f = new Map([[1, facts({ lates30: 2, latesPrior60: 0, lates: 2 })], [2, facts({})]])
    expect(managerSuggestions(input({ facts: f }), S)[0].key).toBe('attendance:1')
    expect(managerSuggestions(input({ facts: f, openLateFollowUps: new Set([1]) }), S).some((x) => x.kind === 'attendance')).toBe(false)
  })
  it('hours 6+ under or over what they want', () => {
    const f = new Map([[1, facts({ scheduledWeekMinutes: 18 * 60, wantedWeekMinutes: 30 * 60 })], [2, facts({ scheduledWeekMinutes: 36 * 60, wantedWeekMinutes: 30 * 60 })]])
    const out = managerSuggestions(input({ facts: f }), S)
    expect(out.find((x) => x.key === 'hours:1:under')!.detail).toMatch(/Wants 30h a week, scheduled about 18h/)
    expect(out.some((x) => x.key === 'hours:2:over')).toBe(true)
  })
  it('3+ people under their hours become one item', () => {
    const under = facts({ scheduledWeekMinutes: 18 * 60, wantedWeekMinutes: 30 * 60 })
    const out = managerSuggestions(input({ people: [person(1), person(2), person(3)], facts: new Map([[1, under], [2, under], [3, under]]) }), S)
    const hours = out.filter((x) => x.kind === 'hours')
    expect(hours).toHaveLength(1)
    expect(hours[0]).toMatchObject({ key: 'hours:under:1-2-3', userId: null, title: '3 people want more hours' })
    expect(hours[0].detail).toMatch(/P1 18h of 30h, P2 18h of 30h, P3 18h of 30h/)
  })
  it('a position only one person worked, and who to train', () => {
    const recent = [...many(1, 3, ['window', 'hot_bar']), ...many(2, 3, ['window']), shift(1, addDays(TODAY, -2), 9, 6, 'middle')]
    const f = new Map([[1, facts({})], [2, facts({ positions: { window: 3 } })]])
    const out = managerSuggestions(input({ recentShifts: recent, facts: f, likes: new Map([[2, ['hot_bar']]]) }), S)
    const hot = out.find((x) => x.key === 'coverage:hot_bar')!
    expect(hot.title).toBe('Only P1 has worked Hot Bar in 6 weeks')
    expect(hot.detail).toMatch(/P2 marked it a Favorite/)
  })
  it('stalled: a long-time Trainee, or Not yet twice (not for Animals)', () => {
    const out = managerSuggestions(input({ people: [person(1, { role: 'trainee', gradeSince: '2026-07-01' }), person(2, { role: 'animal' })], waitsInARow: new Map([[2, 3]]) }), S)
    expect(out.some((x) => x.key === 'stalled:1:trainee')).toBe(true)
    expect(out.some((x) => x.userId === 2 && x.kind === 'stalled')).toBe(false)
  })
  it('bench: ready and the shop is short of Shift Leaders', () => {
    const out = managerSuggestions(input({ people: [person(1, { role: 'animal', benchRole: 'animal', benchSince: '2026-12-01' }), person(2)], shiftLeaders: 1 }), S)
    expect(out.find((x) => x.key === 'bench:1:openSL')!.title).toMatch(/Only 1 Shift Leader/)
  })
  it('Got it hides it', () => {
    const f = new Map([[1, facts({ lates30: 2, latesPrior60: 0 })], [2, facts({})]])
    expect(managerSuggestions(input({ facts: f, dismissed: new Set(['attendance:1']) }), S).some((x) => x.key === 'attendance:1')).toBe(false)
  })
  it('most important first', () => {
    const f = new Map([[1, facts({ pickups30: 4 })], [2, facts({ lates30: 3, latesPrior60: 0 })]])
    const out = managerSuggestions(input({ facts: f }), S)
    expect(out[0].kind).toBe('attendance')
    expect(out[out.length - 1].kind).toBe('thanks')
  })
})

describe('trends', () => {
  const base = (over: Partial<Parameters<typeof personTrends>[0]> = {}) => ({ today: TODAY, shifts: [] as InsightShift[], flags: [], timecardsThrough: addDays(TODAY, -1), reviews: [], coaching: [], ...over })
  it('six months, oldest first, with positions and on time', () => {
    const ss = [shift(1, '2026-11-03', 9, 6, 'window'), shift(1, '2026-11-04', 9, 6, 'hot_bar'), shift(1, '2026-12-01', 9, 6, 'window')]
    const t = personTrends(base({ shifts: ss, flags: [{ shiftId: ss[0].id, date: ss[0].date }] }))
    expect(t.months.map((m) => m.month)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'])
    expect(t.months[4]).toMatchObject({ shifts: 2, positions: { window: 1, hot_bar: 1 }, onTimePct: 50 })
    expect(t.months[5]).toMatchObject({ shifts: 1, onTimePct: 100 })
    expect(t.months[0]).toMatchObject({ shifts: 0, onTimePct: null })
  })
  it('across a new year', () => {
    expect(personTrends(base({ today: '2027-02-10' })).months.map((m) => m.month)).toEqual(['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02'])
  })
  it('no on time without timecards', () => {
    expect(personTrends(base({ shifts: [shift(1, '2026-12-01', 9, 6)], timecardsThrough: null })).months[5].onTimePct).toBeNull()
  })
  it('reviews oldest first, skipping ones without ratings', () => {
    const t = personTrends(base({ reviews: [{ date: '2026-12-01', avg: 3.5 }, { date: '2026-06-01', avg: 2.75 }, { date: '2026-09-01', avg: null }] }))
    expect(t.reviews.map((r) => r.avg)).toEqual([2.75, 3.5])
  })
  it('after coaching: 30 days before against 30 days after', () => {
    const days = Array.from({ length: 60 }, (_, k) => addDays('2026-10-04', k)) // Oct 4 – Dec 2
    const ss = days.map((d) => shift(1, d, 9, 6))
    const lateBefore = ss.filter((s) => s.date < '2026-11-03').slice(0, 4)
    const lateAfter = ss.filter((s) => s.date > '2026-11-03').slice(0, 1)
    const t = personTrends(base({ shifts: ss, flags: [...lateBefore, ...lateAfter].map((s) => ({ shiftId: s.id, date: s.date })), coaching: [{ id: 1, kind: 'verbal_warning', date: '2026-11-03' }] }))
    expect(t.coaching[0]).toMatchObject({ before: { shifts: 30, misses: 4 }, after: { shifts: 29, misses: 1, days: 30 }, tooSoon: false })
  })
  it('a recent note is too soon to tell, and counts only the days so far', () => {
    const t = personTrends(base({ coaching: [{ id: 2, kind: 'coaching', date: addDays(TODAY, -3) }] }))
    expect(t.coaching[0]).toMatchObject({ tooSoon: true, after: { days: 2 } })
  })
  it('notes older than a year are left out', () => {
    expect(personTrends(base({ coaching: [{ id: 3, kind: 'coaching', date: '2025-11-01' }] })).coaching).toEqual([])
  })
})
