import { describe, expect, it } from 'vitest'
import {
  DEFAULT_BONUS_SETTINGS,
  bonusScore,
  bonusTeams,
  combineGrades,
  complaintFined,
  gradePoints,
  laborGrade,
  monthRange,
  normalizeBonusSettings,
  quarterMonths,
  shiftMonth,
  teamStandings,
} from '../shared/bonus'

describe('shop bonus score', () => {
  it("matches the owner's Southwest example: 68 earned, two fines, 64 / 100", () => {
    const s = bonusScore({ labor: 5, linebusting: 3, health: 2, culture: 3, hustle: 3 }, [
      { kind: 'phone', count: 1 },
      { kind: 'complaint', count: 1 },
    ])
    expect(s.categories.map((c) => c.points)).toEqual([30, 12, 8, 9, 9])
    expect(s.categories.map((c) => c.lost)).toEqual([0, 8, 12, 6, 6])
    expect(s.earned).toBe(68)
    expect(s.finePoints).toBe(4)
    expect(s.final).toBe(64)
    expect(s.complete).toBe(true)
  })

  it('a grade earns 100/80/60/40/0% of the points', () => {
    expect([5, 4, 3, 2, 1].map((g) => gradePoints(15, g))).toEqual([15, 12, 9, 6, 0])
  })

  it('is incomplete without every grade, and never below 0', () => {
    const s = bonusScore({ labor: 1, linebusting: 1 }, [{ kind: 'dress', count: 3 }])
    expect(s.complete).toBe(false)
    expect(s.missing).toEqual(['health', 'culture', 'hustle'])
    expect(s.final).toBe(0)
  })

  it('merges fines of the same kind', () => {
    const s = bonusScore({}, [
      { kind: 'phone', count: 1 },
      { kind: 'phone', count: 2 },
    ])
    expect(s.fines).toEqual([{ kind: 'phone', count: 3, points: 6 }])
  })

  it('grades labor by distance from target, over or under', () => {
    expect(laborGrade(25, 25)).toBe(5)
    expect(laborGrade(26.5, 25)).toBe(4)
    expect(laborGrade(22.5, 25)).toBe(3)
    expect(laborGrade(29, 25)).toBe(2)
    expect(laborGrade(31, 25)).toBe(1)
  })

  it('combines several evaluations in a month', () => {
    expect(combineGrades([3, 4])).toBe(4)
    expect(combineGrades([3, null])).toBe(3)
    expect(combineGrades([])).toBeNull()
  })

  it('fines a complaint not won back, or left open past its due date', () => {
    expect(complaintFined({ outcome: 'won_back', dueDate: '2026-12-01' }, '2026-12-21')).toBe(false)
    expect(complaintFined({ outcome: 'open', dueDate: '2026-12-24' }, '2026-12-21')).toBe(false)
    expect(complaintFined({ outcome: 'open', dueDate: '2026-12-20' }, '2026-12-21')).toBe(true)
    expect(complaintFined({ outcome: 'not_won_back', dueDate: '2026-12-24' }, '2026-12-21')).toBe(true)
  })
})

describe('teams', () => {
  const stores = [
    { id: 1, name: 'Caraway Road' },
    { id: 4, name: 'Hilltop' },
    { id: 7, name: 'Nettleton Ave' },
    { id: 11, name: 'Red Wolf Blvd' },
    { id: 12, name: 'Southwest Drive' },
    { id: 14, name: 'Valley View' },
  ]
  it("finds the owner's teams by shop name", () => {
    expect(bonusTeams(DEFAULT_BONUS_SETTINGS, stores)).toEqual([
      { name: 'Team A', storeIds: [14, 12, 1] },
      { name: 'Team B', storeIds: [4, 7, 11] },
    ])
  })

  it('names a winner only when every shop is complete', () => {
    const teams = [
      { name: 'A', storeIds: [1, 2] },
      { name: 'B', storeIds: [3] },
    ]
    const partial = teamStandings(teams, new Map([[1, { final: 80, complete: true }], [3, { final: 70, complete: true }]]))
    expect(partial[0].average).toBeNull()
    expect(partial[0].soFar).toBe(80)
    expect(partial.some((t) => t.winner)).toBe(false)
    const done = teamStandings(teams, new Map([[1, { final: 80, complete: true }], [2, { final: 61, complete: true }], [3, { final: 70, complete: true }]]))
    expect(done[0].average).toBe(70.5)
    expect(done[0].winner).toBe(true)
    expect(done[1].winner).toBe(false)
  })

  it('keeps each shop on one team when saving', () => {
    const s = normalizeBonusSettings({ teams: [{ name: 'A', storeIds: [1, 2] }, { name: 'B', storeIds: [2, 3] }], weights: { labor: 500 } })
    expect(s.teams).toEqual([
      { name: 'A', storeIds: [1, 2] },
      { name: 'B', storeIds: [3] },
    ])
    expect(s.weights.labor).toBe(30)
  })
})

describe('months', () => {
  it('works out ranges and quarters', () => {
    expect(monthRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(quarterMonths('2026-11')).toEqual(['2026-10', '2026-11', '2026-12'])
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
  })
})
