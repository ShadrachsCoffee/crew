import { describe, expect, it } from 'vitest'
import { coverProblem, DEFAULT_COVERING as S } from '../shared/covering'
import { canManageStore, canSeeWages, canWorkStore, type Actor } from '../shared/rules'

const TODAY = '2026-12-16'
const am = { active: true, role: 'assistant_manager' as const, storeId: 1 }
const ok = (over: Partial<Parameters<typeof coverProblem>[0]> = {}) => coverProblem({ fromDate: TODAY, toDate: '2026-12-23', person: am, storeId: 1, ...over }, TODAY, S)

describe('naming someone to cover', () => {
  it('an Assistant Manager at the shop, for set dates', () => expect(ok()).toBeNull())
  it('only an active Assistant Manager at this shop', () => {
    expect(ok({ person: { ...am, role: 'shift_leader' } })).toMatch(/Only an Assistant Manager/)
    expect(ok({ person: { ...am, storeId: 2 } })).toMatch(/Only an Assistant Manager/)
    expect(ok({ person: { ...am, active: false } })).toMatch(/Only an Assistant Manager/)
    expect(ok({ person: null })).toMatch(/Only an Assistant Manager/)
  })
  it('dates: not in the past, in order, at most 31 days, within 13 weeks', () => {
    expect(ok({ fromDate: '2026-12-15' })).toMatch(/past/)
    expect(ok({ toDate: '2026-12-15' })).toMatch(/before the first day/)
    expect(ok({ toDate: '2027-01-15' })).toBeNull() // 31 days
    expect(ok({ toDate: '2027-01-16' })).toMatch(/at most 31 days/)
    expect(ok({ fromDate: '2027-04-01', toDate: '2027-04-02' })).toMatch(/Start within 13 weeks/)
    expect(ok({ fromDate: 'x' })).toMatch(/Pick the first and last day/)
  })
})

describe('what covering allows', () => {
  const crew: Actor = { id: 8, access: 'crew', storeId: 1, regionalStoreIds: [] }
  const covering: Actor = { ...crew, coverStoreId: 1 }
  it('day-to-day work at the covered store only', () => {
    expect(canWorkStore(crew, 1)).toBe(false)
    expect(canWorkStore(covering, 1)).toBe(true)
    expect(canWorkStore(covering, 2)).toBe(false)
  })
  it('not the rest: team, wages, settings stay with managers', () => {
    expect(canManageStore(covering, 1)).toBe(false)
    expect(canSeeWages(covering, 1)).toBe(false)
  })
  it('managers and above keep their access', () => {
    expect(canWorkStore({ id: 7, access: 'manager', storeId: 1, regionalStoreIds: [] }, 1)).toBe(true)
    expect(canWorkStore({ id: 2, access: 'regional', storeId: null, regionalStoreIds: [1] }, 1)).toBe(true)
  })
})
