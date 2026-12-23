// Automatic Touchpoint feed (docs/touchpoint-import.md §5). Crew never calls the Touchpoint API: the
// shadrachs-insights sync is the only caller (Touchpoint allows one request at a time) and writes a shared D1
// database ("touchpoint"). Crew reads it and turns it into the same rows the file uploads make. Pure, so tested.
import type { Role } from './constants'
import { addDays, fmtDate, fmtTimeIn, utcToZoned, weekdayIndex } from './dates'
import { TOUCHPOINT_ROLE, normalizeName } from './touchpoint'

/** A row of the shared `tp_timecards` table (times are unix seconds). */
export interface FeedTimecard {
  timecardId: string
  employeeId: string | null
  role: string | null
  businessDate: string
  clockIn: number
  clockOut: number | null
}
export interface FeedEmployee {
  employeeId: string
  firstName: string | null
  lastName: string | null
}

export interface FeedShift {
  timecardId: string
  employeeId: string | null
  name: string
  role: Role
  date: string
  inMs: number
  outMs: number | null // null: on the clock, or a missed clock-out
  minutes: number
  missedOut: boolean
}
export interface FeedFlag {
  employeeId: string | null
  name: string
  date: string
  text: string
}

export const employeeName = (e: FeedEmployee | undefined) => [e?.firstName, e?.lastName].map((x) => (x ?? '').trim()).filter(Boolean).join(' ') || 'Unknown employee'

/**
 * Timecards → shifts, the same rules as the Timecard Audit Log: shifts under 15 minutes are duplicates;
 * a shift over 16 hours or ending on a later day is a missed clock-out (left open for the manager to fix).
 */
export function feedShifts(cards: FeedTimecard[], employees: FeedEmployee[], tz: string): { shifts: FeedShift[]; flags: FeedFlag[]; duplicates: number } {
  const byId = new Map(employees.map((e) => [e.employeeId, e]))
  const shifts: FeedShift[] = []
  const flags: FeedFlag[] = []
  let duplicates = 0
  for (const c of [...cards].sort((a, b) => a.clockIn - b.clockIn || a.timecardId.localeCompare(b.timecardId))) {
    const name = employeeName(byId.get(c.employeeId ?? ''))
    const role = TOUCHPOINT_ROLE[(c.role ?? '').trim().toLowerCase()] ?? 'barista'
    const inMs = c.clockIn * 1000
    const base = { timecardId: c.timecardId, employeeId: c.employeeId, name, role, date: c.businessDate, inMs }
    if (c.clockOut == null) {
      shifts.push({ ...base, outMs: null, minutes: 0, missedOut: false })
      continue
    }
    const outMs = c.clockOut * 1000
    const minutes = Math.round((outMs - inMs) / 60_000)
    if (minutes < 15) {
      duplicates++
      continue
    }
    const outDate = utcToZoned(outMs, tz).date
    const missedOut = minutes > 16 * 60 || outDate > c.businessDate
    shifts.push({ ...base, outMs: missedOut ? null : outMs, minutes: missedOut ? 0 : minutes, missedOut })
    if (missedOut)
      flags.push({
        employeeId: c.employeeId,
        name,
        date: c.businessDate,
        text: `${name} clocked in ${fmtDate(c.businessDate, true)} at ${fmtTimeIn(inMs, tz)} and wasn't clocked out until ${fmtDate(outDate, true)} ${fmtTimeIn(outMs, tz)} (${Math.round(minutes / 60)} hrs). Likely a missed clock-out; fix the time before payroll.`,
      })
  }
  return { shifts, flags, duplicates }
}

export interface CrewPerson {
  id: number
  firstName: string
  lastName: string
  touchpointName: string | null
  touchpointEmployeeId: string | null
}

/**
 * Touchpoint employee → Crew person: by the remembered Touchpoint employee ID, otherwise by name when exactly
 * one person at the store has it (that match is remembered). Everyone else is unmatched and skipped.
 * `known`: IDs at this Touchpoint store already matched to people who are at another shop now (helping out, or moved).
 * Someone who moved here still carries their old shop's ID, so they're matched by name like anyone new.
 */
export function matchEmployees(employeeIds: string[], employees: FeedEmployee[], people: CrewPerson[], known: Map<string, number> = new Map()) {
  const here = new Set([...employees.map((e) => e.employeeId), ...employeeIds])
  // Only IDs from this Touchpoint store: someone known at another shop can still be matched by name here.
  const byTp = new Map([...[...known].filter(([id]) => here.has(id)), ...people.filter((p) => p.touchpointEmployeeId && here.has(p.touchpointEmployeeId)).map((p) => [p.touchpointEmployeeId!, p.id] as const)])
  const taken = new Set(byTp.values())
  const byName = new Map<string, number[]>()
  for (const p of people) {
    if (taken.has(p.id)) continue
    for (const n of new Set([normalizeName(`${p.firstName} ${p.lastName}`), p.touchpointName ? normalizeName(p.touchpointName) : ''].filter(Boolean))) byName.set(n, [...(byName.get(n) ?? []), p.id])
  }
  const empById = new Map(employees.map((e) => [e.employeeId, e]))
  const match = new Map<string, number>()
  const learned: { employeeId: string; userId: number }[] = []
  const unmatched: string[] = []
  for (const id of [...new Set(employeeIds)]) {
    const known = byTp.get(id)
    if (known != null) {
      match.set(id, known)
      continue
    }
    const ids = byName.get(normalizeName(employeeName(empById.get(id))))?.filter((x) => !taken.has(x)) ?? []
    if (ids.length === 1) {
      match.set(id, ids[0])
      taken.add(ids[0])
      learned.push({ employeeId: id, userId: ids[0] })
    } else unmatched.push(id)
  }
  return { match, learned, unmatched }
}

/** Someone at another shop with exactly this name, when only one person in Crew has it: suggested, never matched
 *  without a manager's OK, because it decides whose pay the hours go to. */
export function suggestFromOtherShops(name: string, others: (CrewPerson & { active: boolean })[]): number | null {
  const n = normalizeName(name)
  if (!n) return null
  const hits = others.filter((p) => p.active && (normalizeName(`${p.firstName} ${p.lastName}`) === n || (p.touchpointName && normalizeName(p.touchpointName) === n)))
  return hits.length === 1 ? hits[0].id : null
}

/** Small stable hash (FNV-1a) so a day is only rewritten when what Touchpoint has for it changed. */
export function hashOf(v: unknown): string {
  const s = JSON.stringify(v)
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(36)
}

export interface FeedDayState {
  date: string
  salesComplete: boolean
  cashiers?: boolean // false: cashier totals not read yet (docs/store-data.md)
}

export const FEED_BACKFILL_DAYS = 56 // eight weeks: enough for the workload model and measured pace
export const FEED_RECENT_DAYS = 3 // always re-read these days (late clock-outs, edits, refunds)
export const FEED_MAX_DAYS_PER_RUN = 14

/**
 * Which days to read this run, newest first: today and the last few days always; then days in the backfill
 * window not read yet, or read before their sales were complete (insights' nightly run has since replaced them).
 * Sundays are skipped (closed). `lastFullDay` is insights' latest complete day.
 */
export function feedDates(today: string, lastFullDay: string | null, done: FeedDayState[], max = FEED_MAX_DAYS_PER_RUN): string[] {
  const state = new Map(done.map((d) => [d.date, d]))
  const out: string[] = []
  for (let i = 0; i <= FEED_BACKFILL_DAYS && out.length < max; i++) {
    const d = addDays(today, -i)
    if (weekdayIndex(d) === 6) continue
    const s = state.get(d)
    const recent = i <= FEED_RECENT_DAYS
    const salesNowComplete = lastFullDay != null && d <= lastFullDay && !!s && !s.salesComplete
    if (recent || !s || salesNowComplete || s.cashiers === false) out.push(d)
  }
  return out
}
