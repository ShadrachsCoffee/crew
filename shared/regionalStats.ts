// Regional manager report (requested by Dustin, Dec 21, 2026; docs/owner.md §4): how each regional manager's shops
// are doing and how the regional keeps up with what waits on them, for a chosen period. Admins and the owner only;
// regionals never see it (it's about them), like the Manager report for store managers. Counts and medians only.
import { addDays } from './dates'
import type { DateRange } from './reportRange'

/** The first whole month of shop evaluations in Crew (built Dec 21, 2026): earlier months weren't due. */
export const EVALUATIONS_SINCE = '2027-01'

export interface RegionalInput {
  shopIds: number[]
  /** Whether a shop was due an evaluation in a month (always, when left out): not before it was on Crew. */
  evaluationDue?: (storeId: number, month: string) => boolean
  /** Each shop's grade for the period (null when not graded yet). */
  shopScores: (number | null)[]
  /** Shop evaluations at their shops (any date; only the counted months are used). */
  evaluations: { storeId: number; visitDate: string; byThem: boolean }[]
  /** Raise and promotion requests from their shops: created, decided (ms) and whether still waiting. */
  raises: { createdAt: number; decidedAt: number | null; status: string }[]
  /** Store managers' admin time weeks they approved: the week's Monday and when approved (ms). */
  adminWeeks: { weekStart: string; approvedAt: number }[]
  /** Schedule weeks and how many were published late, at their shops. */
  scheduleWeeks: number
  schedulesLate: number
  /** Pay periods and how many were finalized late, at their shops. */
  payPeriods: number
  payrollLate: number
  /** People who left their shops in the period, and how many of them within 90 days of hire. */
  left: number
  leftEarly: number
  hired: number
  /** Leadership bench at their shops now. */
  bench: number
}

export interface RegionalRow {
  shops: number
  grade: number | null
  evaluations: { done: number; expected: number; pct: number | null; byThem: number }
  raises: { decided: number; medianDays: number | null; waiting: number; oldestDays: number | null }
  adminTime: { weeks: number; medianDays: number | null }
  schedulesLatePct: number | null
  payrollLatePct: number | null
  hired: number
  left: number
  leftEarly: number
  bench: number
}

const DAY = 86_400_000

export function median(xs: number[]): number | null {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

const nextMonth = (m: string) => {
  const [y, mo] = m.split('-').map(Number)
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`
}

/**
 * Months whose last day falls in the period and has passed: each shop was due one evaluation in each. A month still
 * going isn't counted yet, and an evaluation anywhere in a counted month counts, even before the period starts.
 */
export function monthsIn(range: DateRange, today: string): string[] {
  const end = range.to < today ? range.to : addDays(today, -1)
  const out: string[] = []
  for (let m = range.from.slice(0, 7); m <= end.slice(0, 7); m = nextMonth(m)) {
    const last = addDays(`${nextMonth(m)}-01`, -1)
    if (last >= range.from && last <= end) out.push(m)
  }
  return out
}

const round1 = (x: number | null) => (x == null ? null : Math.round(x * 10) / 10)

export function regionalRow(i: RegionalInput, range: DateRange, today: string, now: number): RegionalRow {
  const scores = i.shopScores.filter((s): s is number => s != null)
  const months = monthsIn(range, today)
  // One evaluation per shop per month counts; a second visit the same month doesn't make up for a missed one.
  const isDue = i.evaluationDue ?? (() => true)
  const counted = i.evaluations.filter((e) => months.includes(e.visitDate.slice(0, 7)) && isDue(e.storeId, e.visitDate.slice(0, 7)))
  const done = new Set(counted.map((e) => `${e.storeId}:${e.visitDate.slice(0, 7)}`)).size
  const expected = i.shopIds.reduce((t, id) => t + months.filter((m) => isDue(id, m)).length, 0)
  const decided = i.raises.filter((r) => r.decidedAt != null)
  const waiting = i.raises.filter((r) => r.status === 'pending')
  // Admin time: days from the end of the week (its Sunday) to approval.
  const adminDays = i.adminWeeks.map((w) => Math.max(0, (w.approvedAt - Date.parse(`${addDays(w.weekStart, 6)}T23:59:59Z`)) / DAY))
  return {
    shops: i.shopIds.length,
    grade: scores.length ? round1(scores.reduce((t, s) => t + s, 0) / scores.length) : null,
    evaluations: { done, expected, pct: expected ? Math.min(1, done / expected) : null, byThem: counted.filter((e) => e.byThem).length },
    raises: {
      decided: decided.length,
      medianDays: round1(median(decided.map((r) => (r.decidedAt! - r.createdAt) / DAY))),
      waiting: waiting.length,
      oldestDays: waiting.length ? Math.floor(Math.max(...waiting.map((r) => (now - r.createdAt) / DAY))) : null,
    },
    adminTime: { weeks: i.adminWeeks.length, medianDays: round1(median(adminDays)) },
    schedulesLatePct: i.scheduleWeeks ? i.schedulesLate / i.scheduleWeeks : null,
    payrollLatePct: i.payPeriods ? i.payrollLate / i.payPeriods : null,
    hired: i.hired,
    left: i.left,
    leftEarly: i.leftEarly,
    bench: i.bench,
  }
}

/** What to do (like the other Reports tabs): up to 3, from rules, always with their numbers. */
export function regionalRecs(rows: { name: string; row: RegionalRow }[]): { store: string; text: string }[] {
  const out: { store: string; text: string; w: number }[] = []
  for (const { name, row: r } of rows) {
    if (r.evaluations.pct != null && r.evaluations.pct < 0.8)
      out.push({ store: name, text: `Evaluated ${r.evaluations.done} of ${r.evaluations.expected} shop-months (${Math.round(r.evaluations.pct * 100)}%). Every shop is due one evaluation a month.`, w: 3 + (1 - r.evaluations.pct) })
    if (r.raises.oldestDays != null && r.raises.oldestDays > 7) out.push({ store: name, text: `${r.raises.waiting} raise or promotion request${r.raises.waiting === 1 ? '' : 's'} waiting on them, the oldest ${r.raises.oldestDays} days.`, w: 3 })
    else if (r.raises.medianDays != null && r.raises.medianDays > 7) out.push({ store: name, text: `Takes ${r.raises.medianDays} days (median) to decide a raise or promotion request.`, w: 2 })
    if (r.schedulesLatePct != null && r.schedulesLatePct >= 0.2) out.push({ store: name, text: `${Math.round(r.schedulesLatePct * 100)}% of schedules at their shops were published late.`, w: 2 })
    if (r.payrollLatePct != null && r.payrollLatePct >= 0.2) out.push({ store: name, text: `${Math.round(r.payrollLatePct * 100)}% of payrolls at their shops were finished late.`, w: 2 })
    if (r.grade != null && r.grade < 70) out.push({ store: name, text: `Their shops average ${Math.round(r.grade)} of 100 (below a C).`, w: 2.5 })
  }
  return out
    .sort((a, b) => b.w - a.w)
    .slice(0, 3)
    .map((x) => ({ store: x.store, text: x.text }))
}
