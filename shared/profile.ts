// Profiles (requested by Dustin, Dec 21, 2026; docs/profiles.md): a photo and a short bio for each person, so
// managers, regionals and the owner can put a face to a name. Seen by the person and the leaders who can open their
// page. Coworkers at the same location see each other's photo (not the bio; Dustin, Dec 21, 2026). The person sets their own; the leaders over them can add a photo taken at the shop, or
// change or remove one that isn't right.
import { canManageStore, type Actor } from './rules'

export const BIO_MAX = 300
/** The browser sends a square JPEG about 400 px wide; this leaves plenty of room. */
export const PHOTO_MAX_BYTES = 200_000
export const PHOTO_SIZE = 400

interface Person {
  id: number
  storeId: number | null
}

/** The person themself, admins and the owner, and the regional or store manager over their location. */
export function canSeeProfile(viewer: Actor, person: Person): boolean {
  if (viewer.id === person.id || viewer.access === 'admin') return true
  return person.storeId != null && canManageStore(viewer, person.storeId)
}

/**
 * Photos go a little further than bios (Dustin, Dec 21, 2026): coworkers at the same location, and an Assistant
 * Manager covering that shop, see each other's photo on the schedule. Bios stay with the leaders.
 */
export function canSeePhoto(viewer: Actor, person: Person): boolean {
  if (canSeeProfile(viewer, person)) return true
  if (person.storeId == null) return false
  return viewer.storeId === person.storeId || (viewer.coverStoreId != null && viewer.coverStoreId === person.storeId)
}

/** The same people, except the owner, who only changes his own (worker/src/lib/owner.ts keeps him read-only). */
export function canEditProfile(viewer: Actor, person: Person): boolean {
  if (viewer.id === person.id) return true
  if (viewer.owner) return false
  return canSeeProfile(viewer, person)
}

/** Trims the bio; returns an error to show, or the text to save (null clears it). */
export function cleanBio(text: string | null | undefined): { bio: string | null } | { error: string } {
  const t = (text ?? '').replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  if (!t) return { bio: null }
  if (t.length > BIO_MAX) return { error: `Keep it to ${BIO_MAX} characters (this is ${t.length}).` }
  return { bio: t }
}

/** Decodes a base64 JPEG from the browser and checks it really is one and isn't too big. */
export function decodePhoto(base64: unknown): { bytes: Uint8Array } | { error: string } {
  if (typeof base64 !== 'string' || !base64) return { error: 'Pick a photo.' }
  const clean = base64.replace(/^data:image\/jpeg;base64,/, '')
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) return { error: 'That photo couldn’t be read. Try another.' }
  if ((clean.length * 3) / 4 > PHOTO_MAX_BYTES) return { error: 'That photo is too large. Try another.' }
  let bin: string
  try {
    bin = atob(clean)
  } catch {
    return { error: 'That photo couldn’t be read. Try another.' }
  }
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  if (bytes.length < 100 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return { error: 'That photo couldn’t be read. Try another.' }
  return { bytes }
}

/** Initials for a person with no photo. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  return ((parts[0][0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1][0] ?? '') : '')).toUpperCase()
}
