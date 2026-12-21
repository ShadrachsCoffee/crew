// Monthly shop evaluations (requested by Dustin, Dec 21, 2026; docs/shop-evaluations.md). Built from the owner's
// Franchise Evaluation Scorecard, regrouped under the owner's Shop Bonus Program categories so one visit grades
// Linebusting, Health code, Shop culture and Hustle / speed. Regional managers (their shops) and admins print the
// sheet, walk the shop, and enter the results; each shop is due one evaluation every calendar month.
// Pure: no database. The 1 / 3 / 5 descriptions are drafts for the owner to approve.

export type EvalCategory = 'linebusting' | 'health' | 'culture' | 'hustle' | 'outside'

export const EVAL_CATEGORIES: { key: EvalCategory; label: string; bonus: boolean; what: string }[] = [
  { key: 'linebusting', label: 'Linebusting', bonus: true, what: 'Getting out to cars fast and keeping the line moving.' },
  { key: 'hustle', label: 'Hustle / speed', bonus: true, what: 'Working at the speed the rush demands, every rush.' },
  { key: 'culture', label: 'Shop culture', bonus: true, what: 'Dress right, music right, energy right. Looking and feeling like Shadrachs.' },
  { key: 'health', label: 'Health code', bonus: true, what: 'Clean shop, charts done every day. Non-negotiable.' },
  { key: 'outside', label: 'Outside', bonus: false, what: "The building and lot. Shown, but not part of the team's bonus: much of it is the owner's to fix." },
]

export interface EvalItem {
  key: string
  category: EvalCategory
  label: string
  /** What a 1, a 3 and a 5 look like, printed on the sheet so every evaluator scores the same way. */
  one: string
  three: string
  five: string
  star?: boolean // a 5 here can be starred as amazing (from the owner's sheet)
  /** Scored from the timed cars when they're entered (the evaluator can still change it). */
  timed?: boolean
  /** New on Crew's sheet (not on the owner's paper one). */
  added?: boolean
}

export const EVAL_ITEMS: EvalItem[] = [
  // Linebusting
  { key: 'lb_present', category: 'linebusting', label: 'Linebusters out at the rush', one: 'Nobody out with cars waiting', three: 'Out some of the time, or one short', five: 'Out the whole rush, as scheduled' },
  { key: 'lb_moving', category: 'linebusting', label: 'Linebusters moving', one: 'Standing still or waiting at the window', three: 'Taking orders, but slow between cars', five: 'At every car before it stops, orders and cash done', star: true },
  { key: 'time_in_line', category: 'linebusting', label: 'Time in line (timed cars)', one: 'Over 6:30 a car', three: 'About 4–5 minutes', five: 'Under 3 minutes', star: true, timed: true },
  { key: 'boards', category: 'linebusting', label: 'Sandwich boards out', one: 'None out', three: 'Out but worn or out of date', five: 'Out, current and easy to read' },
  // Hustle / speed
  { key: 'rush_pace', category: 'hustle', label: 'Morning rush pace per car', one: 'Cars backing up, nobody hurrying', three: 'Steady but not catching up', five: 'Line shrinking, drinks ready as cars arrive', star: true },
  { key: 'speed', category: 'hustle', label: 'Working at the speed needed', one: 'Slow, chatting while cars wait', three: 'Busy but wasted steps', five: 'Everyone moving with purpose', star: true },
  { key: 'staffing', category: 'hustle', label: 'Number of people matches the need', one: 'Badly over or under for the line', three: 'One too many or one short', five: 'Right people at the right spots' },
  // Shop culture
  { key: 'greeting', category: 'culture', label: 'Proper greeting, friendly', one: 'No greeting or unfriendly', three: 'Polite but flat', five: 'Warm, by name when known, every car' },
  { key: 'drink', category: 'culture', label: 'Drink built right, tastes right', one: 'Wrong drink or poor taste', three: 'Right drink, small misses', five: 'Built to standard, tastes great' },
  { key: 'music_window', category: 'culture', label: 'Music heard at the window', one: 'None, or the wrong music', three: 'On but hard to hear', five: 'Right music, right volume' },
  { key: 'music_inside', category: 'culture', label: 'Proper music inside', one: 'None, or the wrong music', three: 'On but too loud or quiet', five: 'Right music, right volume' },
  { key: 'attire', category: 'culture', label: 'Proper employee attire', one: 'Several out of dress code', three: 'One or two small misses', five: 'Everyone in the right shirt, neat' },
  { key: 'energy', category: 'culture', label: 'Energy and teamwork', one: 'Flat, people working alone', three: 'Fine, some calling out', five: 'Loud, upbeat, helping each other', added: true },
  // Health code
  { key: 'clean', category: 'health', label: 'General cleanliness (tables, floors, equipment)', one: 'Dirty, spills, buildup', three: 'Mostly clean, a few spots', five: 'Spotless, wiped as they go' },
  { key: 'charts', category: 'health', label: 'Charts done every day since the last visit', one: 'Days missing', three: 'All there, some late or incomplete', five: 'Every day, complete and signed', added: true },
  { key: 'sanitizer', category: 'health', label: 'Sanitizer fresh and at strength', one: 'Missing or not tested', three: 'Out but not tested today', five: 'Fresh, tested, in every spot', added: true },
  { key: 'labels', category: 'health', label: 'Food and milk labeled and dated', one: 'Unlabeled or past date', three: 'Labeled, a few missing dates', five: 'Everything labeled and in date', added: true },
  { key: 'hand_sink', category: 'health', label: 'Hand sink stocked and clear', one: 'Blocked or no soap or towels', three: 'Usable, low on supplies', five: 'Clear, soap and towels full', added: true },
  { key: 'temps', category: 'health', label: 'Fridges at temperature', one: 'Over 41°F', three: 'At 41°F, not logged', five: 'Under 41°F and logged', added: true },
  // Outside
  { key: 'appearance', category: 'outside', label: 'General appearance: no clutter, no trash', one: 'Trash and clutter', three: 'A few pieces of trash', five: 'Clean and clear' },
  { key: 'building', category: 'outside', label: 'Building looks clean, glass is clean', one: 'Dirty, smudged glass', three: 'Some smudges', five: 'Clean, glass spotless', star: true },
  { key: 'lot', category: 'outside', label: 'Drive lanes clean and in good shape', one: 'Trash or major potholes', three: 'Some wear', five: 'Clean and smooth' },
  { key: 'landscaping', category: 'outside', label: 'Landscaping kept up', one: 'Overgrown, dead plants', three: 'Needs a trim', five: 'Neat, nothing dead' },
]

export const ITEM_BY_KEY = new Map(EVAL_ITEMS.map((i) => [i.key, i]))

export type FineKind = 'phone' | 'dress'
export const FINE_LABEL: Record<FineKind, string> = { phone: 'Phone / distraction', dress: 'Dress code (wrong or inappropriate shirt)' }

export interface EvalSettings {
  /** Seconds per car (average of the timed cars) for a 5, 4, 3 and 2; slower is a 1. Placeholders for the owner. */
  carSeconds: [number, number, number, number]
  /** Points off the shop's monthly bonus score per fine (the owner's example uses 2). */
  finePoints: number
  /** An item scored 1 makes a follow-up for the store manager, due this many days after the visit (owner's sheet: 7). */
  followUpDays: number
  /** The evaluator (or an admin) can correct an evaluation for this many days. */
  editDays: number
}

export const DEFAULT_EVAL_SETTINGS: EvalSettings = { carSeconds: [180, 240, 300, 390], finePoints: 2, followUpDays: 7, editDays: 7 }

/** A timed car's seconds to a 1–5 score. */
export function carScore(avgSeconds: number, s: EvalSettings = DEFAULT_EVAL_SETTINGS): number {
  const [five, four, three, two] = s.carSeconds
  return avgSeconds <= five ? 5 : avgSeconds <= four ? 4 : avgSeconds <= three ? 3 : avgSeconds <= two ? 2 : 1
}

/** "3:45", "3.5" (minutes) or "225" (seconds, over 20) to seconds; null when blank or unreadable. */
export function parseCarTime(v: string): number | null {
  const t = v.trim()
  if (!t) return null
  const m = /^(\d{1,2}):([0-5]\d)$/.exec(t)
  if (m) return Number(m[1]) * 60 + Number(m[2])
  const n = Number(t)
  if (!Number.isFinite(n) || n <= 0) return null
  return n > 20 ? Math.round(n) : Math.round(n * 60)
}
export const fmtCarTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`

export type Scores = Record<string, number | null> // item → 1–5, null = N/A

/** The owner's sheet: A 4.5–5.0, B 3.5–4.4, C 2.5–3.4, F below 2.5. */
export function evalLetter(avg: number): 'A' | 'B' | 'C' | 'F' {
  return avg >= 4.5 ? 'A' : avg >= 3.5 ? 'B' : avg >= 2.5 ? 'C' : 'F'
}

export interface EvalResult {
  total: number
  scored: number
  average: number | null
  letter: 'A' | 'B' | 'C' | 'F' | null
  /** Each category's average and its 1–5 grade for the monthly bonus score (rounded, halves up). */
  categories: { key: EvalCategory; label: string; bonus: boolean; scored: number; average: number | null; grade: number | null }[]
  /** Items scored 1: each makes a follow-up within followUpDays (owner's sheet: regardless of the average). */
  ones: string[]
  stars: string[]
}

const round1 = (n: number) => Math.round(n * 10) / 10

export function scoreEval(scores: Scores, stars: string[] = []): EvalResult {
  const valid = EVAL_ITEMS.filter((i) => {
    const v = scores[i.key]
    return typeof v === 'number' && v >= 1 && v <= 5
  })
  const total = valid.reduce((a, i) => a + (scores[i.key] as number), 0)
  const average = valid.length ? round1(total / valid.length) : null
  const categories = EVAL_CATEGORIES.map((c) => {
    const xs = valid.filter((i) => i.category === c.key).map((i) => scores[i.key] as number)
    const avg = xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null
    return { key: c.key, label: c.label, bonus: c.bonus, scored: xs.length, average: avg == null ? null : round1(avg), grade: avg == null ? null : Math.min(5, Math.max(1, Math.floor(avg + 0.5))) }
  })
  return {
    total,
    scored: valid.length,
    average,
    letter: average == null ? null : evalLetter(average),
    categories,
    ones: valid.filter((i) => scores[i.key] === 1).map((i) => i.key),
    // A star only counts on a 5 for an item that can be starred.
    stars: stars.filter((k) => ITEM_BY_KEY.get(k)?.star && scores[k] === 5),
  }
}

/** Checks what was entered; returns the problem, or null. */
export function evalProblem(scores: Scores): string | null {
  for (const [k, v] of Object.entries(scores)) {
    if (!ITEM_BY_KEY.has(k)) return `Unknown item: ${k}`
    if (v != null && !(Number.isInteger(v) && v >= 1 && v <= 5)) return 'Scores are 1 to 5, or N/A.'
  }
  if (!Object.values(scores).some((v) => v != null)) return 'Score at least one item.'
  return null
}

// ---- Monthly due list ----

export const monthOf = (d: string) => d.slice(0, 7) // "2026-12"
export function lastDayOfMonth(d: string): string {
  const [y, m] = d.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${d.slice(0, 7)}-${String(last).padStart(2, '0')}`
}
export function previousMonth(d: string): string {
  const [y, m] = d.split('-').map(Number)
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
}

export interface EvalDue {
  storeId: number
  doneThisMonth: boolean
  dueDate: string // last day of this month
  missedLastMonth: boolean
  last: { id: number; date: string; letter: string | null; average: number | null } | null
}

/** One evaluation per shop each calendar month. A shop that started on Crew this month isn't marked as missing last month. */
export function evalsDue(storeIds: number[], evals: { id: number; storeId: number; visitDate: string; letter: string | null; average: number | null }[], today: string, since = new Map<number, string>()): EvalDue[] {
  const month = monthOf(today)
  const prev = previousMonth(today)
  return storeIds.map((storeId) => {
    const mine = evals.filter((e) => e.storeId === storeId).sort((a, b) => b.visitDate.localeCompare(a.visitDate) || b.id - a.id)
    const started = since.get(storeId)
    return {
      storeId,
      doneThisMonth: mine.some((e) => monthOf(e.visitDate) === month),
      dueDate: lastDayOfMonth(today),
      missedLastMonth: (!started || monthOf(started) < month) && !mine.some((e) => monthOf(e.visitDate) === prev),
      last: mine[0] ? { id: mine[0].id, date: mine[0].visitDate, letter: mine[0].letter, average: mine[0].average } : null,
    }
  })
}

/** Evaluations started in Crew in December 2026: no shop counts as missing a month before that. */
export const EVAL_START = '2026-12-01'
