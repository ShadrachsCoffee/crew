// Gathers the Labor report (Reports → Labor, Dec 17, 2026). Math in shared/labor.ts.
import { and, gte, inArray, lt } from 'drizzle-orm'
import * as schema from '../db/schema'
import { displayName, type DB } from './core'
import { loadShopData } from './storeData'
import { utcToZoned, zonedToUtc, addDays } from '../../../shared/dates'
import { totals } from '../../../shared/storeData'
import { laborRecs, leaks, localShifts, overtime, payByRole, raiseCost, shortOfWanted, weeklyMinutesOf, type LaborShop, type LocalShift, type Raise } from '../../../shared/labor'
import { minClockDays, type DateRange } from '../../../shared/reportRange'
import type { Role } from '../../../shared/constants'
import type { Settings } from '../../../shared/constants'

type Store = typeof schema.stores.$inferSelect

/** Raises and promotions with a pay change at these shops between two dates: store-level promotions, approved raises and
 *  direct changes all write the old and new wage to the audit log. */
export async function payChanges(db: DB, stores: Store[], range: DateRange): Promise<(Raise & { storeId: number })[]> {
  if (!stores.length) return []
  const tz = stores[0].timezone
  const A = schema.auditLog
  const rows = await db
    .select()
    .from(A)
    .where(and(inArray(A.entity, ['user']), inArray(A.action, ['promote', 'update']), inArray(A.storeId, stores.map((s) => s.id)), gte(A.at, zonedToUtc(range.from, 0, tz)), lt(A.at, zonedToUtc(addDays(range.to, 1), 0, tz))))
  return rows.flatMap((r) => {
    const b = (r.before ?? {}) as { wageCents?: number | null; role?: string }
    const a = (r.after ?? {}) as { wageCents?: number | null; role?: string }
    if (b.wageCents == null || a.wageCents == null || a.wageCents === b.wageCents) return []
    return [{ storeId: r.storeId!, userId: Number(r.entityId), date: utcToZoned(r.at, tz).date, fromCents: b.wageCents, toCents: a.wageCents, promotion: !!a.role && a.role !== b.role }]
  })
}

export async function laborReport(db: DB, stores: Store[], range: DateRange, compare: DateRange, settings: Settings, period: string) {
  const ids = stores.map((s) => s.id)
  const lo = range.from < compare.from ? range.from : compare.from
  const hi = range.to > compare.to ? range.to : compare.to
  const [wantedRows, changes] = ids.length
    ? await Promise.all([
        db.select({ userId: schema.availability.userId, weekMinutes: schema.availability.weekMinutes }).from(schema.availability),
        payChanges(db, stores, range),
      ])
    : [[], []]
  const wanted = new Map(wantedRows.map((w) => [w.userId, w.weekMinutes]))

  const shops = []
  for (const store of stores) {
    const data = await loadShopData(db, store, lo, hi)
    const local: LocalShift[] = localShifts(data.shifts, store.timezone)
    const name = new Map([...data.people, ...data.visitors].map((u) => [u.id, displayName(u)]))
    const active = data.people.filter((u) => u.active)
    const now = leaks(data.clock, local, data.wages, range.from, range.to)
    const before = leaks(data.clock, local, data.wages, compare.from, compare.to)
    const ot = overtime(data.clock, data.wages, range.from, range.to, data.elsewhere)
    const otBefore = overtime(data.clock, data.wages, compare.from, compare.to, data.elsewhere)
    const short = shortOfWanted(data.clock, wanted, new Set(active.map((u) => u.id)), range.from, range.to, new Map(active.map((u) => [u.id, u.hireDate])), data.elsewhere)
    const tot = totals(data.sales, data.cashiers, data.clock, data.wages, range.from, range.to)
    const totBefore = totals(data.sales, data.cashiers, data.clock, data.wages, compare.from, compare.to)
    // Usual weekly hours per person over the period, for what a raise adds in a year.
    const hired = new Map(data.people.map((u) => [u.id, u.hireDate]))
    const weekly = new Map([...weeklyMinutesOf(data.clock, range.from, range.to, hired, data.elsewhere)].map(([id, w]) => [id, w.avg]))
    const raises: Raise[] = changes.filter((r) => r.storeId === store.id)
    const pay = payByRole(active.filter((u) => u.access !== 'admin' && u.access !== 'regional').map((u) => ({ role: u.role as Role | null, wageCents: u.wageCents })), settings.approvals.startingWageCents)
    shops.push({
      storeId: store.id,
      store: store.name,
      laborCostCents: tot.laborCostCents,
      laborPct: tot.clockDays >= minClockDays(range) ? tot.laborPct : null,
      leaks: { ...now, people: now.people.slice(0, 5).map((p) => ({ ...p, name: name.get(p.userId) ?? '?' })) },
      overtime: { ...ot, people: ot.people.slice(0, 5).map((p) => ({ ...p, name: name.get(p.userId) ?? '?' })) },
      before: { extraCents: before.extraCents, days: before.days, overtimeMin: otBefore.minutes, overtimeCents: otBefore.cents, laborCostCents: totBefore.laborCostCents, laborPct: totBefore.clockDays >= minClockDays(compare) ? totBefore.laborPct : null },
      short: short.map((s) => ({ ...s, name: name.get(s.userId) ?? '?' })),
      pay,
      raises: { ...raiseCost(raises, weekly), list: raises.map((r) => ({ ...r, name: name.get(r.userId) ?? '?' })) },
    })
  }
  const recs = laborRecs(
    shops.map((s): LaborShop => ({ store: s.store, leaks: s.leaks, overtime: s.overtime, short: s.short.length, laborCostCents: s.laborCostCents, pay: s.pay })),
    period,
  )
  return { shops, recs }
}
