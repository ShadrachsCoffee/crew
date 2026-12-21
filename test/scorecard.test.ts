import { describe, expect, it } from 'vitest'
import { markOf, scorecard, summaryOf } from '../shared/scorecard'
import { POSITIONS } from '../shared/constants'

const reg = (o: Partial<{ orders: number; avgTicketCents: number; addonPct: number | null; foodPct: number; itemsPerOrder: number; ringSecs: number | null }>) => ({
  orders: 200, salesCents: 0, avgTicketCents: 800, addonPct: 30, foodPct: 6, itemsPerOrder: 1.4, ringSecs: 70, ...o,
})
const noPositions = () => Object.fromEntries(POSITIONS.map((p) => [p, []])) as never

describe('scorecard marks', () => {
  it('is On par within 5% and Ahead or Behind outside it', () => {
    expect(markOf(840, 800, 'higher', 'relative').mark).toBe('ahead')
    expect(markOf(820, 800, 'higher', 'relative').mark).toBe('par')
    expect(markOf(750, 800, 'higher', 'relative').mark).toBe('behind')
  })
  it('treats lower as better for ring time', () => {
    expect(markOf(60, 70, 'lower', 'relative').mark).toBe('ahead')
    expect(markOf(90, 70, 'lower', 'relative').mark).toBe('behind')
  })
  it('compares percentages by points', () => {
    expect(markOf(33, 30, 'higher', 'points').mark).toBe('ahead')
    expect(markOf(28, 30, 'higher', 'points').mark).toBe('par')
  })
})

describe('scorecard', () => {
  it('waits for 50 orders before marking register numbers', () => {
    const { lines } = scorecard({ userId: 1, register: { them: reg({ orders: 20, avgTicketCents: 2000 }), shop: reg({}) }, positions: noPositions(), onTime: { them: null, shop: null, shiftsChecked: 0 }, late: 0, noClockIn: 0 })
    const t = lines.find((l) => l.key === 'ticket')!
    expect(t.mark).toBe('thin')
    expect(t.note).toContain('20 of 50')
  })
  it('marks pace as an estimate and waits for rush hours', () => {
    const positions = noPositions() as Record<string, unknown[]>
    positions.hot_bar = [{ userId: 1, minutes: 600, rushHours: 4, pace: null }]
    positions.window = [{ userId: 1, minutes: 600, rushHours: 12, pace: 0.08 }]
    const { lines } = scorecard({ userId: 1, register: { them: null, shop: null }, positions: positions as never, onTime: { them: null, shop: null, shiftsChecked: 0 }, late: 0, noClockIn: 0 })
    expect(lines.find((l) => l.key === 'pace-hot_bar')).toMatchObject({ mark: 'thin', estimate: true })
    expect(lines.find((l) => l.key === 'pace-window')).toMatchObject({ mark: 'ahead', estimate: true })
  })
  it('sums up 2 strengths and 1 thing to work on, biggest gaps first', () => {
    const { lines, summary } = scorecard({ userId: 1, register: { them: reg({ avgTicketCents: 900, addonPct: 40, ringSecs: 100 }), shop: reg({}) }, positions: noPositions(), onTime: { them: 100, shop: 90, shiftsChecked: 20 }, late: 0, noClockIn: 0 })
    expect(lines.find((l) => l.key === 'onTime')?.mark).toBe('ahead')
    expect(summary).toBe('Strong on average ticket and add-ons. Ring time per order is behind the shop.')
    expect(summaryOf([])).toBeNull()
  })
})
