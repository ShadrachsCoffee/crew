import { describe, expect, it } from 'vitest'
import { averageRating, canCorrect, coachingProblem, newHireChecklist, reviewProblem } from '../shared/teamRecords'

const areas = ['Speed', 'Quality', 'Teamwork', 'Reliability']
const full = { Speed: 3, Quality: 4, Teamwork: 3, Reliability: 2 }
const today = '2026-12-16'

describe('reviewProblem', () => {
  const ok = { date: today, ratings: full, strengths: 'Fast', workOn: 'Timing' }
  it('accepts a complete review', () => expect(reviewProblem(ok, areas, today)).toBeNull())
  it('needs every area rated 1–4', () => {
    expect(reviewProblem({ ...ok, ratings: { ...full, Speed: undefined as unknown as number } }, areas, today)).toBe('Rate Speed.')
    expect(reviewProblem({ ...ok, ratings: { ...full, Quality: 5 } }, areas, today)).toBe('Rate Quality.')
    expect(reviewProblem({ ...ok, ratings: { ...full, Quality: 0 } }, areas, today)).toBe('Rate Quality.')
  })
  it('rejects future or missing dates', () => {
    expect(reviewProblem({ ...ok, date: '2026-12-17' }, areas, today)).toMatch(/future/)
    expect(reviewProblem({ ...ok, date: '' }, areas, today)).toMatch(/date/)
  })
  it('needs strengths and to-work-on, not just spaces', () => {
    expect(reviewProblem({ ...ok, strengths: '   ' }, areas, today)).toMatch(/strengths/)
    expect(reviewProblem({ ...ok, workOn: '' }, areas, today)).toMatch(/work on/)
  })
  it('caps text length', () => expect(reviewProblem({ ...ok, goals: 'x'.repeat(2001) }, areas, today)).toMatch(/2000/))
  it('uses the areas it is given', () => expect(reviewProblem({ ...ok, ratings: { Speed: 1 } }, ['Speed'], today)).toBeNull())
})

describe('coachingProblem', () => {
  const ok = { kind: 'verbal_warning' as const, date: '2026-12-15', what: 'Late 3 times', agreed: 'Two alarms' }
  it('accepts a complete note', () => expect(coachingProblem(ok, today)).toBeNull())
  it('rejects an unknown kind', () => expect(coachingProblem({ ...ok, kind: 'firing' as never }, today)).toMatch(/Pick Coaching/))
  it('needs what happened and what was agreed', () => {
    expect(coachingProblem({ ...ok, what: ' ' }, today)).toMatch(/happened/)
    expect(coachingProblem({ ...ok, agreed: '' }, today)).toMatch(/agreed/)
  })
  it('check-in must be after today', () => {
    expect(coachingProblem({ ...ok, checkInOn: today }, today)).toMatch(/after today/)
    expect(coachingProblem({ ...ok, checkInOn: '2026-12-30' }, today)).toBeNull()
  })
  it('rejects a future conversation date', () => expect(coachingProblem({ ...ok, date: '2026-12-20' }, today)).toMatch(/future/))
})

describe('canCorrect', () => {
  const t0 = Date.UTC(2026, 11, 1)
  const row = { createdBy: 7, createdAt: t0 }
  it('the author, within 7 days', () => expect(canCorrect(row, 7, t0 + 6 * 86_400_000)).toBe(true))
  it('not after 7 days', () => expect(canCorrect(row, 7, t0 + 8 * 86_400_000)).toBe(false))
  it('not someone else', () => expect(canCorrect(row, 4, t0 + 1000)).toBe(false))
})

describe('averageRating', () => {
  it('one decimal', () => expect(averageRating(full)).toBe(3))
  it('rounds', () => expect(averageRating({ a: 4, b: 3, c: 3 })).toBe(3.3))
  it('null when empty', () => expect(averageRating({})).toBeNull())
})

describe('newHireChecklist', () => {
  const base = { today, signedIn: true, availabilitySet: false, preferencesSet: true, firstShift: true, firstCheckInDone: false }
  it('shows for the first 30 days', () => {
    const c = newHireChecklist({ ...base, hireDate: '2026-11-20' })
    expect(c?.map((i) => [i.key, i.done])).toEqual([
      ['signed_in', true],
      ['availability', false],
      ['preferences', true],
      ['first_shift', true],
      ['check_in', false],
    ])
  })
  it('gone after 30 days', () => expect(newHireChecklist({ ...base, hireDate: '2026-11-10' })).toBeNull())
  it('shows for someone starting soon', () => expect(newHireChecklist({ ...base, hireDate: '2026-12-20' })).not.toBeNull())
  it('leaves out the check-in when there is none', () => expect(newHireChecklist({ ...base, hireDate: today, firstCheckInDone: null })?.some((i) => i.key === 'check_in')).toBe(false))
  it('no hire date, no checklist', () => expect(newHireChecklist({ ...base, hireDate: null })).toBeNull())
})
