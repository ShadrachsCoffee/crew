// The owner (Dustin, Dec 21, 2026; docs/owner.md). He is checked as an admin everywhere (routes/auth.ts toCurrentUser),
// so he sees every shop, person, report and wage. This guard keeps him off the day-to-day shop pages and read-only
// except for what he was given: shop evaluations, the bonus rules, the weekly verse, and logging his printouts.
import type { MiddlewareHandler } from 'hono'
import type { AppEnv } from './core'

/** Shop day-to-day work the owner doesn't see at all (schedules, time off, timesheets, orders and the like). */
const OFF_LIMITS = [
  '/schedule',
  '/time-off',
  '/timesheets',
  '/attendance',
  '/payroll',
  '/pay-periods',
  '/devices',
  '/availability',
  '/admin-time',
  '/auto-schedule',
  '/orders',
  '/transfers',
  '/swaps',
  '/covers',
  '/import',
  '/hq',
  '/dashboard',
  '/admin',
]

/** What the owner may change. Everything else is read-only for him. */
export function ownerMayWrite(method: string, path: string): boolean {
  if (path === '/me/birthday') return true
  if (/^\/profile\/\d+\/(photo|bio)$/.test(path)) return true // his own only: routes/profile.ts checks canEditProfile
  if (path === '/evaluations' || /^\/evaluations\/\d+$/.test(path) || path === '/evaluations/printed') return method === 'POST' || method === 'PUT'
  if (path === '/bonus/settings') return method === 'PUT'
  if (path === '/owner/targets') return method === 'PUT' // yearly targets (docs/owner.md §5)
  if (path === '/owner/thanks' || path === '/owner/thanks/dismiss') return method === 'POST' // thank-you texts from Crew's number (docs/owner.md §5)
  if (path.startsWith('/verses/')) return true
  if (path.endsWith('/printed')) return method === 'POST'
  return false
}

export function ownerMayRead(path: string): boolean {
  return !OFF_LIMITS.some((p) => path === p || path.startsWith(p + '/') || path.startsWith(p + '?'))
}

export const ownerGuard: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = c.get('user')
  if (!user.owner) return next()
  const path = c.req.path.replace(/^\/api/, '')
  const read = c.req.method === 'GET' || c.req.method === 'HEAD'
  if (!ownerMayRead(path) && !(read && (path === '/admin/settings' || path === '/admin/stores'))) return c.json({ error: 'The owner view doesn’t include this page.' }, 403)
  if (!read && !ownerMayWrite(c.req.method, path)) return c.json({ error: 'The owner view is read-only here.' }, 403)
  return next()
}
