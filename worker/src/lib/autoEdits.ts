import { and, eq, gte, inArray, lte } from 'drizzle-orm'
import * as schema from '../db/schema'
import type { DB } from './core'
import { weekDays } from '../../../shared/dates'

type Run = typeof schema.autoScheduleRuns.$inferSelect
const chunk = <T,>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n))

/**
 * What the manager did with a run's draft since (requested by Dustin, Dec 16, 2026), to tune auto-schedule from real
 * use: shifts kept as generated, changed by hand, removed, and shifts added by hand afterward.
 */
export async function runEdits(db: DB, run: Run) {
  const ids = run.createdIds
  const rows: { id: number; source: 'manual' | 'auto' }[] = []
  for (const part of chunk(ids, 90)) rows.push(...(await db.select({ id: schema.shifts.id, source: schema.shifts.source }).from(schema.shifts).where(inArray(schema.shifts.id, part))))
  const days = weekDays(run.weekStart)
  const added = await db
    .select({ id: schema.shifts.id })
    .from(schema.shifts)
    .where(and(eq(schema.shifts.storeId, run.storeId), gte(schema.shifts.date, days[0]), lte(schema.shifts.date, days[5]), eq(schema.shifts.source, 'manual'), gte(schema.shifts.createdAt, run.createdAt + 1)))
  const created = new Set(ids)
  return {
    generated: ids.length,
    kept: rows.filter((r) => r.source === 'auto').length,
    changed: rows.filter((r) => r.source === 'manual').length,
    removed: ids.length - rows.length,
    added: added.filter((r) => !created.has(r.id)).length,
  }
}

