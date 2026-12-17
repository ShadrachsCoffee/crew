import { describe, expect, it } from 'vitest'
import { addDays } from '../shared/dates'
import { STARTER_VERSES, starterVerse, verseFor, verseProblems } from '../shared/verses'

describe('weekly verse', () => {
  it('the same verse all week, the next one the following week', () => {
    expect(starterVerse('2026-01-05')).toBe(STARTER_VERSES[0])
    expect(starterVerse('2026-01-10')).toBe(STARTER_VERSES[0]) // Saturday, same week
    expect(starterVerse('2026-01-12')).toBe(STARTER_VERSES[1])
  })

  it('rotates through the list and repeats; works before the start date', () => {
    const n = STARTER_VERSES.length
    expect(starterVerse(addDays('2026-01-05', n * 7))).toBe(STARTER_VERSES[0])
    expect(starterVerse('2025-12-31')).toBe(STARTER_VERSES[n - 1])
  })

  it('neighbouring weeks get different verses', () => {
    const weeks = Array.from({ length: 30 }, (_, i) => starterVerse(addDays('2026-12-14', i * 7)).reference)
    expect(new Set(weeks).size).toBe(30)
  })

  it("an admin's choice for the week wins on every day of it", () => {
    const chosen = new Map([['2026-12-21', { reference: 'Luke 2:11', text: 'For unto you is born this day in the city of David a Saviour, which is Christ the Lord.' }]])
    expect(verseFor('2026-12-21', chosen)).toMatchObject({ reference: 'Luke 2:11', chosen: true })
    expect(verseFor('2026-12-25', chosen)).toMatchObject({ reference: 'Luke 2:11', chosen: true })
    expect(verseFor('2026-12-28', chosen)).toMatchObject({ chosen: false })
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
