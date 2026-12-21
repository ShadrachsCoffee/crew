// The owner's Shop Bonus Program as a monthly score (requested by Dustin, Dec 21, 2026; docs/shop-bonus.md).
// Five categories graded 1–5 every month; a grade earns 100 / 80 / 60 / 40 / 0% of the category's points
// (Labor rate 30, Linebusting 20, Health code 20, Shop culture 15, Hustle / speed 15); fines come off the total.
// Shops compete as two teams; standings reset monthly; bonuses are paid quarterly.
// Labor rate comes from Touchpoint timecards and sales against the shop's labor target; the other four come from that
// month's shop evaluation (shared/evaluations.ts). Pure: no database. Cut-offs and fine points are placeholders for
// the owner.

import { EVAL_CATEGORIES, type EvalCategory } from './evaluations'
import { ROLES, type Role } from './constants'

export type BonusCategory = 'labor' | Exclude<EvalCategory, 'outside'>
export const BONUS_CATEGORIES: { key: BonusCategory; label: string; what: string }[] = [
  { key: 'labor', label: 'Labor rate', what: 'Staffing to the sales. Not over, not under.' },
  // The owner's order: Linebusting, Health code, Shop culture, Hustle / speed.
  ...(['linebusting', 'health', 'culture', 'hustle'] as const).map((k) => {
    const c = EVAL_CATEGORIES.find((x) => x.key === k)!
    return { key: k as BonusCategory, label: c.label, what: c.what }
  }),
]
export const BONUS_LABEL = Object.fromEntries(BONUS_CATEGORIES.map((c) => [c.key, c.label])) as Record<BonusCategory, string>

export type BonusFineKind = 'phone' | 'dress' | 'complaint'
export const BONUS_FINE_LABEL: Record<BonusFineKind, string> = {
  phone: 'Phone / distraction',
  dress: 'Dress code',
  complaint: 'Complaint not won back',
}

export interface BonusTeam {
  name: string
  storeIds: number[]
}

export interface BonusSettings {
  /** Points per category; the owner's add up to 100. */
  weights: Record<BonusCategory, number>
  /** Share of the points a grade earns, for a 5, 4, 3, 2 and 1 (owner: 100/80/60/40/0). */
  gradePct: [number, number, number, number, number]
  /** Labor % points away from the shop's target (over or under) for a 5, 4, 3 and 2; further is a 1. Placeholders. */
  laborBands: [number, number, number, number]
  /** Points off the shop's score per fine (the owner's example: 2). */
  finePoints: Record<BonusFineKind, number>
  /** Days the shop has to follow up a complaint and win the customer back before it's a fine. */
  complaintDays: number
  /** Teams and their shops. Empty = the owner's two teams, found by shop name (bonusTeams). Only shops on a team are scored. */
  teams: BonusTeam[]
  /** Quarter bonus per person at a perfect score, by role, in cents (the owner sets them; blank = none yet). For estimates. */
  payouts: Partial<Record<Role, number>>
  /** Extra per person for each month their team wins, in cents. */
  winnerExtraCents: number
}

export const DEFAULT_BONUS_SETTINGS: BonusSettings = {
  weights: { labor: 30, linebusting: 20, health: 20, culture: 15, hustle: 15 },
  gradePct: [100, 80, 60, 40, 0],
  laborBands: [1, 2, 3, 4],
  finePoints: { phone: 2, dress: 2, complaint: 2 },
  complaintDays: 3,
  teams: [],
  payouts: {},
  winnerExtraCents: 0,
}

/** The owner's teams (Shop Bonus Program): Team A Valley View, Southwest, Caraway; Team B Hilltop, Nettleton, Red Wolf. */
export const OWNER_TEAMS: { name: string; shops: string[] }[] = [
  { name: 'Team A', shops: ['Valley View', 'Southwest', 'Caraway'] },
  { name: 'Team B', shops: ['Hilltop', 'Nettleton', 'Red Wolf'] },
]

/** The teams in use: the saved ones, or the owner's matched to shops by the start of their names. */
export function bonusTeams(s: BonusSettings, stores: { id: number; name: string }[]): BonusTeam[] {
  if (s.teams.length) return s.teams
  return OWNER_TEAMS.map((t) => ({
    name: t.name,
    storeIds: t.shops.map((n) => stores.find((st) => st.name.toLowerCase().startsWith(n.toLowerCase()))?.id).filter((x): x is number => x != null),
  }))
}

/** Clean a saved or posted value; anything unreadable falls back to the default. */
export function normalizeBonusSettings(v: unknown): BonusSettings {
  const d = DEFAULT_BONUS_SETTINGS
  const o = (v && typeof v === 'object' ? v : {}) as Partial<BonusSettings>
  const num = (x: unknown, lo: number, hi: number, dflt: number) => (typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi ? x : dflt)
  const weights = { ...d.weights }
  for (const c of BONUS_CATEGORIES) weights[c.key] = Math.round(num(o.weights?.[c.key], 0, 100, d.weights[c.key]))
  const gradePct = d.gradePct.map((x, i) => Math.round(num(o.gradePct?.[i], 0, 100, x))) as BonusSettings['gradePct']
  const laborBands = d.laborBands.map((x, i) => num(o.laborBands?.[i], 0, 50, x)) as BonusSettings['laborBands']
  const finePoints = { ...d.finePoints }
  for (const k of Object.keys(d.finePoints) as BonusFineKind[]) finePoints[k] = num(o.finePoints?.[k], 0, 100, d.finePoints[k])
  const seen = new Set<number>()
  const teams = Array.isArray(o.teams)
    ? o.teams
        .filter((t) => t && typeof t.name === 'string' && t.name.trim() && Array.isArray(t.storeIds))
        .slice(0, 6)
        .map((t) => ({
          name: t.name.trim().slice(0, 40),
          storeIds: t.storeIds.filter((x) => Number.isInteger(x) && !seen.has(x) && (seen.add(x), true)),
        }))
    : []
  const payouts: Partial<Record<Role, number>> = {}
  for (const r of ROLES) {
    const c = o.payouts?.[r]
    if (typeof c === 'number' && Number.isInteger(c) && c > 0 && c <= 1_000_000) payouts[r] = c
  }
  const winnerExtraCents = Math.round(num(o.winnerExtraCents, 0, 1_000_000, 0))
  return { weights, gradePct, laborBands, finePoints, complaintDays: Math.round(num(o.complaintDays, 1, 30, d.complaintDays)), teams, payouts, winnerExtraCents }
}

/** Labor rate grade: how far the month's labor % is from the shop's target, over or under. */
export function laborGrade(laborPct: number, targetPct: number, s: BonusSettings = DEFAULT_BONUS_SETTINGS): number {
  const off = Math.abs(laborPct - targetPct)
  const [five, four, three, two] = s.laborBands
  return off <= five ? 5 : off <= four ? 4 : off <= three ? 3 : off <= two ? 2 : 1
}

/** Points a grade earns in a category. */
export function gradePoints(weight: number, grade: number, s: BonusSettings = DEFAULT_BONUS_SETTINGS): number {
  const pct = s.gradePct[5 - Math.min(5, Math.max(1, Math.round(grade)))]
  return Math.round(weight * pct) / 100
}

/** Several evaluations in a month (unusual): the average of their grades, rounded halves up. */
export function combineGrades(grades: (number | null | undefined)[]): number | null {
  const xs = grades.filter((g): g is number => typeof g === 'number')
  return xs.length ? Math.floor(xs.reduce((a, b) => a + b, 0) / xs.length + 0.5) : null
}

export interface BonusFine {
  kind: BonusFineKind
  count: number
}

export interface BonusScore {
  categories: { key: BonusCategory; label: string; weight: number; grade: number | null; points: number | null; lost: number | null }[]
  earned: number
  fines: { kind: BonusFineKind; count: number; points: number }[]
  finePoints: number
  final: number
  /** Every category has a grade. */
  complete: boolean
  missing: BonusCategory[]
}

/** The month's score card, as on the owner's example (Southwest, Team A: 68 earned, 2 fines, 64 / 100). */
export function bonusScore(grades: Partial<Record<BonusCategory, number | null>>, fines: BonusFine[], s: BonusSettings = DEFAULT_BONUS_SETTINGS): BonusScore {
  const categories = BONUS_CATEGORIES.map((c) => {
    const weight = s.weights[c.key]
    const grade = grades[c.key] ?? null
    const points = grade == null ? null : gradePoints(weight, grade, s)
    return { key: c.key, label: c.label, weight, grade, points, lost: points == null ? null : Math.round((weight - points) * 100) / 100 }
  })
  const earned = Math.round(categories.reduce((a, c) => a + (c.points ?? 0), 0) * 100) / 100
  const merged = new Map<BonusFineKind, number>()
  for (const f of fines) if (f.count > 0) merged.set(f.kind, (merged.get(f.kind) ?? 0) + f.count)
  const fineRows = [...merged].map(([kind, count]) => ({ kind, count, points: count * s.finePoints[kind] }))
  const finePoints = fineRows.reduce((a, f) => a + f.points, 0)
  const missing = categories.filter((c) => c.grade == null).map((c) => c.key)
  return { categories, earned, fines: fineRows, finePoints, final: Math.max(0, Math.round((earned - finePoints) * 100) / 100), complete: missing.length === 0, missing }
}

/** A complaint is a fine once it's marked not won back, or still open after its due date. */
export function complaintFined(c: { outcome: string; dueDate: string }, today: string): boolean {
  return c.outcome === 'not_won_back' || (c.outcome === 'open' && c.dueDate < today)
}

export interface TeamStanding {
  name: string
  shops: { storeId: number; final: number | null; complete: boolean }[]
  /** Average final score of the team's shops; null until every shop has a complete score. */
  average: number | null
  /** The average so far, from the shops that are complete. */
  soFar: number | null
  winner: boolean
}

/** Monthly standings: each team's average final score; the higher average wins once every shop is complete. */
export function teamStandings(teams: BonusTeam[], scores: Map<number, { final: number; complete: boolean }>): TeamStanding[] {
  const rows = teams.map((t) => {
    const shops = t.storeIds.map((id) => {
      const sc = scores.get(id)
      return { storeId: id, final: sc ? sc.final : null, complete: !!sc?.complete }
    })
    const done = shops.filter((x) => x.complete && x.final != null)
    const avg = (xs: typeof shops) => (xs.length ? Math.round((xs.reduce((a, x) => a + (x.final ?? 0), 0) / xs.length) * 10) / 10 : null)
    return { name: t.name, shops, average: shops.length && done.length === shops.length ? avg(done) : null, soFar: avg(done), winner: false }
  })
  const final = rows.filter((r) => r.average != null)
  if (final.length === rows.length && rows.length > 1) {
    const top = Math.max(...final.map((r) => r.average as number))
    const leaders = rows.filter((r) => r.average === top)
    if (leaders.length === 1) leaders[0].winner = true
  }
  return rows
}

/** First and last day of a "YYYY-MM" month. */
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` }
}

/** The quarter's three months ("2026-10", "2026-11", "2026-12") for any month in it. */
export function quarterMonths(month: string): string[] {
  const [y, m] = month.split('-').map(Number)
  const first = Math.floor((m - 1) / 3) * 3 + 1
  return [0, 1, 2].map((i) => `${y}-${String(first + i).padStart(2, '0')}`)
}

export const isMonth = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v)

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + by, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}
