import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1'
import { and, eq, inArray } from 'drizzle-orm'
import type { Context } from 'hono'
import { HTTPException } from 'hono/http-exception'
import * as schema from '../db/schema'
import { DEFAULT_SETTINGS, type Settings } from '../../../shared/constants'
import { canManageStore, canWorkStore, managedStoreIds, type Actor } from '../../../shared/rules'

export interface Env {
  DB: D1Database
  ASSETS: Fetcher
  AUTH_MODE: 'demo' | 'twilio'
  PIN_PEPPER: string
  TWILIO_ACCOUNT_SID?: string
  TWILIO_AUTH_TOKEN?: string
  TWILIO_VERIFY_SID?: string
  TWILIO_FROM_NUMBER?: string
  // Email (orders to the warehouse): a Resend API key and the From address, both Wrangler secrets/vars. Unset = not sent.
  RESEND_API_KEY?: string
  EMAIL_FROM?: string
  // The shared "touchpoint" D1 database the shadrachs-insights sync fills. Crew only reads it (lib/touchpointFeed.ts).
  TP_DB?: D1Database
  // Real Touchpoint data isn't brought into a Crew that uses demo sign-in, unless this is "yes" (local dev only).
  TOUCHPOINT_FEED_ALLOW_DEMO?: string
}

export type DB = DrizzleD1Database<typeof schema>

export interface CurrentUser extends Actor {
  firstName: string
  lastName: string
}

export type AppEnv = {
  Bindings: Env
  Variables: { db: DB; user: CurrentUser; deviceStoreId: number; deviceId: string }
}
export type Ctx = Context<AppEnv>

export function makeDb(env: Env): DB {
  return drizzle(env.DB, { schema })
}

export function fail(status: 400 | 401 | 403 | 404 | 409 | 422 | 429, message: string): never {
  throw new HTTPException(status, { message })
}

// ---- crypto ----

export function randomToken(bytes = 32): string {
  const a = crypto.getRandomValues(new Uint8Array(bytes))
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export async function sha256(s: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Deterministic so PINs can be unique per store; keyed with a server secret so the hash alone is useless. */
export async function hashPin(env: Env, storeId: number, pin: string): Promise<string> {
  const pepper = env.PIN_PEPPER
  if (!pepper) throw new Error('PIN_PEPPER secret is not set')
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${storeId}:${pin}`))
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

// ---- settings ----

export async function loadSettings(db: DB): Promise<Settings> {
  const rows = await db.select().from(schema.settings)
  const out = structuredClone(DEFAULT_SETTINGS) as unknown as Record<string, Record<string, unknown>>
  for (const r of rows) {
    if (r.key in out && r.value && typeof r.value === 'object') Object.assign(out[r.key], r.value)
  }
  return out as unknown as Settings
}

// ---- audit ----

export async function audit(
  db: DB,
  actor: { id: number } | null,
  e: { action: string; entity: string; entityId?: string | number | null; storeId?: number | null; before?: unknown; after?: unknown; reason?: string | null },
) {
  await db.insert(schema.auditLog).values(auditRow(actor, e))
}

export function auditRow(
  actor: { id: number } | null,
  e: { action: string; entity: string; entityId?: string | number | null; storeId?: number | null; before?: unknown; after?: unknown; reason?: string | null },
) {
  return {
    actorId: actor?.id ?? null,
    storeId: e.storeId ?? null,
    action: e.action,
    entity: e.entity,
    entityId: e.entityId == null ? null : String(e.entityId),
    before: e.before ?? null,
    after: e.after ?? null,
    reason: e.reason ?? null,
    at: Date.now(),
  }
}

// ---- stores & access ----

/** Active stores. Headquarters isn't a store for scheduling, tablets, regionals or teams, so it's left out. */
/** A report's shop selection (`storeIds=1,2,3`, Dec 17, 2026): blank means all. It only ever narrows the shops the
 *  viewer already may see; ids that aren't among them are ignored. */
export function pickStores<T extends { id: number }>(stores: T[], q: string | undefined): T[] {
  const picked = new Set((q ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0))
  return picked.size ? stores.filter((s) => picked.has(s.id)) : stores
}

export async function allStores(db: DB) {
  return db.select().from(schema.stores).where(and(eq(schema.stores.active, true), eq(schema.stores.kind, 'store'))).orderBy(schema.stores.name)
}

export async function storeById(db: DB, id: number) {
  const s = await db.query.stores.findFirst({ where: eq(schema.stores.id, id) })
  if (!s) fail(404, 'Store not found.')
  return s
}

export async function myManagedStoreIds(db: DB, user: CurrentUser): Promise<number[]> {
  const stores = await allStores(db)
  return managedStoreIds(user, stores.map((s) => s.id))
}

export function requireManager(user: CurrentUser, storeId: number) {
  if (!canManageStore(user, storeId)) fail(403, "You don't have access to that store.")
}

/** The store manager's day-to-day work, which a covering Assistant Manager may also do (docs/covering.md). */
export function requireStoreWork(user: CurrentUser, storeId: number) {
  if (!canWorkStore(user, storeId)) fail(403, "You don't have access to that store.")
}

/** People a covering Assistant Manager doesn't act on: themselves and the store's managers. Empty for managers and above. */
export async function coveringOff(db: DB, user: CurrentUser, storeId: number): Promise<Set<number>> {
  if (canManageStore(user, storeId) || user.coverStoreId !== storeId) return new Set()
  const managers = await db.select({ id: schema.users.id }).from(schema.users).where(and(eq(schema.users.storeId, storeId), eq(schema.users.access, 'manager')))
  return new Set([user.id, ...managers.map((m) => m.id)])
}

/** A covering Assistant Manager can't decide things about themselves or the store manager (docs/covering.md §4). */
export async function requireNotCoveringFor(db: DB, user: CurrentUser, storeId: number, personIds: (number | null | undefined)[]) {
  const off = await coveringOff(db, user, storeId)
  if (personIds.some((id) => id != null && off.has(id))) fail(403, 'Your store manager or regional manager handles this one.')
}

export function requireAccess(user: CurrentUser, ...levels: CurrentUser['access'][]) {
  if (!levels.includes(user.access)) fail(403, "You don't have access to that.")
}

/** People by id. Split into groups of 90 because D1 allows at most 100 values in one query. */
export async function usersByIds(db: DB, ids: number[]) {
  const unique = [...new Set(ids)]
  if (unique.length === 0) return []
  const parts: number[][] = []
  for (let i = 0; i < unique.length; i += 90) parts.push(unique.slice(i, i + 90))
  return (await Promise.all(parts.map((part) => db.select().from(schema.users).where(inArray(schema.users.id, part))))).flat()
}

export function displayName(u: { firstName: string; lastName: string }) {
  return `${u.firstName} ${u.lastName}`
}

export function intParam(v: string | undefined, name = 'id'): number {
  const n = Number(v)
  if (!Number.isInteger(n) || n <= 0) fail(400, `Invalid ${name}.`)
  return n
}

export async function body<T = Record<string, unknown>>(c: Ctx): Promise<T> {
  try {
    return (await c.req.json()) as T
  } catch {
    fail(400, 'Invalid request body.')
  }
}
