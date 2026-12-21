import { describe, expect, it } from 'vitest'
import { BIO_MAX, canEditProfile, canSeePhoto, canSeeProfile, cleanBio, decodePhoto, initials } from '../shared/profile'
import type { Actor } from '../shared/rules'

const actor = (a: Partial<Actor> & { id: number }): Actor => ({ access: 'crew', storeId: null, regionalStoreIds: [], ...a })
const crew = { id: 10, storeId: 1 }
const self = actor({ id: 10, storeId: 1 })
const coworker = actor({ id: 11, storeId: 1 })
const manager = actor({ id: 2, access: 'manager', storeId: 1 })
const otherManager = actor({ id: 3, access: 'manager', storeId: 2 })
const regional = actor({ id: 5, access: 'regional', regionalStoreIds: [1] })
const covering = actor({ id: 12, storeId: 1, coverStoreId: 1 })
const admin = actor({ id: 1, access: 'admin' })
const owner = actor({ id: 9, access: 'admin', owner: true })

describe('who sees a profile', () => {
  it('the person and the leaders over them; never coworkers', () => {
    expect(canSeeProfile(self, crew)).toBe(true)
    expect(canSeeProfile(manager, crew)).toBe(true)
    expect(canSeeProfile(regional, crew)).toBe(true)
    expect(canSeeProfile(admin, crew)).toBe(true)
    expect(canSeeProfile(owner, crew)).toBe(true)
    expect(canSeeProfile(coworker, crew)).toBe(false)
    expect(canSeeProfile(covering, crew)).toBe(false)
    expect(canSeeProfile(otherManager, crew)).toBe(false)
    expect(canSeeProfile(manager, { id: 20, storeId: null })).toBe(false)
  })
  it('the owner changes only his own', () => {
    expect(canEditProfile(owner, crew)).toBe(false)
    expect(canEditProfile(owner, { id: 9, storeId: 16 })).toBe(true)
    expect(canEditProfile(manager, crew)).toBe(true)
    expect(canEditProfile(self, crew)).toBe(true)
    expect(canEditProfile(coworker, crew)).toBe(false)
  })
})

describe('coworkers see photos, not bios', () => {
  it('same location or covering it', () => {
    expect(canSeePhoto(coworker, crew)).toBe(true)
    expect(canSeePhoto(covering, crew)).toBe(true)
    expect(canSeePhoto(actor({ id: 30, storeId: 2 }), crew)).toBe(false)
    expect(canSeePhoto(actor({ id: 31, storeId: null }), { id: 32, storeId: null })).toBe(false)
    expect(canSeeProfile(coworker, crew)).toBe(false)
    expect(canEditProfile(coworker, crew)).toBe(false)
  })
})

describe('bio', () => {
  it('trims, clears when blank, and has a limit', () => {
    expect(cleanBio('  Hi!  ')).toEqual({ bio: 'Hi!' })
    expect(cleanBio('   ')).toEqual({ bio: null })
    expect(cleanBio(null)).toEqual({ bio: null })
    expect(cleanBio('a\n\n\n\nb')).toEqual({ bio: 'a\n\nb' })
    expect(cleanBio('x'.repeat(BIO_MAX))).toEqual({ bio: 'x'.repeat(BIO_MAX) })
    expect('error' in cleanBio('x'.repeat(BIO_MAX + 1))).toBe(true)
  })
})

describe('photo', () => {
  const jpeg = (n: number) => btoa('\xff\xd8\xff' + ' '.repeat(n))
  it('takes a small JPEG, with or without the data: prefix', () => {
    expect('bytes' in decodePhoto(jpeg(500))).toBe(true)
    expect('bytes' in decodePhoto('data:image/jpeg;base64,' + jpeg(500))).toBe(true)
  })
  it('refuses other files, junk and anything too big', () => {
    expect('error' in decodePhoto(btoa('\x89PNG' + ' '.repeat(500)))).toBe(true)
    expect('error' in decodePhoto('not base64!')).toBe(true)
    expect('error' in decodePhoto('')).toBe(true)
    expect('error' in decodePhoto(jpeg(250_000))).toBe(true)
  })
})

describe('initials', () => {
  it('first and last', () => {
    expect(initials('Grayson Bell')).toBe('GB')
    expect(initials('Mary Ann Smith')).toBe('MS')
    expect(initials('Cher')).toBe('C')
    expect(initials('')).toBe('?')
  })
})
