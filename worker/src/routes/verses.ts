import { Hono } from 'hono'
import { and, eq, gte, lte } from 'drizzle-orm'
import * as schema from '../db/schema'
import { audit, body, fail, requireAccess, type AppEnv, type DB } from '../lib/core'
import { addDays, isValidDate, mondayOf } from '../../../shared/dates'
import { verseFor, verseProblems, type DayVerse, type Verse } from '../../../shared/verses'

/** Weekly Bible verse (shared/verses.ts): one KJV verse per week for every shop. Admins choose; anyone can hide it. */
export const verseRoutes = new Hono<AppEnv>()

const MAX_WEEKS = 26

/** Verses for `count` weeks from the week of `from`, keyed by Monday. */
export async function versesForWeeks(db: DB, from: string, count: number): Promise<Record<string, DayVerse>> {
  const first = mondayOf(from)
  const last = addDays(first, (count - 1) * 7)
  const rows = await db.select().from(schema.dailyVerses).where(and(gte(schema.dailyVerses.date, first), lte(schema.dailyVerses.date, last)))
  const chosen = new Map<string, Verse>(rows.map((r) => [r.date, { reference: r.reference, text: r.text }]))
  const out: Record<string, DayVerse> = {}
  for (let i = 0; i < count; i++) {
    const w = addDays(first, i * 7)
    out[w] = verseFor(w, chosen)
  }
  return out
}

/** The verse for the week of `week` (any date in it), or several weeks with `count`; plus whether the viewer hid it. */
verseRoutes.get('/', async (c) => {
  const db = c.get('db')
  const week = c.req.query('week')
  if (!isValidDate(week)) fail(400, 'Pick a week.')
  const count = Math.min(MAX_WEEKS, Math.max(1, Number(c.req.query('count') ?? 1) || 1))
  const me = await db.query.users.findFirst({ where: eq(schema.users.id, c.get('user').id) })
  return c.json({ hidden: me?.hideVerse ?? false, verses: await versesForWeeks(db, week!, count) })
})

/** Show or hide the weekly verse on your own screens. */
verseRoutes.put('/hidden', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const b = await body<{ hidden: boolean }>(c)
  if (typeof b.hidden !== 'boolean') fail(422, 'Pick show or hide.')
  await db.update(schema.users).set({ hideVerse: b.hidden }).where(eq(schema.users.id, user.id))
  return c.json({ hidden: b.hidden })
})

/** Admins: choose the verse for a week (any date in it). */
verseRoutes.put('/:date', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  requireAccess(user, 'admin')
  const date = c.req.param('date')
  if (!isValidDate(date)) fail(400, 'Invalid date.')
  const week = mondayOf(date)
  const b = await body<{ reference: string; text: string }>(c)
  const problems = verseProblems(b)
  if (problems.length) fail(422, problems[0])
  const before = await db.query.dailyVerses.findFirst({ where: eq(schema.dailyVerses.date, week) })
  const row = { reference: b.reference.trim(), text: b.text.trim().replace(/\s+/g, ' '), updatedBy: user.id, updatedAt: Date.now() }
  await db.insert(schema.dailyVerses).values({ date: week, ...row }).onConflictDoUpdate({ target: schema.dailyVerses.date, set: row })
  await audit(db, user, { action: 'update', entity: 'weekly_verse', entityId: week, before: before ? { reference: before.reference, text: before.text } : null, after: { reference: row.reference, text: row.text } })
  return c.json({ ok: true })
})

/** Admins: go back to the starter verse for a week. */
verseRoutes.delete('/:date', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  requireAccess(user, 'admin')
  const date = c.req.param('date')
  if (!isValidDate(date)) fail(400, 'Invalid date.')
  const week = mondayOf(date)
  const before = await db.query.dailyVerses.findFirst({ where: eq(schema.dailyVerses.date, week) })
  if (before) {
    await db.delete(schema.dailyVerses).where(eq(schema.dailyVerses.date, week))
    await audit(db, user, { action: 'delete', entity: 'weekly_verse', entityId: week, before: { reference: before.reference, text: before.text }, after: null })
  }
  return c.json({ ok: true })
})
