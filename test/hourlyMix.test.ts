import { describe, expect, it } from 'vitest'
import { emptyCounts, hourlyMixes, NEW_MENU_GROUP_NAMES } from '../shared/touchpointReports'
import { DEFAULT_CAPACITY, DEFAULT_TIMING, workload, type MixPull } from '../shared/workload'

const row = (hour: number, group: string, choice: string, count: number) => ({ hour, group, choice, count })

describe('hourly drink mix from the feed', () => {
  it('reads only current-menu drink groups', () => {
    expect(NEW_MENU_GROUP_NAMES).toContain('NM - Drink Style')
    expect(new Set(NEW_MENU_GROUP_NAMES).size).toBe(NEW_MENU_GROUP_NAMES.length)
  })

  it('counts each hour on its own and skips hours with no drinks', () => {
    const out = hourlyMixes([
      row(7, 'NM - Drink Style', 'Hot', 40),
      row(7, 'NM - Drink Style', 'Iced', 60),
      row(13, 'NM - Drink Style', 'Iced', 30),
      row(13, 'NM - Energy/Lemonade Drink Base', 'Lemonade', 10),
      row(15, 'NM - Sizes', '16oz', 5), // a size alone isn't a drink type
    ])
    expect(out.map((h) => h.hour)).toEqual([7, 13])
    expect(out[0].mix.counts.hot).toBe(40)
    expect(out[0].mix.counts.icedEspresso).toBe(60)
    // Iced on an energy base is an energy drink, not iced espresso
    expect(out[1].mix.counts.energy).toBe(10)
    expect(out[1].mix.counts.icedEspresso).toBe(20)
  })

  it('lets each hour use its own mix in Station workload', () => {
    // One Monday: hot-heavy at 7, iced-and-blended at 13, same sales each hour.
    const day = '2026-12-14'
    const sales = [7, 13].map((hour) => ({ date: day, hour, cents: 40000 }))
    const mk = (id: number, hourFrom: number | null, counts: Record<string, number>, total: number): MixPull => ({
      id, from: day, to: day, hourFrom, hourTo: hourFrom == null ? null : hourFrom + 1, total,
      counts: { ...emptyCounts(), ...counts },
    })
    const wholeDay = mk(1, null, { hot: 50, blended: 50 }, 100)
    const hourly = [mk(2, 7, { hot: 45, blended: 5 }, 50), mk(3, 13, { hot: 5, blended: 45 }, 50)]
    const flat = workload(sales, [wholeDay], DEFAULT_TIMING, DEFAULT_CAPACITY, new Set())!
    const byHour = workload(sales, [wholeDay, ...hourly], DEFAULT_TIMING, DEFAULT_CAPACITY, new Set())!
    const cell = (w: typeof flat, h: number) => w.cells.find((c) => c.hour === h)!
    // With only the day's mix, both hours look the same; with hourly mixes, 7 AM leans Hot Bar and 1 PM Middle.
    expect(cell(flat, 7).hotBarMinutes).toBeCloseTo(cell(flat, 13).hotBarMinutes)
    expect(cell(byHour, 7).hotBarMinutes).toBeGreaterThan(cell(byHour, 7).middleMinutes)
    expect(cell(byHour, 13).middleMinutes).toBeGreaterThan(cell(byHour, 13).hotBarMinutes)
  })
})
