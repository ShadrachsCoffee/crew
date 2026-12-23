// Automatic Touchpoint feed. Crew NEVER calls the Touchpoint API: the shadrachs-insights sync is the only caller
// (Touchpoint allows one request at a time) and fills a shared D1 database, bound here as TP_DB. Crew only runs
// SELECTs against it, then writes its own tables the same way the file uploads do: Touchpoint punches (timesheets,
// payroll, attendance), timecard problems, hourly sales and the daily drink mix (Station workload).
// Shared tables read: tp_timecards, tp_employees, sync_state, stores, orders, order_lines, order_line_options
// (the contract is in shadrachs-insights CLAUDE.md §4a).
import { cashierDays, RING_MAX_SECS, RING_MIN_SECS, type CashierDrinkRow, type CashierOrderRow } from '../../../shared/storeData'
import { and, eq, gte, inArray, isNotNull, lt, sql } from 'drizzle-orm'
import * as schema from '../db/schema'
import { auditRow, displayName, loadSettings, type DB, type Env } from './core'
import { checkAttendance } from './attendance'
import { syncAutoFollowUps } from './followups'
import { addDays, todayIn, zonedToUtc } from '../../../shared/dates'
import { analyzeOptionGroups, groupsFrom, hourlyMixes, NEW_MENU_GROUP_NAMES } from '../../../shared/touchpointReports'
import { feedDates, feedShifts, hashOf, matchEmployees, suggestFromOtherShops, type FeedEmployee, type FeedTimecard } from '../../../shared/touchpointFeed'

type Stmt = Parameters<DB['batch']>[0][number]
type Store = typeof schema.stores.$inferSelect

/** Why the feed can't run here, or null when it can. */
export function feedProblem(env: Env): string | null {
  if (!env.TP_DB) return 'This copy of Crew isn\'t connected to the shared Touchpoint database.'
  if (env.AUTH_MODE === 'demo' && env.TOUCHPOINT_FEED_ALLOW_DEMO !== 'yes') return 'Crew is still using demo sign-in, so real Touchpoint data isn\'t brought in. It starts once text-code sign-in is on.'
  return null
}

const all = async <T,>(tp: D1Database, q: string, ...args: unknown[]) => ((await tp.prepare(q).bind(...args).all<T>()).results ?? []) as T[]

/** Touchpoint stores and their freshness, from the shared database. */
export async function sourceStores(tp: D1Database) {
  return all<{ service_id: string; name: string; active: number; last_synced_ts: number | null; last_full_day: string | null }>(
    tp,
    'SELECT s.service_id, s.name, s.active, st.last_synced_ts, st.last_full_day FROM stores s LEFT JOIN sync_state st ON st.service_id = s.service_id ORDER BY s.service_id',
  )
}

export async function sourceEmployees(tp: D1Database, serviceId: string) {
  return (await all<{ employee_id: string; first_name: string | null; last_name: string | null }>(tp, 'SELECT employee_id, first_name, last_name FROM tp_employees WHERE service_id = ?', serviceId)).map(
    (e): FeedEmployee => ({ employeeId: e.employee_id, firstName: e.first_name, lastName: e.last_name }),
  )
}

/** Touchpoint IDs already matched to someone, whichever shop they're at now: links, then IDs on people's profiles. */
async function knownIds(db: DB, store: Store): Promise<Map<string, number>> {
  const [links, people] = await Promise.all([
    db.select().from(schema.touchpointLinks).where(eq(schema.touchpointLinks.storeId, store.id)),
    db.select({ id: schema.users.id, tp: schema.users.touchpointEmployeeId }).from(schema.users).where(isNotNull(schema.users.touchpointEmployeeId)),
  ])
  return new Map([...people.map((p) => [p.tp!, p.id] as const), ...links.map((l) => [l.employeeId, l.userId] as const)])
}

/** Touchpoint employees with timecards in the last 8 weeks that aren't matched to anyone in Crew. */
export async function unmatchedEmployees(db: DB, tp: D1Database, store: Store, today: string) {
  const ids = (await all<{ employee_id: string; n: number; last: string; role: string | null }>(
    tp,
    'SELECT employee_id, COUNT(*) n, MAX(business_date) last, MAX(role) role FROM tp_timecards WHERE service_id = ? AND business_date >= ? AND employee_id IS NOT NULL GROUP BY employee_id',
    store.touchpointServiceId,
    addDays(today, -56),
  ))
  const employees = await sourceEmployees(tp, store.touchpointServiceId!)
  const everyone = await db.select().from(schema.users)
  const people = everyone.filter((u) => u.storeId === store.id)
  const others = everyone.filter((u) => u.storeId !== store.id && u.storeId != null)
  const shop = new Map((await db.select({ id: schema.stores.id, name: schema.stores.name }).from(schema.stores)).map((s) => [s.id, s.name]))
  const m = matchEmployees(ids.map((x) => x.employee_id), employees, people, await knownIds(db, store))
  const byId = new Map(employees.map((e) => [e.employeeId, e]))
  return ids
    .filter((x) => m.unmatched.includes(x.employee_id))
    .map((x) => {
      const name = [byId.get(x.employee_id)?.firstName, byId.get(x.employee_id)?.lastName].filter(Boolean).join(' ')
      const hit = others.find((u) => u.id === suggestFromOtherShops(name, others))
      return { employeeId: x.employee_id, name: name || 'Unknown employee', role: x.role, timecards: x.n, lastDate: x.last, suggested: hit ? { id: hit.id, name: displayName(hit), store: shop.get(hit.storeId!) ?? '' } : null }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

export interface FeedResult {
  storeId: number
  days: number // days read
  changed: string[] // days rewritten
  punches: number
  unmatched: number
  error?: string
}

/** Reads the feed for one store and writes what changed. `force` rewrites every day read (after matching someone). */
export async function syncStoreFeed(env: Env, db: DB, store: Store, opts: { actorId?: number | null; force?: boolean } = {}): Promise<FeedResult> {
  const tp = env.TP_DB!
  const serviceId = store.touchpointServiceId!
  const now = Date.now()
  const tz = store.timezone
  const today = todayIn(tz, now)
  const result: FeedResult = { storeId: store.id, days: 0, changed: [], punches: 0, unmatched: 0 }
  try {
    const [state] = await all<{ last_synced_ts: number | null; last_full_day: string | null }>(tp, 'SELECT last_synced_ts, last_full_day FROM sync_state WHERE service_id = ?', serviceId)
    const lastFullDay = state?.last_full_day ?? null
    const done = await db.select().from(schema.touchpointFeedDays).where(eq(schema.touchpointFeedDays.storeId, store.id))
    const dates = feedDates(today, lastFullDay, done.map((d) => ({ date: d.date, salesComplete: d.salesComplete, cashiers: d.cashiersHash != null })))
    result.days = dates.length
    if (!dates.length) return await finish()
    const from = dates[dates.length - 1]
    const to = dates[0]

    const [cards, employees, sales, options, people, settings, cashierOrders, cashierDrinks, hourOptions, comps, known] = await Promise.all([
      all<{ timecard_id: string; employee_id: string | null; role: string | null; business_date: string; clock_in_ts: number; clock_out_ts: number | null }>(
        tp,
        'SELECT timecard_id, employee_id, role, business_date, clock_in_ts, clock_out_ts FROM tp_timecards WHERE service_id = ? AND business_date BETWEEN ? AND ?',
        serviceId,
        from,
        to,
      ),
      sourceEmployees(tp, serviceId),
      // Net sales by hour (paid orders, after discounts, no gift cards): matches Touchpoint Peak's Net Sales.
      all<{ business_date: string; hour: number; cents: number }>(
        tp,
        'SELECT business_date, hour, SUM(net_sales_cents) cents FROM orders WHERE service_id = ? AND business_date BETWEEN ? AND ? GROUP BY business_date, hour',
        serviceId,
        from,
        to,
      ),
      // Every drink made (comps included), counted from the order options like the All Options report.
      all<{ business_date: string; group_name: string; choice_name: string; n: number }>(
        tp,
        `SELECT x.business_date, x.group_name, x.choice_name, SUM(x.quantity * l.quantity) n
           FROM order_line_options x
           JOIN order_lines l ON l.service_id = x.service_id AND l.order_id = x.order_id AND l.line_no = x.line_no
          WHERE x.service_id = ? AND x.business_date BETWEEN ? AND ? AND l.kind = 'sale'
          GROUP BY x.business_date, x.group_name, x.choice_name`,
        serviceId,
        from,
        to,
      ),
      db.select().from(schema.users).where(eq(schema.users.storeId, store.id)),
      loadSettings(db),
      // Orders per cashier (docs/store-data.md §1): traffic orders, sales after discounts, items, food, ring time.
      all<CashierOrderRow>(
        tp,
        `SELECT business_date, cashier_id, COUNT(*) n, SUM(net_sales_cents) cents, SUM(item_count) items, SUM(has_food) food,
                SUM(CASE WHEN end_ts - start_ts BETWEEN ${RING_MIN_SECS} AND ${RING_MAX_SECS} THEN 1 ELSE 0 END) ring_n,
                SUM(CASE WHEN end_ts - start_ts BETWEEN ${RING_MIN_SECS} AND ${RING_MAX_SECS} THEN end_ts - start_ts ELSE 0 END) ring_s
           FROM orders
          WHERE service_id = ? AND business_date BETWEEN ? AND ? AND cashier_id IS NOT NULL AND is_unpaid = 0
            AND subtotal_cents - COALESCE(giftcard_cents, 0) > 0
          GROUP BY business_date, cashier_id`,
        serviceId,
        from,
        to,
      ),
      all<CashierDrinkRow>(
        tp,
        `SELECT o.business_date, o.cashier_id, SUM(l.quantity) drinks, SUM(CASE WHEN l.has_paid_addon = 1 THEN l.quantity ELSE 0 END) addon
           FROM order_lines l JOIN orders o ON o.service_id = l.service_id AND o.id = l.order_id
          WHERE l.service_id = ? AND l.business_date BETWEEN ? AND ? AND l.is_drink = 1 AND l.kind = 'sale'
            AND o.is_unpaid = 0 AND o.cashier_id IS NOT NULL
          GROUP BY o.business_date, o.cashier_id`,
        serviceId,
        from,
        to,
      ),
      // Drinks by hour (current menu groups only), so Station workload sees how the mix changes through the day.
      all<{ business_date: string; hour: number; group_name: string; choice_name: string; n: number }>(
        tp,
        `SELECT x.business_date, o.hour, x.group_name, x.choice_name, SUM(x.quantity * l.quantity) n
           FROM order_line_options x
           JOIN order_lines l ON l.service_id = x.service_id AND l.order_id = x.order_id AND l.line_no = x.line_no
           JOIN orders o ON o.service_id = x.service_id AND o.id = x.order_id
          WHERE x.service_id = ? AND x.business_date BETWEEN ? AND ? AND l.kind = 'sale'
            AND x.group_name IN (${NEW_MENU_GROUP_NAMES.map(() => '?').join(', ')})
          GROUP BY x.business_date, o.hour, x.group_name, x.choice_name`,
        serviceId,
        from,
        to,
        ...NEW_MENU_GROUP_NAMES,
      ),
      // Comps (unpaid orders, at their menu price) and discounts on paid orders, per day, for shop grades.
      all<{ business_date: string; comp_orders: number; comp_cents: number; discount_cents: number }>(
        tp,
        `SELECT business_date, SUM(is_unpaid) comp_orders, SUM(CASE WHEN is_unpaid = 1 THEN line_sales_cents ELSE 0 END) comp_cents,
                SUM(CASE WHEN is_unpaid = 0 THEN discount_cents ELSE 0 END) discount_cents
           FROM orders WHERE service_id = ? AND business_date BETWEEN ? AND ? GROUP BY business_date`,
        serviceId,
        from,
        to,
      ),
      knownIds(db, store),
    ])

    const feedCards: FeedTimecard[] = cards.map((c) => ({ timecardId: String(c.timecard_id), employeeId: c.employee_id, role: c.role, businessDate: c.business_date, clockIn: c.clock_in_ts, clockOut: c.clock_out_ts }))
    const m = matchEmployees(feedCards.map((c) => c.employeeId).filter((x): x is string => !!x), employees, people, known)
    result.unmatched = m.unmatched.length
    const stateByDate = new Map(done.map((d) => [d.date, d]))
    // Remember name matches. Someone who already has an ID from another shop keeps it (their hours there still count)
    // and gets a link for this one.
    const stmts: Stmt[] = m.learned.map((l) =>
      people.find((p) => p.id === l.userId)?.touchpointEmployeeId
        ? db.insert(schema.touchpointLinks).values({ storeId: store.id, employeeId: l.employeeId, userId: l.userId, createdAt: now }).onConflictDoNothing()
        : db.update(schema.users).set({ touchpointEmployeeId: l.employeeId }).where(and(eq(schema.users.id, l.userId), eq(schema.users.storeId, store.id))),
    )

    let importId: number | null = null
    const ensureImport = async () => {
      if (importId == null) {
        const [imp] = await db.insert(schema.touchpointImports).values({ storeId: store.id, userId: opts.actorId ?? (await systemUserId(db)), kind: 'feed', fromDate: from, toDate: to, shifts: 0, unmatched: m.unmatched.length, rows: 0, fileName: 'Automatic feed', createdAt: now }).returning()
        importId = imp.id
      }
      return importId
    }
    let timecardDays: string[] = []
    let rows = 0
    for (const date of dates) {
      const dayCards = feedCards.filter((c) => c.businessDate === date)
      const { shifts, flags } = feedShifts(dayCards, employees, tz)
      const mapped = shifts.map((s) => ({ ...s, userId: s.employeeId ? (m.match.get(s.employeeId) ?? null) : null }))
      const tHash = hashOf(mapped.map((s) => [s.timecardId, s.userId, s.inMs, s.outMs, s.role]))
      const daySales = sales.filter((s) => s.business_date === date)
      const mix = analyzeOptionGroups(groupsFrom(options.filter((o) => o.business_date === date).map((o) => ({ group: o.group_name, choice: o.choice_name, count: Number(o.n) }))), settings.touchpoint.oldMenuGroups)
      const hourMix = hourlyMixes(hourOptions.filter((o) => o.business_date === date).map((o) => ({ hour: Number(o.hour), group: o.group_name, choice: o.choice_name, count: Number(o.n) })))
      const complete = lastFullDay != null && date <= lastFullDay
      const c = comps.find((x) => x.business_date === date)
      const dayComps = { compOrders: Number(c?.comp_orders ?? 0), compCents: Number(c?.comp_cents ?? 0), discountCents: Number(c?.discount_cents ?? 0) }
      const sHash = hashOf([daySales.map((s) => [s.hour, s.cents]).sort((a, b) => a[0] - b[0]), 'error' in mix ? 0 : mix.counts, hourMix.map((h) => [h.hour, h.mix.counts]), dayComps])
      const prev = stateByDate.get(date)
      const complete0 = lastFullDay != null && date <= lastFullDay
      if (!dayCards.length && !daySales.length) {
        // Nothing in the shared database for this day (closed, or before its history): leave Crew's data alone,
        // so files uploaded by hand for days the feed doesn't have are kept.
        const empty = { storeId: store.id, date, timecardsHash: 'empty', salesHash: 'empty', cashiersHash: 'empty', salesComplete: complete0, timecards: 0, salesCents: 0, drinks: 0, syncedAt: now }
        stmts.push(db.insert(schema.touchpointFeedDays).values(empty).onConflictDoUpdate({ target: [schema.touchpointFeedDays.storeId, schema.touchpointFeedDays.date], set: empty }))
        continue
      }
      const dayCashiers = cashierDays(cashierOrders.filter((r) => r.business_date === date), cashierDrinks.filter((r) => r.business_date === date))
      const cHash = hashOf([dayCashiers.map((x) => [x.employeeId, m.match.get(x.employeeId) ?? null, x.orders, x.salesCents, x.items, x.drinks, x.addonDrinks, x.foodOrders, x.ringOrders, x.ringSecs])])
      const timecardsChanged = opts.force || prev?.timecardsHash !== tHash
      const salesChanged = opts.force || prev?.salesHash !== sHash || prev?.salesComplete !== complete
      const cashiersChanged = opts.force || prev?.cashiersHash !== cHash
      if (!timecardsChanged && !salesChanged && !cashiersChanged) continue
      result.changed.push(date)
      const imp = await ensureImport()
      const startMs = zonedToUtc(date, 0, tz)
      const endMs = zonedToUtc(addDays(date, 1), 0, tz)

      if (timecardsChanged) {
        timecardDays.push(date)
        // Replace the day's Touchpoint shifts: every Touchpoint clock-in that day (feed or upload) and its clock-out.
        const P = schema.punches
        const dayIns = db.select({ x: P.externalId }).from(P).where(and(eq(P.storeId, store.id), eq(P.source, 'touchpoint'), eq(P.type, 'clock_in'), gte(P.at, startMs), lt(P.at, endMs)))
        stmts.push(db.delete(P).where(and(eq(P.storeId, store.id), eq(P.source, 'touchpoint'), inArray(P.externalId, dayIns))))
        stmts.push(db.delete(P).where(and(eq(P.storeId, store.id), eq(P.source, 'touchpoint'), gte(P.at, startMs), lt(P.at, endMs), sql`${P.externalId} IS NULL`)))
        for (const s of mapped) {
          if (s.userId == null) continue
          const base = { userId: s.userId, storeId: store.id, source: 'touchpoint' as const, externalId: `tp:${s.timecardId}`, createdAt: now }
          stmts.push(db.insert(P).values({ ...base, type: 'clock_in', at: s.inMs }))
          result.punches++
          // A missed clock-out is left open, so it shows up for the manager to fix like any missed punch.
          if (s.outMs != null) {
            stmts.push(db.insert(P).values({ ...base, type: 'clock_out', at: s.outMs }))
            result.punches++
          }
        }
        stmts.push(db.delete(schema.touchpointFlags).where(and(eq(schema.touchpointFlags.storeId, store.id), eq(schema.touchpointFlags.date, date))))
        for (const f of flags) stmts.push(db.insert(schema.touchpointFlags).values({ storeId: store.id, importId: imp, userId: f.employeeId ? (m.match.get(f.employeeId) ?? null) : null, date, kind: 'missed_out', text: f.text }))
      }
      if (salesChanged) {
        const H = schema.touchpointHourlySales
        stmts.push(db.delete(H).where(and(eq(H.storeId, store.id), eq(H.businessDate, date))))
        for (const s of daySales) if (s.cents > 0) stmts.push(db.insert(H).values({ storeId: store.id, businessDate: date, hour: s.hour, salesCents: s.cents, importId: imp }))
        const X = schema.touchpointDrinkMix
        stmts.push(db.delete(X).where(and(eq(X.storeId, store.id), eq(X.fromDate, date), eq(X.toDate, date), sql`${X.hourFrom} IS NULL`)))
        if (!('error' in mix)) {
          const { counts, shots, toppings, size32, oldMenuDrinks } = mix
          stmts.push(db.insert(X).values({ storeId: store.id, importId: imp, fromDate: date, toDate: date, hotBar: mix.hotBar, middle: mix.middle, both: mix.both, total: mix.total, detail: { counts, shots, toppings, size32, oldMenuDrinks, source: 'feed' }, createdAt: now }))
        }
        // The day's hourly mixes from the feed (one row per hour). Hour-window rows from uploaded All Options
        // reports are kept: only rows from feed imports are replaced.
        const feedImports = db.select({ id: schema.touchpointImports.id }).from(schema.touchpointImports).where(and(eq(schema.touchpointImports.storeId, store.id), eq(schema.touchpointImports.kind, 'feed')))
        stmts.push(db.delete(X).where(and(eq(X.storeId, store.id), eq(X.fromDate, date), eq(X.toDate, date), sql`${X.hourFrom} IS NOT NULL`, inArray(X.importId, feedImports))))
        for (const h of hourMix)
          stmts.push(db.insert(X).values({ storeId: store.id, importId: imp, fromDate: date, toDate: date, hourFrom: h.hour, hourTo: h.hour + 1, hotBar: h.mix.hotBar, middle: h.mix.middle, both: h.mix.both, total: h.mix.total, detail: { counts: h.mix.counts, source: 'feed' }, createdAt: now }))
      }
      if (cashiersChanged) {
        const K = schema.touchpointCashierDays
        stmts.push(db.delete(K).where(and(eq(K.storeId, store.id), eq(K.date, date))))
        for (const x of dayCashiers) stmts.push(db.insert(K).values({ storeId: store.id, date, ...x, userId: m.match.get(x.employeeId) ?? null }))
      }
      rows += mapped.length + daySales.length
      const day = {
        storeId: store.id,
        date,
        timecardsHash: tHash,
        salesHash: sHash,
        salesComplete: complete,
        timecards: dayCards.length,
        salesCents: daySales.reduce((a, s) => a + s.cents, 0),
        drinks: 'error' in mix ? 0 : mix.total,
        cashiersHash: cHash,
        ...dayComps,
        syncedAt: now,
      }
      stmts.push(db.insert(schema.touchpointFeedDays).values(day).onConflictDoUpdate({ target: [schema.touchpointFeedDays.storeId, schema.touchpointFeedDays.date], set: day }))
    }

    if (result.changed.length) {
      stmts.push(db.update(schema.touchpointImports).set({ rows, shifts: result.punches }).where(eq(schema.touchpointImports.id, importId!)))
      stmts.push(
        db.insert(schema.auditLog).values(
          auditRow(opts.actorId ? { id: opts.actorId } : null, { action: 'touchpoint.feed_sync', entity: 'store', entityId: store.id, storeId: store.id, after: { importId, serviceId, days: result.changed, punches: result.punches, unmatched: m.unmatched.length, learned: m.learned.length } }),
        ),
      )
    }
    // D1 batches are kept modest.
    for (let i = 0; i < stmts.length; i += 200) {
      const part = stmts.slice(i, i + 200)
      if (part.length) await db.batch(part as [Stmt, ...Stmt[]])
    }
    if (timecardDays.length) {
      timecardDays = timecardDays.sort()
      await checkAttendance(db, store.id, timecardDays[0], timecardDays[timecardDays.length - 1])
      await syncAutoFollowUps(db, [store.id])
    }
    return await finish(state)
  } catch (e) {
    result.error = e instanceof Error ? e.message : String(e)
    console.error('touchpoint feed', store.id, e)
    return await finish()
  }

  async function finish(state?: { last_synced_ts: number | null; last_full_day: string | null }) {
    const row = {
      storeId: store.id,
      lastRunAt: now,
      lastError: result.error ?? null,
      ...(result.changed.length ? { lastChangedAt: now } : {}),
      ...(state ? { sourceSyncedAt: state.last_synced_ts != null ? state.last_synced_ts * (state.last_synced_ts < 1e12 ? 1000 : 1) : null, sourceFullDay: state.last_full_day } : {}),
    }
    await db.insert(schema.touchpointFeedState).values(row).onConflictDoUpdate({ target: schema.touchpointFeedState.storeId, set: row })
    return result
  }
}

/** Imports need a person; scheduled runs are recorded under the first admin. */
async function systemUserId(db: DB): Promise<number> {
  const [u] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.access, 'admin')).orderBy(schema.users.id).limit(1)
  return u.id
}

/** Scheduled: every store with a Touchpoint service ID, one after another. */
export async function touchpointFeedJob(env: Env, db: DB) {
  if (feedProblem(env)) return
  const stores = await db.select().from(schema.stores).where(and(eq(schema.stores.active, true), eq(schema.stores.kind, 'store')))
  for (const s of stores) if (s.touchpointServiceId) await syncStoreFeed(env, db, s)
}
