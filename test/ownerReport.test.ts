import { describe, expect, it } from 'vitest'
import { DEFAULT_SHOP_GRADES, type ShopGrade } from '../shared/shopGrades'
import { management, measureAverages, shopRecs, strengths, topRecs, trendOf, type Extras, type Week } from '../shared/ownerReport'

const weeks = (sales: number[], labor: (number | null)[] = sales.map(() => 25)): Week[] =>
  sales.map((s, i) => ({ weekStart: `2026-09-${String(14 + i).padStart(2, '0')}`, salesCents: s, orders: null, avgTicketCents: null, laborPct: labor[i], splhCents: null, onTimePct: 95 }))

const extras = (o: Partial<Extras> = {}): Extras => ({
  weeks: weeks(Array(13).fill(100_000_00)),
  now: { salesCents: 1_300_000_00, orders: null, avgTicketCents: 900, laborPct: 28, splhCents: 15000, laborCostCents: 364_000_00, onTimePct: 95, compCents: 50_000_00, days: 78 },
  laborTargetPct: 25,
  laborOverCents: 39_000_00,
  worstPart: { weekday: 1, part: 'close', splhCents: 9000 },
  bestPart: null,
  overCapacity: [],
  bench: [],
  ...o,
})

const grade = (storeId: number, store: string, measures: { key: string; value: number; score: number; unit?: string; area?: string }[], extra: Partial<ShopGrade> = {}): ShopGrade & { store: string } => ({
  storeId,
  store,
  isNew: false,
  score: 70,
  letter: 'C',
  change: 0,
  trend: null,
  areas: (['people', 'sales', 'cost', 'reliability', 'followThrough'] as const).map((area) => ({
    area,
    weight: DEFAULT_SHOP_GRADES.weights[area],
    score: 70,
    letter: 'C',
    measures: measures.filter((m) => (m.area ?? 'cost') === area).map((m) => ({ key: m.key, label: m.key, unit: (m.unit ?? 'pct') as 'pct', value: m.value, score: m.score, basis: '' })),
  })),
  ...extra,
})

describe('trends', () => {
  it('compares the first 4 weeks with the last 4', () => {
    const t = trendOf(weeks([100, 100, 100, 100, 100, 100, 100, 100, 110, 110, 110, 110, 110].map((x) => x * 100_00)), 'salesCents')
    expect(t).toMatchObject({ change: 10, dir: 'up', good: true })
    const l = trendOf(weeks(Array(13).fill(1), [25, 25, 25, 25, 26, 26, 26, 26, 26, 28, 28, 28, 28]), 'laborPct')
    expect(l).toMatchObject({ change: 3, dir: 'up', good: false })
    expect(trendOf(weeks(Array(13).fill(1), Array(13).fill(25.5)), 'laborPct').dir).toBe('steady')
  })
  it('needs 8 weeks', () => {
    expect(trendOf(weeks([1, 1, 1, 1, 1, 1].map((x) => x * 100)), 'salesCents').dir).toBeNull()
  })
})

describe('recommendations', () => {
  const t = DEFAULT_SHOP_GRADES
  it('turns a low number into a recommendation with the numbers and a next step', () => {
    const g = grade(1, 'Caraway Road', [{ key: 'laborOverPts', value: 3, score: 25 }])
    const r = shopRecs(g, extras(), {}, t)
    expect(r[0].text).toContain('28% of sales against a 25% target, about $39,000 over')
    expect(r[0].text).toContain('Tue closes')
  })
  it("skips numbers scored against the other shops when they're within 5% of the average", () => {
    const g = grade(1, 'A', [{ key: 'avgTicketCents', value: 878, score: 20, unit: 'cents', area: 'sales' }])
    expect(shopRecs(g, extras(), { avgTicketCents: 889 }, t)).toEqual([])
    expect(shopRecs(g, extras(), { avgTicketCents: 950 }, t)).toHaveLength(1)
  })
  it('ranks by area weight and gap, 3 at most, and adds trends going the wrong way', () => {
    const g = grade(1, 'A', [
      { key: 'turnoverPct', value: 150, score: 10, area: 'people' },
      { key: 'lateOrders', value: 2, score: 50, area: 'followThrough' },
      { key: 'onTimePct', value: 88, score: 30, area: 'reliability' },
      { key: 'compPct', value: 12, score: 20 },
    ])
    const r = shopRecs(g, extras({ weeks: weeks([120, 120, 120, 120, 110, 110, 100, 100, 100, 100, 100, 100, 100].map((x) => x * 100_00)) }), { compPct: 7 }, t)
    expect(r).toHaveLength(3)
    expect(r[0].key).toBe('turnoverPct')
    expect(r.map((x) => x.key)).not.toContain('lateOrders')
  })
  it('groups the same recommendation across shops on the top list', () => {
    const a = shopRecs(grade(1, 'A', [{ key: 'turnoverPct', value: 150, score: 10, area: 'people' }]), undefined, {}, t)
    const b = shopRecs(grade(2, 'B', [{ key: 'turnoverPct', value: 140, score: 20, area: 'people' }]), undefined, {}, t)
    const top = topRecs([...a, ...b])
    expect(top).toHaveLength(1)
    expect(top[0]).toMatchObject({ store: 'A', alsoAt: ['B'] })
  })
  it('lists strengths and averages', () => {
    const g = grade(1, 'A', [{ key: 'onTimePct', value: 99, score: 100, area: 'reliability' }])
    expect(strengths(g)).toEqual(['onTimePct: 99%'])
    expect(measureAverages([g, grade(2, 'B', [{ key: 'onTimePct', value: 95, score: 80, area: 'reliability' }])]).onTimePct).toBe(97)
  })
})

describe('for upper management', () => {
  it('adds up money at stake, the watch list, learn-from and the bench', () => {
    const a = grade(1, 'A', [{ key: 'onTimePct', value: 99, score: 100, area: 'reliability' }], { trend: 'down', change: -10, score: 70, letter: 'C' })
    const b = grade(2, 'B', [{ key: 'onTimePct', value: 90, score: 60, area: 'reliability' }])
    b.areas.find((x) => x.area === 'reliability')!.score = 60
    Object.assign(a.areas.find((x) => x.area === 'reliability')!, { score: 100, letter: 'A' })
    const m = management([a, b], new Map([[1, extras({ bench: [{ name: 'Avery Murphy', role: 'assistant_manager' }] })], [2, extras({ laborOverCents: 0, now: { ...extras().now, compCents: null } })]]))
    expect(m.moneyTotal).toEqual({ laborOverCents: 39_000_00, compCents: 50_000_00 })
    expect(m.watch[0]).toMatchObject({ store: 'A', why: 'Grade is C, down 10 points' })
    expect(m.learnFrom).toHaveLength(1) // the other areas' best is a C: nothing to copy
    expect(m.learnFrom.find((x) => x.area === 'reliability')?.store).toBe('A')
    expect(m.bench[0].people[0].name).toBe('Avery Murphy')
    expect(m.noBench).toEqual(['B'])
    expect(m.weakestPart[0].text).toContain('Tue closes')
  })
  it("says it doesn't know comps rather than $0", () => {
    const m = management([grade(1, 'A', [])], new Map([[1, extras({ laborOverCents: 0, now: { ...extras().now, compCents: null } })]]))
    expect(m.moneyTotal).toEqual({ laborOverCents: 0, compCents: null })
  })
  it('calls a number a strength only when it meets its target, and shows the target', () => {
    const g = grade(1, 'A', [{ key: 'turnoverPct', value: 61, score: 98.9, area: 'people' }, { key: 'onTimePct', value: 98, score: 100, area: 'reliability' }])
    for (const a of g.areas) for (const m of a.measures) m.basis = 'Full marks 97% or more · failing 85%'
    expect(strengths(g)).toEqual(['onTimePct: 98% (target 97% or more)'])
  })
})
