// Team records (docs/team-records.md): reviews, coaching notes, the new-hire checklist.

export const RATING_LABEL: Record<number, string> = { 1: 'Needs work', 2: 'Getting there', 3: 'Solid', 4: 'Standout' }
export const RATINGS = [1, 2, 3, 4] as const
export const DEFAULT_REVIEW_AREAS = ['Speed', 'Quality', 'Teamwork', 'Reliability']

/** The author can correct a review or coaching note for this many days. */
export const EDIT_DAYS = 7
export const NEW_HIRE_DAYS = 30
export const TEXT_MAX = 2000

export type CoachingKind = 'coaching' | 'verbal_warning' | 'written_warning'
export const COACHING_KINDS: CoachingKind[] = ['coaching', 'verbal_warning', 'written_warning']
export const COACHING_LABEL: Record<CoachingKind, string> = { coaching: 'Coaching', verbal_warning: 'Verbal warning', written_warning: 'Written warning' }

export interface ReviewInput {
  date: string
  ratings: Record<string, number>
  strengths: string
  workOn: string
  goals?: string | null
  note?: string | null
}

const clean = (s: unknown) => (typeof s === 'string' ? s.trim() : '')

/** The first problem with a review, or null. Every area needs a 1–4 rating. */
export function reviewProblem(r: ReviewInput, areas: string[], today: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date ?? '')) return 'Pick the date of the review.'
  if (r.date > today) return "The review date can't be in the future."
  for (const a of areas) {
    const v = r.ratings?.[a]
    if (!RATINGS.includes(v as 1)) return `Rate ${a}.`
  }
  if (!clean(r.strengths)) return 'Write their strengths.'
  if (!clean(r.workOn)) return 'Write what they should work on.'
  for (const s of [r.strengths, r.workOn, r.goals, r.note]) if (clean(s).length > TEXT_MAX) return `Keep each part under ${TEXT_MAX} characters.`
  return null
}

export interface CoachingInput {
  kind: CoachingKind
  date: string
  what: string
  agreed: string
  checkInOn?: string | null
}

export function coachingProblem(n: CoachingInput, today: string): string | null {
  if (!COACHING_KINDS.includes(n.kind)) return 'Pick Coaching, Verbal warning or Written warning.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(n.date ?? '')) return 'Pick the date of the conversation.'
  if (n.date > today) return "The date can't be in the future."
  if (!clean(n.what)) return 'Write what happened.'
  if (!clean(n.agreed)) return 'Write what was agreed.'
  if (clean(n.what).length > TEXT_MAX || clean(n.agreed).length > TEXT_MAX) return `Keep each part under ${TEXT_MAX} characters.`
  if (n.checkInOn && (!/^\d{4}-\d{2}-\d{2}$/.test(n.checkInOn) || n.checkInOn <= today)) return 'Pick a check-in date after today.'
  return null
}

/** Only the author, within EDIT_DAYS of writing it. */
export function canCorrect(row: { createdBy: number; createdAt: number }, viewerId: number, now: number): boolean {
  return row.createdBy === viewerId && now - row.createdAt <= EDIT_DAYS * 86_400_000
}

/** Average rating, one decimal, or null with no ratings. */
export function averageRating(ratings: Record<string, number>): number | null {
  const v = Object.values(ratings).filter((x) => RATINGS.includes(x as 1))
  return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null
}

export interface ChecklistInput {
  hireDate: string | null
  today: string
  signedIn: boolean
  availabilitySet: boolean
  preferencesSet: boolean
  firstShift: boolean
  /** null when they have no first check-in (not a Trainee) */
  firstCheckInDone: boolean | null
}

export interface ChecklistItem {
  key: string
  label: string
  done: boolean
}

/** The new-hire checklist for someone hired in the last NEW_HIRE_DAYS, or null. */
export function newHireChecklist(c: ChecklistInput): ChecklistItem[] | null {
  if (!c.hireDate || c.hireDate > c.today) return c.hireDate && c.hireDate > c.today ? items(c) : null
  const days = Math.round((Date.parse(c.today) - Date.parse(c.hireDate)) / 86_400_000)
  return days <= NEW_HIRE_DAYS ? items(c) : null
}

function items(c: ChecklistInput): ChecklistItem[] {
  const out: ChecklistItem[] = [
    { key: 'signed_in', label: 'Signed in to Crew', done: c.signedIn },
    { key: 'availability', label: 'Availability set', done: c.availabilitySet },
    { key: 'preferences', label: 'Preferences set', done: c.preferencesSet },
    { key: 'first_shift', label: 'First shift scheduled', done: c.firstShift },
  ]
  if (c.firstCheckInDone != null) out.push({ key: 'check_in', label: 'First check-in done', done: c.firstCheckInDone })
  return out
}
