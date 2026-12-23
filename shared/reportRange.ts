// Report dates (requested by Dustin, Dec 17, 2026): every Reports tab can run on a chosen period and compare it with
// another one: last quarter against the quarter before, a week against the same week last year, any custom dates.
// Pure: the screen picks, the API checks the dates and runs the report on them.
import { addDays, daysBetween, fmtDate, isValidDate, mondayOf } from './dates'

export interface DateRange {
  from: string
  to: string
}

export type RangePreset = 'last-week' | 'last-4' | 'last-13' | 'last-quarter' | 'this-quarter' | 'ytd' | 'last-year' | 'custom'
export type CompareMode = 'previous' | 'last-year' | 'custom'

export const PRESET_LABEL: Record<RangePreset, string> = {
  'last-week': 'Last week',
  'last-4': 'Last 4 weeks',
  'last-13': 'Last 13 weeks',
  'last-quarter': 'Last quarter',
  'this-quarter': 'This quarter so far',
  ytd: 'Year to date',
  'last-year': 'Last year',
  custom: 'Custom dates',
}
export const COMPARE_LABEL: Record<CompareMode, string> = { previous: 'The period before', 'last-year': 'Same time last year', custom: 'Custom dates' }

export const DEFAULT_PRESET: RangePreset = 'last-13'
/** The longest period a report runs on (a year and a week, so "last year" fits). */
export const MAX_RANGE_DAYS = 371
/** Nothing before this (Crew has no data that old). */
export const EARLIEST_DATE = '2020-01-01'

const WEEK_PRESETS: RangePreset[] = ['last-week', 'last-4', 'last-13']

const year = (d: string) => Number(d.slice(0, 4))
const month = (d: string) => Number(d.slice(5, 7))
const ymd = (y: number, m: number, day: number) => `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`
const lastOfMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()
const quarterStart = (d: string) => ymd(year(d), Math.floor((month(d) - 1) / 3) * 3 + 1, 1)
const quarterEnd = (start: string) => ymd(year(start), month(start) + 2, lastOfMonth(year(start), month(start) + 2))
const prevQuarterStart = (start: string) => (month(start) === 1 ? ymd(year(start) - 1, 10, 1) : ymd(year(start), month(start) - 3, 1))
/** The same date a year earlier (Feb 29 becomes Feb 28). */
export function yearEarlier(d: string): string {
  const y = year(d) - 1
  const m = month(d)
  return ymd(y, m, Math.min(Number(d.slice(8, 10)), lastOfMonth(y, m)))
}
const minDate = (a: string, b: string) => (a < b ? a : b)

/** Whole Mon–Sat weeks end on the Saturday before this week's Monday; "so far" periods end yesterday. */
export function presetRange(p: RangePreset, today: string, custom?: DateRange): DateRange {
  const monday = mondayOf(today)
  const lastSat = addDays(monday, -2)
  const yesterday = addDays(today, -1)
  switch (p) {
    case 'last-week':
      return { from: addDays(monday, -7), to: lastSat }
    case 'last-4':
      return { from: addDays(monday, -28), to: lastSat }
    case 'last-13':
      return { from: addDays(monday, -91), to: lastSat }
    case 'last-quarter': {
      const from = prevQuarterStart(quarterStart(today))
      return { from, to: quarterEnd(from) }
    }
    case 'this-quarter': {
      const from = quarterStart(today)
      return { from, to: yesterday < from ? from : yesterday }
    }
    case 'ytd': {
      const from = ymd(year(today), 1, 1)
      return { from, to: yesterday < from ? from : yesterday }
    }
    case 'last-year':
      return { from: ymd(year(today) - 1, 1, 1), to: ymd(year(today) - 1, 12, 31) }
    case 'custom':
      return custom ?? presetRange(DEFAULT_PRESET, today)
  }
}

/** The period to compare with. "The period before" keeps weekdays lined up for week-based periods and uses the
 *  calendar for quarters and years; "same time last year" is 52 weeks back for weeks, the calendar date otherwise. */
export function compareRange(mode: CompareMode, p: RangePreset, r: DateRange, custom?: DateRange): DateRange {
  if (mode === 'custom' && custom) return custom
  const calendar = !WEEK_PRESETS.includes(p) && p !== 'custom'
  if (mode === 'last-year' || p === 'ytd') return calendar ? { from: yearEarlier(r.from), to: yearEarlier(r.to) } : { from: addDays(r.from, -364), to: addDays(r.to, -364) }
  if (p === 'last-quarter' || p === 'this-quarter') {
    const from = prevQuarterStart(r.from)
    return { from, to: p === 'last-quarter' ? quarterEnd(from) : minDate(addDays(from, daysBetween(r.from, r.to)), quarterEnd(from)) }
  }
  if (p === 'last-year') return { from: ymd(year(r.from) - 1, 1, 1), to: ymd(year(r.from) - 1, 12, 31) }
  // Weeks and custom dates: the same number of whole weeks just before.
  const weeks = Math.ceil((daysBetween(r.from, r.to) + 1) / 7)
  return { from: addDays(r.from, -7 * weeks), to: addDays(r.to, -7 * weeks) }
}

/** A short name for a period: "Q3 2026", "2025", "Week of Dec 7, 2026", "Sep 14 – Dec 12, 2026". */
export function rangeName(r: DateRange): string {
  const y = year(r.to)
  if (r.from === ymd(year(r.from), 1, 1) && r.to === ymd(year(r.from), 12, 31)) return String(year(r.from))
  const qs = quarterStart(r.from)
  if (r.from === qs && r.to === quarterEnd(qs)) return `Q${Math.floor((month(qs) - 1) / 3) + 1} ${year(qs)}`
  if (r.from === mondayOf(r.from) && daysBetween(r.from, r.to) === 5) return `Week of ${fmtDate(r.from)}, ${year(r.from)}`
  if (r.from === r.to) return `${fmtDate(r.from)}, ${y}`
  return `${fmtDate(r.from)}${year(r.from) !== y ? `, ${year(r.from)}` : ''} – ${fmtDate(r.to)}, ${y}`
}

/** Days in a period, counting both ends. */
export const rangeDays = (r: DateRange) => daysBetween(r.from, r.to) + 1

/** Days with timecards a period needs before its labor numbers count: 12 (two weeks), or about three quarters of a
 *  shorter period's open days, never under 3. The same everywhere labor % is shown for a period. */
export const minClockDays = (r: DateRange) => Math.min(12, Math.max(3, Math.round(((rangeDays(r) * 6) / 7) * 0.75)))

/** Checks dates sent to the API. Both blank: null (the report's usual period). Throws a plain message otherwise. */
export function parseRange(from: string | undefined, to: string | undefined, today: string): DateRange | null {
  if (!from && !to) return null
  if (!isValidDate(from) || !isValidDate(to)) throw new Error('Pick a start and an end date.')
  if (from > to) throw new Error('The start date has to be before the end date.')
  if (from < EARLIEST_DATE) throw new Error('Crew has no data that far back.')
  if (from > today) throw new Error("That period hasn't started yet.")
  if (rangeDays({ from, to }) > MAX_RANGE_DAYS) throw new Error('Pick a period of a year or less.')
  return { from, to: minDate(to, today) }
}
