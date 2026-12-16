import { describe, expect, it } from 'vitest'
import { checkTaker, isLeaderSpot, pastCutoff, type SwapShift, type TakerCheck } from '../shared/shiftSwaps'
import type { Role } from '../shared/constants'
import type { Availability } from '../shared/availability'

const H = 3_600_000
let nextId = 1
const sh = (userId: number, date: string, start: number, end: number, position = 'window'): SwapShift => ({
  id: nextId++,
  userId,
  date,
  startMin: start * 60,
  endMin: end * 60,
  startsAt: 0,
  segments: [{ position, minutes: (end - start) * 60 }],
})
const base = (shift: SwapShift, over: Partial<TakerCheck> = {}): TakerCheck => ({
  shift,
  role: 'barista',
  ownShifts: [],
  timeOff: [],
  availability: null,
  preferences: null,
  leaderSpot: false,
  overtimeMinutes: 40 * 60,
  ...over,
})

describe('the 12-hour cutoff', () => {
  it('allows a swap 12 hours or more ahead, not less', () => {
    expect(pastCutoff(13 * H, 0)).toBe(false)
    expect(pastCutoff(12 * H, 0)).toBe(false)
    expect(pastCutoff(11 * H, 0)).toBe(true)
    expect(pastCutoff(0, 5)).toBe(true)
  })
})

describe('who can take a shift', () => {
  const fri = sh(1, '2026-12-18', 9, 15)

  it('anyone free can take it', () => {
    const r = checkTaker(base(fri))
    expect(r.blocked).toEqual([])
    expect(r.weekBefore).toBe(0)
    expect(r.weekAfter).toBe(6 * 60)
  })

  it('not on approved time off; pending time off is only a warning', () => {
    expect(checkTaker(base(fri, { timeOff: [{ startDate: '2026-12-17', endDate: '2026-12-19', status: 'approved' }] })).blocked).toContain('Has approved time off that day')
    const p = checkTaker(base(fri, { timeOff: [{ startDate: '2026-12-18', endDate: '2026-12-18', status: 'pending' }] }))
    expect(p.blocked).toEqual([])
    expect(p.warnings).toContain('Asked for that day off (not decided)')
  })

  it('not when already working then', () => {
    expect(checkTaker(base(fri, { ownShifts: [sh(2, '2026-12-18', 14, 18)] })).blocked).toContain('Already working at that time')
  })

  it('two shifts a day are fine up to 8 hours', () => {
    expect(checkTaker(base(fri, { ownShifts: [sh(2, '2026-12-18', 5, 7)] })).blocked).toEqual([])
    expect(checkTaker(base(fri, { ownShifts: [sh(2, '2026-12-18', 5, 8)] })).blocked[0]).toMatch(/9h that day/)
  })

  it('not over 40 hours a week', () => {
    const week = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17'].map((d) => sh(2, d, 6, 14))
    expect(checkTaker(base(fri, { ownShifts: week })).blocked).toEqual([]) // 38h
    const r = checkTaker(base(fri, { ownShifts: [...week, sh(2, '2026-12-19', 6, 9)] }))
    expect(r.blocked[0]).toMatch(/41h that week/)
    expect(r.weekBefore).toBe(35 * 60)
  })

  it('in a trade, hours count the shift given up before but not after', () => {
    const r = checkTaker(base(fri, { ownShifts: [sh(2, '2026-12-14', 9, 15)], giveUpMinutes: 6 * 60 }))
    expect(r.weekBefore).toBe(12 * 60)
    expect(r.weekAfter).toBe(12 * 60)
  })

  it('warns outside availability and for a Rather not position', () => {
    const availability: Availability = {
      weekMinutes: 30 * 60,
      days: Array.from({ length: 6 }, () => ({ on: true, windows: [{ from: 5 * 60, to: 12 * 60 }], maxMinutes: 8 * 60 })),
    }
    const r = checkTaker(
      base(fri, {
        availability,
        preferences: { positions: { window: 'avoid', hot_bar: 'ok', middle: 'ok', line_buster: 'ok', floater: 'ok' }, time: 'any' },
      }),
    )
    expect(r.blocked).toEqual([])
    expect(r.warnings.some((w) => w.startsWith('Outside their availability'))).toBe(true)
    expect(r.warnings.some((w) => w.startsWith('Would rather not work'))).toBe(true)
  })
})

describe('leader spots', () => {
  const roles: Record<number, Role> = { 1: 'shift_leader', 2: 'barista', 3: 'assistant_manager' }
  const roleOf = (id: number) => roles[id] ?? null
  const open = sh(1, '2026-12-18', 5, 13)

  it('a leader giving up a shift with no other leader on is a leader spot', () => {
    const day = [open, sh(2, '2026-12-18', 6, 12)]
    expect(isLeaderSpot(open, 'shift_leader', day, roleOf)).toBe(true)
    expect(checkTaker(base(open, { leaderSpot: true, role: 'barista' })).blocked[0]).toMatch(/Shift Leader or above/)
    expect(checkTaker(base(open, { leaderSpot: true, role: 'assistant_manager' })).blocked).toEqual([])
  })

  it('not when another leader overlaps, or when the giver is not a leader', () => {
    expect(isLeaderSpot(open, 'shift_leader', [open, sh(3, '2026-12-18', 10, 18)], roleOf)).toBe(false)
    expect(isLeaderSpot(open, 'barista', [open], roleOf)).toBe(false)
  })
})
