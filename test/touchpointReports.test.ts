import { describe, expect, it } from 'vitest'
import { parseCsv } from '../shared/csv'
import {
  analyzeAllOptions,
  analyzeGrossRevenue,
  detectReport,
  fileNameDates,
  optionsRangeProblem,
  parseMoneyCents,
  stationTotals,
  sundayOf,
  type DrinkMix,
  type GrossRevenueAnalysis,
} from '../shared/touchpointReports'

// Small made-up fixtures only: real Touchpoint exports must never be committed (the repo is public).

const money = (c: number) => `"${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}"`
/** Gross Revenue fixture: sales[day 0–6][hour], Sunday first. */
function grossCsv(sales: Record<number, Record<number, number>>, opts: { header?: boolean; totals?: number[] } = {}) {
  const tot = [0, 1, 2, 3, 4, 5, 6].map((d) => Object.values(sales[d] ?? {}).reduce((a, b) => a + b, 0))
  const totals = opts.totals ?? tot
  const lines = opts.header === false ? [] : ['"Hour of Day","Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"']
  for (let h = 0; h < 24; h++) lines.push(`"${h}",` + [0, 1, 2, 3, 4, 5, 6].map((d) => money(sales[d]?.[h] ?? 0)).join(','))
  lines.push('"Totals",' + totals.map(money).join(','))
  return parseCsv(lines.join('\n'))
}
const WEEK = '2026-11-22' // a Sunday
const TODAY = '2026-12-16'
const SALES = {
  0: { 9: 5000 }, // Sunday: skipped
  1: { 6: 12345, 7: 45000, 8: 30000 },
  2: { 7: 20000 },
  3: { 7: 1000, 12: 99999 },
  4: {}, // Thursday: closed (Thanksgiving)
  5: { 6: 500 },
  6: { 10: 100 },
}

describe('Gross Revenue', () => {
  it('reads money as cents', () => {
    expect(parseMoneyCents('"$1,234.56"')).toBe(123456)
    expect(parseMoneyCents('0.1')).toBe(10)
    expect(parseMoneyCents('(12.00)')).toBe(-1200)
    expect(parseMoneyCents('n/a')).toBeNull()
  })

  it('reads hours for Monday–Saturday, skips Sunday and checks the Totals row', () => {
    const a = analyzeGrossRevenue(grossCsv(SALES), WEEK, TODAY) as GrossRevenueAnalysis
    expect(a.totalsCheck).toBe('ok')
    expect(a.sundayCents).toBe(5000)
    expect(a.rows.some((r) => r.date === WEEK)).toBe(false)
    expect(a.rows[0]).toEqual({ date: '2026-11-23', hour: 6, cents: 12345 })
    expect(a.rows).toHaveLength(8)
    expect(a.totalCents).toBe(12345 + 45000 + 30000 + 20000 + 1000 + 99999 + 500 + 100)
    const mon = a.days[1]
    expect(mon).toMatchObject({ date: '2026-11-23', day: 'Monday', totalCents: 87345, peakHour: 7, peakCents: 45000, closed: false })
    expect(a.days[4]).toMatchObject({ day: 'Thursday', closed: true })
  })

  it('accepts the version without the header row', () => {
    const rows = grossCsv(SALES, { header: false })
    expect(detectReport(rows)).toBe('gross')
    const a = analyzeGrossRevenue(rows, WEEK, TODAY) as GrossRevenueAnalysis
    expect(a.rows).toHaveLength(8)
    expect(a.totalsCheck).toBe('ok')
  })

  it("flags a Totals row that doesn't match the hours", () => {
    const a = analyzeGrossRevenue(grossCsv(SALES, { totals: [5000, 87345, 20000, 100999, 0, 600, 100] }), WEEK, TODAY) as GrossRevenueAnalysis
    expect(a.totalsCheck).toBe('mismatch')
    expect(a.mismatchDays).toEqual(['Friday'])
  })

  it('rejects a date that is not a Sunday or a week that is not over', () => {
    expect(analyzeGrossRevenue(grossCsv(SALES), '2026-11-23', TODAY)).toHaveProperty('error')
    expect(analyzeGrossRevenue(grossCsv(SALES), '2026-12-13', TODAY)).toMatchObject({ error: expect.stringContaining("isn't over") })
    expect(analyzeGrossRevenue(grossCsv(SALES), '2026-12-06', TODAY)).not.toHaveProperty('error')
  })
})

// All Options fixture: group, option, count, percent, n/total, sales
const opt = (group: string, option: string, n: number) => `"${group}","${option}",${n},1.0%,${n}/1000,$0.00`
const NEW_MENU = parseCsv(
  [
    opt('NM - Drink Style', 'Hot', 100),
    opt('NM - Drink Style', 'Iced', 300), // 60 of these are energy-base drinks
    opt('NM - Drink Style', 'Blended', 40),
    opt('NM - Drink Style', 'Cali Freeze', 10),
    opt('NM - Energy/Lemonade Drink Base', 'Rad Shaddy', 50),
    opt('NM - Energy/Lemonade Drink Base', 'Lemonade', 10),
    opt('NM - Shaddy Pop Drink Style', 'Classic', 20),
    opt('NM - Kids Drink Style', 'Hot', 5),
    opt('NM - Kids Drink Style', 'Iced', 3),
    opt('NM - Tea Styles', 'Hot', 4),
    opt('NM - Tea Styles', 'Iced', 6),
    opt('NM - Coffee Roast', 'Dark', 7),
    opt('NM - Espresso Shots', '2 Shots', 30),
    opt('NM - Espresso Shots', '3 Shots', 10),
    opt('Drink Toppings', 'Whip', 25),
    opt('Drink Toppings', 'No Whip', 9),
    opt('NM - Sizes', '32oz', 12),
    opt('Mystery Sizes', 'Large', 2),
  ].join('\n'),
)

describe('All Options', () => {
  it('is recognized from its rows', () => {
    expect(detectReport(NEW_MENU)).toBe('options')
    expect(detectReport(parseCsv('Employee Name,Action,Role ID,Shift ID,Action Time,Shift Start,Shift End\n"A, B",Clock In,Barista,1,x,,'))).toBe('timecards')
    expect(detectReport(parseCsv('a,b\n1,2'))).toBeNull()
  })

  it('counts the "NM - Drink Style" groups and maps them to stations', () => {
    const m = analyzeAllOptions(NEW_MENU) as DrinkMix
    expect(m.counts).toMatchObject({ hot: 100, icedEspresso: 240, energy: 60, blended: 40, caliFreeze: 10, shaddyPop: 20, kidsHot: 5, kidsCold: 3, teaHot: 4, teaIced: 6, coffee: 7 })
    expect(m.hotBar).toBe(100 + 5 + 4)
    expect(m.both).toBe(240)
    expect(m.middle).toBe(60 + 40 + 10 + 20 + 3 + 6 + 7)
    expect(m.total).toBe(m.hotBar + m.middle + m.both)
    expect(m.shots).toBe(2 * 30 + 3 * 10)
    expect(m.toppings).toBe(25)
    expect(m.size32).toBe(12)
    expect(m.oldMenuDrinks).toBe(0)
    expect(m.unknownGroups).toEqual(['mystery sizes'])
  })

  it('falls back to the older size groups, using an editable table', () => {
    const old = parseCsv(
      [opt('Iced Latte Sizes', '16oz', 80), opt('Hot Flavored Latte Sizes', '12oz', 30), opt('Iced Rad Shaddy Sizes', '24oz', 20), opt('Seasonal Sizes', '16oz', 15), opt('Other', 'x', 1), opt('Other', 'y', 1)].join('\n'),
    )
    const m = analyzeAllOptions(old) as DrinkMix
    expect(m.counts).toMatchObject({ icedEspresso: 80, hot: 30, energy: 20 })
    expect(m.oldMenuDrinks).toBe(130)
    expect(m.unknownGroups).toEqual(['seasonal sizes'])
    const edited = analyzeAllOptions(old, { 'Iced Latte Sizes': 'icedEspresso', 'Seasonal Sizes': 'blended' }) as DrinkMix
    expect(edited.counts).toMatchObject({ icedEspresso: 80, blended: 15, hot: 0 })
    expect(stationTotals(edited.counts).total).toBe(95)
  })

  it('rejects a file without drink rows', () => {
    const rows = parseCsv([opt('Milk', 'Oat', 4), opt('Milk', 'Whole', 4), opt('Syrup', 'Vanilla', 4), opt('Syrup', 'Mocha', 4), opt('Ice', 'Light', 4), opt('Ice', 'Extra', 4)].join('\n'))
    expect(analyzeAllOptions(rows)).toHaveProperty('error')
  })

  it('checks dates and the hour window', () => {
    expect(optionsRangeProblem({ from: '2026-11-23', to: '2026-11-28', hourFrom: null, hourTo: null }, TODAY)).toBeNull()
    expect(optionsRangeProblem({ from: '2026-11-23', to: '2026-11-28', hourFrom: 5, hourTo: 10 }, TODAY)).toBeNull()
    expect(optionsRangeProblem({ from: '2026-11-28', to: '2026-11-23', hourFrom: null, hourTo: null }, TODAY)).toMatch(/first and last day/)
    expect(optionsRangeProblem({ from: '2026-12-14', to: '2026-12-16', hourFrom: null, hourTo: null }, TODAY)).toMatch(/past/)
    expect(optionsRangeProblem({ from: '2026-11-23', to: '2026-11-28', hourFrom: 10, hourTo: 5 }, TODAY)).toMatch(/end after/)
    expect(optionsRangeProblem({ from: '2026-11-23', to: '2026-11-28', hourFrom: 5, hourTo: null }, TODAY)).toMatch(/both ends/)
  })
})

describe('file-name dates', () => {
  it('reads a Touchpoint range, or a single date', () => {
    expect(fileNameDates('All_Options_11_23_2026_-_11_28_2026.csv')).toEqual({ from: '2026-11-23', to: '2026-11-28' })
    expect(fileNameDates('GR_2026-07-06.csv')).toEqual({ one: '2026-07-06' })
    expect(fileNameDates('gross 7-6-2026.csv')).toEqual({ one: '2026-07-06' })
    expect(fileNameDates('export.csv')).toBeNull()
    expect(fileNameDates('x_2_30_2026_-_3_1_2026.csv')).toBeNull()
  })

  it('finds the Sunday that starts the week', () => {
    expect(sundayOf('2026-11-22')).toBe('2026-11-22')
    expect(sundayOf('2026-11-23')).toBe('2026-11-22')
    expect(sundayOf('2026-11-28')).toBe('2026-11-22')
  })
})
