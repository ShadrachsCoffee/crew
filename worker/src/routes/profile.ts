import { Hono } from 'hono'
import { eq, isNotNull } from 'drizzle-orm'
import * as schema from '../db/schema'
import { audit, body, displayName, fail, intParam, type AppEnv, type CurrentUser, type DB } from '../lib/core'
import { canEditProfile, canSeePhoto, canSeeProfile, cleanBio, decodePhoto } from '../../../shared/profile'

/**
 * Profiles (requested by Dustin, Dec 21, 2026; docs/profiles.md): a photo and a short bio. The person sets their own;
 * the leaders over them (store manager, regional, admins) can see them and add, change or remove them. The owner sees
 * everyone's and changes only his own. Coworkers never see them.
 */
export const profileRoutes = new Hono<AppEnv>()

async function personFor(db: DB, viewer: CurrentUser, id: number, edit = false, photoOnly = false) {
  const u = await db.query.users.findFirst({ where: eq(schema.users.id, id) })
  if (!u || !(photoOnly ? canSeePhoto(viewer, u) : canSeeProfile(viewer, u))) fail(404, 'Person not found.')
  if (edit && !canEditProfile(viewer, u)) fail(403, 'You can’t change this profile.')
  return u
}

/** When each photo the viewer may see last changed (coworkers' too), so pictures can be shown next to names anywhere in Crew. */
profileRoutes.get('/photos', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const rows = await db.select({ id: schema.users.id, storeId: schema.users.storeId, photoAt: schema.users.photoAt }).from(schema.users).where(isNotNull(schema.users.photoAt))
  const out: Record<number, number> = {}
  for (const r of rows) if (r.photoAt != null && canSeePhoto(user, r)) out[r.id] = r.photoAt
  return c.json(out)
})

profileRoutes.get('/:id', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const u = await personFor(db, user, intParam(c.req.param('id')))
  return c.json({ id: u.id, name: displayName(u), bio: u.bio, photoAt: u.photoAt, canEdit: canEditProfile(user, u), self: u.id === user.id })
})

profileRoutes.get('/:id/photo', async (c) => {
  const db = c.get('db')
  const u = await personFor(db, c.get('user'), intParam(c.req.param('id')), false, true)
  const p = await db.query.userPhotos.findFirst({ where: eq(schema.userPhotos.userId, u.id) })
  if (!p) fail(404, 'No photo.')
  const bin = atob(p.data)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  // The page asks for ?v=<photoAt>, so a new photo is a new address and this one can be kept.
  return new Response(bytes, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=31536000, immutable' } })
})

profileRoutes.put('/:id/photo', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const u = await personFor(db, user, intParam(c.req.param('id')), true)
  const b = await body<{ data: string }>(c)
  const photo = decodePhoto(b.data)
  if ('error' in photo) fail(422, photo.error)
  const now = Date.now()
  const data = b.data.replace(/^data:image\/jpeg;base64,/, '')
  await db.insert(schema.userPhotos).values({ userId: u.id, data, updatedAt: now, updatedBy: user.id }).onConflictDoUpdate({ target: schema.userPhotos.userId, set: { data, updatedAt: now, updatedBy: user.id } })
  await db.update(schema.users).set({ photoAt: now }).where(eq(schema.users.id, u.id))
  await audit(db, user, { action: 'update', entity: 'user', entityId: u.id, storeId: u.storeId, before: { photo: u.photoAt ? 'yes' : 'none' }, after: { photo: u.photoAt ? 'changed' : 'added' } })
  return c.json({ photoAt: now })
})

profileRoutes.delete('/:id/photo', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const u = await personFor(db, user, intParam(c.req.param('id')), true)
  if (!u.photoAt) return c.json({ photoAt: null })
  await db.delete(schema.userPhotos).where(eq(schema.userPhotos.userId, u.id))
  await db.update(schema.users).set({ photoAt: null }).where(eq(schema.users.id, u.id))
  await audit(db, user, { action: 'update', entity: 'user', entityId: u.id, storeId: u.storeId, before: { photo: 'yes' }, after: { photo: 'removed' } })
  return c.json({ photoAt: null })
})

profileRoutes.put('/:id/bio', async (c) => {
  const db = c.get('db')
  const user = c.get('user')
  const u = await personFor(db, user, intParam(c.req.param('id')), true)
  const b = await body<{ bio: string | null }>(c)
  const r = cleanBio(b.bio)
  if ('error' in r) fail(422, r.error)
  if (r.bio !== u.bio) {
    await db.update(schema.users).set({ bio: r.bio }).where(eq(schema.users.id, u.id))
    await audit(db, user, { action: 'update', entity: 'user', entityId: u.id, storeId: u.storeId, before: { bio: u.bio }, after: { bio: r.bio } })
  }
  return c.json({ bio: r.bio })
})
