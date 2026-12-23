// Labor report (Reports → Labor, requested by Dustin, Dec 17, 2026): where labor money goes beyond the schedule,
// overtime, hours against what people want, pay against the role wages, and raises. Pure: the API loads Touchpoint
// timecards, published shifts and wages. Regional managers (their shops) and admins only; wages stay off printouts
// for anyone else. Recommendations come from rules, not AI, always with their numbers.
import { addDays, mondayOf, utcToZoned } from './dates'
import type { ClockSpan, Wages } from './storeData'
import { topReportRecs, type ReportRec } from './reportRecs'
import { ROLE_LABEL, type Role } from './constants'

export const GRACE_MIN = 5 // clocking in or out within 5 minutes of the schedule isn't counted
export const WEEK_OT_MIN = 40 * 60
export const OT_RATE = 1.5
export const SHORT_OF_WANTED = 0.75 // getting under 75% of the hours someone asked for
export const MIN_WANTED_MIN = 10 * 60 // only people who asked for 10+ hours a week

/** A published shift in store time. */
export interface LocalShift {
  userId: number
  date: string
  startMin: number
  endMin: number
}

/** Shifts (UTC start and end) in store time; a shift past midnight runs over 1440. */
export function localShifts(shifts: { userId: number; date: string; startsAt: number; endsAt: number }[], tz: string): LocalShift[] {
  return shifts.map((s) => {
    const a = utcToZoned(s.startsAt, tz)
    const b = utcToZoned(s.endsAt, tz)
    return { userId: s.userId, date: s.date, startMin: a.minutes, endMin: b.date > a.date ? b.minutes + 1440 : b.minutes }
  })
}

export interface Leaks {
  scheduledMin: number
  clockedMin: number
  earlyMin: number // clocked in more than 5 minutes before the shift
  lateMin: number // clocked out more than 5 minutes after it
  unscheduledMin: number // clocked on a day with no shift
  extraCents: number // what those minutes cost at each person's wage
  days: number // days with timecards
  people: { userId: number; minutes: number; cents: number }[] // most extra first
}

const cost = (min: number, wage: number | undefined) => Math.round((min / 60) * (wage ?? 0))

/** Clocked time beyond the schedule, on days with Touchpoint timecards. Scheduled hours count only on those days. */
export function leaks(clock: ClockSpan[], shifts: LocalShift[], wages: Wages, from: string, to: string): Leaks {
  const c = clock.filter((x) => x.date >= from && x.date <= to)
  const days = new Set(c.map((x) => x.date))
  const sh = shifts.filter((s) => s.date >= from && s.date <= to && days.has(s.date))
  const key = (u: number, d: string) => `${u}|${d}`
  const byDay = new Map<string, ClockSpan[]>()
  for (const x of c) byDay.set(key(x.userId, x.date), [...(byDay.get(key(x.userId, x.date)) ?? []), x])
  const shiftsBy = new Map<string, LocalShift[]>()
  for (const s of sh) shiftsBy.set(key(s.userId, s.date), [...(shiftsBy.get(key(s.userId, s.date)) ?? []), s])
  let early = 0
  let late = 0
  let unscheduled = 0
  const per = new Map<number, { minutes: number; cents: number }>()
  for (const [k, spans] of byDay) {
    const userId = spans[0].userId
    const mine = shiftsBy.get(k)
    let extra = 0
    if (!mine) {
      extra = spans.reduce((a, s) => a + (s.outMin - s.inMin), 0)
      unscheduled += extra
    } else {
      const firstIn = Math.min(...spans.map((s) => s.inMin))
      const lastOut = Math.max(...spans.map((s) => s.outMin))
      const start = Math.min(...mine.map((s) => s.startMin))
      const end = Math.max(...mine.map((s) => s.endMin))
      const e = start - firstIn > GRACE_MIN ? start - firstIn : 0
      const l = lastOut - end > GRACE_MIN ? lastOut - end : 0
      early += e
      late += l
      extra = e + l
    }
    const p = per.get(userId) ?? { minutes: 0, cents: 0 }
    if (extra) per.set(userId, { minutes: p.minutes + extra, cents: p.cents + (extra / 60) * (wages.get(userId, spans[0].date) ?? 0) })
  }
  const people = [...per].map(([userId, p]) => ({ userId, minutes: p.minutes, cents: Math.round(p.cents) })).sort((a, b) => b.minutes - a.minutes)
  return {
    scheduledMin: sh.reduce((a, s) => a + (s.endMin - s.startMin), 0),
    clockedMin: c.reduce((a, s) => a + (s.outMin - s.inMin), 0),
    earlyMin: early,
    lateMin: late,
    unscheduledMin: unscheduled,
    extraCents: people.reduce((a, p) => a + p.cents, 0),
    days: days.size,
    people,
  }
}

export interface Overtime {
  minutes: number
  /** The overtime premium and base together: overtime hours × wage × 1.5. */
  cents: number
  people: { userId: number; weeks: number; minutes: number; cents: number }[]
}

/** Hours over 40 in a Mon–Sun week, from timecards. Only whole weeks inside the period count. `elsewhere`: the shop's
 *  people clocked in at other shops, which count toward their 40 (never more overtime here than hours here). */
export function overtime(clock: ClockSpan[], wages: Wages, from: string, to: string, elsewhere: ClockSpan[] = []): Overtime {
  const away = new Map<string, number>()
  for (const s of elsewhere) {
    const k = `${s.userId}|${mondayOf(s.date)}`
    away.set(k, (away.get(k) ?? 0) + (s.outMin - s.inMin))
  }
  const week = new Map<string, number>()
  for (const s of clock) {
    if (s.date < from || s.date > to) continue
    const k = `${s.userId}|${mondayOf(s.date)}`
    week.set(k, (week.get(k) ?? 0) + (s.outMin - s.inMin))
  }
  const per = new Map<number, { weeks: number; minutes: number; cents: number }>()
  for (const [k, min] of week) {
    const [u, w] = k.split('|')
    if (w < from || addDays(w, 6) > addDays(to, 1)) continue // only weeks wholly in the period (Sunday is closed)
    const ot = Math.min(min, min + (away.get(k) ?? 0) - WEEK_OT_MIN)
    if (ot <= 0) continue
    const p = per.get(Number(u)) ?? { weeks: 0, minutes: 0, cents: 0 }
    p.weeks++
    p.minutes += ot
    p.cents += cost(ot, wages.get(Number(u), addDays(w, 5))) * OT_RATE
    per.set(Number(u), p)
  }
  const people = [...per].map(([userId, p]) => ({ userId, ...p, cents: Math.round(p.cents) })).sort((a, b) => b.minutes - a.minutes)
  return { minutes: people.reduce((a, p) => a + p.minutes, 0), cents: people.reduce((a, p) => a + p.cents, 0), people }
}

export interface ShortHours {
  userId: number
  wantedMin: number
  gotMin: number // average a week
}

/** Whole weeks in the period: Mon–Sat inside it, with timecards on at least 5 days (a holiday is fine). A week the
 *  feed only has part of would make everyone look short of hours. */
export function wholeWeeks(clock: ClockSpan[], from: string, to: string): string[] {
  const days = new Map<string, Set<string>>()
  for (const s of clock) {
    const w = mondayOf(s.date)
    if (w < from || addDays(w, 5) > to) continue
    days.set(w, (days.get(w) ?? new Set()).add(s.date))
  }
  return [...days].filter(([, d]) => d.size >= 5).map(([w]) => w).sort()
}

/** Average minutes a week per person over whole weeks, counting only weeks after the one they were hired in. */
export function weeklyMinutesOf(clock: ClockSpan[], from: string, to: string, hired: Map<number, string | null> = new Map(), elsewhere: ClockSpan[] = []): Map<number, { weeks: number; avg: number }> {
  const weeks = wholeWeeks(clock, from, to)
  const got = new Map<number, Map<string, number>>()
  for (const s of [...clock, ...elsewhere]) {
    const m = got.get(s.userId) ?? new Map<string, number>()
    m.set(mondayOf(s.date), (m.get(mondayOf(s.date)) ?? 0) + (s.outMin - s.inMin))
    got.set(s.userId, m)
  }
  const out = new Map<number, { weeks: number; avg: number }>()
  for (const id of new Set([...got.keys(), ...hired.keys()])) {
    const h = hired.get(id)
    const mine = h ? weeks.filter((w) => w >= h) : weeks
    if (mine.length) out.set(id, { weeks: mine.length, avg: mine.reduce((t, w) => t + (got.get(id)?.get(w) ?? 0), 0) / mine.length })
  }
  return out
}

/** People getting well under the weekly hours they asked for (Me → Availability): the ones most likely to leave. */
export function shortOfWanted(clock: ClockSpan[], wanted: Map<number, number>, active: Set<number>, from: string, to: string, hired: Map<number, string | null> = new Map(), elsewhere: ClockSpan[] = []): ShortHours[] {
  const all = wholeWeeks(clock, from, to).length
  const got = weeklyMinutesOf(clock, from, to, hired, elsewhere)
  const out: ShortHours[] = []
  for (const [userId, w] of wanted) {
    if (!active.has(userId) || w < MIN_WANTED_MIN) continue
    // At least 2 whole weeks since they were hired.
    const g = got.get(userId) ?? { weeks: hired.get(userId) ? 0 : all, avg: 0 }
    if (g.weeks < 2) continue
    const avg = Math.round(g.avg)
    if (avg < w * SHORT_OF_WANTED) out.push({ userId, wantedMin: w, gotMin: avg })
  }
  return out.sort((a, b) => a.gotMin / a.wantedMin - b.gotMin / b.wantedMin)
}

export interface RolePay {
  role: Role
  people: number
  avgCents: number
  minCents: number
  maxCents: number
  roleWageCents: number | null // Settings → Rules wage for the role
  belowRoleWage: number // people paid under it
}

/** Pay by role at a shop against the role wages set by admins. */
export function payByRole(people: { role: Role | null; wageCents: number | null }[], roleWages: Partial<Record<Role, number | null>>): RolePay[] {
  const by = new Map<Role, number[]>()
  for (const p of people) if (p.role && p.wageCents != null) by.set(p.role, [...(by.get(p.role) ?? []), p.wageCents])
  return (Object.keys(ROLE_LABEL) as Role[])
    .filter((r) => by.has(r))
    .map((role) => {
      const w = by.get(role)!
      const rw = roleWages[role] ?? null
      return { role, people: w.length, avgCents: Math.round(w.reduce((a, b) => a + b, 0) / w.length), minCents: Math.min(...w), maxCents: Math.max(...w), roleWageCents: rw, belowRoleWage: rw == null ? 0 : w.filter((x) => x < rw).length }
    })
}

export interface Raise {
  userId: number
  date: string
  fromCents: number
  toCents: number
  promotion: boolean
}

/** Weekly hours assumed for someone with no whole weeks of timecards. */
export const DEFAULT_WEEKLY_MIN = 30 * 60

/** Raises and promotions with a pay change in the period, and what they add to payroll in a year at each person's
 *  usual weekly hours (30 when there are none on record). */
export function raiseCost(raises: Raise[], weeklyMin: Map<number, number>) {
  const list = raises.filter((r) => r.toCents > r.fromCents)
  const yearly = list.reduce((a, r) => a + Math.round(((r.toCents - r.fromCents) * (weeklyMin.get(r.userId) ?? DEFAULT_WEEKLY_MIN) * 52) / 60), 0)
  const pcts = list.filter((r) => r.fromCents > 0).map((r) => (r.toCents / r.fromCents - 1) * 100)
  return { count: list.length, promotions: list.filter((r) => r.promotion).length, avgPct: pcts.length ? Math.round((pcts.reduce((a, b) => a + b, 0) / pcts.length) * 10) / 10 : null, yearlyCents: yearly }
}

export interface LaborShop {
  store: string
  leaks: Leaks
  overtime: Overtime
  short: number
  laborCostCents: number
  pay: RolePay[]
}

const money = (c: number) => `$${Math.round(c / 100).toLocaleString('en-US')}`
const hrs = (m: number) => `${Math.round(m / 60).toLocaleString('en-US')} hours`

/** Up to 3 things to do about labor, with their numbers. */
export function laborRecs(shops: LaborShop[], period: string): ReportRec[] {
  const out: ReportRec[] = []
  for (const s of shops) {
    const L = s.leaks
    const share = s.laborCostCents ? L.extraCents / s.laborCostCents : 0
    if (L.days >= 3 && L.extraCents >= 100_00 && share >= 0.03) {
      const parts = [L.earlyMin && `${hrs(L.earlyMin)} clocked in early`, L.lateMin && `${hrs(L.lateMin)} clocked out late`, L.unscheduledMin && `${hrs(L.unscheduledMin)} on days nobody was scheduled`].filter(Boolean)
      out.push({ key: 'offSchedule', store: s.store, priority: 2 + share * 20, text: `${money(L.extraCents)} of labor in ${period} wasn't on the schedule (${Math.round(share * 100)}% of labor): ${parts.join(', ')}. Ask the manager to have people clock in at their shift time and clock out when it ends, and to fix the schedule when someone really is needed longer.` })
    }
    if (s.overtime.cents >= 50_00)
      out.push({ key: 'overtime', store: s.store, priority: 1.5 + s.overtime.cents / 100_000, text: `${hrs(s.overtime.minutes)} of overtime cost about ${money(s.overtime.cents)} (${s.overtime.people.length} ${s.overtime.people.length === 1 ? 'person' : 'people'}). The schedule warns over 40 hours; check who keeps reaching it and spread those hours to people who want more.` })
    if (s.short >= 3) out.push({ key: 'short', store: s.store, priority: 1 + s.short / 10, text: `${s.short} people are getting under 75% of the hours they asked for. They're the most likely to leave; give them the open hours first.` })
    const below = s.pay.filter((p) => p.belowRoleWage > 0)
    if (below.length) out.push({ key: 'belowWage', store: s.store, priority: 1, text: `${below.map((p) => `${p.belowRoleWage} ${ROLE_LABEL[p.role]}${p.belowRoleWage === 1 ? '' : 's'}`).join(', ')} paid under the role wage set in Settings. Bring them up or check the role is right.` })
  }
  return topReportRecs(out)
}
