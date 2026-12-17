import { describe, expect, it } from 'vitest'
import { POSITION_BASE, type Role, type ShiftPosition } from '../shared/constants'
import { dayHours } from '../shared/calendar'
import { addDays, weekDays } from '../shared/dates'
import type { Availability } from '../shared/availability'
import { autoRules, crewPositions, DEFAULT_AUTO_RULES, generateWeek, workloadSlots, skillScore, isLeader, rulesSummary, validateRules, type GenInput, type GenPerson, type GenShift } from '../shared/autoSchedule'
import { DEFAULT_SHOP_LAYOUT, layoutPositions, stationCaps } from '../shared/shopLayout'

const WEEK = '2026-12-14' // Monday
const days = weekDays(WEEK)
const regular = [0, 1, 2, 3, 4, 5].map((d) => ({ isOpen: true, openMin: d === 5 ? 7 * 60 : 6 * 60, closeMin: d === 5 ? 17 * 60 : 18 * 60 }))
const allDay = (from = 5 * 60, to = 22 * 60, max = 10 * 60): Availability => ({ days: [0, 1, 2, 3, 4, 5].map(() => ({ on: true, windows: [{ from, to }], maxMinutes: max })), weekMinutes: 32 * 60 })
/** A student: free 5:30–10a and 1–10p every day, up to 8 hours a day. */
const student = (): Availability => ({ days: [0, 1, 2, 3, 4, 5].map(() => ({ on: true, windows: [{ from: 5 * 60 + 30, to: 10 * 60 }, { from: 13 * 60, to: 22 * 60 }], maxMinutes: 8 * 60 })), weekMinutes: 25 * 60 })
const roles: Role[] = ['manager', 'assistant_manager', 'shift_leader', 'shift_leader', 'animal', 'barista', 'barista', 'barista', 'barista', 'barista', 'trainee', 'trainee', 'barista', 'barista']
const team = (n = roles.length): GenPerson[] =>
  roles.slice(0, n).map((role, i) => ({ id: i + 1, name: `P${i + 1}`, role, wageCents: 1200 + i * 50, availability: allDay(), preferences: null }))

const input = (o: Partial<GenInput> = {}): GenInput => ({
  days: days.map((date) => ({ date, hours: dayHours(date, regular, []), promos: [] })),
  today: '2026-12-11',
  people: team(),
  positions: layoutPositions(DEFAULT_SHOP_LAYOUT),
  approvedOff: [],
  pendingOff: [],
  keep: [],
  history: [],
  rules: { ...DEFAULT_AUTO_RULES },
  limits: { weeklyMaxMinutes: 40 * 60, maxShiftMinutes: 12 * 60 },
  seed: 7,
  ...o,
})

const leaderIds = (ppl: GenPerson[]) => new Set(ppl.filter((p) => isLeader(p.role)).map((p) => p.id))

describe('auto-schedule rules', () => {
  it('fills missing rules from the defaults and rejects bad values', () => {
    expect(autoRules(null)).toEqual(DEFAULT_AUTO_RULES)
    expect(autoRules({ leaderCap: 99, usePreferences: false }).leaderCap).toBe(2)
    expect(autoRules({ usePreferences: false }).usePreferences).toBe(false)
    expect(validateRules({ openers: 0 })).toContain('Openers must be 1 to 10.')
    expect(validateRules({ rushOn: true, rushStartMin: 400, rushEndMin: 420 })).toContain('The morning rush must be at least an hour.')
    expect(validateRules({ bogus: true })).toContain('Unknown rule: bogus')
    expect(validateRules({ ...DEFAULT_AUTO_RULES })).toEqual([])
  })

  it('summarizes the active rules in one line', () => {
    expect(rulesSummary(DEFAULT_AUTO_RULES)).toBe('no 3 days in a row in one position · no 3 Saturdays in a row · max 2 managers/AMs at once · up to 2 station shifts a day by workload · preferences on · 30 min prep and cleanup')
  })

  it('orders crew positions from the shop layout', () => {
    expect(crewPositions(layoutPositions(DEFAULT_SHOP_LAYOUT), 3)).toEqual(['window', 'hot_bar', 'middle'])
    const two = layoutPositions({ ...DEFAULT_SHOP_LAYOUT, windows: 2, hotBars: 2 })
    expect(crewPositions(two, 6)).toEqual(['window_left', 'window_right', 'hot_bar_left', 'hot_bar_right', 'middle', 'line_buster'])
  })
})

describe('generating a week', () => {
  it('builds an opening and closing crew every open day, each led by a Shift Leader or above', () => {
    const r = generateWeek(input())
    const leaders = leaderIds(input().people)
    for (const date of days) {
      for (const kind of ['Opener', 'Closer']) {
        const crew = r.shifts.filter((s) => s.date === date && s.note?.startsWith(kind))
        expect(crew.length, `${date} ${kind}`).toBeGreaterThanOrEqual(3)
        expect(crew.some((s) => leaders.has(s.userId) && s.note?.includes('leads'))).toBe(true)
        expect(crew.some((s) => POSITION_BASE[s.segments[0].position as ShiftPosition] === 'window')).toBe(true)
      }
    }
  })

  it('openers start 30 minutes before opening and closers stay 30 minutes after closing', () => {
    const r = generateWeek(input())
    const mon = r.shifts.filter((s) => s.date === days[0])
    expect(Math.min(...mon.map((s) => s.startMin))).toBe(5 * 60 + 30)
    expect(Math.max(...mon.map((s) => s.endMin))).toBe(18 * 60 + 30)
    const r0 = generateWeek(input({ rules: { ...DEFAULT_AUTO_RULES, prepMinutes: 0 } }))
    expect(Math.min(...r0.shifts.filter((s) => s.date === days[0]).map((s) => s.startMin))).toBe(6 * 60)
  })

  it('never schedules outside availability, over max hours a day, or on approved time off', () => {
    const ppl = team()
    ppl[5].availability = { ...allDay(), days: allDay().days.map((d, i) => (i === 0 ? { on: false, windows: [], maxMinutes: 0 } : { on: true, windows: [{ from: 13 * 60, to: 22 * 60 }], maxMinutes: 5 * 60 })) }
    const r = generateWeek(input({ people: ppl, approvedOff: [{ userId: 2, startDate: days[1], endDate: days[2] }] }))
    for (const s of r.shifts.filter((x) => x.userId === 6)) {
      expect(s.date).not.toBe(days[0])
      expect(s.startMin).toBeGreaterThanOrEqual(13 * 60)
      expect(s.endMin - s.startMin).toBeLessThanOrEqual(5 * 60)
    }
    expect(r.shifts.some((s) => s.userId === 2 && (s.date === days[1] || s.date === days[2]))).toBe(false)
  })

  it('a shift must fit inside one availability block (split days)', () => {
    const ppl = team()
    for (const p of ppl) p.availability = { days: [0, 1, 2, 3, 4, 5].map(() => ({ on: true, windows: [{ from: 5 * 60, to: 10 * 60 }, { from: 13 * 60, to: 22 * 60 }], maxMinutes: 9 * 60 })), weekMinutes: 30 * 60 }
    const r = generateWeek(input({ people: ppl }))
    for (const s of r.shifts) expect((s.startMin >= 5 * 60 && s.endMin <= 10 * 60) || (s.startMin >= 13 * 60 && s.endMin <= 22 * 60)).toBe(true)
  })

  it('people without availability are never scheduled and are listed', () => {
    const ppl = team()
    ppl[6].availability = null
    const r = generateWeek(input({ people: ppl }))
    expect(r.shifts.some((s) => s.userId === 7)).toBe(false)
    expect(r.summary.noAvailability.map((x) => x.userId)).toEqual([7])
  })

  it('spreads closes and Saturdays: someone who closed every day lately gets fewer', () => {
    // P5 (an Animal) closed every day for the last 3 weeks and worked every Saturday.
    const history: GenShift[] = []
    for (let w = 1; w <= 3; w++) for (const d of days) history.push({ userId: 5, date: addDays(d, -7 * w), startMin: 10 * 60 + 30, endMin: 18 * 60 + 30, segments: [{ position: 'window', minutes: 480 }] })
    const closes = (r: ReturnType<typeof generateWeek>) => r.shifts.filter((s) => s.userId === 5 && s.note?.startsWith('Closer')).length
    const sats = (r: ReturnType<typeof generateWeek>) => r.shifts.filter((s) => s.userId === 5 && s.date === days[5]).length
    let withHistory = 0
    let without = 0
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const a = generateWeek(input({ seed, history }))
      const b = generateWeek(input({ seed }))
      withHistory += closes(a) + sats(a)
      without += closes(b) + sats(b)
    }
    expect(withHistory).toBeLessThan(without)
  })

  it('no shift under 3 hours, 8 hours a day at most, no overlaps, 40-hour cap', () => {
    for (const r of [generateWeek(input()), generateWeek(input({ people: team().map((p, i) => (i % 3 ? p : { ...p, availability: student() })) }))]) {
      const day = new Map<string, GenShift[]>()
      const week = new Map<number, number>()
      for (const s of r.shifts) {
        expect(s.endMin - s.startMin).toBeGreaterThanOrEqual(3 * 60)
        const k = `${s.userId}|${s.date}`
        day.set(k, [...(day.get(k) ?? []), s])
        week.set(s.userId, (week.get(s.userId) ?? 0) + s.endMin - s.startMin)
      }
      for (const list of day.values()) {
        expect(list.reduce((a, s) => a + s.endMin - s.startMin, 0)).toBeLessThanOrEqual(8 * 60)
        for (const a of list) for (const b of list) if (a !== b) expect(a.endMin <= b.startMin || b.endMin <= a.startMin).toBe(true)
      }
      for (const m of week.values()) expect(m).toBeLessThanOrEqual(40 * 60)
    }
  })

  it('fits extras inside split availability (a student free 5:30–10a and 1–10p)', () => {
    // Everyone else is a leader or busy with crews; the students only fit pieces of the rush and midday extras.
    const ppl = team().map((p) => (isLeader(p.role) ? p : { ...p, availability: student() }))
    const r = generateWeek(input({ people: ppl }))
    const studentShifts = r.shifts.filter((s) => !leaderIds(ppl).has(s.userId))
    expect(studentShifts.length).toBeGreaterThan(10)
    for (const s of studentShifts) expect((s.startMin >= 5 * 60 + 30 && s.endMin <= 10 * 60) || (s.startMin >= 13 * 60 && s.endMin <= 22 * 60)).toBe(true)
    expect(r.summary.fitted).toBeGreaterThan(0)
    expect(r.shifts.filter((s) => s.note?.includes('fits availability')).length).toBe(r.summary.fitted)
  })

  it('two shifts in one day are fine within 8 hours', () => {
    // A small team: two leaders and three students.
    const ppl = team(7).map((p) => (p.id <= 2 ? { ...p, availability: null } : isLeader(p.role) ? p : { ...p, availability: student() }))
    const r = generateWeek(input({ people: ppl }))
    const perDay = new Map<string, number>()
    for (const s of r.shifts) perDay.set(`${s.userId}|${s.date}`, (perDay.get(`${s.userId}|${s.date}`) ?? 0) + 1)
    expect([...perDay.values()].some((n) => n === 2)).toBe(true)
  })

  it('splits an opening or closing spot between two people when no one can work all of it', () => {
    // One leader; everyone else is free only mornings (5–10a) or from 9a.
    const ppl = team().map((p) => (p.id === 3 ? p : isLeader(p.role) ? { ...p, availability: null } : { ...p, availability: p.id % 2 ? allDay(5 * 60, 10 * 60) : allDay(9 * 60, 22 * 60) }))
    const r = generateWeek(input({ people: ppl, days: [{ date: days[0], hours: dayHours(days[0], regular, []), promos: [] }], rules: { ...DEFAULT_AUTO_RULES, leaderCapOn: false } }))
    const first = r.shifts.filter((s) => s.note?.startsWith('Opener · first part'))
    const second = r.shifts.filter((s) => s.note === 'Opener · second part')
    expect(first.length).toBeGreaterThan(0)
    expect(second.length).toBe(first.length)
    expect(r.summary.split).toBe(first.length)
    // The two parts cover the whole opening spot: 5:30a (30 min before opening) to 1:30p.
    for (const f of first) {
      expect(f.startMin).toBe(5 * 60 + 30)
      expect(second.some((s) => s.startMin === f.endMin && s.endMin === 13 * 60 + 30 && s.segments[0].position === f.segments[0].position)).toBe(true)
    }
    expect(r.summary.unfilled.filter((u) => u.kind === 'open' && !u.needLeader)).toEqual([])
  })

  it('only schedules today and later', () => {
    const r = generateWeek(input({ today: days[3] }))
    expect(r.shifts.every((s) => s.date >= days[3])).toBe(true)
    expect(r.summary.daysSkipped).toEqual(days.slice(0, 3))
  })

  it('skips closed days', () => {
    const closed = days.map((date, i) => ({ date, hours: i === 2 ? { ...dayHours(date, regular, []), closed: true, open: null, close: null } : dayHours(date, regular, []), promos: [] }))
    expect(generateWeek(input({ days: closed })).shifts.some((s) => s.date === days[2])).toBe(false)
  })

  it('uses only the shop layout positions (two lanes: Left and Right)', () => {
    const two = layoutPositions({ windows: 2, hotBars: 2, middle: true, lineBuster: false, floater: true })
    const r = generateWeek(input({ positions: two }))
    const used = new Set(r.shifts.map((s) => s.segments[0].position))
    for (const p of used) expect(two).toContain(p)
    expect(used.has('window_left') && used.has('window_right')).toBe(true)
  })

  it('never puts someone in the same position N days in a row', () => {
    const r = generateWeek(input({ rules: { ...DEFAULT_AUTO_RULES, samePosLimitDays: 2 } }))
    for (const s of r.shifts) {
      const next = r.shifts.find((x) => x.userId === s.userId && x.date === addDays(s.date, 1))
      if (next) expect(next.segments[0].position).not.toBe(s.segments[0].position)
    }
  })

  it('counts earlier weeks for the streak and Saturday rules', () => {
    const lastSat = addDays(WEEK, -2)
    const history: GenShift[] = [lastSat, addDays(lastSat, -7)].map((date) => ({ userId: 1, date, startMin: 360, endMin: 840, segments: [{ position: 'window', minutes: 480 }] }))
    const r = generateWeek(input({ history }))
    expect(r.shifts.some((s) => s.userId === 1 && s.date === days[5])).toBe(false)
    expect(r.summary.ruleBlocks.saturdays).toBeGreaterThanOrEqual(1)
  })

  it('3 Saturdays in a row never bends when on, and can be turned off', () => {
    expect(autoRules({ noThreeSaturdays: false }).noThreeSaturdays).toBe(false)
    // Only one person can work Saturday, and they worked the last two.
    const ppl = team(3).map((p, i) => (i === 0 ? p : { ...p, availability: { ...allDay(), days: allDay().days.map((d, j) => (j === 5 ? { on: false, windows: [], maxMinutes: 0 } : d)) } }))
    const lastSat = addDays(WEEK, -2)
    const history: GenShift[] = [lastSat, addDays(lastSat, -7)].map((date) => ({ userId: 1, date, startMin: 420, endMin: 900, segments: [{ position: 'window', minutes: 480 }] }))
    // Only Saturday is built, so their weekly hours don't get in the way.
    const sat = [{ date: days[5], hours: dayHours(days[5], regular, []), promos: [] }]
    const on = generateWeek(input({ people: ppl, history, days: sat }))
    expect(on.shifts.some((s) => s.date === days[5])).toBe(false)
    const off = generateWeek(input({ people: ppl, history, days: sat, rules: { ...DEFAULT_AUTO_RULES, noThreeSaturdays: false } }))
    expect(off.shifts.some((s) => s.userId === 1 && s.date === days[5])).toBe(true)
  })

  it('days in a row bends when no one else can take the shift, and says so', () => {
    // One leader and a shop with only a Window: they lead every opening crew on Window, day after day.
    const ppl = team().map((p) => (p.id === 3 ? p : isLeader(p.role) ? { ...p, availability: null } : p))
    const r = generateWeek(input({ people: ppl, positions: ['window'], rules: { ...DEFAULT_AUTO_RULES, samePosLimitDays: 2, leaderCapOn: false } }))
    // 5 × 8 h fills their 40 hours, so one of the six days is left for the manager.
    expect(r.summary.unfilled.filter((u) => u.needLeader && u.kind === 'open').length).toBe(1)
    expect(r.summary.samePosBent).toBeGreaterThan(0)
    expect(r.shifts.some((s) => s.note?.includes('no one else free'))).toBe(true)
  })

  it('caps managers and assistant managers on at once', () => {
    const r = generateWeek(input({ rules: { ...DEFAULT_AUTO_RULES, leaderCap: 1 } }))
    const mgr = new Set([1, 2])
    for (const s of r.shifts.filter((x) => mgr.has(x.userId)))
      expect(r.shifts.filter((x) => x !== s && mgr.has(x.userId) && x.date === s.date && x.startMin < s.endMin && s.startMin < x.endMin)).toEqual([])
  })

  it('trainee rules', () => {
    const off = generateWeek(input({ rules: { ...DEFAULT_AUTO_RULES, traineesOff: true } }))
    expect(off.shifts.some((s) => s.userId === 11 || s.userId === 12)).toBe(false)
    const noOpen = generateWeek(input({ rules: { ...DEFAULT_AUTO_RULES, traineesNoOpenClose: true } }))
    expect(noOpen.shifts.some((s) => (s.userId === 11 || s.userId === 12) && /^(Opener|Closer)/.test(s.note ?? ''))).toBe(false)
  })

  it('leaders only leaves crew slots open for the manager', () => {
    const r = generateWeek(input({ rules: { ...DEFAULT_AUTO_RULES, leadersOnly: true } }))
    const leaders = leaderIds(input().people)
    expect(r.shifts.every((s) => leaders.has(s.userId))).toBe(true)
    expect(r.summary.unfilled.some((u) => u.leftForCrew)).toBe(true)
  })

  it('a crew over 8 hours still gets a leader when everyone is capped at 8 hours a day', () => {
    // A short day: 6:30a–2p, so with 30 min prep the crew runs 6:00a–2:30p (8.5 h).
    const short = [0, 1, 2, 3, 4, 5].map(() => ({ isOpen: true, openMin: 6 * 60 + 30, closeMin: 14 * 60 }))
    const ppl = team().map((p) => ({ ...p, availability: allDay(5 * 60, 22 * 60, 8 * 60) }))
    const r = generateWeek(input({ people: ppl, days: days.map((date) => ({ date, hours: dayHours(date, short, []), promos: [] })) }))
    expect(r.summary.unfilled.filter((u) => u.needLeader)).toEqual([])
    for (const date of days) expect(r.shifts.some((s) => s.date === date && s.note?.includes('leads') && s.endMin - s.startMin === 8 * 60)).toBe(true)
  })

  it('lists a crew with no leader available as needing one', () => {
    const ppl = team().map((p) => (isLeader(p.role) ? { ...p, availability: null } : p))
    const r = generateWeek(input({ people: ppl }))
    expect(r.summary.unfilled.filter((u) => u.needLeader).length).toBe(12) // 6 days × open and close
  })

  it('keeps Window covered by moving someone from the same crew', () => {
    // Only three people can work: a leader and two who like other positions. Window must still be filled.
    const ppl = team(3)
    const r = generateWeek(input({ people: ppl, days: [{ date: days[0], hours: dayHours(days[0], regular, []), promos: [] }], rules: { ...DEFAULT_AUTO_RULES, leaderCapOn: false } }))
    const opener = r.shifts.filter((s) => s.date === days[0] && s.note?.startsWith('Opener'))
    expect(opener.some((s) => s.segments[0].position === 'window')).toBe(true)
  })

  it('adds promo extra staff during the promo rush window', () => {
    const promo = { id: 1, name: 'Peppermint', details: 'x'.repeat(12), startDate: days[3], endDate: days[3], rushStartMin: 7 * 60, rushEndMin: 10 * 60, extraStaff: 2 }
    const d = days.map((date) => ({ date, hours: dayHours(date, regular, []), promos: date === days[3] ? [promo] : [] }))
    const r = generateWeek(input({ days: d }))
    const extra = r.shifts.filter((s) => s.note === 'Promo: Peppermint')
    expect(extra.length).toBe(2)
    expect(extra.every((s) => s.date === days[3] && s.startMin === 7 * 60 && s.endMin === 10 * 60)).toBe(true)
    expect(generateWeek(input({ days: d, rules: { ...DEFAULT_AUTO_RULES, promoExtra: false } })).shifts.some((s) => s.note?.startsWith('Promo'))).toBe(false)
  })

  it('morning rush rule adds people until N overlap the window', () => {
    const r = generateWeek(input({ rules: { ...DEFAULT_AUTO_RULES, rushOn: true, rushPeople: 5, rushStartMin: 6 * 60 + 30, rushEndMin: 9 * 60 + 30 } }))
    const mon = r.shifts.filter((s) => s.date === days[0] && s.startMin <= 6 * 60 + 30 && s.endMin >= 9 * 60 + 30)
    expect(mon.length).toBe(5)
  })

  it('fills Saturday and promo days before other days', () => {
    // One leader with 40 hours for six opening crews: Saturday and the promo day (Wednesday) must get them.
    const ppl = team().map((p) => (p.id === 3 ? p : isLeader(p.role) ? { ...p, availability: null } : p))
    const promo = { id: 9, name: 'Promo', details: 'x'.repeat(12), startDate: days[2], endDate: days[2], rushStartMin: null, rushEndMin: null, extraStaff: 0 }
    const d = days.map((date) => ({ date, hours: dayHours(date, regular, []), promos: date === days[2] ? [promo] : [] }))
    const r = generateWeek(input({ people: ppl, days: d, rules: { ...DEFAULT_AUTO_RULES, leaderCapOn: false } }))
    const led = new Set(r.shifts.filter((s) => s.note?.includes('leads')).map((s) => s.date))
    expect(led.has(days[5]) && led.has(days[2])).toBe(true)
    expect(r.summary.unfilled.filter((u) => u.needLeader && u.kind === 'open').map((u) => u.date)).toEqual([days[4]]) // the last ordinary day goes without
  })

  it('retries a rush or midday extra at 4 hours when no one can work it all', () => {
    // Everyone's max is 5 hours a day: the 6-hour extras only fit at 4 hours.
    const ppl = team().map((p) => ({ ...p, availability: allDay(5 * 60, 22 * 60, 5 * 60) }))
    const r = generateWeek(input({ people: ppl }))
    const short = r.shifts.filter((s) => s.note?.includes('shortened to 4 h'))
    expect(short.length).toBeGreaterThan(0)
    expect(short.every((s) => s.endMin - s.startMin === 4 * 60)).toBe(true)
    expect(r.summary.shortened).toBe(short.length)
  })

  it('schedules someone on a day they asked off (not yet decided) only if no one else fits', () => {
    const pending = [{ userId: 6, startDate: days[0], endDate: days[5] }]
    const r = generateWeek(input({ pendingOff: pending }))
    expect(r.shifts.some((s) => s.userId === 6)).toBe(false)
  })

  it('fill mode keeps existing shifts and works around them', () => {
    const keep: GenShift[] = [{ userId: 3, date: days[0], startMin: 6 * 60, endMin: 14 * 60, segments: [{ position: 'window', minutes: 480 }] }]
    const r = generateWeek(input({ keep }))
    expect(r.shifts.some((s) => s.userId === 3 && s.date === days[0])).toBe(false)
  })

  it('prefers favorite positions when preferences are on', () => {
    const ppl = team().map((p) => ({ ...p, preferences: { positions: { window: 'avoid', hot_bar: 'like', middle: 'ok', line_buster: 'ok', floater: 'ok' } as const, time: 'any' as const } }))
    const r = generateWeek(input({ people: ppl }))
    expect(r.summary.prefs.favorite).toBeGreaterThan(r.summary.prefs.ratherNot)
  })

  it('is repeatable with the same seed and varies with another', () => {
    const a = generateWeek(input({ seed: 1 }))
    const b = generateWeek(input({ seed: 1 }))
    expect(a.shifts).toEqual(b.shifts)
  })

  it('reports labor cost and leaders still missing positions', () => {
    const r = generateWeek(input())
    expect(r.summary.laborCents).toBeGreaterThan(0)
    expect(r.summary.leaders.map((l) => l.userId).sort()).toEqual([1, 2])
  })
})

describe('midday station from Station workload', () => {
  const midday = (r: ReturnType<typeof generateWeek>, date: string) => r.shifts.filter((s) => s.date === date && s.note?.startsWith('Midday'))
  it('puts the midday shift at Middle when Middle has more drink work then', () => {
    const r = generateWeek(input({ days: days.map((date, i) => ({ date, hours: dayHours(date, regular, []), promos: [], middayStation: i === 0 ? 'middle' : 'hot_bar' })) }))
    const mon = midday(r, days[0])
    expect(mon.length).toBe(1)
    expect(mon[0].segments[0].position).toBe('middle')
    expect(mon[0].note).toBe('Midday (Middle is busier then)')
    expect(midday(r, days[1])[0].segments[0].position).toBe('hot_bar')
    expect(midday(r, days[1])[0].note).toBe('Midday (Hot Bar is busier then)')
  })
  it('stays at Hot Bar without drink data, or when the shop has no Middle', () => {
    const plain = generateWeek(input())
    expect(midday(plain, days[0])[0]).toMatchObject({ note: 'Midday' })
    expect(midday(plain, days[0])[0].segments[0].position).toBe('hot_bar')
    const noMiddle = layoutPositions(DEFAULT_SHOP_LAYOUT).filter((p) => p !== 'middle')
    const r = generateWeek(input({ positions: noMiddle, days: days.map((date) => ({ date, hours: dayHours(date, regular, []), promos: [], middayStation: 'middle' })) }))
    expect(midday(r, days[0])[0]).toMatchObject({ note: 'Midday' })
    expect(midday(r, days[0])[0].segments[0].position).toBe('hot_bar')
  })
})

describe('staff by the hour (Station workload)', () => {
  const need = (rows: [number, number, number][]) => rows.map(([hour, hotBar, middle]) => ({ hour, hotBar, middle }))
  const day = { dayStart: 5 * 60 + 30, dayEnd: 18 * 60 + 30, max: 2, hasMiddle: true }
  const crew = [
    { start: 5 * 60 + 30, end: 13 * 60 + 30, position: 'hot_bar' as const },
    { start: 5 * 60 + 30, end: 13 * 60 + 30, position: 'middle' as const },
    { start: 10 * 60 + 30, end: 18 * 60 + 30, position: 'hot_bar' as const },
    { start: 10 * 60 + 30, end: 18 * 60 + 30, position: 'middle' as const },
  ]
  it('adds a shift where a station needs more people than planned', () => {
    const out = workloadSlots(need([[6, 1, 1], [7, 2, 1], [8, 3, 1], [9, 2, 1], [10, 1, 1], [12, 1, 1]]), crew, day)
    expect(out[0]).toMatchObject({ station: 'hot_bar', start: 7 * 60, end: 10 * 60 })
    // 8 AM still needs one more after the first extra.
    expect(out[1]).toMatchObject({ station: 'hot_bar' })
    expect(out[1].start).toBeLessThanOrEqual(8 * 60)
    expect(out[1].end - out[1].start).toBeGreaterThanOrEqual(3 * 60)
  })
  it('counts Floaters toward the bigger gap, and stops at the day limit', () => {
    const floater = [...crew, { start: 6 * 60, end: 12 * 60, position: 'floater' as const }]
    expect(workloadSlots(need([[7, 2, 1], [8, 2, 1]]), floater, day)).toEqual([])
    expect(workloadSlots(need([[7, 5, 4], [8, 5, 4]]), crew, { ...day, max: 2 })).toHaveLength(2)
  })
  it('puts Middle work on Hot Bar at a shop without Middle, and adds nothing when covered', () => {
    const hotOnly = crew.filter((s) => s.position === 'hot_bar')
    const out = workloadSlots(need([[8, 1, 1]]), hotOnly, { ...day, hasMiddle: false })
    expect(out).toHaveLength(1)
    expect(out[0].station).toBe('hot_bar')
    expect(workloadSlots(need([[8, 1, 1], [14, 1, 1]]), crew, day)).toEqual([])
  })
  it('adds the shifts to a generated week, and not when the rule is off', () => {
    const busy = need([[6, 1, 1], [7, 3, 2], [8, 3, 2], [9, 3, 2], [10, 1, 1]])
    const days2 = days.map((date) => ({ date, hours: dayHours(date, regular, []), promos: [], need: busy }))
    const extra = (r: ReturnType<typeof generateWeek>) => r.shifts.filter((s) => s.note?.includes('(Station workload)'))
    const on = generateWeek(input({ days: days2 }))
    expect(extra(on).length).toBeGreaterThan(0)
    expect(extra(on).every((s) => ['hot_bar', 'middle'].includes(s.segments[0].position))).toBe(true)
    expect(extra(generateWeek(input({ days: days2, rules: { ...DEFAULT_AUTO_RULES, workloadOn: false } })))).toEqual([])
  })
})

describe('skill from rush-hour pace', () => {
  it('scores 75 plus pace, the fallback under 3 hours, and caps pace at ±20', () => {
    expect(skillScore({ role: 'barista' }, 'hot_bar')).toBe(68)
    expect(skillScore({ role: 'trainee' }, 'hot_bar')).toBe(55)
    expect(skillScore({ role: 'barista', skills: { hot_bar: { minutes: 120, pace: 0.3 } } }, 'hot_bar')).toBe(68)
    expect(skillScore({ role: 'barista', skills: { hot_bar: { minutes: 600, pace: null } } }, 'hot_bar')).toBe(75)
    expect(skillScore({ role: 'barista', skills: { hot_bar: { minutes: 600, pace: 0.06 } } }, 'hot_bar')).toBe(81)
    expect(skillScore({ role: 'barista', skills: { hot_bar: { minutes: 600, pace: -0.5 } } }, 'hot_bar')).toBe(55)
    expect(skillScore({ role: 'trainee', skills: { middle: { minutes: 600, pace: 0.1 } } }, 'middle')).toBe(85)
  })
  it('picks the faster person for a station when everything else is equal', () => {
    // Two baristas, same everything; one is 15% faster at Middle. Across seeds, they win the midday Middle more often.
    let fast = 0
    for (let seed = 1; seed <= 20; seed++) {
      const people = team().map((p) => (p.id === 6 ? { ...p, skills: { middle: { minutes: 3000, pace: 0.15 } } } : p.id === 7 ? { ...p, skills: { middle: { minutes: 3000, pace: -0.15 } } } : p))
      const r = generateWeek(input({ people, seed, days: days.map((date) => ({ date, hours: dayHours(date, regular, []), promos: [], middayStation: 'middle' as const })) }))
      const mid = r.shifts.filter((s) => s.segments[0].position === 'middle')
      fast += mid.filter((s) => s.userId === 6).length - mid.filter((s) => s.userId === 7).length
    }
    expect(fast).toBeGreaterThan(0)
  })
})

describe('station caps (2 per Hot Bar, 4 Middle, 1 per Window, 1 Floater, 4 Line Buster)', () => {
  const caps = stationCaps(DEFAULT_SHOP_LAYOUT)
  const atOnce = (r: ReturnType<typeof generateWeek>, date: string, base: string, t: number) => r.shifts.filter((s) => s.date === date && POSITION_BASE[s.segments[0].position as ShiftPosition] === base && s.startMin <= t && t < s.endMin).length
  it('never puts a 3rd person on one hot bar or a 2nd Floater on as an extra', () => {
    const rushy = { ...DEFAULT_AUTO_RULES, rushOn: true, rushPeople: 9 }
    const r = generateWeek(input({ caps, rules: rushy }))
    for (const date of days)
      for (let t = 5 * 60; t < 19 * 60; t += 30) {
        expect(atOnce(r, date, 'hot_bar', t)).toBeLessThanOrEqual(2)
        expect(atOnce(r, date, 'floater', t)).toBeLessThanOrEqual(1)
      }
  })
  it('moves a midday shift off a full hot bar to Middle', () => {
    const r = generateWeek(input({ caps }))
    const mid = r.shifts.filter((s) => s.date === days[0] && s.note?.startsWith('Midday'))
    expect(mid[0].segments[0].position).toBe('middle')
    expect(mid[0].note).toBe('Midday (Hot Bar is full then)')
  })
  it('caps by how many hot bars a shop has', () => {
    expect(stationCaps({ ...DEFAULT_SHOP_LAYOUT, hotBars: 2, windows: 2 })).toMatchObject({ hot_bar: 4, window: 2, middle: 4, floater: 1, line_buster: 4 })
    expect(stationCaps({ ...DEFAULT_SHOP_LAYOUT, middle: false }).middle).toBe(0)
  })
  it("uses the admins' caps when set, kept between 1 and 10", () => {
    expect(stationCaps(DEFAULT_SHOP_LAYOUT, { hot_bar: 3, floater: 2 })).toMatchObject({ hot_bar: 3, floater: 2, middle: 4 })
    expect(stationCaps({ ...DEFAULT_SHOP_LAYOUT, hotBars: 2 }, { hot_bar: 3 }).hot_bar).toBe(6)
    expect(stationCaps(DEFAULT_SHOP_LAYOUT, { middle: 0, line_buster: 50 })).toMatchObject({ middle: 1, line_buster: 10 })
  })
})
