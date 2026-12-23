// Manager report: how long people stay Trainees, and turnover, per Store Manager. Pure, tested in test/.
//
// Each event is credited to whoever was Store Manager of the store on the day it happened:
//  - a Trainee "graduates" on the day of their first role change out of Trainee
//  - someone "leaves" on their last day (users.left_date)
// Turnover = people who left ÷ average team size over the same days (the manager themself isn't counted).
// People are counted at the store they're at now; moves between stores aren't tracked yet.
import type { LeftReason } from './constants'
import { addDays, daysBetween } from './dates'

export interface StatPerson {
  id: number
  name: string
  storeId: number
  role: string | null
  access: string
  hireDate: string | null
  leftDate: string | null
  leftReason: LeftReason | null
}
export interface StatRoleChange {
  userId: number
  fromRole: string | null
  toRole: string | null
  date: string
}
export interface ManagerStint {
  storeId: number
  userId: number
  name: string
  startDate: string
  endDate: string | null
}

export const EARLY_LEAVER_DAYS = 90
/** Still in the role past this many days counts as stalled (requested by Dustin, Dec 16, 2026). */
export const STALLED_DAYS: Record<string, number> = { trainee: 90, barista: 180 }
const LEADER_ROLES = ['shift_leader', 'assistant_manager', 'manager']

/** Training tracker entries (shared/training.ts), for training-phase times and retakes. */
export interface StatTraining {
  userId: number
  kind: string
  item: string
  result: string
  date: string
}

/** Days spent in `from` before moving to `to`: from the change into `from` (or the hire date), to the change out. */
export function stepDays(people: StatPerson[], changes: StatRoleChange[], from: string, to: string): { personId: number; date: string; days: number }[] {
  const hire = new Map(people.map((p) => [p.id, p.hireDate]))
  const sorted = [...changes].sort((a, b) => a.date.localeCompare(b.date))
  const out: { personId: number; date: string; days: number }[] = []
  for (const c of sorted) {
    if (c.fromRole !== from || c.toRole !== to || !hire.has(c.userId)) continue
    const into = sorted.filter((x) => x.userId === c.userId && x.toRole === from && x.date <= c.date).pop()?.date ?? hire.get(c.userId)
    if (into) out.push({ personId: c.userId, date: c.date, days: Math.max(0, daysBetween(into, c.date)) })
  }
  return out
}

/** When each person last moved into their current role (or their hire date). */
function inRoleSince(p: StatPerson, changes: StatRoleChange[]): string | null {
  return changes.filter((c) => c.userId === p.id && c.toRole === p.role).map((c) => c.date).sort().pop() ?? p.hireDate
}

export interface TraineeOutcome {
  personId: number
  name: string
  start: string // hire date
  end: string | null // promoted or left; null = still a Trainee
  days: number // so far, if still a Trainee
  outcome: 'graduated' | 'left' | 'current'
  toRole: string | null
}

/** Everyone who started as a Trainee: when they stopped being one, and how. */
export function traineeOutcomes(people: StatPerson[], changes: StatRoleChange[], today: string): TraineeOutcome[] {
  const byUser = new Map<number, StatRoleChange[]>()
  for (const c of [...changes].sort((a, b) => a.date.localeCompare(b.date))) byUser.set(c.userId, [...(byUser.get(c.userId) ?? []), c])
  const out: TraineeOutcome[] = []
  for (const p of people) {
    if (!p.hireDate) continue
    const mine = byUser.get(p.id) ?? []
    const firstRole = mine.length ? mine[0].fromRole : p.role
    if (firstRole !== 'trainee') continue
    const promo = mine.find((c) => c.fromRole === 'trainee' && c.toRole !== 'trainee')
    if (promo) out.push({ personId: p.id, name: p.name, start: p.hireDate, end: promo.date, days: Math.max(0, daysBetween(p.hireDate, promo.date)), outcome: 'graduated', toRole: promo.toRole })
    else if (p.leftDate) out.push({ personId: p.id, name: p.name, start: p.hireDate, end: p.leftDate, days: Math.max(0, daysBetween(p.hireDate, p.leftDate)), outcome: 'left', toRole: null })
    else out.push({ personId: p.id, name: p.name, start: p.hireDate, end: null, days: Math.max(0, daysBetween(p.hireDate, today)), outcome: 'current', toRole: null })
  }
  return out
}

/** Team size on a date: hired on or before, not yet gone, not a Store Manager. */
export function headcount(people: StatPerson[], storeId: number, date: string): number {
  return people.filter((p) => p.storeId === storeId && p.access !== 'manager' && p.hireDate != null && p.hireDate <= date && (p.leftDate == null || p.leftDate > date)).length
}

/** Average team size between two dates, sampled weekly. */
export function averageHeadcount(people: StatPerson[], storeId: number, from: string, to: string): number {
  const samples: number[] = []
  let last = from
  for (let d = from; d <= to; d = addDays(d, 7)) (samples.push(headcount(people, storeId, d)), (last = d))
  if (last !== to) samples.push(headcount(people, storeId, to))
  return samples.length ? samples.reduce((a, b) => a + b, 0) / samples.length : 0
}

/** A shop's turnover over some dates, per year, the one way every report counts it: people who left ÷ the average team
 *  (the store manager not counted). Null for a team under 3. */
export function storeTurnover(people: StatPerson[], storeId: number, from: string, to: string): number | null {
  const team = averageHeadcount(people, storeId, from, to)
  if (team < 3) return null
  const left = people.filter((p) => p.storeId === storeId && p.access !== 'manager' && p.leftDate != null && p.leftDate >= from && p.leftDate <= to).length
  return ((left / team) * 365) / (daysBetween(from, to) + 1)
}

export interface Leaver {
  personId: number
  name: string
  hireDate: string | null
  leftDate: string
  daysEmployed: number | null
  reason: LeftReason | null
  early: boolean
}

export interface ManagerRow {
  managerId: number
  manager: string
  storeId: number
  from: string // the days counted: the report window ∩ their time as manager
  to: string
  current: boolean
  managingSince: string
  trainee: {
    graduated: number
    avgDays: number | null
    medianDays: number | null
    leftAsTrainee: number
    current: number // Trainees now (current manager only)
    longestCurrentDays: number | null
    list: TraineeOutcome[]
  }
  turnover: {
    left: number
    byReason: Partial<Record<LeftReason | 'unknown', number>>
    early: number // left within 90 days of being hired
    avgTeam: number
    rate: number | null // left ÷ average team, for these days
    annualRate: number | null // the same, scaled to a year
    leavers: Leaver[]
  }
  /** Growing people (Dec 16, 2026): Barista → Animal, leaders, early leavers among new hires, training, who's stalled. */
  growth: {
    toAnimal: number
    toAnimalMedianDays: number | null
    toAnimalDays: number[]
    leaders: number // promotions to Shift Leader or above
    hires: number
    hiresCounted: number // hires at least 90 days ago
    hiresLeftEarly: number // of those, left within 90 days
    phase1MedianDays: number | null // first training shift → Phase I passed
    phase2MedianDays: number | null // Phase I → Ready for Barista
    testsTaken: number
    retakes: number
    notFit: number
    stalledTrainees: number // current manager only: Trainees past 90 days
    stalledBaristas: number // Baristas past 180 days
  }
}

const median = (xs: number[]) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2)
}
const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null)

/** One row per manager stint that overlaps [from, to]. */
export function managerRows(stints: ManagerStint[], people: StatPerson[], changes: StatRoleChange[], from: string, to: string, today: string, training: StatTraining[] = []): ManagerRow[] {
  const trainees = traineeOutcomes(people, changes, today)
  const toAnimal = stepDays(people, changes, 'barista', 'animal')
  const rows: ManagerRow[] = []
  for (const s of stints) {
    const a = s.startDate > from ? s.startDate : from
    const b = s.endDate && s.endDate < to ? s.endDate : to
    if (a > b) continue
    const atStore = new Set(people.filter((p) => p.storeId === s.storeId).map((p) => p.id))
    const inRange = (d: string | null) => d != null && d >= a && d <= b
    const current = s.endDate == null

    const t = trainees.filter((x) => atStore.has(x.personId))
    const graduated = t.filter((x) => x.outcome === 'graduated' && inRange(x.end))
    const leftT = t.filter((x) => x.outcome === 'left' && inRange(x.end))
    const now = current ? t.filter((x) => x.outcome === 'current') : []

    const leavers: Leaver[] = people
      .filter((p) => p.storeId === s.storeId && p.id !== s.userId && p.access !== 'manager' && inRange(p.leftDate))
      .map((p) => {
        const days = p.hireDate ? daysBetween(p.hireDate, p.leftDate!) : null
        return { personId: p.id, name: p.name, hireDate: p.hireDate, leftDate: p.leftDate!, daysEmployed: days, reason: p.leftReason, early: days != null && days <= EARLY_LEAVER_DAYS }
      })
      .sort((x, y) => y.leftDate.localeCompare(x.leftDate))
    const byReason: ManagerRow['turnover']['byReason'] = {}
    for (const l of leavers) byReason[l.reason ?? 'unknown'] = (byReason[l.reason ?? 'unknown'] ?? 0) + 1
    const avgTeam = averageHeadcount(people, s.storeId, a, b)
    const days = daysBetween(a, b) + 1
    const rate = avgTeam > 0 ? leavers.length / avgTeam : null

    const animals = toAnimal.filter((x) => atStore.has(x.personId) && inRange(x.date))
    const hires = people.filter((p) => p.storeId === s.storeId && p.access !== 'manager' && inRange(p.hireDate))
    // Only people hired at least 90 days ago, whether they stayed or left: counting recent hires only once they've
    // left would make every short period look terrible.
    const counted = hires.filter((p) => daysBetween(p.hireDate!, today) >= EARLY_LEAVER_DAYS)
    const tr = training.filter((x) => atStore.has(x.userId))
    const firstShift = (id: number) => tr.filter((x) => x.userId === id && x.kind === 'shift').map((x) => x.date).sort()[0]
    const phase1 = tr.filter((x) => x.kind === 'phase1' && x.result === 'passed' && inRange(x.date))
    const ready = tr.filter((x) => x.kind === 'phase2' && x.result === 'ready' && inRange(x.date))
    const tests = tr.filter((x) => x.kind === 'test' && inRange(x.date))
    const stillIn = (role: string) => (current ? people.filter((p) => p.storeId === s.storeId && p.role === role && !p.leftDate && (() => { const since = inRoleSince(p, changes); return since != null && daysBetween(since, today) > STALLED_DAYS[role] })()).length : 0)
    rows.push({
      managerId: s.userId,
      manager: s.name,
      storeId: s.storeId,
      from: a,
      to: b,
      current,
      managingSince: s.startDate,
      trainee: {
        graduated: graduated.length,
        avgDays: avg(graduated.map((x) => x.days)),
        medianDays: median(graduated.map((x) => x.days)),
        leftAsTrainee: leftT.length,
        current: now.length,
        longestCurrentDays: now.length ? Math.max(...now.map((x) => x.days)) : null,
        list: [...graduated, ...leftT, ...now].sort((x, y) => (y.end ?? today).localeCompare(x.end ?? today)),
      },
      turnover: {
        left: leavers.length,
        byReason,
        early: leavers.filter((l) => l.early).length,
        avgTeam: Math.round(avgTeam * 10) / 10,
        rate,
        annualRate: rate == null ? null : (rate * 365) / days,
        leavers,
      },
      growth: {
        toAnimal: animals.length,
        toAnimalMedianDays: median(animals.map((x) => x.days)),
        toAnimalDays: animals.map((x) => x.days),
        leaders: changes.filter((c) => atStore.has(c.userId) && inRange(c.date) && c.toRole != null && LEADER_ROLES.includes(c.toRole) && !LEADER_ROLES.includes(c.fromRole ?? '')).length,
        hires: hires.length,
        hiresCounted: counted.length,
        hiresLeftEarly: counted.filter((p) => p.leftDate && daysBetween(p.hireDate!, p.leftDate) <= EARLY_LEAVER_DAYS).length,
        phase1MedianDays: median(phase1.map((x) => firstShift(x.userId)).flatMap((f, i) => (f ? [daysBetween(f, phase1[i].date)] : []))),
        phase2MedianDays: median(ready.flatMap((x) => { const p1 = tr.find((y) => y.userId === x.userId && y.kind === 'phase1' && y.result === 'passed'); return p1 ? [daysBetween(p1.date, x.date)] : [] })),
        testsTaken: tests.length,
        retakes: tests.filter((x) => x.result === 'retake').length,
        notFit: tr.filter((x) => x.kind === 'phase2' && x.result === 'not_fit' && inRange(x.date)).length,
        stalledTrainees: stillIn('trainee'),
        stalledBaristas: stillIn('barista'),
      },
    })
  }
  return rows
}

/** Comparison line across all rows: trainee days over every graduate, turnover over the combined team. */
export function averages(rows: ManagerRow[]) {
  const grads = rows.flatMap((r) => r.trainee.list.filter((x) => x.outcome === 'graduated').map((x) => x.days))
  const left = rows.reduce((n, r) => n + r.turnover.left, 0)
  const team = rows.reduce((n, r) => n + r.turnover.avgTeam, 0)
  const weightedDays = rows.reduce((n, r) => n + r.turnover.avgTeam * (daysBetween(r.from, r.to) + 1), 0)
  return {
    traineeAvgDays: avg(grads),
    traineeMedianDays: median(grads),
    graduated: grads.length,
    left,
    early: rows.reduce((n, r) => n + r.turnover.early, 0),
    annualRate: weightedDays > 0 ? (left * 365) / weightedDays : null,
    avgTeam: team,
    toAnimalMedianDays: median(rows.flatMap((r) => r.growth.toAnimalDays)),
    toAnimal: rows.reduce((n, r) => n + r.growth.toAnimal, 0),
    leaders: rows.reduce((n, r) => n + r.growth.leaders, 0),
    hiresCounted: rows.reduce((n, r) => n + r.growth.hiresCounted, 0),
    hiresLeftEarly: rows.reduce((n, r) => n + r.growth.hiresLeftEarly, 0),
    testsTaken: rows.reduce((n, r) => n + r.growth.testsTaken, 0),
    retakes: rows.reduce((n, r) => n + r.growth.retakes, 0),
  }
}
