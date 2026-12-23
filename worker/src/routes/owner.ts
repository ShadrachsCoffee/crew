// Owner insights (Dustin, Dec 21, 2026; docs/owner.md §5): the data behind the owner's monthly letter, who could step
// in, people at risk of leaving, people to thank, evaluator agreement and yearly targets. Admins and the owner (the
// owner is checked as an admin; lib/owner.ts keeps him read-only except the targets). Rules in shared/ownerInsights.ts.
import { Hono } from 'hono'
import { and, eq, gte, lte } from 'drizzle-orm'
import * as schema from '../db/schema'
import { allStores, audit, body, displayName, fail, loadSettings, usersByIds, type AppEnv, type CurrentUser, type DB } from '../lib/core'
import { addDays, daysBetween, todayIn, zonedToUtc } from '../../../shared/dates'
import { ROLES, type Role } from '../../../shared/constants'
import { gradeSinceOf, waitStreak } from '../../../shared/followups'
import { averageRating } from '../../../shared/teamRecords'
import { checkThankYou, thankYouText, evaluatorPairs, normalizeTargets, riskLevel, riskSignals, succession, targetsFor, targetStatus, thanksReasons } from '../../../shared/ownerInsights'
import { shopFacts } from '../lib/insights'
import { notify } from '../lib/sms'
import { shopGrades, statPeople } from '../lib/shopGrades'
import { payChanges } from '../lib/laborReport'
import { raiseCost, weeklyMinutesOf } from '../../../shared/labor'
import { EARLY_LEAVER_DAYS, storeTurnover } from '../../../shared/managerStats'
import { minClockDays } from '../../../shared/reportRange'
import { loadShopData } from '../lib/storeData'
import { totals } from '../../../shared/storeData'
import { monthRange, normalizeBonusSettings, bonusTeams, teamStandings } from '../../../shared/bonus'
import { shopMonth } from './bonus'
import { EVAL_CATEGORIES } from '../../../shared/evaluations'

export const ownerRoutes = new Hono<AppEnv>()

const TZ = 'America/Chicago'
const TARGETS_KEY = 'owner_targets'

function requireOwnerView(user: CurrentUser) {
  if (user.access !== 'admin') fail(403, 'The owner and admins only.')
}

type User = typeof schema.users.$inferSelect

/** Shop crew with a role (not HQ), by shop. */
async function shopPeople(db: DB) {
  const stores = await allStores(db)
  const people = (await db.select().from(schema.users).where(eq(schema.users.active, true))).filter((u) => u.role != null && stores.some((s) => s.id === u.storeId))
  return { stores, people }
}

// ---- People: who could step in, at risk, to thank ----

ownerRoutes.get('/people', async (c) => {
  const db = c.get('db')
  requireOwnerView(c.get('user'))
  const today = todayIn(TZ)
  const settings = await loadSettings(db)
  const { stores, people } = await shopPeople(db)
  const [checks, roleChanges, reviews, thanked, dismissed] = await Promise.all([
    db.select().from(schema.followUps).where(eq(schema.followUps.kind, 'raise_check')), // D1 caps query variables, so filter in code
    db.select().from(schema.roleChanges),
    db.select().from(schema.reviews).where(gte(schema.reviews.date, addDays(today, -60))),
    db.select({ userId: schema.notifications.userId, createdAt: schema.notifications.createdAt }).from(schema.notifications).where(eq(schema.notifications.kind, 'thank_you')),
    // People the owner cleared off the list without thanking them (no reason asked).
    db.select({ entityId: schema.auditLog.entityId, at: schema.auditLog.at }).from(schema.auditLog).where(and(eq(schema.auditLog.entity, 'thank_you'), eq(schema.auditLog.action, 'dismiss'), gte(schema.auditLog.at, Date.now() - 30 * 86_400_000))),
  ])
  const lastThanked = new Map<number, number>()
  for (const t of thanked) lastThanked.set(t.userId, Math.max(lastThanked.get(t.userId) ?? 0, t.createdAt))
  const dismissedIds = new Set(dismissed.map((d) => Number(d.entityId)))
  const shops = await Promise.all(
    stores.map(async (store) => {
      const mine = people.filter((p) => p.storeId === store.id)
      const crew = mine.filter((p) => p.access === 'crew')
      const { facts } = await shopFacts(db, store, today, crew.map((p) => p.id))
      const roleSince = (p: User) => gradeSinceOf([p.gradeSince, p.hireDate, p.lastRaiseDate])
      const risk = crew
        .map((p) => {
          const open = checks.find((f) => f.userId === p.id && f.doneAt == null)
          const since = roleSince(p)
          const signals = riskSignals(
            {
              id: p.id,
              firstName: p.firstName,
              role: p.role,
              roleSince: since,
              raiseCheckOverdueDays: open && open.dueDate < today ? daysBetween(open.dueDate, today) : null,
              waitsInARow: waitStreak(checks.filter((f) => f.userId === p.id), since ? zonedToUtc(since, 0, store.timezone) : 0),
            },
            facts.get(p.id),
            today,
            settings.insights,
          )
          return { id: p.id, name: displayName(p), role: p.role, level: riskLevel(signals), signals }
        })
        .filter((x) => x.level)
      const thanks = mine
        .map((p) => {
          const promo = roleChanges
            .filter((r) => r.userId === p.id && r.date >= addDays(today, -30) && r.toRole && r.fromRole && ROLES.indexOf(r.toRole as Role) > ROLES.indexOf(r.fromRole as Role))
            .sort((a, b) => b.date.localeCompare(a.date))[0]
          const standout = reviews.find((r) => r.userId === p.id && (averageRating(r.ratings) ?? 0) >= 3.5)
          const reasons = thanksReasons(
            { id: p.id, name: displayName(p), store: store.name, hireDate: p.hireDate, facts: facts.get(p.id), promotedTo: promo ? { role: promo.toRole as Role, date: promo.date } : undefined, standoutReview: standout?.date },
            today,
            settings.insights,
          )
          // Phone so the owner can call or text a thank-you (Dustin, Dec 21, 2026).
          return { id: p.id, name: displayName(p), firstName: p.firstName, role: p.role, phone: p.phone, reasons, lastThankedAt: lastThanked.get(p.id) ?? null }
        })
        // Anyone he's texted a thank-you in the last 30 days comes off the list (Dustin, Dec 21, 2026).
        .filter((x) => x.reasons.length && !dismissedIds.has(x.id) && !(x.lastThankedAt && Date.now() - x.lastThankedAt < 30 * 86_400_000))
      // Time in the role: since the promotion into it (a raise doesn't restart it), else since hire.
      const inRoleSince = (p: User) => roleChanges.filter((r) => r.userId === p.id && r.toRole === p.role).sort((a, b) => b.date.localeCompare(a.date))[0]?.date ?? p.hireDate
      const line = succession(
        mine.map((p) => ({ id: p.id, name: displayName(p), role: p.role, hireDate: p.hireDate, roleSince: inRoleSince(p), benchRole: p.benchRole })),
        today,
      )
      return { storeId: store.id, store: store.name, team: mine.length, succession: line, risk, thanks }
    }),
  )
  return c.json({ today, shops })
})

// ---- Thank-you texts ----

/** The owner texts a thank-you from Crew's number (his own stays private). One-way: replies aren't read. Audit-logged. */
/** Clear someone off People to thank without thanking them, for 30 days (Dustin, Dec 21, 2026). No reason asked. */
ownerRoutes.post('/thanks/dismiss', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  if (!user.owner) fail(403, 'Only the owner keeps this list.')
  const b = await body<{ userId?: number }>(c)
  const person = await db.query.users.findFirst({ where: eq(schema.users.id, Number(b.userId)) })
  if (!person) fail(404, 'Person not found.')
  await audit(db, user, { action: 'dismiss', entity: 'thank_you', entityId: person.id, storeId: person.storeId })
  return c.json({ ok: true })
})

ownerRoutes.post('/thanks', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  if (!user.owner) fail(403, 'Only the owner sends thank-you texts.')
  const b = await body<{ userId?: number; note?: unknown }>(c)
  const checked = checkThankYou(b.note)
  if (!checked.ok) fail(400, checked.error)
  const person = await db.query.users.findFirst({ where: eq(schema.users.id, Number(b.userId)) })
  const shops = await allStores(db)
  if (!person || !person.active || !shops.some((s) => s.id === person.storeId)) fail(404, 'That person isn’t at a shop.')
  const recent = await db
    .select({ id: schema.notifications.id })
    .from(schema.notifications)
    .where(and(eq(schema.notifications.userId, person!.id), eq(schema.notifications.kind, 'thank_you'), gte(schema.notifications.createdAt, Date.now() - 86_400_000)))
  if (recent.length) fail(409, `You texted ${person!.firstName} in the last day already.`)
  const me = await db.query.users.findFirst({ where: eq(schema.users.id, user.id) })
  const text = thankYouText(checked.ok ? checked.note : '', me ? displayName(me) : 'The owner')
  await notify(c.env, db, [person!.id], 'thank_you', text)
  const row = (await db.select().from(schema.notifications).where(and(eq(schema.notifications.userId, person!.id), eq(schema.notifications.kind, 'thank_you')))).sort((x, y) => y.createdAt - x.createdAt)[0]
  await audit(db, user, { action: 'create', entity: 'thank_you', entityId: person!.id, storeId: person!.storeId, after: { text, status: row?.status } })
  if (row?.status === 'failed') return c.json({ error: 'The text didn’t go through. Try again later.' }, 502)
  return c.json({ ok: true, status: row?.status ?? 'logged', sentAt: row?.createdAt ?? Date.now() })
})

// ---- Do evaluators score the same way? ----

ownerRoutes.get('/evaluators', async (c) => {
  const db = c.get('db')
  requireOwnerView(c.get('user'))
  const today = todayIn(TZ)
  const from = `${addDays(today, -365).slice(0, 7)}-01`
  const evals = await db.select().from(schema.shopEvaluations).where(gte(schema.shopEvaluations.visitDate, from))
  const stores = new Map((await allStores(db)).map((s) => [s.id, s.name]))
  const who = new Map((await usersByIds(db, [...new Set(evals.map((e) => e.evaluatorId))])).map((u) => [u.id, displayName(u)]))
  const pairs = evaluatorPairs(
    evals.map((e) => ({ id: e.id, storeId: e.storeId, store: stores.get(e.storeId) ?? '?', visitDate: e.visitDate, evaluatorId: e.evaluatorId, evaluator: who.get(e.evaluatorId) ?? '?', categories: e.categories.map((x) => ({ key: x.key, grade: x.grade })) })),
  )
  // Heat map: each shop's evaluation grade by month (the average of the month's visits).
  const months = [...new Set(evals.map((e) => e.visitDate.slice(0, 7)))].sort().slice(-6)
  const heat = [...stores.entries()].map(([id, name]) => ({
    storeId: id,
    store: name,
    months: months.map((m) => {
      const list = evals.filter((e) => e.storeId === id && e.visitDate.startsWith(m) && e.average != null)
      return { month: m, average: list.length ? Math.round((list.reduce((t, e) => t + (e.average ?? 0), 0) / list.length) * 10) / 10 : null, visits: list.length }
    }),
    categories: EVAL_CATEGORIES.map((cat) => {
      const g = evals.filter((e) => e.storeId === id).flatMap((e) => e.categories.filter((x) => x.key === cat.key && x.grade != null).map((x) => x.grade!))
      return { key: cat.key, label: cat.label, average: g.length ? Math.round((g.reduce((t, x) => t + x, 0) / g.length) * 10) / 10 : null }
    }),
  }))
  return c.json({ months, pairs, heat })
})

// ---- Yearly targets ----

async function readTargets(db: DB, year: number) {
  const row = await db.query.settings.findFirst({ where: eq(schema.settings.key, TARGETS_KEY) })
  return normalizeTargets(row?.value, year)
}

ownerRoutes.get('/targets', async (c) => {
  const db = c.get('db')
  requireOwnerView(c.get('user'))
  const today = todayIn(TZ)
  const targets = await readTargets(db, Number(today.slice(0, 4)))
  const year = targets.year
  const from = `${year}-01-01`
  const to = today < `${year}-12-31` ? addDays(today, -1) : `${year}-12-31`
  const lastFrom = `${year - 1}-01-01`
  const lastTo = `${year - 1}${to.slice(4)}`
  const stores = await allStores(db)
  const users = await db.select().from(schema.users)
  const shops = await Promise.all(
    stores.map(async (store) => {
      const [now, before] = from <= to ? await Promise.all([loadShopData(db, store, from, to), loadShopData(db, store, lastFrom, lastTo)]) : [null, null]
      const t = now ? totals(now.sales, now.cashiers, now.clock, now.wages, from, to) : null
      const b = before ? totals(before.sales, before.cashiers, before.clock, before.wages, lastFrom, lastTo) : null
      const rate = from <= to ? storeTurnover(statPeople(users), store.id, from, to) : null
      const actual = {
        salesGrowthPct: t && b && b.salesCents > 0 && t.salesCents > 0 ? Math.round(((t.salesCents - b.salesCents) / b.salesCents) * 1000) / 10 : null,
        laborPct: t && t.clockDays >= minClockDays({ from, to }) ? t.laborPct : null,
        turnoverPct: rate == null ? null : Math.round(rate * 1000) / 10,
      }
      const goal = targetsFor(targets, store.id)
      return { storeId: store.id, store: store.name, actual, target: goal, own: targets.byStore[String(store.id)] ?? {}, status: targetStatus(actual, goal) }
    }),
  )
  return c.json({ year, from, to, all: targets.all, shops })
})

ownerRoutes.put('/targets', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  requireOwnerView(user)
  const today = todayIn(TZ)
  const before = await readTargets(db, Number(today.slice(0, 4)))
  const next = normalizeTargets(await body<unknown>(c), Number(today.slice(0, 4)))
  await db.insert(schema.settings).values({ key: TARGETS_KEY, value: next }).onConflictDoUpdate({ target: schema.settings.key, set: { value: next } })
  await audit(db, user, { action: 'update', entity: 'settings', reason: 'Yearly targets', before, after: next })
  return c.json(next)
})

// ---- The monthly letter ----

ownerRoutes.get('/letter', async (c) => {
  const db = c.get('db')
  requireOwnerView(c.get('user'))
  const today = todayIn(TZ)
  const q = c.req.query('month')
  const lastMonth = addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7)
  const month = q && /^\d{4}-\d{2}$/.test(q) && q < today.slice(0, 7) ? q : lastMonth
  const { from, to } = monthRange(month)
  const prev = monthRange(addDays(`${month}-01`, -1).slice(0, 7))
  const lastYear = { from: `${Number(from.slice(0, 4)) - 1}${from.slice(4)}`, to: `${Number(to.slice(0, 4)) - 1}${to.slice(4)}` }
  const settings = await loadSettings(db)
  const stores = await allStores(db)
  const users = await db.select().from(schema.users)
  const [grades, evals, roleChanges, raises] = await Promise.all([
    shopGrades(db, stores, { range: { from, to }, compare: prev }),
    db.select().from(schema.shopEvaluations).where(and(gte(schema.shopEvaluations.visitDate, from), lte(schema.shopEvaluations.visitDate, to))),
    db.select().from(schema.roleChanges).where(and(gte(schema.roleChanges.date, from), lte(schema.roleChanges.date, to))),
    payChanges(db, stores, { from, to }),
  ])
  const shops = await Promise.all(
    stores.map(async (store) => {
      const [now, ly] = await Promise.all([loadShopData(db, store, from, to), loadShopData(db, store, lastYear.from, lastYear.to)])
      const t = totals(now.sales, now.cashiers, now.clock, now.wages, from, to)
      const b = totals(ly.sales, ly.cashiers, ly.clock, ly.wages, lastYear.from, lastYear.to)
      const g = grades.shops.find((x) => x.storeId === store.id)
      return {
        storeId: store.id,
        store: store.name,
        salesCents: t.salesCents,
        lastYearCents: b.salesCents || null,
        laborPct: t.clockDays >= minClockDays({ from, to }) ? t.laborPct : null,
        grade: g && !g.isNew ? { score: g.score, letter: g.letter, change: g.change } : null,
        weekly: [...weeklyMinutesOf(now.clock, from, to, new Map(now.people.map((u) => [u.id, u.hireDate])), now.elsewhere)].map(([id, w]) => [id, w.avg] as const),
        evaluated: evals.some((e) => e.storeId === store.id),
      }
    }),
  )
  // Bonus standings for the month.
  const s = normalizeBonusSettings(settings.bonus)
  const teams = bonusTeams(s, stores)
  const teamIds = new Set(teams.flatMap((t) => t.storeIds))
  const monthRows = await Promise.all(stores.filter((st) => teamIds.has(st.id)).map(async (st) => [st.id, await shopMonth(db, st, month, s, settings, today)] as const))
  const standings = teamStandings(teams, new Map(monthRows.map(([id, r]) => [id, { final: r.score.final, complete: r.score.complete }])))
  const name = (id: number) => {
    const u = users.find((x) => x.id === id)
    return u ? displayName(u) : '?'
  }
  const storeName = (id: number | null) => stores.find((s2) => s2.id === id)?.name ?? ''
  const promotions = roleChanges
    .filter((r) => r.toRole && r.fromRole && ROLES.indexOf(r.toRole as Role) > ROLES.indexOf(r.fromRole as Role))
    .map((r) => ({ name: name(r.userId), store: storeName(r.storeId), from: r.fromRole as Role, to: r.toRole as Role }))
  const shopIds = new Set(stores.map((s2) => s2.id))
  const left = users.filter((u) => u.leftDate && u.leftDate >= from && u.leftDate <= to && u.storeId != null && shopIds.has(u.storeId))
  const hired = users.filter((u) => u.hireDate && u.hireDate >= from && u.hireDate <= to && u.storeId != null && shopIds.has(u.storeId))
  // Raises and promotions with a raise, and what they add in a year: the Labor report's count and math.
  const raised = raiseCost(raises, new Map(shops.flatMap((x) => x.weekly)))
  const bench = users.filter((u) => u.active && u.benchRole != null && u.benchRole === u.role && u.storeId != null && shopIds.has(u.storeId)).length
  return c.json({
    month,
    shops: shops.map(({ weekly: _weekly, ...x }) => x),
    standings: standings.map((t) => ({ ...t, shops: t.shops.map((x) => ({ ...x, store: storeName(x.storeId) })) })),
    evaluations: { done: new Set(evals.map((e) => e.storeId)).size, shops: stores.length, ones: evals.reduce((t, e) => t + Object.values(e.scores ?? {}).filter((v) => v === 1).length, 0) },
    people: {
      hired: hired.length,
      left: left.length,
      leftEarly: left.filter((u) => u.hireDate && daysBetween(u.hireDate, u.leftDate!) <= EARLY_LEAVER_DAYS).length,
      promotions,
      raises: raised.count,
      raiseYearCents: raised.yearlyCents,
      bench,
    },
  })
})

