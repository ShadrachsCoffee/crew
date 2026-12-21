/**
 * Projected sales for scheduling (docs/auto-schedule.md §5, docs/touchpoint-import.md).
 * Pure: the API loads daily sales totals and store hours and passes them in.
 *
 * A day's projection is the average of the same weekday's sales over the last 4 weeks that have data (up to 12
 * weeks back), leaving out earlier holidays, special-hours days and promo days so they don't pull a normal day
 * up or down (Dec 17, 2026). Closed days are 0. Special-hours days are scaled by how much shorter they are than the
 * regular day. Promo days get the shop's own promo lift: how much its past promo days sold above a normal day.
 */
import { addDays, weekdayIndex } from './dates'
import type { DayHours, RegularDay } from './calendar'

export const PROJECTION_WEEKS = 4
export const PROJECTION_LOOKBACK_WEEKS = 12
/** A day this much above the week's average gets a busy-day Floater. */
export const BUSY_ABOVE = 0.08
/** A day this much below the week's average drops the closing Middle (when openers/closers isn't set). */
export const SLOW_BELOW = 0.1

/** Promo lift needs this many past promo days with sales; it's capped so one huge day can't run away. */
export const PROMO_LIFT_MIN_DAYS = 2
export const PROMO_LIFT_MAX = 1.6
/** Promo days are looked for this far back. */
export const PROMO_LOOKBACK_WEEKS = 26

export type DayLevel = 'busy' | 'slow' | null

export interface DayProjection {
  date: string
  cents: number
  /** How many earlier same weekdays the projection is based on (0 = no data). */
  weeks: number
  level: DayLevel
  /** The promo lift used for this day (e.g. 1.18), or null. */
  lift?: number | null
}

/** Daily totals in cents, by date, from hourly rows. */
export function dailyTotals(rows: { date: string; cents: number }[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const r of rows) m.set(r.date, (m.get(r.date) ?? 0) + r.cents)
  return m
}

/** Average of the same weekday's sales over up to `weeks` earlier normal weeks (dates in `skip` left out). */
function sameWeekday(date: string, totals: Map<string, number>, weeks: number, skip?: Set<string>) {
  const same: number[] = []
  for (let k = 1; k <= PROJECTION_LOOKBACK_WEEKS && same.length < weeks; k++) {
    const d = addDays(date, -7 * k)
    if (skip?.has(d)) continue
    const t = totals.get(d)
    if (t && t > 0) same.push(t)
  }
  return same
}

export function projectDay(date: string, hours: DayHours, regular: RegularDay[], totals: Map<string, number>, weeks = PROJECTION_WEEKS, skip?: Set<string>): Omit<DayProjection, 'level'> {
  if (hours.closed || hours.open == null || hours.close == null) return { date, cents: 0, weeks: 0 }
  const same = sameWeekday(date, totals, weeks, skip)
  if (!same.length) return { date, cents: 0, weeks: 0 }
  let cents = same.reduce((a, b) => a + b, 0) / same.length
  const r = regular[weekdayIndex(date)]
  if (hours.kind === 'special' && r?.isOpen) cents *= Math.min(1, (hours.close - hours.open) / Math.max(60, r.closeMin - r.openMin))
  return { date, cents: Math.round(cents), weeks: same.length }
}

/**
 * How much more the shop sells on a promo day than on a normal one: the median, over its past promo days with
 * sales, of that day ÷ the same weekday's normal average before it. Null with fewer than 2 such days, or when
 * promos didn't sell more (a promo never lowers a projection). Capped at PROMO_LIFT_MAX.
 */
export function promoLift(totals: Map<string, number>, promoDates: Iterable<string>, skip?: Set<string>): number | null {
  const ratios: number[] = []
  for (const d of promoDates) {
    const t = totals.get(d)
    if (!t || t <= 0) continue
    const same = sameWeekday(d, totals, PROJECTION_WEEKS, skip)
    if (same.length < 2) continue
    ratios.push(t / (same.reduce((a, b) => a + b, 0) / same.length))
  }
  if (ratios.length < PROMO_LIFT_MIN_DAYS) return null
  const s = ratios.sort((a, b) => a - b)
  const m = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
  return m > 1.02 ? Math.round(Math.min(PROMO_LIFT_MAX, m) * 100) / 100 : null
}

/**
 * Projections for a week. `skip`: earlier dates left out of the history (holidays, special hours, promos).
 * Promo days in `promoDays` get `lift`. Busy and slow days are marked against the shop's normal week (the
 * average of its regular open weekdays' projections), so a holiday or promo week doesn't move the bar.
 */
export function projectWeek(
  days: DayHours[],
  regular: RegularDay[],
  totals: Map<string, number>,
  o: { skip?: Set<string>; promoDays?: Set<string>; lift?: number | null } = {},
): { days: DayProjection[]; weekCents: number | null; lift: number | null } {
  const proj = days.map((h) => projectDay(h.date, h, regular, totals, PROJECTION_WEEKS, o.skip))
  // The shop's normal week: each weekday as if it had regular hours and no promo.
  const normal = days
    .map((h) => {
      const r = regular[weekdayIndex(h.date)]
      if (!r?.isOpen) return null
      const p = projectDay(h.date, { date: h.date, closed: false, open: r.openMin, close: r.closeMin, kind: 'regular', name: null, note: null }, regular, totals, PROJECTION_WEEKS, o.skip)
      return p.weeks > 0 ? p.cents : null
    })
    .filter((c): c is number => c != null)
  const avg = normal.length ? normal.reduce((a, b) => a + b, 0) / normal.length : 0
  const out = proj.map((p, i): DayProjection => {
    const promo = !!o.lift && p.weeks > 0 && !!o.promoDays?.has(p.date)
    const cents = promo ? Math.round(p.cents * o.lift!) : p.cents
    let level: DayLevel = null
    if (avg > 0 && p.weeks > 0 && days[i].kind === 'regular') {
      if (cents >= avg * (1 + BUSY_ABOVE)) level = 'busy'
      else if (cents <= avg * (1 - SLOW_BELOW)) level = 'slow'
    }
    return { ...p, cents, level, lift: promo ? o.lift! : null }
  })
  const anyData = proj.some((p) => p.weeks > 0)
  return { days: out, weekCents: anyData ? out.reduce((a, p) => a + p.cents, 0) : null, lift: o.lift ?? null }
}

/** Labor % of projected sales, one decimal; null without sales. */
export const laborPct = (costCents: number, salesCents: number | null) => (salesCents && salesCents > 0 ? Math.round((costCents / salesCents) * 1000) / 10 : null)

// ---------------------------------------------------------------------------
// Sample sales (demo data only)
// ---------------------------------------------------------------------------

/**
 * Made-up hourly sales in dollars, 5a–9p, Monday–Saturday. The shape (morning rush, a Friday peak, quiet evenings)
 * follows a Touchpoint Gross Revenue report, rounded; the amounts aren't any real store's.
 */
export const SAMPLE_CURVE: number[][] = [
  [185, 300, 770, 705, 585, 585, 340, 415, 365, 375, 460, 310, 180, 145, 80, 60, 10], // Mon
  [135, 300, 615, 670, 475, 550, 555, 470, 260, 400, 260, 295, 220, 130, 95, 150, 20], // Tue
  [155, 405, 965, 990, 920, 750, 750, 750, 635, 500, 495, 375, 480, 275, 100, 190, 80], // Wed
  [190, 535, 1000, 1135, 1090, 1135, 970, 770, 700, 575, 610, 420, 420, 280, 130, 160, 50], // Thu
  [230, 670, 1040, 1280, 1265, 1525, 1190, 795, 770, 650, 730, 470, 360, 285, 165, 130, 20], // Fri
  [0, 170, 475, 985, 1035, 1170, 985, 690, 630, 555, 575, 430, 370, 195, 140, 105, 100], // Sat
]
export const SAMPLE_FIRST_HOUR = 5

/** Deterministic 0–1 noise from a few integers. */
function noise(...n: number[]) {
  let h = 2166136261
  for (const x of n) h = Math.imul(h ^ x, 16777619) >>> 0
  h ^= h >>> 13
  h = Math.imul(h, 0x5bd1e995) >>> 0
  return (h % 10_000) / 10_000
}

/**
 * Sample hourly rows for one store and day, inside its open hours (an hour counts when the store is open for any
 * of it). `scale` sizes the store (1 = the curve as given); each hour varies ±12%.
 */
export function sampleSalesDay(storeId: number, date: string, hours: DayHours, scale: number): { hour: number; cents: number }[] {
  if (hours.closed || hours.open == null || hours.close == null) return []
  const wd = weekdayIndex(date)
  const curve = SAMPLE_CURVE[wd]
  if (!curve) return []
  const day = Number(date.replaceAll('-', '')) % 100_000
  const out: { hour: number; cents: number }[] = []
  curve.forEach((dollars, i) => {
    const hour = SAMPLE_FIRST_HOUR + i
    if (hour * 60 + 60 <= hours.open! || hour * 60 >= hours.close!) return
    const cents = Math.round(dollars * scale * (0.88 + noise(storeId, day, hour) * 0.24) * 100)
    if (cents > 0) out.push({ hour, cents })
  })
  return out
}

/** A store's size for sample data, 0.75–1.15, steady per store. */
export const sampleScale = (storeId: number) => Math.round((0.75 + noise(storeId, 7) * 0.4) * 100) / 100
