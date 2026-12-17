// Station workload model (docs/touchpoint-import.md §3): seconds of hands-on work per drink at Hot Bar and
// Middle, turned into minutes of work and people needed by weekday and hour, plus the store's measured pace.
// Pure, so it's tested in test/. Sales are cents; dates are store-local 'YYYY-MM-DD'.
import { addDays, daysBetween, weekdayIndex } from './dates'
import { DRINK_TYPES, type DrinkCounts, type DrinkType } from './touchpointReports'

export const TIMING_STEPS = ['hot', 'teaHot', 'icedHotBar', 'icedMiddle', 'blend', 'energy', 'shaddyPop', 'simple'] as const
export type TimingStep = (typeof TIMING_STEPS)[number]
export type StationTiming = Record<TimingStep, number> // seconds per drink

/** Defaults from the spec (open question 4: confirm with store managers). */
export const DEFAULT_TIMING: StationTiming = { hot: 90, teaHot: 60, icedHotBar: 60, icedMiddle: 30, blend: 90, energy: 90, shaddyPop: 90, simple: 60 }
export const DEFAULT_CAPACITY = 45 // minutes of drink work one person keeps up with per hour

export const TIMING_LABEL: Record<TimingStep, { label: string; station: 'Hot Bar' | 'Middle' }> = {
  hot: { label: 'Hot drink: shots, steam, build, toppings, hand to Window', station: 'Hot Bar' },
  teaHot: { label: 'Hot tea or kids steamer', station: 'Hot Bar' },
  icedHotBar: { label: 'Iced espresso drink: build, pass to Middle', station: 'Hot Bar' },
  icedMiddle: { label: 'Iced espresso drink: cup and ice, pour, lid, pass to Window', station: 'Middle' },
  blend: { label: 'Blended, Cali Freeze, shake or smoothie (prepared base)', station: 'Middle' },
  energy: { label: 'Rad Shaddy, Red Bull or lemonade drink', station: 'Middle' },
  shaddyPop: { label: 'Shaddy Pop', station: 'Middle' },
  simple: { label: 'Brewed coffee, cold brew, iced tea, water or kids cold drink', station: 'Middle' },
}

/** Which steps each drink type takes. Iced espresso is built at Hot Bar and finished at Middle. */
export const DRINK_STEPS: Record<DrinkType, TimingStep[]> = {
  hot: ['hot'],
  hotEspresso: ['hot'],
  teaHot: ['teaHot'],
  kidsHot: ['teaHot'],
  icedEspresso: ['icedHotBar', 'icedMiddle'],
  energy: ['energy'],
  shaddyPop: ['shaddyPop'],
  blended: ['blend'],
  caliFreeze: ['blend'],
  shake: ['blend'],
  smoothie: ['blend'],
  coffee: ['simple'],
  coldBrew: ['simple'],
  teaIced: ['simple'],
  water: ['simple'],
  kidsCold: ['simple'],
  deconstructed: ['simple'],
}

export const MIN_SECONDS = 5
export const MAX_SECONDS = 600
export const MIN_CAPACITY = 15
export const MAX_CAPACITY = 60

/** Fills a store's saved timing over the defaults, ignoring anything out of range. */
export function timingWith(saved: Partial<Record<string, number>>): StationTiming {
  const t = { ...DEFAULT_TIMING }
  for (const k of TIMING_STEPS) {
    const v = saved[k]
    if (typeof v === 'number' && Number.isInteger(v) && v >= MIN_SECONDS && v <= MAX_SECONDS) t[k] = v
  }
  return t
}

/** Seconds of work at each station for one drink mix, and per drink. */
export function workOf(counts: DrinkCounts, t: StationTiming) {
  let hotBar = 0
  let middle = 0
  let drinks = 0
  for (const k of DRINK_TYPES) {
    const n = counts[k] ?? 0
    drinks += n
    for (const s of DRINK_STEPS[k]) {
      if (TIMING_LABEL[s].station === 'Hot Bar') hotBar += n * t[s]
      else middle += n * t[s]
    }
  }
  const d = drinks || 1
  return { hotBar, middle, drinks, hotBarPerDrink: hotBar / d, middlePerDrink: middle / d }
}

export interface MixPull {
  id: number
  from: string
  to: string
  hourFrom: number | null // whole hours; hourTo exclusive
  hourTo: number | null
  counts: DrinkCounts
  total: number
}
export interface SalesHour {
  date: string
  hour: number
  cents: number
}

const coversHour = (m: MixPull, h: number) => m.hourFrom != null && m.hourTo != null && h >= m.hourFrom && h < m.hourTo
const coversDate = (m: MixPull, d: string) => m.from <= d && d <= m.to
const distance = (m: MixPull, d: string) => (d < m.from ? daysBetween(d, m.from) : d > m.to ? daysBetween(m.to, d) : 0)

/**
 * The best drink mix for a date and hour: a pull covering the date (an hour-window pull for its hours first),
 * otherwise the nearest whole-day pull, or an hour-window pull for this hour within two weeks of it.
 */
export function mixFor(pulls: MixPull[], date: string, hour: number): MixPull | null {
  if (!pulls.length) return null
  const covering = pulls.filter((m) => coversDate(m, date))
  if (covering.length) return covering.find((m) => coversHour(m, hour)) ?? covering.find((m) => m.hourFrom == null) ?? covering[0]
  const byDist = (a: MixPull, b: MixPull) => distance(a, date) - distance(b, date) || b.to.localeCompare(a.to)
  const near = pulls.filter((m) => m.hourFrom == null).sort(byDist)[0]
  const nearHour = pulls.filter((m) => coversHour(m, hour)).sort(byDist)[0]
  if (nearHour && (!near || distance(nearHour, date) <= distance(near, date) + 14)) return nearHour
  return near ?? pulls.filter((m) => m.hourFrom == null || coversHour(m, hour))[0] ?? null
}

/**
 * Sales per drink (cents) for a pull, from Gross Revenue over the same dates and hours. Days in a week
 * that was imported but had no sales are closed; days with no import at all are assumed open, so the
 * drinks are scaled down to the share of open days that have sales. Null below 15% coverage.
 */
export function salesPerDrink(m: MixPull, sales: SalesHour[], importedDates: Set<string>): number | null {
  let cents = 0
  const salesDays = new Set<string>()
  for (const s of sales) {
    if (!coversDate(m, s.date)) continue
    if (m.hourFrom != null && !coversHour(m, s.hour)) continue
    cents += s.cents
    salesDays.add(s.date)
  }
  if (!(cents > 0) || !m.total) return null
  let open = 0
  for (let d = m.from; d <= m.to; d = addDays(d, 1)) {
    if (weekdayIndex(d) === 6) continue
    if (importedDates.has(d) && !salesDays.has(d)) continue // imported week, no sales: closed
    open++
  }
  const share = Math.min(1, salesDays.size / (open || 1))
  return share < 0.15 ? null : cents / (m.total * share)
}

const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y)
  return s.length ? s[s.length >> 1] : null
}
/**
 * People needed are whole and round up: any drink work needs someone there, and anything over one person's hour
 * needs another, so 100% is 1 and 101% is 2 (Robby, Dec 16, 2026). `busy` is the work as a share of one person's hour.
 */
export const peopleNeeded = (minutes: number, capacity: number) => (minutes > 0 ? Math.ceil(minutes / capacity - 1e-9) : 0)
export const busyPercent = (minutes: number, capacity: number) => Math.round((minutes / capacity) * 100)

export interface WorkloadCell {
  weekday: number // 0 = Monday … 5 = Saturday
  hour: number
  drinks: number
  hotBarMinutes: number
  middleMinutes: number
  hotBarPeople: number // minutes ÷ capacity, rounded up to a whole person (any work = at least 1)
  middlePeople: number
  hotBarBusy: number // work as a % of one person's hour (35 = 35%, 120 = one person would fall behind)
  middleBusy: number
  /** More drink work than the station's most people (stationCaps) can keep up with: people is capped there. */
  hotBarOver?: boolean
  middleOver?: boolean
}

export interface Workload {
  from: string
  to: string
  capacity: number
  salesPerDrinkCents: number // whole-day median, shown in the note
  hours: number[]
  cells: WorkloadCell[]
  busiest: { weekday: number; hour: number; station: 'Hot Bar' | 'Middle'; minutes: number; people: number; busy: number; over: boolean }[]
  hourWindowPulls: number // hour-window rows (uploaded pulls and the feed's hourly mix)
  /** Most people at Hot Bar (all of the shop's hot bars) and Middle at once; null = no limit. */
  caps: { hotBar: number; middle: number } | null
}

/**
 * Workload by weekday and hour, from the last 4 weeks of hourly sales: sales ÷ sales per drink = drinks,
 * × the mix's seconds per drink = minutes at Hot Bar and Middle, averaged over the weekdays with sales.
 */
export function workload(sales: SalesHour[], pulls: MixPull[], t: StationTiming, capacity: number, importedDates: Set<string>, caps?: { hotBar: number; middle: number }): Workload | null {
  if (!sales.length || !pulls.length) return null
  const last = sales.reduce((a, s) => (s.date > a ? s.date : a), sales[0].date)
  const first = addDays(last, -27)
  const recent = sales.filter((s) => s.date >= first && weekdayIndex(s.date) !== 6)
  const info = new Map(pulls.map((m) => [m.id, { ...workOf(m.counts, t), perDrink: salesPerDrink(m, sales, importedDates) }]))
  const fallback = median([...info.values()].map((x) => x.perDrink).filter((x): x is number => x != null))
  if (fallback == null) return null

  const acc = new Map<string, { hb: number; mid: number; dr: number }>()
  const daysByWeekday = new Map<number, Set<string>>()
  for (const s of recent) {
    const m = mixFor(pulls, s.date, s.hour)
    if (!m) continue
    const w = info.get(m.id)!
    const drinks = s.cents / (w.perDrink ?? fallback)
    const wd = weekdayIndex(s.date)
    const key = `${wd}|${s.hour}`
    const a = acc.get(key) ?? { hb: 0, mid: 0, dr: 0 }
    a.hb += (drinks * w.hotBarPerDrink) / 60
    a.mid += (drinks * w.middlePerDrink) / 60
    a.dr += drinks
    acc.set(key, a)
    daysByWeekday.set(wd, (daysByWeekday.get(wd) ?? new Set()).add(s.date))
  }
  const cells: WorkloadCell[] = [...acc].map(([k, a]) => {
    const [weekday, hour] = k.split('|').map(Number)
    const n = daysByWeekday.get(weekday)!.size
    const hb = a.hb / n
    const mid = a.mid / n
    const hbPeople = peopleNeeded(hb, capacity)
    const midPeople = peopleNeeded(mid, capacity)
    const hbCap = caps?.hotBar || Infinity
    const midCap = caps?.middle || Infinity
    return {
      weekday,
      hour,
      drinks: a.dr / n,
      hotBarMinutes: hb,
      middleMinutes: mid,
      hotBarPeople: Math.min(hbPeople, hbCap),
      middlePeople: Math.min(midPeople, midCap),
      hotBarBusy: busyPercent(hb, capacity),
      middleBusy: busyPercent(mid, capacity),
      hotBarOver: hbPeople > hbCap,
      middleOver: midPeople > midCap,
    }
  })
  cells.sort((a, b) => a.weekday - b.weekday || a.hour - b.hour)
  const busiest = cells
    .flatMap((c) => [
      { weekday: c.weekday, hour: c.hour, station: 'Hot Bar' as const, minutes: c.hotBarMinutes, people: c.hotBarPeople, busy: c.hotBarBusy, over: !!c.hotBarOver },
      { weekday: c.weekday, hour: c.hour, station: 'Middle' as const, minutes: c.middleMinutes, people: c.middlePeople, busy: c.middleBusy, over: !!c.middleOver },
    ])
    .sort((a, b) => b.minutes - a.minutes)
    .slice(0, 8)
  const wholeDay = median(pulls.filter((m) => m.hourFrom == null).map((m) => info.get(m.id)!.perDrink).filter((x): x is number => x != null))
  return {
    from: first,
    to: last,
    capacity,
    salesPerDrinkCents: Math.round(wholeDay ?? fallback),
    hours: [...new Set(cells.map((c) => c.hour))].sort((a, b) => a - b),
    cells,
    busiest,
    hourWindowPulls: pulls.filter((m) => m.hourFrom != null).length,
    caps: caps ?? null,
  }
}

/** Busier station (more minutes of work) between two hours on a weekday, for the auto-scheduler. */
export function busierStation(w: Workload | null, weekday: number, fromHour: number, toHour: number): 'hot_bar' | 'middle' | null {
  if (!w) return null
  let hb = 0
  let mid = 0
  for (const c of w.cells)
    if (c.weekday === weekday && c.hour >= fromHour && c.hour < toHour) {
      hb += c.hotBarMinutes
      mid += c.middleMinutes
    }
  return hb + mid > 0 ? (hb >= mid ? 'hot_bar' : 'middle') : null
}

export interface ClockShift {
  date: string
  inMin: number
  outMin: number // may run past midnight (> 1440)
}

export interface MeasuredPace {
  capacity: number // minutes of drink work per person besides Window, 20–60
  hoursUsed: number // the fastest busy hours it was measured from
  busyHours: number
  busyDrinks: number // the drink threshold for a busy hour
  avgDrinks: number
  avgCrew: number
  days: number
  from: string
  to: string
}

export const PACE_MIN_HOURS = 40

/**
 * Measured pace: for each sales hour with crew on the clock, drinks and people on the clock. The busy
 * hours (top 15% by drinks, at least 40 drinks, more than 1.5 people) are narrowed to the top quarter by
 * drinks per person; the median of their minutes of work per person besides Window is the store's pace.
 */
export function measuredPace(sales: SalesHour[], pulls: MixPull[], t: StationTiming, shifts: ClockShift[], importedDates: Set<string>): MeasuredPace | null {
  const info = new Map(pulls.map((m) => [m.id, { ...workOf(m.counts, t), perDrink: salesPerDrink(m, sales, importedDates) }]))
  const fallback = median([...info.values()].map((x) => x.perDrink).filter((x): x is number => x != null))
  if (fallback == null) return null
  const byDate = new Map<string, ClockShift[]>()
  for (const s of shifts) byDate.set(s.date, [...(byDate.get(s.date) ?? []), s])

  const rows: { date: string; drinks: number; crew: number; work: number }[] = []
  for (const s of sales) {
    const on = byDate.get(s.date)
    if (!on) continue
    const m = mixFor(pulls, s.date, s.hour)
    if (!m) continue
    let crew = 0
    for (const p of on) {
      const overlap = Math.min((s.hour + 1) * 60, p.outMin) - Math.max(s.hour * 60, p.inMin)
      if (overlap > 0) crew += overlap / 60
    }
    if (crew < 1) continue
    const w = info.get(m.id)!
    const drinks = s.cents / (w.perDrink ?? fallback)
    rows.push({ date: s.date, drinks, crew, work: (drinks * (w.hotBarPerDrink + w.middlePerDrink)) / 60 })
  }
  if (rows.length < PACE_MIN_HOURS) return null
  const byDrinks = rows.map((r) => r.drinks).sort((a, b) => a - b)
  const threshold = Math.max(40, byDrinks[Math.floor(byDrinks.length * 0.85)])
  const busy = rows.filter((r) => r.drinks >= threshold && r.crew > 1.5)
  if (busy.length < 10) return null
  const perPerson = busy.map((r) => r.drinks / r.crew).sort((a, b) => a - b)
  const q75 = perPerson[Math.floor(perPerson.length * 0.75)]
  const top = busy.filter((r) => r.drinks / r.crew >= q75)
  const cap = median(top.map((r) => r.work / (r.crew - 1)))!
  const dates = [...new Set(rows.map((r) => r.date))].sort()
  return {
    capacity: Math.max(20, Math.min(60, Math.round(cap))),
    hoursUsed: top.length,
    busyHours: busy.length,
    busyDrinks: Math.round(threshold),
    avgDrinks: top.reduce((a, r) => a + r.drinks, 0) / top.length,
    avgCrew: top.reduce((a, r) => a + r.crew, 0) / top.length,
    days: dates.length,
    from: dates[0],
    to: dates[dates.length - 1],
  }
}
