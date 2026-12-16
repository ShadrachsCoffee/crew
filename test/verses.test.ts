import { describe, expect, it } from 'vitest'
import { addDays } from '../shared/dates'
import { STARTER_VERSES, starterVerse, verseFor, verseProblems } from '../shared/verses'

describe('verse of the day', () => {
  it('rotates through the starter list one day at a time and repeats', () => {
    const n = STARTER_VERSES.length
    expect(starterVerse('2026-01-05')).toBe(STARTER_VERSES[0])
    expect(starterVerse('2026-01-06')).toBe(STARTER_VERSES[1])
    expect(starterVerse(addDays('2026-01-05', n))).toBe(STARTER_VERSES[0])
    expect(starterVerse('2025-12-31')).toBe(STARTER_VERSES[n - 5]) // before the start date too
  })

  it('neighbouring days get different verses', () => {
    const days = Array.from({ length: 30 }, (_, i) => starterVerse(addDays('2026-12-01', i)).reference)
    expect(new Set(days).size).toBe(30)
  })

  it("an admin's choice wins over the starter verse", () => {
    const chosen = new Map([['2026-12-25', { reference: 'Luke 2:11', text: 'For unto you is born this day in the city of David a Saviour, which is Christ the Lord.' }]])
    expect(verseFor('2026-12-25', chosen)).toMatchObject({ reference: 'Luke 2:11', chosen: true })
    expect(verseFor('2026-12-24', chosen)).toMatchObject({ chosen: false })
  })

  it('checks an admin verse', () => {
    expect(verseProblems({ reference: 'Psalm 23:1', text: 'The LORD is my shepherd; I shall not want.' })).toEqual([])
    expect(verseProblems({ reference: ' ', text: 'x' })).toEqual(['Add the reference, e.g. Psalm 118:24.'])
    expect(verseProblems({ reference: 'Psalm 1:1', text: '' })).toEqual(['Add the verse.'])
    expect(verseProblems({ reference: 'Psalm 1:1', text: 'x'.repeat(601) })).toHaveLength(1)
  })

  it('every starter verse is valid and unique', () => {
    for (const v of STARTER_VERSES) expect(verseProblems(v)).toEqual([])
    expect(new Set(STARTER_VERSES.map((v) => v.reference)).size).toBe(STARTER_VERSES.length)
  })
})
