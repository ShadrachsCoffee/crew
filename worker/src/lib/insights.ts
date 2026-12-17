// Team insights (docs/team-insights.md): loads what shared/insights.ts needs for a shop.
import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, ne } from 'drizzle-orm'
import * as schema from '../db/schema'
import { displayName, loadSettings, type DB } from './core'
import { addDays, zonedToUtc } from '../../../shared/dates'
import { gradeSinceOf, waitStreak } from '../../../shared/followups'
import { dayBounds, managerSuggestions, personFacts, personTrends, readiness, shopPositions, suggestRatings, suggestSentences, WINDOW_DAYS, type InsightShift, type PersonFacts } from '../../../shared/insights'
import { averageRating } from '../../../shared/teamRecords'
import type { Position } from '../../../shared/constants'

type Store = typeof schema.stores.$inferSelect

/** Facts for each of these people at this shop over the last 90 days, plus the shop's context. */
export async function shopFacts(db: DB, store: Store, today: string, userIds: number[]) {
  const from = addDays(today, -WINDOW_DAYS)
  const now = Date.now()
  const ids = userIds.length ? userIds : [-1]
  const [shifts, lastImport, flags, missedOuts, pickups, avail, reviews] = await Promise.all([
    db.select().from(schema.shifts).where(and(eq(schema.shifts.storeId, store.id), gte(schema.shifts.date, from), lt(schema.shifts.date, today))),
    db.query.touchpointImports.findFirst({ where: and(eq(schema.touchpointImports.storeId, store.id), eq(schema.touchpointImports.kind, 'timecards')), orderBy: desc(schema.touchpointImports.toDate) }),
    db
      .select({ userId: schema.attendanceFlags.userId, shiftId: schema.attendanceFlags.shiftId, date: schema.attendanceFlags.date, kind: schema.attendanceFlags.kind })
      .from(schema.attendanceFlags)
      .where(and(eq(schema.attendanceFlags.storeId, store.id), gte(schema.attendanceFlags.date, from), ne(schema.attendanceFlags.status, 'disregarded'))),
    db
      .select({ userId: schema.touchpointFlags.userId })
      .from(schema.touchpointFlags)
      .where(and(eq(schema.touchpointFlags.storeId, store.id), gte(schema.touchpointFlags.date, from), eq(schema.touchpointFlags.kind, 'missed_out'))),
    db
      .select({ toUserId: schema.shiftRequests.toUserId, decidedAt: schema.shiftRequests.decidedAt })
      .from(schema.shiftRequests)
      .where(and(eq(schema.shiftRequests.storeId, store.id), eq(schema.shiftRequests.kind, 'give'), eq(schema.shiftRequests.status, 'approved'), gte(schema.shiftRequests.decidedAt, now - WINDOW_DAYS * 86_400_000))),
    db.select({ userId: schema.availability.userId, weekMinutes: schema.availability.weekMinutes }).from(schema.availability).where(inArray(schema.availability.userId, ids)),
    db.select().from(schema.reviews).where(inArray(schema.reviews.userId, ids)).orderBy(desc(schema.reviews.date)),
  ])
  const all: InsightShift[] = shifts.map((s) => ({ id: s.id, userId: s.userId, date: s.date, startsAt: s.startsAt, endsAt: s.endsAt, segments: s.segments }))
  const bounds = dayBounds(all)
  const d30 = now - 30 * 86_400_000
  const facts = new Map<number, PersonFacts>()
  for (const id of userIds) {
    const latest = reviews.find((r) => r.userId === id)
    facts.set(
      id,
      personFacts({
        today,
        shifts: all.filter((s) => s.userId === id),
        dayBounds: bounds,
        timecardsThrough: lastImport?.toDate ?? null,
        flags: flags.filter((f) => f.userId === id),
        missingClockOuts: missedOuts.filter((m) => m.userId === id).length,
        pickups90: pickups.filter((x) => x.toUserId === id).length,
        pickups30: pickups.filter((x) => x.toUserId === id && (x.decidedAt ?? 0) >= d30).length,
        wantedWeekMinutes: avail.find((a) => a.userId === id)?.weekMinutes ?? null,
        latestReview: latest ? { date: latest.date, avg: averageRating(latest.ratings) } : null,
      }),
    )
  }
  return { facts, shop: shopPositions(all), all, timecardsThrough: lastImport?.toDate ?? null }
}

/** Everything about one person: facts, readiness, suggested ratings and sentences. */
export async function personInsights(db: DB, person: typeof schema.users.$inferSelect, today: string) {
  if (person.storeId == null) return null
  const store = await db.query.stores.findFirst({ where: eq(schema.stores.id, person.storeId) })
  if (!store) return null
  const settings = await loadSettings(db)
  const { facts, shop, timecardsThrough } = await shopFacts(db, store, today, [person.id])
  const f = facts.get(person.id)!
  const r = readiness(person.role, f, shop, settings.insights, today)
  return { facts: f, shopPositions: shop, timecardsThrough, readiness: r, ratings: suggestRatings(settings.reviews.areas, f), sentences: suggestSentences(f, shop, r), trends: await trendsFor(db, person.id, today, timecardsThrough) }
}

/** Trends on the person page (docs/team-insights.md §5): a year of their shifts, flags, reviews and coaching notes. */
async function trendsFor(db: DB, userId: number, today: string, timecardsThrough: string | null) {
  const from = addDays(today, -400)
  const [shifts, flags, reviews, notes] = await Promise.all([
    db.select().from(schema.shifts).where(and(eq(schema.shifts.userId, userId), gte(schema.shifts.date, from), lt(schema.shifts.date, today))),
    db
      .select({ shiftId: schema.attendanceFlags.shiftId, date: schema.attendanceFlags.date })
      .from(schema.attendanceFlags)
      .where(and(eq(schema.attendanceFlags.userId, userId), gte(schema.attendanceFlags.date, from), ne(schema.attendanceFlags.status, 'disregarded'))),
    db.select({ date: schema.reviews.date, ratings: schema.reviews.ratings }).from(schema.reviews).where(eq(schema.reviews.userId, userId)),
    db.select({ id: schema.coachingNotes.id, kind: schema.coachingNotes.kind, date: schema.coachingNotes.date }).from(schema.coachingNotes).where(eq(schema.coachingNotes.userId, userId)),
  ])
  return personTrends({
    today,
    shifts: shifts.map((s) => ({ id: s.id, userId: s.userId, date: s.date, startsAt: s.startsAt, endsAt: s.endsAt, segments: s.segments })),
    flags,
    timecardsThrough,
    reviews: reviews.map((r) => ({ date: r.date, avg: averageRating(r.ratings) })),
    coaching: notes,
  })
}

/** The Dashboard's weekly suggestions for a shop (docs/team-insights.md §4). */
export async function shopSuggestions(db: DB, store: Store, today: string) {
  const settings = await loadSettings(db)
  const people = await db
    .select()
    .from(schema.users)
    .where(and(eq(schema.users.storeId, store.id), eq(schema.users.active, true), eq(schema.users.access, 'crew'), isNotNull(schema.users.role)))
  const ids = people.map((p) => p.id)
  const [{ facts, all }, prefs, lateFollowUps, checks, leaders, dismissed] = await Promise.all([
    shopFacts(db, store, today, ids),
    db.select().from(schema.preferences).where(inArray(schema.preferences.userId, ids.length ? ids : [-1])),
    db.select({ userId: schema.followUps.userId }).from(schema.followUps).where(and(eq(schema.followUps.storeId, store.id), eq(schema.followUps.kind, 'late'), isNull(schema.followUps.doneAt))),
    db
      .select({ userId: schema.followUps.userId, decision: schema.followUps.decision, doneAt: schema.followUps.doneAt, createdAt: schema.followUps.createdAt })
      .from(schema.followUps)
      .where(and(eq(schema.followUps.storeId, store.id), eq(schema.followUps.kind, 'raise_check'))),
    db.select({ id: schema.users.id }).from(schema.users).where(and(eq(schema.users.storeId, store.id), eq(schema.users.active, true), eq(schema.users.role, 'shift_leader'))),
    db.select().from(schema.suggestionDismissals).where(and(eq(schema.suggestionDismissals.storeId, store.id), gte(schema.suggestionDismissals.until, today))),
  ])
  const from6w = addDays(today, -42)
  const list = managerSuggestions(
    {
      today,
      people: people.map((p) => ({ id: p.id, firstName: p.firstName, name: displayName(p), role: p.role, gradeSince: gradeSinceOf([p.gradeSince, p.hireDate, p.lastRaiseDate]), benchRole: p.benchRole, benchSince: p.benchSince })),
      facts,
      likes: new Map(prefs.map((p) => [p.userId, Object.entries(p.positions as Record<string, string>).filter(([, v]) => v === 'like').map(([k]) => k as Position)])),
      recentShifts: all.filter((s) => s.date >= from6w),
      openLateFollowUps: new Set(lateFollowUps.map((f) => f.userId)),
      waitsInARow: new Map(
        people.map((p) => {
          const since = gradeSinceOf([p.gradeSince, p.hireDate, p.lastRaiseDate])
          return [p.id, waitStreak(checks.filter((c) => c.userId === p.id), since ? zonedToUtc(since, 0, store.timezone) : 0)]
        }),
      ),
      shiftLeaders: leaders.length,
      dismissed: new Set(dismissed.map((d) => d.key)),
    },
    settings.insights,
  )
  // At most 2 of a kind first, so one kind doesn't crowd out the rest; then fill.
  const seen = new Map<string, number>()
  const varied = list.filter((x) => (seen.set(x.kind, (seen.get(x.kind) ?? 0) + 1).get(x.kind) ?? 0) <= 2)
  const shown = [...varied, ...list.filter((x) => !varied.includes(x))].slice(0, settings.insights.maxShown)
  return { total: list.length, shown }
}
