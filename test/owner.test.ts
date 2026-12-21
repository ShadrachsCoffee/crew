import { describe, expect, it } from 'vitest'
import { ownerMayRead, ownerMayWrite } from '../worker/src/lib/owner'

// The owner (docs/owner.md): read-only, off the shop day-to-day pages, with a few things he may change.
describe('owner guard', () => {
  it('keeps him off schedules, time off, timesheets, payroll and orders', () => {
    for (const p of ['/schedule', '/schedule/week', '/time-off', '/timesheets/store', '/attendance', '/payroll', '/orders/report', '/transfers', '/hq/week', '/dashboard', '/admin/settings']) expect(ownerMayRead(p), p).toBe(false)
  })
  it('lets him read reports, people, shops, evaluations and the bonus', () => {
    for (const p of ['/reports/grades', '/reports/owner', '/people/12', '/people/search', '/team', '/evaluations', '/bonus', '/store-data/summary', '/me']) expect(ownerMayRead(p), p).toBe(true)
  })
  it('lets him do evaluations, change the bonus rules, choose verses and log printouts', () => {
    expect(ownerMayWrite('POST', '/evaluations')).toBe(true)
    expect(ownerMayWrite('PUT', '/evaluations/4')).toBe(true)
    expect(ownerMayWrite('PUT', '/bonus/settings')).toBe(true)
    expect(ownerMayWrite('PUT', '/owner/targets')).toBe(true)
    expect(ownerMayWrite('POST', '/owner/targets')).toBe(false)
    expect(ownerMayWrite('POST', '/owner/thanks')).toBe(true)
    expect(ownerMayWrite('PUT', '/verses/2026-12-21')).toBe(true)
    expect(ownerMayWrite('POST', '/reports/printed')).toBe(true)
    expect(ownerMayWrite('POST', '/people/12/printed')).toBe(true)
  })
  it('changes nothing else', () => {
    expect(ownerMayWrite('PATCH', '/team/12')).toBe(false)
    expect(ownerMayWrite('POST', '/people/12/reviews')).toBe(false)
    expect(ownerMayWrite('POST', '/people/12/coaching')).toBe(false)
    expect(ownerMayWrite('PUT', '/bonus/shop/12/labor')).toBe(false)
    expect(ownerMayWrite('POST', '/bonus/shop/12/fines')).toBe(false)
    expect(ownerMayWrite('DELETE', '/evaluations/4')).toBe(false)
    expect(ownerMayWrite('POST', '/raises/3/decide')).toBe(false)
    expect(ownerMayWrite('PUT', '/admin/settings')).toBe(false)
  })
})
