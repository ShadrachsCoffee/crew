// Owner insights (requested by Dustin, Dec 21, 2026; docs/owner.md §5): the rules behind the owner's monthly letter,
// where to drop in, who could step in, people at risk of leaving, people to thank, evaluator agreement, yearly
// targets and bonus payout estimates. Pure functions; the routes in worker/src/routes/owner.ts load the data.
// Everything here is counts and rules with their numbers, never a judgment of a person.
import { addDays, daysBetween, fmtDate } from './dates'
import { ROLE_LABEL, ROLES, type Role } from './constants'
import type { PersonFacts } from './insights'
import type { InsightSettings } from './insightSettings'

// ---------------------------------------------------------------------------
// Where to drop in
// ---------------------------------------------------------------------------

export interface DropInShop {
  storeId: number
  store: string
  score: number | null // shop grade, 0–100
  trend: 'up' | 'down' | null
  lastVisit: string | null // last evaluation by anyone
  onesLastVisit: number
  openComplaints: number
}

/** The shops most worth a surprise visit, with why. Up to `max`; shops with no reason aren't listed. */
export function dropInList(shops: DropInShop[], today: string, max = 5): { storeId: number; store: string; reasons: string[]; weight: number }[] {
  return shops
    .map((s) => {
      const reasons: string[] = []
      let weight = 0
      const since = s.lastVisit ? daysBetween(s.lastVisit, today) : null
      if (since == null) (reasons.push('never evaluated in Crew'), (weight += 3))
      else if (since > 45) (reasons.push(`last evaluated ${since} days ago`), (weight += 3))
      else if (since > 30) (reasons.push(`last evaluated ${since} days ago`), (weight += 2))
      if (s.score != null && s.score < 70) (reasons.push(`graded ${Math.round(s.score)} of 100`), (weight += 3))
      if (s.trend === 'down') (reasons.push('grade falling'), (weight += 1))
      if (s.onesLastVisit > 0) (reasons.push(`${s.onesLastVisit} item${s.onesLastVisit === 1 ? '' : 's'} scored 1 last visit`), (weight += 2))
      if (s.openComplaints > 0) (reasons.push(`${s.openComplaints} complaint${s.openComplaints === 1 ? '' : 's'} not won back`), (weight += Math.min(2, s.openComplaints)))
      return { storeId: s.storeId, store: s.store, reasons, weight }
    })
    .filter((x) => x.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.store.localeCompare(b.store))
    .slice(0, max)
}

// ---------------------------------------------------------------------------
// Who could step in (succession)
// ---------------------------------------------------------------------------

export interface ShopPerson {
  id: number
  name: string
  role: Role | null
  hireDate: string | null
  roleSince: string | null // when they took this role (promotion, else hire)
  benchRole: string | null // marked ready while in this role
}

export interface Succession {
  manager: { id: number; name: string; months: number | null } | null
  assistants: { id: number; name: string; months: number | null; ready: boolean }[]
  shiftLeaders: { id: number; name: string; ready: boolean }[]
  /** ready: an Assistant Manager is marked ready for Manager; thin: Assistant Managers but none ready; none: no Assistant Manager. */
  status: 'ready' | 'thin' | 'none'
  notes: string[]
}

const months = (from: string | null, today: string) => (from ? Math.floor(daysBetween(from, today) / 30.4) : null)
const ready = (p: ShopPerson) => p.benchRole != null && p.benchRole === p.role

export function succession(people: ShopPerson[], today: string): Succession {
  const mgr = people.find((p) => p.role === 'manager') ?? null
  const ams = people.filter((p) => p.role === 'assistant_manager')
  const sls = people.filter((p) => p.role === 'shift_leader')
  const status: Succession['status'] = !ams.length ? 'none' : ams.some(ready) ? 'ready' : 'thin'
  const notes: string[] = []
  if (!mgr) notes.push('No store manager right now.')
  else if ((months(mgr.roleSince ?? mgr.hireDate, today) ?? 99) < 6) notes.push(`${mgr.name} has been manager under 6 months.`)
  if (status === 'none') notes.push('No Assistant Manager: nobody is in line if the manager leaves.')
  else if (status === 'thin') notes.push(`${ams.length} Assistant Manager${ams.length === 1 ? '' : 's'}, none marked ready for Manager yet.`)
  if (ams.length < 2 && !sls.some(ready)) notes.push(sls.length ? 'No Shift Leader marked ready for Assistant Manager.' : 'No Shift Leaders.')
  return {
    manager: mgr ? { id: mgr.id, name: mgr.name, months: months(mgr.roleSince ?? mgr.hireDate, today) } : null,
    assistants: ams.map((p) => ({ id: p.id, name: p.name, months: months(p.roleSince ?? p.hireDate, today), ready: ready(p) })),
    shiftLeaders: sls.map((p) => ({ id: p.id, name: p.name, ready: ready(p) })),
    status,
    notes,
  }
}

// ---------------------------------------------------------------------------
// At risk of leaving
// ---------------------------------------------------------------------------

export interface RiskPerson {
  id: number
  firstName: string
  role: Role | null
  roleSince: string | null
  raiseCheckOverdueDays: number | null // an open raise check past its date
  waitsInARow: number
}

/** The patterns that come before people quit. Two or more is "at risk"; one is "watch". */
export function riskSignals(p: RiskPerson, f: PersonFacts | undefined, today: string, s: InsightSettings): string[] {
  const out: string[] = []
  if (f?.wantedWeekMinutes && f.shifts >= 4 && f.wantedWeekMinutes - f.scheduledWeekMinutes >= s.hoursGapMinutes)
    out.push(`wants ${Math.round(f.wantedWeekMinutes / 60)} hours a week, scheduled about ${Math.round(f.scheduledWeekMinutes / 60)}`)
  if (f && f.lates30 >= 2 && f.lates30 > f.latesPrior60 / 2) out.push(`${f.lates30} late or missed clock-ins in 30 days (${f.latesPrior60} in the 60 before)`)
  if (p.role === 'trainee' && p.roleSince && daysBetween(p.roleSince, today) >= s.stalledTraineeDays) out.push(`a Trainee for ${Math.round(daysBetween(p.roleSince, today) / 30)} months`)
  if (p.raiseCheckOverdueDays != null && p.raiseCheckOverdueDays > 14) out.push(`raise check ${p.raiseCheckOverdueDays} days overdue`)
  if (p.waitsInARow >= 3) out.push(`"Not yet" at ${p.waitsInARow} raise checks in a row`)
  return out
}

export const riskLevel = (signals: string[]): 'at_risk' | 'watch' | null => (signals.length >= 2 ? 'at_risk' : signals.length === 1 ? 'watch' : null)

// ---------------------------------------------------------------------------
// People to thank
// ---------------------------------------------------------------------------

export interface ThanksInput {
  id: number
  name: string
  store: string
  hireDate: string | null
  facts?: PersonFacts
  promotedTo?: { role: Role; date: string } // in the last 30 days
  standoutReview?: string // date of a review averaging Standout in the last 60 days
}

/** Who to thank and why: promotions, work anniversaries in the next 30 days, picking up shifts, perfect attendance, a standout review. */
export function thanksReasons(p: ThanksInput, today: string, s: InsightSettings): string[] {
  const out: string[] = []
  if (p.promotedTo) out.push(`promoted to ${ROLE_LABEL[p.promotedTo.role]} ${fmtDate(p.promotedTo.date, true)}`)
  if (p.hireDate) {
    const years = Number(today.slice(0, 4)) - Number(p.hireDate.slice(0, 4))
    for (const y of [years, years + 1]) {
      const day = `${Number(p.hireDate.slice(0, 4)) + y}${p.hireDate.slice(4)}`
      if (y >= 1 && day >= today && day <= addDays(today, 30)) out.push(`${y} year${y === 1 ? '' : 's'} with us on ${fmtDate(day, true)}`)
    }
  }
  if (p.facts && p.facts.pickups30 >= s.thanksPickups) out.push(`picked up ${p.facts.pickups30} shifts for teammates in 30 days`)
  else if (p.facts && p.facts.checked >= s.thanksShifts && p.facts.lates === 0 && p.facts.noShows === 0) out.push(`on time for all ${p.facts.checked} shifts in 90 days`)
  if (p.standoutReview) out.push(`a Standout review ${fmtDate(p.standoutReview, true)}`)
  return out
}

// ---------------------------------------------------------------------------
// Do evaluators score the same way?
// ---------------------------------------------------------------------------

export interface EvalForCompare {
  id: number
  storeId: number
  store: string
  visitDate: string
  evaluatorId: number
  evaluator: string
  categories: { key: string; grade: number | null }[]
}

export interface EvalPair {
  store: string
  month: string
  a: { id: number; evaluator: string; date: string }
  b: { id: number; evaluator: string; date: string }
  diffs: { key: string; a: number | null; b: number | null }[]
  /** Average gap in category grades (1–5) where both scored it. */
  gap: number | null
}

/** Evaluations of the same shop in the same month by different people, side by side by category. */
export function evaluatorPairs(evals: EvalForCompare[]): EvalPair[] {
  const out: EvalPair[] = []
  const groups = new Map<string, EvalForCompare[]>()
  for (const e of evals) {
    const k = `${e.storeId}:${e.visitDate.slice(0, 7)}`
    groups.set(k, [...(groups.get(k) ?? []), e])
  }
  for (const list of groups.values()) {
    const sorted = [...list].sort((x, y) => x.visitDate.localeCompare(y.visitDate))
    for (let i = 0; i < sorted.length; i++)
      for (let j = i + 1; j < sorted.length; j++) {
        const a = sorted[i]
        const b = sorted[j]
        if (a.evaluatorId === b.evaluatorId) continue
        const keys = [...new Set([...a.categories, ...b.categories].map((c) => c.key))]
        const diffs = keys.map((key) => ({ key, a: a.categories.find((c) => c.key === key)?.grade ?? null, b: b.categories.find((c) => c.key === key)?.grade ?? null }))
        const both = diffs.filter((d) => d.a != null && d.b != null)
        out.push({
          store: a.store,
          month: a.visitDate.slice(0, 7),
          a: { id: a.id, evaluator: a.evaluator, date: a.visitDate },
          b: { id: b.id, evaluator: b.evaluator, date: b.visitDate },
          diffs,
          gap: both.length ? Math.round((both.reduce((t, d) => t + Math.abs(d.a! - d.b!), 0) / both.length) * 10) / 10 : null,
        })
      }
  }
  return out.sort((x, y) => y.month.localeCompare(x.month) || x.store.localeCompare(y.store))
}

// ---------------------------------------------------------------------------
// Yearly targets
// ---------------------------------------------------------------------------

export interface Targets {
  /** Sales growth against the same dates last year, %. */
  salesGrowthPct: number | null
  /** Labor % of sales, at or under. */
  laborPct: number | null
  /** People who left ÷ average team, per year, at or under. */
  turnoverPct: number | null
}
export interface OwnerTargets {
  year: number
  all: Targets
  byStore: Record<string, Partial<Targets>>
}
export const DEFAULT_TARGETS: Targets = { salesGrowthPct: null, laborPct: null, turnoverPct: null }

export function normalizeTargets(v: unknown, year: number): OwnerTargets {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<OwnerTargets>
  const n = (x: unknown, lo: number, hi: number) => (typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi ? Math.round(x * 10) / 10 : null)
  const t = (x: Partial<Targets> | undefined): Targets => ({ salesGrowthPct: n(x?.salesGrowthPct, -50, 200), laborPct: n(x?.laborPct, 1, 100), turnoverPct: n(x?.turnoverPct, 0, 500) })
  const byStore: Record<string, Partial<Targets>> = {}
  for (const [k, x] of Object.entries(o.byStore ?? {})) {
    if (!/^\d+$/.test(k)) continue
    const c = t(x)
    const kept = Object.fromEntries(Object.entries(c).filter(([, val]) => val != null))
    if (Object.keys(kept).length) byStore[k] = kept
  }
  return { year: typeof o.year === 'number' && o.year >= 2026 && o.year <= 2100 ? o.year : year, all: t(o.all), byStore }
}

export const targetsFor = (t: OwnerTargets, storeId: number): Targets => ({ ...t.all, ...(t.byStore[String(storeId)] ?? {}) })

/** On track or behind, for each target that's set. */
export function targetStatus(actual: { salesGrowthPct: number | null; laborPct: number | null; turnoverPct: number | null }, t: Targets) {
  const on = (a: number | null, goal: number | null, higherIsBetter: boolean) => (a == null || goal == null ? null : higherIsBetter ? a >= goal : a <= goal)
  return {
    sales: on(actual.salesGrowthPct, t.salesGrowthPct, true),
    labor: on(actual.laborPct, t.laborPct, false),
    turnover: on(actual.turnoverPct, t.turnoverPct, false),
  }
}

// ---------------------------------------------------------------------------
// Bonus payout estimates
// ---------------------------------------------------------------------------

/**
 * An estimate of a shop's quarter payout: for each person who'd qualify, their role's amount (at a perfect score)
 * times the shop's average score for the quarter, plus the winning team's extra for each month their team won.
 * Only an estimate: the owner's rules (employed through the quarter end, new hires pro-rated) are applied by whoever
 * runs payroll.
 */
export function payoutEstimate(
  avgScore: number | null,
  people: { role: Role | null; hireDate: string | null }[],
  amounts: Partial<Record<Role, number>>,
  monthsWon: number,
  winnerExtraCents: number,
  quarterStart: string,
): { cents: number; people: number; byRole: { role: Role; people: number; cents: number }[] } | null {
  if (avgScore == null) return null
  const byRole: { role: Role; people: number; cents: number }[] = []
  for (const role of ROLES) {
    const amount = amounts[role] ?? 0
    const here = people.filter((p) => p.role === role)
    if (!here.length || (!amount && !winnerExtraCents)) continue
    // New this quarter: counted for the share of the quarter they've worked (about 91 days).
    const share = here.reduce((t, p) => t + (p.hireDate && p.hireDate > quarterStart ? Math.max(0, 1 - daysBetween(quarterStart, p.hireDate) / 91) : 1), 0)
    byRole.push({ role, people: here.length, cents: Math.round(share * (amount * (avgScore / 100) + monthsWon * winnerExtraCents)) })
  }
  return { cents: byRole.reduce((t, r) => t + r.cents, 0), people: byRole.reduce((t, r) => t + r.people, 0), byRole }
}

// ---------------------------------------------------------------------------
// Thank-you texts (Dustin, Dec 21, 2026): the owner writes a note on the People to thank card and Crew texts it from
// Crew's own number, so his number isn't given out. One-way for now: replies aren't read.
// ---------------------------------------------------------------------------

export const THANK_YOU_MAX = 300
export const THANK_YOU_FOOTER = 'Replies to this number aren’t read.'

/** The note checked, or why it can't be sent. */
export function checkThankYou(note: unknown): { ok: true; note: string } | { ok: false; error: string } {
  const n = typeof note === 'string' ? note.trim().replace(/\s+/g, ' ') : ''
  if (!n) return { ok: false, error: 'Write a note first.' }
  if (n.length > THANK_YOU_MAX) return { ok: false, error: `Keep it under ${THANK_YOU_MAX} characters.` }
  return { ok: true, note: n }
}

/** The text as the person gets it (Crew adds "Crew: " in front). */
export const thankYouText = (note: string, from: string) => `${note} — ${from}, Shadrach’s Coffee. ${THANK_YOU_FOOTER}`
