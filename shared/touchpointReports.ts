// Touchpoint POS: Gross Revenue (by hour) and All Options (drink mix) reports, report-type detection and
// file-name dates (docs/touchpoint-import.md §1–2). Pure, so it's tested in test/. Money is integer cents.
import { addDays, daysBetween, fmtDate, fmtMinutesOfDay, isValidDate, weekdayIndex } from './dates'
import { isTimecardAuditLog } from './touchpoint'

export type ReportKind = 'timecards' | 'gross' | 'options'
export const REPORT_LABEL: Record<ReportKind, string> = { timecards: 'Timecard Audit Log', gross: 'Gross Revenue', options: 'All Options' }

const norm = (v: string | undefined) =>
  String(v ?? '')
    .trim()
    .replace(/^"|"$/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase()

/** "$1,234.56" / "1234.5" / "(12.00)" → cents. Null when it isn't a number. */
export function parseMoneyCents(v: string | undefined): number | null {
  let s = String(v ?? '').trim().replace(/[$,\s"]/g, '')
  const neg = /^\(.*\)$/.test(s) || s.startsWith('-')
  s = s.replace(/[()-]/g, '')
  if (!/^\d+(\.\d+)?$/.test(s) && !/^\.\d+$/.test(s)) return null
  const cents = Math.round(Number(s) * 100)
  return neg ? -cents : cents
}

/** Whole number of drinks/options ("1,204" → 1204). */
function parseCount(v: string | undefined): number | null {
  const s = String(v ?? '').trim().replace(/[,"\s]/g, '')
  return /^\d+(\.\d+)?$/.test(s) ? Math.round(Number(s)) : null
}

// ---------------------------------------------------------------- detection

const HOUR_RE = /^\d{1,2}(\.0+)?$/

export function isGrossRevenue(rows: string[][]): boolean {
  if (!rows.length) return false
  if (norm(rows[0][0]) === 'hour of day') return true
  // The version without a header row: hours 0–23 down the first column, Sunday–Saturday across.
  return rows.filter((r) => r.length >= 8 && HOUR_RE.test(String(r[0] ?? '').trim())).length >= 20
}

/** All Options rows look like `group, option…, count, percent, n/total, …`. */
export function isAllOptions(rows: string[][]): boolean {
  return rows.length > 5 && rows.slice(0, 8).filter((r) => r.length >= 6 && /^\d+\/\d+$/.test(String(r[r.length - 2] ?? '').trim())).length >= 4
}

/** Works out the report type from the file's contents. */
export function detectReport(rows: string[][]): ReportKind | null {
  if (!rows.length) return null
  if (isTimecardAuditLog(rows[0])) return 'timecards'
  if (isGrossRevenue(rows)) return 'gross'
  if (isAllOptions(rows)) return 'options'
  return null
}

const pad = (n: string | number) => String(n).padStart(2, '0')

/**
 * Dates in a Touchpoint file name: `11_23_2026_-_11_28_2026` (a range), or one date written
 * `2026-07-06` or `7-6-2026`. Null when there's none (or it isn't a real date).
 */
export function fileNameDates(name: string): { from: string; to: string } | { one: string } | null {
  const a = /(\d{1,2})_(\d{1,2})_(\d{4})_-_(\d{1,2})_(\d{1,2})_(\d{4})/.exec(name)
  if (a) {
    const from = `${a[3]}-${pad(a[1])}-${pad(a[2])}`
    const to = `${a[6]}-${pad(a[4])}-${pad(a[5])}`
    return isValidDate(from) && isValidDate(to) && from <= to ? { from, to } : null
  }
  const b = /(20\d\d)[-_.](\d{1,2})[-_.](\d{1,2})/.exec(name)
  const c = /(\d{1,2})[-_.](\d{1,2})[-_.](20\d\d)/.exec(name)
  const one = b ? `${b[1]}-${pad(b[2])}-${pad(b[3])}` : c ? `${c[3]}-${pad(c[1])}-${pad(c[2])}` : null
  return one && isValidDate(one) ? { one } : null
}

/** The Sunday that starts the week a date falls in (Touchpoint weeks run Sunday–Saturday). */
export const sundayOf = (d: string) => addDays(d, -((weekdayIndex(d) + 1) % 7))

// ---------------------------------------------------------------- Gross Revenue

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const

export interface GrossRevenueDay {
  date: string
  day: (typeof DAY_NAMES)[number]
  totalCents: number
  peakHour: number | null
  peakCents: number
  closed: boolean // Mon–Sat with no sales: counted as closed
}

export interface GrossRevenueAnalysis {
  week: string // the Sunday
  rows: { date: string; hour: number; cents: number }[] // Mon–Sat hours with sales
  days: GrossRevenueDay[] // Sunday–Saturday
  sundayCents: number // skipped
  totalsCheck: 'ok' | 'mismatch' | 'none'
  mismatchDays: string[] // day names whose Totals row doesn't match
  badRows: number
  totalCents: number // Mon–Sat
}

/**
 * Reads a Gross Revenue (by hour) report for the week starting `week` (a Sunday). `today` is the store's
 * local date: the week must be over (its Saturday before today).
 */
export function analyzeGrossRevenue(rows: string[][], week: string, today: string): GrossRevenueAnalysis | { error: string } {
  if (!isValidDate(week) || weekdayIndex(week) !== 6) return { error: 'Pick the Sunday that starts the week this Gross Revenue report covers.' }
  if (addDays(week, 6) >= today) return { error: `The week starting ${fmtDate(week, true)} isn't over yet. Pick a past week.` }
  if (!rows.length) return { error: 'This file is empty.' }
  const header = rows[0].map(norm)
  const bare = header[0] !== 'hour of day'
  const cols = bare ? [1, 2, 3, 4, 5, 6, 7] : DAY_NAMES.map((d) => header.indexOf(d.toLowerCase()))
  if (cols.some((c) => c < 0)) return { error: 'This looks like a Gross Revenue report, but the Sunday–Saturday columns are missing.' }

  const totals = [0, 0, 0, 0, 0, 0, 0]
  const peak: [number | null, number][] = DAY_NAMES.map(() => [null, 0])
  let reported: number[] | null = null
  let badRows = 0
  const out: GrossRevenueAnalysis['rows'] = []
  for (const r of bare ? rows : rows.slice(1)) {
    const first = norm(r[0])
    if (first === 'totals' || first === 'total') {
      reported = cols.map((c) => parseMoneyCents(r[c]) ?? 0)
      continue
    }
    if (!first) continue
    if (!HOUR_RE.test(first) || Number.parseInt(first, 10) > 23) {
      badRows++
      continue
    }
    const hour = Number.parseInt(first, 10)
    cols.forEach((c, i) => {
      const v = parseMoneyCents(r[c])
      if (v == null) return
      totals[i] += v
      if (v > peak[i][1]) peak[i] = [hour, v]
      if (i > 0 && v > 0) out.push({ date: addDays(week, i), hour, cents: v })
    })
  }
  if (!out.length && totals[0] === 0) return { error: 'No sales found in this Gross Revenue report.' }
  const mismatchDays = reported ? DAY_NAMES.filter((_, i) => Math.abs(reported![i] - totals[i]) > 5) : []
  const days = DAY_NAMES.map((day, i) => ({ date: addDays(week, i), day, totalCents: totals[i], peakHour: peak[i][0], peakCents: peak[i][1], closed: i > 0 && totals[i] === 0 }))
  return {
    week,
    rows: out.sort((a, b) => a.date.localeCompare(b.date) || a.hour - b.hour),
    days,
    sundayCents: totals[0],
    totalsCheck: !reported ? 'none' : mismatchDays.length ? 'mismatch' : 'ok',
    mismatchDays: [...mismatchDays],
    badRows,
    totalCents: totals.slice(1).reduce((a, b) => a + b, 0),
  }
}

// ---------------------------------------------------------------- All Options (drink mix)

/** Drink types counted from All Options. Each maps to a station (below) and a timing step (shared/workload.ts). */
export const DRINK_TYPES = [
  'hot',
  'hotEspresso',
  'teaHot',
  'kidsHot',
  'icedEspresso',
  'energy',
  'shaddyPop',
  'blended',
  'caliFreeze',
  'shake',
  'smoothie',
  'coffee',
  'coldBrew',
  'teaIced',
  'water',
  'kidsCold',
  'deconstructed',
] as const
export type DrinkType = (typeof DRINK_TYPES)[number]
export type DrinkCounts = Record<DrinkType, number>

export const DRINK_LABEL: Record<DrinkType, string> = {
  hot: 'Hot drink',
  hotEspresso: 'Hot espresso',
  teaHot: 'Hot tea',
  kidsHot: 'Kids hot / steamer',
  icedEspresso: 'Iced espresso drink',
  energy: 'Rad Shaddy, Red Bull or lemonade',
  shaddyPop: 'Shaddy Pop',
  blended: 'Blended',
  caliFreeze: 'Cali Freeze',
  shake: 'Shake',
  smoothie: 'Smoothie',
  coffee: 'Brewed coffee',
  coldBrew: 'Cold brew / nitro',
  teaIced: 'Iced tea',
  water: 'Water',
  kidsCold: 'Kids cold',
  deconstructed: 'Deconstructed',
}

export type Station = 'hotBar' | 'middle' | 'both'
/** Which station makes each drink type (docs/touchpoint-import.md, "Station mapping"). */
export const DRINK_STATION: Record<DrinkType, Station> = {
  hot: 'hotBar',
  hotEspresso: 'hotBar',
  teaHot: 'hotBar',
  kidsHot: 'hotBar',
  icedEspresso: 'both',
  energy: 'middle',
  shaddyPop: 'middle',
  blended: 'middle',
  caliFreeze: 'middle',
  shake: 'middle',
  smoothie: 'middle',
  coffee: 'middle',
  coldBrew: 'middle',
  teaIced: 'middle',
  water: 'middle',
  kidsCold: 'middle',
  deconstructed: 'middle',
}

export const emptyCounts = (): DrinkCounts => Object.fromEntries(DRINK_TYPES.map((k) => [k, 0])) as DrinkCounts

/**
 * Current menu ("NM -" groups, August 2026 on). Edit here when Touchpoint group or option names change.
 * `option: null` counts every option in the group.
 */
export const NEW_MENU_GROUPS: { group: string; option: string | null; type: DrinkType | 'iced' }[] = [
  { group: 'NM - Drink Style', option: 'Hot', type: 'hot' },
  { group: 'NM - Drink Style', option: 'Iced', type: 'iced' }, // iced espresso, less energy-base drinks
  { group: 'NM - Drink Style', option: 'Blended', type: 'blended' },
  { group: 'NM - Drink Style', option: 'Cali Freeze', type: 'caliFreeze' },
  { group: 'NM - Drink Style', option: 'Deconstructed Drink', type: 'deconstructed' },
  { group: 'NM - Drink Style', option: 'Deconstructed', type: 'deconstructed' },
  { group: 'NM - Energy/Lemonade Drink Base', option: null, type: 'energy' },
  { group: 'NM - Shaddy Pop Drink Style', option: null, type: 'shaddyPop' },
  { group: 'NM - Cold Brew / Nitro Style', option: null, type: 'coldBrew' },
  { group: 'NM - Coffee Roast', option: null, type: 'coffee' },
  { group: 'NM - Shake Styles', option: null, type: 'shake' },
  { group: 'NM - Kids Drink Style', option: 'Hot', type: 'kidsHot' },
  { group: 'NM - Kids Drink Style', option: 'Iced', type: 'kidsCold' },
  { group: 'NM - Kids Drink Style', option: 'Blended', type: 'blended' },
  { group: 'NM - Tea Styles', option: 'Hot', type: 'teaHot' },
  { group: 'NM - Tea Styles', option: 'Iced', type: 'teaIced' },
  { group: 'NM - Espresso Drink Style', option: 'Hot', type: 'hotEspresso' },
  { group: 'NM - Espresso Drink Style', option: 'Iced', type: 'icedEspresso' },
  { group: 'NM - BYO Reviver Smoothie Base', option: null, type: 'smoothie' },
  { group: 'NM - Water', option: null, type: 'water' },
]

/**
 * Older menu (before August 2026): drinks are counted from the size groups. Editable by regionals and
 * admins (settings.touchpoint.oldMenuGroups); these are the defaults.
 */
export const DEFAULT_OLD_MENU_GROUPS: Record<string, DrinkType> = {
  'Hot Flavored Latte Sizes': 'hot',
  'Hot Specialty Sizes': 'hot',
  'Plain Latte Sizes': 'hot',
  'Hot Matcha Latte Sizes': 'hot',
  'Hot Cocoa Sizes': 'hot',
  'Flat White Sizes': 'hot',
  'Cafe Au Lait Sizes': 'hot',
  'Café Au Lait Sizes': 'hot',
  'Hot Tea Sizes': 'teaHot',
  'Steamer Flavors': 'kidsHot',
  'Iced Latte Sizes': 'icedEspresso',
  'Iced Specialty Sizes': 'icedEspresso',
  'Plain Iced Latte': 'icedEspresso',
  'Iced Matcha Latte Sizes': 'icedEspresso',
  'Iced Cookie Butter Sizes': 'icedEspresso',
  'Iced Cocoa Sizes': 'icedEspresso',
  'Iced Americano/Pour-Over Sizes': 'icedEspresso',
  'Iced Rad Shaddy Sizes': 'energy',
  'Iced Red Bull Sizes': 'energy',
  'Rocket Pop Rad Shaddy Prices': 'energy',
  'Lemonade Sizes': 'energy',
  'Blended Latte Sizes': 'blended',
  'Blended Specialty Sizes': 'blended',
  'Blended Cocoa Sizes': 'blended',
  'Blended Matcha Latte': 'blended',
  'Blended Rad Shaddy Sizes': 'blended',
  'Blended Red Bull Sizes': 'blended',
  'Blended Cookie Butter Sizes': 'blended',
  'Frozen Lemonade Sizes': 'blended',
  'Cali Freeze Sizes': 'caliFreeze',
  'Milk Shake Sizes': 'shake',
  'Mocha Shake Sizes': 'shake',
  'Smoothie Sizes': 'smoothie',
  'Reviver Sizes': 'smoothie',
  'Shaddy Pop Sizes': 'shaddyPop',
  'Shaddy Pop Float Sizes': 'shaddyPop',
  'Cold Brew Sizes': 'coldBrew',
  'Iced Tea Sizes': 'teaIced',
  'Iced Purple Tea Sizes': 'teaIced',
  Water: 'water',
  'Hot Coffee Sizes': 'coffee',
  'Kids milk': 'kidsCold',
}

/** Cleans an edited old-menu table: known drink types only, names trimmed, at most 300 groups. */
export function cleanOldMenuGroups(v: unknown): Record<string, DrinkType> | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const out: Record<string, DrinkType> = {}
  for (const [k, t] of Object.entries(v as Record<string, unknown>)) {
    const name = String(k).trim().replace(/\s+/g, ' ').slice(0, 120)
    if (!name || !(DRINK_TYPES as readonly string[]).includes(String(t))) return null
    out[name] = t as DrinkType
  }
  return Object.keys(out).length <= 300 ? out : null
}

export interface DrinkMix {
  counts: DrinkCounts
  hotBar: number // drinks made only at Hot Bar
  middle: number // only at Middle
  both: number // built at Hot Bar, finished at Middle (iced espresso)
  total: number
  shots: number
  toppings: number
  size32: number
  oldMenuDrinks: number // drinks counted from the older size groups
  unknownGroups: string[] // groups with "Sizes" in the name that neither table knows (to add to the old-menu table)
}

export function stationTotals(c: DrinkCounts): { hotBar: number; middle: number; both: number; total: number } {
  const t = { hotBar: 0, middle: 0, both: 0, total: 0 }
  for (const k of DRINK_TYPES) {
    t[DRINK_STATION[k]] += c[k]
    t.total += c[k]
  }
  return t
}

/** Groups → option → count. The option is everything between the group and the last four columns. */
export function optionGroups(rows: string[][]): Map<string, Map<string, number>> {
  const g = new Map<string, Map<string, number>>()
  for (const r of rows) {
    if (r.length < 6) continue
    const group = norm(r[0])
    const n = parseCount(r[r.length - 4])
    if (!group || n == null) continue
    const opt = norm(r.slice(1, -4).join(','))
    const m = g.get(group) ?? new Map<string, number>()
    m.set(opt, (m.get(opt) ?? 0) + n)
    g.set(group, m)
  }
  return g
}

const SHOT_OPTIONS: Record<string, number> = { '1 shot': 1, '2 shots': 2, '3 shots': 3, '4 shots': 4, single: 1, double: 2, triple: 3, quad: 4 }

/** Counts drinks from an All Options report. Uses the "NM -" groups, plus the older size groups when present. */
export function analyzeAllOptions(rows: string[][], oldMenu: Record<string, DrinkType> = DEFAULT_OLD_MENU_GROUPS): DrinkMix | { error: string } {
  return analyzeOptionGroups(optionGroups(rows), oldMenu)
}

/** Option rows (group, choice, count) from any source, e.g. the shared Touchpoint database's order options. */
export function groupsFrom(rows: { group: string; choice: string; count: number }[]): Map<string, Map<string, number>> {
  const g = new Map<string, Map<string, number>>()
  for (const r of rows) {
    const group = norm(r.group)
    const opt = norm(r.choice)
    if (!group || !(r.count > 0)) continue
    const m = g.get(group) ?? new Map<string, number>()
    m.set(opt, (m.get(opt) ?? 0) + Math.round(r.count))
    g.set(group, m)
  }
  return g
}

/** Counts drinks from option groups. Uses the "NM -" groups, plus the older size groups when present. */
export function analyzeOptionGroups(g: Map<string, Map<string, number>>, oldMenu: Record<string, DrinkType> = DEFAULT_OLD_MENU_GROUPS): DrinkMix | { error: string } {
  const sum = (group: string) => [...(g.get(norm(group))?.values() ?? [])].reduce((a, b) => a + b, 0)
  const get = (group: string, opt: string) => g.get(norm(group))?.get(norm(opt)) ?? 0
  const counts = emptyCounts()
  let iced = 0
  for (const x of NEW_MENU_GROUPS) {
    const n = x.option == null ? sum(x.group) : get(x.group, x.option)
    if (x.type === 'iced') iced += n
    else counts[x.type] += n
  }
  // "Iced" drink style includes drinks on an energy/lemonade base; what's left is iced espresso.
  counts.icedEspresso += Math.max(0, iced - counts.energy)
  const newMenu = stationTotals(counts).total > 0

  let oldMenuDrinks = 0
  for (const [group, type] of Object.entries(oldMenu)) {
    const n = sum(group)
    counts[type] += n
    oldMenuDrinks += n
  }
  if (!newMenu && !oldMenuDrinks) return { error: 'No drink rows found ("NM - Drink Style" or the older size groups). Is this the All Options export?' }

  let shots = 0
  for (const group of ['NM - Espresso Shots', 'Espresso Sizes'])
    for (const [opt, n] of g.get(norm(group)) ?? []) shots += (SHOT_OPTIONS[opt] ?? (Number.parseInt(opt, 10) || 2)) * n
  shots += get('01 New Menu General Modifications', 'Extra/Add Shot')
  let toppings = 0
  for (const [group, m] of g) if (group.includes('topping')) for (const [opt, n] of m) if (!/^no\b/.test(opt)) toppings += n

  const known = new Set([...NEW_MENU_GROUPS.map((x) => norm(x.group)), ...Object.keys(oldMenu).map(norm)])
  const unknownGroups = [...g.keys()].filter((k) => / sizes$/.test(k) && !k.startsWith('nm - ') && !known.has(k)).sort()
  return { counts, ...stationTotals(counts), shots, toppings, size32: get('NM - Sizes', '32oz'), oldMenuDrinks, unknownGroups }
}

/** The current menu's drink groups, for reading hourly drink options from the shared database. */
export const NEW_MENU_GROUP_NAMES = [...new Set(NEW_MENU_GROUPS.map((x) => x.group))]

/**
 * Drink mix for each hour of a day from option rows (current menu groups only), for the feed's hourly mix.
 * Hours with no drinks are left out.
 */
export function hourlyMixes(rows: { hour: number; group: string; choice: string; count: number }[]): { hour: number; mix: DrinkMix }[] {
  const byHour = new Map<number, typeof rows>()
  for (const r of rows) byHour.set(r.hour, [...(byHour.get(r.hour) ?? []), r])
  const out: { hour: number; mix: DrinkMix }[] = []
  for (const [hour, rs] of [...byHour].sort((a, b) => a[0] - b[0])) {
    const mix = analyzeOptionGroups(groupsFrom(rs), {})
    if (!('error' in mix) && mix.total > 0) out.push({ hour, mix })
  }
  return out
}

/** Checks All Options dates and the optional hour window (whole hours, `hourTo` exclusive). */
export function optionsRangeProblem(r: { from: string; to: string; hourFrom: number | null; hourTo: number | null }, today: string): string | null {
  if (!isValidDate(r.from) || !isValidDate(r.to) || r.to < r.from) return 'Set the first and last day this All Options report covers.'
  if (r.to >= today) return 'The dates must be in the past.'
  if (daysBetween(r.from, r.to) > 62) return 'Import at most two months of All Options at a time.'
  if ((r.hourFrom == null) !== (r.hourTo == null)) return 'Set both ends of the hour window, or neither.'
  if (r.hourFrom != null && r.hourTo != null) {
    if (!Number.isInteger(r.hourFrom) || !Number.isInteger(r.hourTo) || r.hourFrom < 0 || r.hourTo > 24 || r.hourTo <= r.hourFrom) return 'The hour window must end after it starts.'
  }
  return null
}

export function rangeLabel(r: { from: string; to: string; hourFrom?: number | null; hourTo?: number | null }): string {
  const d = r.from === r.to ? fmtDate(r.from, true) : `${fmtDate(r.from)} – ${fmtDate(r.to)}`
  return r.hourFrom != null && r.hourTo != null ? `${d} · ${fmtMinutesOfDay(r.hourFrom * 60, true)}–${fmtMinutesOfDay(r.hourTo * 60, true)}` : d
}
