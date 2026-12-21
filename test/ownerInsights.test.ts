import { describe, expect, it } from 'vitest'
import { checkThankYou, thankYouText, THANK_YOU_MAX, dropInList, evaluatorPairs, normalizeTargets, payoutEstimate, riskLevel, riskSignals, succession, targetStatus, targetsFor, thanksReasons } from '../shared/ownerInsights'
import { DEFAULT_INSIGHTS } from '../shared/insightSettings'
import type { PersonFacts } from '../shared/insights'
import { normalizeBonusSettings } from '../shared/bonus'

const today = '2026-12-21'
const facts = (f: Partial<PersonFacts> = {}): PersonFacts => ({
  shifts: 20, checked: 20, onTime: 20, onTimePct: 100, lates: 0, noShows: 0, lates30: 0, latesPrior60: 0, missingClockOuts: 0,
  positions: {}, positionsWorked: [], opensOrCloses: 0, pickups90: 0, pickups30: 0, scheduledWeekMinutes: 30 * 60, wantedWeekMinutes: null, latestReview: null, ...f,
})

describe('where to drop in', () => {
  it('ranks shops by how much a visit counts and says why', () => {
    const list = dropInList(
      [
        { storeId: 1, store: 'A', score: 90, trend: 'up', lastVisit: '2026-12-10', onesLastVisit: 0, openComplaints: 0 },
        { storeId: 2, store: 'B', score: 62, trend: 'down', lastVisit: null, onesLastVisit: 0, openComplaints: 1 },
        { storeId: 3, store: 'C', score: 80, trend: null, lastVisit: '2026-11-10', onesLastVisit: 2, openComplaints: 0 },
      ],
      today,
    )
    expect(list.map((x) => x.store)).toEqual(['B', 'C'])
    expect(list[0].reasons).toEqual(['never evaluated in Crew', 'graded 62 of 100', 'grade falling', '1 complaint not won back'])
    expect(list[1].reasons).toEqual(['last evaluated 41 days ago', '2 items scored 1 last visit'])
  })
})

describe('who could step in', () => {
  const p = (id: number, role: any, bench: string | null = null, since = '2024-01-01') => ({ id, name: `P${id}`, role, hireDate: '2023-01-01', roleSince: since, benchRole: bench })
  it('is ready when an Assistant Manager is on the bench', () => {
    expect(succession([p(1, 'manager'), p(2, 'assistant_manager', 'assistant_manager')], today).status).toBe('ready')
  })
  it('is thin with Assistant Managers but none ready, none without one', () => {
    expect(succession([p(1, 'manager'), p(2, 'assistant_manager')], today).status).toBe('thin')
    const none = succession([p(1, 'manager', null, '2026-10-01'), p(3, 'shift_leader')], today)
    expect(none.status).toBe('none')
    expect(none.notes.join(' ')).toMatch(/under 6 months/)
  })
})

describe('at risk of leaving', () => {
  const person = { id: 1, firstName: 'A', role: 'barista' as const, roleSince: '2026-06-01', raiseCheckOverdueDays: null, waitsInARow: 0 }
  it('needs two signals to be at risk', () => {
    const one = riskSignals(person, facts({ wantedWeekMinutes: 38 * 60, scheduledWeekMinutes: 24 * 60 }), today, DEFAULT_INSIGHTS)
    expect(one).toHaveLength(1)
    expect(riskLevel(one)).toBe('watch')
    const two = riskSignals({ ...person, raiseCheckOverdueDays: 20 }, facts({ lates30: 3, latesPrior60: 1 }), today, DEFAULT_INSIGHTS)
    expect(two).toEqual(['3 late or missed clock-ins in 30 days (1 in the 60 before)', 'raise check 20 days overdue'])
    expect(riskLevel(two)).toBe('at_risk')
    expect(riskLevel(riskSignals(person, facts(), today, DEFAULT_INSIGHTS))).toBeNull()
  })
})

describe('people to thank', () => {
  it('lists anniversaries in the next 30 days, attendance and promotions', () => {
    const r = thanksReasons({ id: 1, name: 'A', store: 'S', hireDate: '2024-01-08', facts: facts({ checked: 30 }), promotedTo: { role: 'animal', date: '2026-12-01' } }, today, DEFAULT_INSIGHTS)
    expect(r[0]).toMatch(/^promoted to Animal/)
    expect(r.some((x) => x.startsWith('3 years with us'))).toBe(true)
    expect(r.some((x) => x.startsWith('on time for all 30'))).toBe(true)
  })
  it('skips an anniversary that already passed', () => {
    expect(thanksReasons({ id: 1, name: 'A', store: 'S', hireDate: '2024-12-01' }, today, DEFAULT_INSIGHTS)).toEqual([])
  })
})

describe('evaluator agreement', () => {
  it('pairs the same shop and month by different people', () => {
    const e = (id: number, who: number, date: string, g: number[]) => ({ id, storeId: 1, store: 'A', visitDate: date, evaluatorId: who, evaluator: `E${who}`, categories: ['linebusting', 'hustle'].map((key, i) => ({ key, grade: g[i] })) })
    const pairs = evaluatorPairs([e(1, 10, '2026-11-03', [5, 3]), e(2, 11, '2026-11-20', [3, 3]), e(3, 10, '2026-11-25', [4, 4]), e(4, 11, '2026-10-01', [1, 1])])
    expect(pairs.length).toBeGreaterThan(0)
    expect(pairs.every((p) => p.month === '2026-11' && p.a.evaluator !== p.b.evaluator)).toBe(true)
    const first = pairs.find((p) => p.a.id === 1 && p.b.id === 2)!
    expect(first.gap).toBe(1)
  })
})

describe('yearly targets', () => {
  it('keeps sane numbers and lets a shop override', () => {
    const t = normalizeTargets({ all: { salesGrowthPct: 5, laborPct: 'x', turnoverPct: 900 }, byStore: { '3': { laborPct: 24 }, bad: { laborPct: 1 } } }, 2026)
    expect(t.all).toEqual({ salesGrowthPct: 5, laborPct: null, turnoverPct: null })
    expect(t.byStore).toEqual({ '3': { laborPct: 24 } })
    expect(targetsFor(t, 3)).toEqual({ salesGrowthPct: 5, laborPct: 24, turnoverPct: null })
    expect(targetStatus({ salesGrowthPct: 6, laborPct: 25, turnoverPct: 80 }, targetsFor(t, 3))).toEqual({ sales: true, labor: false, turnover: null })
  })
})

describe('bonus payout estimates', () => {
  it('scales by score, adds team wins, and prorates new hires', () => {
    const est = payoutEstimate(80, [{ role: 'barista', hireDate: '2025-01-01' }, { role: 'barista', hireDate: '2026-11-15' }, { role: 'manager', hireDate: '2020-01-01' }], { barista: 10000, manager: 50000 }, 1, 2000, '2026-10-01')!
    const barista = est.byRole.find((r) => r.role === 'barista')!
    // full share + (1 - 45/91) share of (8000 + 2000)
    expect(barista.cents).toBe(Math.round((1 + (1 - 45 / 91)) * 10000))
    expect(est.byRole.find((r) => r.role === 'manager')!.cents).toBe(42000)
    expect(est.people).toBe(3)
    expect(payoutEstimate(null, [], {}, 0, 0, '2026-10-01')).toBeNull()
  })
  it('bonus settings keep only positive role amounts', () => {
    const s = normalizeBonusSettings({ payouts: { barista: 5000, trainee: -1, nobody: 3 }, winnerExtraCents: 1500 })
    expect(s.payouts).toEqual({ barista: 5000 })
    expect(s.winnerExtraCents).toBe(1500)
  })
})

describe('thank-you texts', () => {
  it('needs a note under the limit and tidies spaces', () => {
    expect(checkThankYou('  ')).toEqual({ ok: false, error: 'Write a note first.' })
    expect(checkThankYou('x'.repeat(THANK_YOU_MAX + 1)).ok).toBe(false)
    expect(checkThankYou(' Thanks   for\n picking up Saturday! ')).toEqual({ ok: true, note: 'Thanks for picking up Saturday!' })
  })
  it('is signed by the owner and says replies are not read', () => {
    expect(thankYouText('Thank you, Grayson!', 'Sam Owner')).toBe('Thank you, Grayson! — Sam Owner, Shadrach’s Coffee. Replies to this number aren’t read.')
  })
})
