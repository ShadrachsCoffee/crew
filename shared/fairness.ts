// Fairness (requested by Dustin, Dec 16, 2026): who has been opening, closing and working Saturdays, so the
// schedule (and auto-schedule) spreads the hard shifts evenly.
import { weekdayIndex } from './dates'

export interface FairCounts {
  opens: number
  closes: number
  saturdays: number
}

/** Within this many minutes of the day's earliest start (or latest end) counts as opening (or closing). */
const EDGE_MINUTES = 30

/**
 * Opens, closes and Saturdays per person. Opening and closing are judged against that day's own shifts: the shifts
 * starting with the earliest (or ending with the latest), so it works for any store hours.
 */
export function fairnessCounts(shifts: { userId: number; date: string; startMin: number; endMin: number }[]): Map<number, FairCounts> {
  const first = new Map<string, number>()
  const last = new Map<string, number>()
  for (const s of shifts) {
    first.set(s.date, Math.min(first.get(s.date) ?? Infinity, s.startMin))
    last.set(s.date, Math.max(last.get(s.date) ?? -Infinity, s.endMin))
  }
  const out = new Map<number, FairCounts>()
  const seenSat = new Set<string>()
  for (const s of shifts) {
    const c = out.get(s.userId) ?? { opens: 0, closes: 0, saturdays: 0 }
    if (s.startMin <= first.get(s.date)! + EDGE_MINUTES) c.opens++
    if (s.endMin >= last.get(s.date)! - EDGE_MINUTES) c.closes++
    const k = `${s.userId}|${s.date}`
    if (weekdayIndex(s.date) === 5 && !seenSat.has(k)) {
      seenSat.add(k)
      c.saturdays++
    }
    out.set(s.userId, c)
  }
  return out
}

/** The team's average for each count (people with at least one shift). */
export function fairnessAverage(counts: Map<number, FairCounts>): FairCounts {
  const xs = [...counts.values()]
  const n = xs.length || 1
  return { opens: xs.reduce((a, c) => a + c.opens, 0) / n, closes: xs.reduce((a, c) => a + c.closes, 0) / n, saturdays: xs.reduce((a, c) => a + c.saturdays, 0) / n }
}
