import { Hono } from 'hono'
import { and, eq, gte, lte } from 'drizzle-orm'
import * as schema from '../db/schema'
import { audit, body, fail, requireAccess, type AppEnv, type DB } from '../lib/core'
import { addDays, daysBetween, isValidDate } from '../../../shared/dates'
import { verseFor, verseProblems, type DayVerse, type Verse } from '../../../shared/verses'

/** Verse of the day (shared/verses.ts): one KJV verse per day for every shop. Admins choose; anyone can hide it. */
export const verseRoutes = new Hono<AppEnv>()

const MAX_DAYS = 62

export async function versesBetween(db: DB, from: string, to: string): Promise<Record<string, DayVerse>> {
  const rows = await db.select().from(schema.dailyVerses).where(and(gte(schema.dailyVerses.date, from), lte(schema.dailyVerses.date, to)))
  const chosen = new Map<string, Verse>(rows.map((r) => [r.date, { reference: r.reference, text: r.text }]))
  const out: Record<string, DayVerse> = {}
  for (let i = 0; i <= daysBetween(from, to); i++) {
    const d = addDays(from, i)
    out[d] = verseFor(d, chosen)
  }
  return out
}

/** Verses for a date range, plus whether the viewer has hidden them. */
verseRoutes.get('/', async (c) => {
  const db = c.get('db')
  const from = c.req.query('from')
  const to = c.req.query('to') ?? from
  if (!isValidDate(from) || !isValidDate(to) || to! < from!) fail(400, 'Pick a date range.')
  if (daysBetween(from!, to!) > MAX_DAYS) fail(400, `At most ${MAX_DAYS} days at a time.`)
  const me = await db.query.users.findFirst({ where: eq(schema.users.id, c.get('user').id) })
  return c.json({ hidden: me?.hideVerse ?? false, verses: await versesBetween(db, from!, to!) })
})

/** Show or hide the daily verse on your own screens. */
verseRoutes.put('/hidden', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const b = await body<{ hidden: boolean }>(c)
  if (typeof b.hidden !== 'boolean') fail(422, 'Pick show or hide.')
  await db.update(schema.users).set({ hideVerse: b.hidden }).where(eq(schema.users.id, user.id))
  return c.json({ hidden: b.hidden })
})

/** Admins: choose the verse for a day. */
verseRoutes.put('/:date', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  requireAccess(user, 'admin')
  const date = c.req.param('date')
  if (!isValidDate(date)) fail(400, 'Invalid date.')
  const b = await body<{ reference: string; text: string }>(c)
  const problems = verseProblems(b)
  if (problems.length) fail(422, problems[0])
  const before = await db.query.dailyVerses.findFirst({ where: eq(schema.dailyVerses.date, date) })
  const row = { reference: b.reference.trim(), text: b.text.trim().replace(/\s+/g, ' '), updatedBy: user.id, updatedAt: Date.now() }
  await db.insert(schema.dailyVerses).values({ date, ...row }).onConflictDoUpdate({ target: schema.dailyVerses.date, set: row })
  await audit(db, user, { action: 'update', entity: 'daily_verse', entityId: date, before: before ? { reference: before.reference, text: before.text } : null, after: { reference: row.reference, text: row.text } })
  return c.json({ ok: true })
})

/** Admins: go back to the starter verse for a day. */
verseRoutes.delete('/:date', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  requireAccess(user, 'admin')
  const date = c.req.param('date')
  if (!isValidDate(date)) fail(400, 'Invalid date.')
  const before = await db.query.dailyVerses.findFirst({ where: eq(schema.dailyVerses.date, date) })
  if (before) {
    await db.delete(schema.dailyVerses).where(eq(schema.dailyVerses.date, date))
    await audit(db, user, { action: 'delete', entity: 'daily_verse', entityId: date, before: { reference: before.reference, text: before.text }, after: null })
  }
  return c.json({ ok: true })
})
