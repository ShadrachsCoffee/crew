/**
 * Birthdays (requested by Dustin, Dec 16, 2026): a kind touch so a shop can celebrate together. Stored as month
 * and day only ('MM-DD'), never the year, so nobody's age is kept or shown. On someone's birthday it shows on
 * everyone's My schedule at their shop (working or not) and on the manager's schedule builder.
 */
import { addDays, weekdayIndex } from './dates'

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** 'MM-DD' if valid (Feb 29 allowed), else null. */
export function parseBirthday(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const m = /^(\d{2})-(\d{2})$/.exec(v.trim())
  if (!m) return null
  const month = Number(m[1])
  const day = Number(m[2])
  if (month < 1 || month > 12 || day < 1 || day > DAYS_IN_MONTH[month - 1]) return null
  return `${m[1]}-${m[2]}`
}

const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0

/** The date a birthday is celebrated in a year. Feb 29 birthdays are celebrated Feb 28 in other years. */
export function birthdayIn(mmdd: string, year: number): string {
  return mmdd === '02-29' && !leap(year) ? `${year}-02-28` : `${year}-${mmdd}`
}

/**
 * Whose birthday falls on a store's open week days (Monday–Saturday). A birthday on a Sunday, when every shop is
 * closed, shows on the Saturday before so it isn't missed.
 */
export function birthdaysOn<P extends { birthday: string | null }>(people: P[], days: string[]): { date: string; person: P }[] {
  const out: { date: string; person: P }[] = []
  for (const p of people) {
    if (!p.birthday) continue
    for (const d of days) {
      const year = Number(d.slice(0, 4))
      const own = birthdayIn(p.birthday, year)
      const sundayNext = weekdayIndex(d) === 5 && birthdayIn(p.birthday, Number(addDays(d, 1).slice(0, 4))) === addDays(d, 1)
      if (own === d || sundayNext) out.push({ date: d, person: p })
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date))
}

/** "March 7" */
export function birthdayText(mmdd: string): string {
  return `${MONTH_NAMES[Number(mmdd.slice(0, 2)) - 1]} ${Number(mmdd.slice(3))}`
}
