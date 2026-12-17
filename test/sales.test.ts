import { describe, expect, it } from 'vitest'
import { dayHours, type StoreException } from '../shared/calendar'
import { addDays, weekDays } from '../shared/dates'
import type { Availability } from '../shared/availability'
import type { Role } from '../shared/constants'
import { DEFAULT_AUTO_RULES, generateWeek, type GenInput, type GenPerson } from '../shared/autoSchedule'
import { DEFAULT_SHOP_LAYOUT, layoutPositions } from '../shared/shopLayout'
import { dailyTotals, laborPct, projectDay, projectWeek, promoLift, sampleSalesDay, sampleScale, SAMPLE_CURVE } from '../shared/sales'

const WEEK = '2026-12-14' // Monday
const days = weekDays(WEEK)
const regular = [0, 1, 2, 3, 4, 5].map((d) => ({ isOpen: true, openMin: d === 5 ? 7 * 60 : 6 * 60, closeMin: d === 5 ? 17 * 60 : 18 * 60 }))
const hrs = (date: string, ex: StoreException[] = []) => dayHours(date, regular, ex)

/** Daily totals for the 4 weeks before WEEK: each weekday's amount in dollars. */
const history = (perWeekday: number[], weeks = 4) => {
  const m = new Map<string, number>()
  for (let w = 1; w <= weeks; w++) days.forEach((d, i) => m.set(addDays(d, -7 * w), perWeekday[i] * 100))
  return m
}

describe('projected sales', () => {
  it('averages the same weekday over the last 4 weeks with data', () => {
    const t = new Map([
      [addDays(days[0], -7), 500_000],
      [addDays(days[0], -14), 700_000],
      [addDays(days[0], -21), 0], // closed that day: skipped
      [addDays(days[0], -28), 600_000],
      [addDays(days[0], -35), 900_000],
      [addDays(days[0], -42), 100_000], // a 5th week with data: not used
    ])
    expect(projectDay(days[0], hrs(days[0]), regular, t)).toEqual({ date: days[0], cents: 675_000, weeks: 4 })
  })

  it('is 0 on closed days and without any history', () => {
    const closed: StoreException = { id: 1, startDate: days[2], endDate: days[2], type: 'closed', name: 'Christmas', openMin: null, closeMin: null, note: null, createdAt: 0 }
    expect(projectDay(days[2], hrs(days[2], [closed]), regular, history([5000, 5000, 5000, 5000, 5000, 5000])).cents).toBe(0)
    expect(projectDay(days[1], hrs(days[1]), regular, new Map())).toEqual({ date: days[1], cents: 0, weeks: 0 })
  })

  it('scales special-hours days by how much shorter they are', () => {
    const half: StoreException = { id: 1, startDate: days[3], endDate: days[3], type: 'special', name: 'Christmas Eve', openMin: 6 * 60, closeMin: 12 * 60, note: null, createdAt: 0 }
    // 6 of 12 regular hours: half the usual Thursday
    expect(projectDay(days[3], hrs(days[3], [half]), regular, history([0, 0, 0, 8000, 0, 0])).cents).toBe(400_000)
  })

  it('marks busy (8%+ above) and slow (10%+ below) days against the week average', () => {
    const w = projectWeek(days.map((d) => hrs(d)), regular, history([4500, 5000, 5000, 5000, 6000, 4500]))
    // average 5,000: Friday 6,000 is busy; Monday and Saturday 4,500 are slow
    expect(w.days.map((d) => d.level)).toEqual(['slow', null, null, null, 'busy', 'slow'])
    expect(w.weekCents).toBe(3_000_000)
    expect(projectWeek(days.map((d) => hrs(d)), regular, new Map()).weekCents).toBeNull()
  })

  it('sums hourly rows into days and rounds labor %', () => {
    expect([...dailyTotals([{ date: 'a', cents: 100 }, { date: 'a', cents: 50 }, { date: 'b', cents: 7 }])]).toEqual([['a', 150], ['b', 7]])
    expect(laborPct(19_600, 100_000)).toBe(19.6)
    expect(laborPct(100, 0)).toBeNull()
  })
})

describe('sample sales', () => {
  it('stays inside store hours, is steady per store and varies within ±12%', () => {
    const rows = sampleSalesDay(1, days[4], hrs(days[4]), 1)
    expect(rows[0].hour).toBe(6) // opens 6a: the 5a hour is left out
    expect(rows[rows.length - 1].hour).toBe(17) // closes 6p
    expect(sampleSalesDay(1, days[4], hrs(days[4]), 1)).toEqual(rows)
    rows.forEach((r) => {
      const base = SAMPLE_CURVE[4][r.hour - 5] * 100
      expect(r.cents).toBeGreaterThanOrEqual(Math.floor(base * 0.88))
      expect(r.cents).toBeLessThanOrEqual(Math.ceil(base * 1.12))
    })
    expect(sampleScale(3)).toBeGreaterThanOrEqual(0.75)
    expect(sampleScale(3)).toBeLessThanOrEqual(1.15)
    expect(sampleSalesDay(1, addDays(WEEK, 6), { ...hrs(days[0]), date: addDays(WEEK, 6), closed: true, open: null, close: null }, 1)).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// The auto-schedule labor target
// ---------------------------------------------------------------------------

const allDay = (): Availability => ({ days: [0, 1, 2, 3, 4, 5].map(() => ({ on: true, windows: [{ from: 5 * 60, to: 22 * 60 }], maxMinutes: 10 * 60 })), weekMinutes: 32 * 60 })
const roles: Role[] = ['manager', 'assistant_manager', 'shift_leader', 'shift_leader', 'animal', 'barista', 'barista', 'barista', 'barista', 'barista', 'trainee', 'trainee', 'barista', 'barista']
const team = (): GenPerson[] => roles.map((role, i) => ({ id: i + 1, name: `P${i + 1}`, role, wageCents: 1500, availability: allDay(), preferences: null }))

const input = (perWeekday: number[] | null, o: Partial<GenInput> = {}): GenInput => {
  const w = perWeekday ? projectWeek(days.map((d) => hrs(d)), regular, history(perWeekday)) : null
  return {
    days: days.map((date, i) => ({ date, hours: hrs(date), promos: [], sales: w ? { cents: w.days[i].cents, level: w.days[i].level } : null })),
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
    weekSalesCents: w?.weekCents ?? null,
    ...o,
  }
}
const kinds = (r: ReturnType<typeof generateWeek>) => r.shifts.map((s) => s.note ?? '')

describe('labor target', () => {
  it('without sales there is no labor summary and no busy-day shifts', () => {
    const r = generateWeek(input(null))
    expect(r.summary.labor).toBeNull()
    expect(kinds(r).some((n) => n.startsWith('Busy day'))).toBe(false)
  })

  it('reports the whole week against projected sales, target off', () => {
    const r = generateWeek(input([6000, 6000, 6000, 6000, 6000, 6000]))
    const cost = r.shifts.reduce((a, s) => a + (1500 * (s.endMin - s.startMin)) / 60, 0)
    expect(r.summary.labor).toMatchObject({ costCents: Math.round(cost), salesCents: 3_600_000, targetPct: null, overAtMinimum: false, leftOff: [] })
    expect(r.summary.labor!.pct).toBe(laborPct(cost, 3_600_000))
  })

  it('adds a busy-day Floater 10a–3p and drops the closing Middle on slow days', () => {
    const r = generateWeek(input([4500, 5000, 5000, 5000, 6000, 5000]))
    const busy = r.shifts.filter((s) => s.note?.startsWith('Busy day'))
    expect(busy.map((s) => [s.date, s.startMin, s.endMin, s.segments[0].position])).toEqual([[days[4], 600, 900, 'floater']])
    const mondayClosers = r.shifts.filter((s) => s.date === days[0] && s.note?.startsWith('Closer'))
    expect(mondayClosers.some((s) => s.segments[0].position === 'middle')).toBe(false)
    expect(r.shifts.some((s) => s.date === days[1] && s.note?.startsWith('Closer') && s.segments[0].position === 'middle')).toBe(true)
    expect(r.summary.labor).toMatchObject({ busyDays: [days[4]], slowDays: [days[0]] })
  })

  it('keeps the minimum crews and adds extras only while under the target', () => {
    const sales = [6000, 6000, 6000, 6000, 6000, 6000]
    const free = generateWeek(input(sales))
    const tight = generateWeek(input(sales, { rules: { ...DEFAULT_AUTO_RULES, laborTargetOn: true, laborTargetPct: 14 } }))
    const l = tight.summary.labor!
    expect(free.summary.labor!.pct!).toBeGreaterThan(14)
    expect(l.overAtMinimum).toBe(false)
    expect(l.pct!).toBeLessThanOrEqual(14)
    expect(l.leftOff.length).toBeGreaterThan(0)
    expect(tight.shifts.length).toBeLessThan(free.shifts.length)
    // openers and closers are never cut
    const crews = (r: typeof free) => r.shifts.filter((s) => /^(Opener|Closer)/.test(s.note ?? '')).length
    expect(crews(tight)).toBe(crews(free))
    // only extras are ever left off
    expect(l.leftOff.every((x) => ['rush', 'midday', 'promo', 'busy'].includes(x.kind))).toBe(true)
  })

  it('says when even the minimum crews are over the target', () => {
    const r = generateWeek(input([1500, 1500, 1500, 1500, 1500, 1500], { rules: { ...DEFAULT_AUTO_RULES, laborTargetOn: true, laborTargetPct: 20 } }))
    expect(r.summary.labor!.overAtMinimum).toBe(true)
    expect(r.shifts.every((s) => /^(Opener|Closer)/.test(s.note ?? ''))).toBe(true)
  })

  it('counts kept shifts toward the week', () => {
    const keep = [{ userId: 1, date: days[0], startMin: 6 * 60, endMin: 14 * 60, segments: [{ position: 'window', minutes: 480 }] }]
    const r = generateWeek(input([6000, 6000, 6000, 6000, 6000, 6000], { keep }))
    const cost = [...keep, ...r.shifts].reduce((a, s) => a + (1500 * (s.endMin - s.startMin)) / 60, 0)
    expect(r.summary.labor!.costCents).toBe(Math.round(cost))
  })

  it('with a target, leans toward lower wages when people are otherwise even', () => {
    const ppl = team().map((p) => (p.role === 'barista' ? { ...p, wageCents: p.id % 2 ? 1300 : 1900 } : p))
    const r = generateWeek(input([9000, 9000, 9000, 9000, 9000, 9000], { people: ppl, rules: { ...DEFAULT_AUTO_RULES, laborTargetOn: true, laborTargetPct: 30, aimRequestedHours: false } }))
    const mins = (odd: boolean) => r.shifts.filter((s) => ppl.find((p) => p.id === s.userId)!.role === 'barista' && s.userId % 2 === (odd ? 1 : 0)).reduce((a, s) => a + s.endMin - s.startMin, 0)
    expect(mins(true)).toBeGreaterThan(mins(false))
  })
})

describe('cleaner projections (Dec 17, 2026)', () => {
  it('leaves earlier holidays, special hours and promo days out of the history', () => {
    const t = history([5000, 5000, 5000, 5000, 5000, 5000], 5)
    t.set(addDays(days[0], -7), 9_000_00) // last Monday was a promo
    const skip = new Set([addDays(days[0], -7)])
    expect(projectDay(days[0], hrs(days[0]), regular, t).cents).toBe(600_000)
    // Skipped: the next earlier Monday is used instead, so it's still 4 normal weeks.
    expect(projectDay(days[0], hrs(days[0]), regular, t, 4, skip)).toEqual({ date: days[0], cents: 500_000, weeks: 4 })
  })
  it('learns the promo lift from past promo days, never below normal, capped', () => {
    const t = history([5000, 5000, 5000, 5000, 5000, 5000], 8)
    const p1 = addDays(days[2], -7)
    const p2 = addDays(days[4], -14)
    t.set(p1, 6_000_00)
    t.set(p2, 5_500_00)
    const skip = new Set([p1, p2])
    expect(promoLift(t, [p1, p2], skip)).toBe(1.15)
    expect(promoLift(t, [p1], skip)).toBeNull() // one promo day isn't enough
    t.set(p1, 4_000_00)
    t.set(p2, 4_500_00)
    expect(promoLift(t, [p1, p2], skip)).toBeNull() // promos sold less: no bump
    t.set(p1, 50_000_00)
    t.set(p2, 50_000_00)
    expect(promoLift(t, [p1, p2], skip)).toBe(1.6)
  })
  it("bumps promo days and judges busy and slow against the shop's normal week", () => {
    const t = history([5000, 5000, 5000, 5000, 5000, 5000])
    const w = projectWeek(days.map((d) => hrs(d)), regular, t, { promoDays: new Set([days[2]]), lift: 1.2 })
    expect(w.days[2]).toMatchObject({ cents: 600_000, level: 'busy', lift: 1.2 })
    expect(w.days[1]).toMatchObject({ cents: 500_000, level: null, lift: null })
    expect(w.weekCents).toBe(3_100_000)
    // A short holiday week: the open days are still normal, not "busy" next to the closed day.
    const closed: StoreException = { id: 1, type: 'closed', startDate: days[3], endDate: days[3], openMin: null, closeMin: null, name: 'Holiday', note: null } as StoreException
    const hw = projectWeek(days.map((d) => hrs(d, [closed])), regular, t)
    expect(hw.days.map((d) => d.level)).toEqual([null, null, null, null, null, null])
  })
})
