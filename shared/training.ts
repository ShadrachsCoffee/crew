/**
 * Training tracker for Trainees (docs/training.md, decided by Dustin, Dec 16, 2026), from the shops' training packet.
 * Crew keeps only progress: which training shifts are done, test results (Passed / Retake, never answers), the
 * Phase I evaluation and the Phase II decision. No recipes or study material live here.
 */
import { daysBetween } from './dates'

export type TrainingKind = 'shift' | 'test' | 'phase1' | 'phase2'
export type TrainingResult = 'done' | 'passed' | 'retake' | 'not_yet' | 'ready' | 'not_fit'

export interface TrainingEntry {
  id: number
  kind: TrainingKind
  item: string // shift: hot_bar_1…; test: hot_bar, middle, customer_service, comprehensive, critical_thinking; phases: 'phase1' / 'phase2'
  result: TrainingResult
  date: string
}

/** Phase I training shifts, in the packet's groups. Training can start with Hot Bar or Middle; customer service is last. */
export const SHIFT_GROUPS = [
  { key: 'hot_bar', label: 'Hot Bar', count: 3 },
  { key: 'middle', label: 'Middle', count: 3 },
  { key: 'customer_service', label: 'Customer service', count: 2 },
] as const
export type ShiftGroup = (typeof SHIFT_GROUPS)[number]['key']

export const SHIFT_ITEMS: { item: string; group: ShiftGroup; label: string }[] = SHIFT_GROUPS.flatMap((g) =>
  Array.from({ length: g.count }, (_, i) => ({ item: `${g.key}_${i + 1}`, group: g.key, label: `${g.label} ${i + 1}` })),
)
export const TOTAL_SHIFTS = SHIFT_ITEMS.length // 8

export const TESTS = [
  { item: 'hot_bar', label: 'Hot Bar test' },
  { item: 'middle', label: 'Middle test' },
  { item: 'customer_service', label: 'Customer service test' },
  { item: 'comprehensive', label: 'Comprehensive test' },
  { item: 'critical_thinking', label: 'Critical thinking test' },
] as const
export const PHASE1_TESTS = ['hot_bar', 'middle', 'customer_service', 'comprehensive']

/** Phase II: 2–6 weeks; the critical-thinking test 4–8 shifts after Phase I (the packet). */
export const PHASE2_WEEKS = { min: 2, max: 6 }
export const CRITICAL_AFTER_SHIFTS = { min: 4, max: 8 }
/** Whoever recorded an entry can remove it for this long (like reviews and coaching notes). */
export const TRAINING_UNDO_DAYS = 7

export const itemLabel = (kind: TrainingKind, item: string): string =>
  kind === 'shift'
    ? `${SHIFT_ITEMS.find((s) => s.item === item)?.label ?? item} training shift`
    : kind === 'test'
      ? (TESTS.find((t) => t.item === item)?.label ?? item)
      : kind === 'phase1'
        ? 'Phase I evaluation'
        : 'Phase II decision'

export const RESULT_LABEL: Record<TrainingResult, string> = {
  done: 'Done',
  passed: 'Passed',
  retake: 'Retake',
  not_yet: 'Not yet',
  ready: 'Ready for Barista',
  not_fit: 'Not a fit',
}

export interface TrainingStatus {
  phase: 1 | 2 | 3 | 'not_fit'
  startedOn: string | null // first training shift
  shiftsDone: string[]
  testsPassed: string[]
  retakes: Record<string, number>
  phase1On: string | null
  phase2On: string | null
  /** Phase II: weeks since Phase I and shifts worked since (from the schedule). */
  weeksInPhase2: number | null
  shiftsSincePhase1: number | null
  next: string[] // plain steps, e.g. "Middle 3", "Middle test"
  flags: string[] // what needs a look, e.g. "Over 6 weeks in Phase II"
}

const passed = (es: TrainingEntry[], item: string) => es.some((e) => e.kind === 'test' && e.item === item && e.result === 'passed')
const groupDone = (done: string[], g: ShiftGroup) => SHIFT_ITEMS.filter((s) => s.group === g).every((s) => done.includes(s.item))

export function trainingStatus(entries: TrainingEntry[], today: string, shiftsSincePhase1 = 0): TrainingStatus {
  const es = [...entries].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
  const shiftsDone = SHIFT_ITEMS.map((s) => s.item).filter((i) => es.some((e) => e.kind === 'shift' && e.item === i))
  const testsPassed = TESTS.map((t) => t.item as string).filter((i) => passed(es, i))
  const retakes: Record<string, number> = {}
  for (const e of es) if (e.kind === 'test' && e.result === 'retake') retakes[e.item] = (retakes[e.item] ?? 0) + 1
  const phase1On = es.find((e) => e.kind === 'phase1' && e.result === 'passed')?.date ?? null
  const decision = [...es].reverse().find((e) => e.kind === 'phase2')
  const phase2On = decision?.result === 'ready' ? decision.date : null
  const startedOn = es.find((e) => e.kind === 'shift')?.date ?? null
  const phase: TrainingStatus['phase'] = decision?.result === 'not_fit' ? 'not_fit' : phase2On ? 3 : phase1On ? 2 : 1

  const next: string[] = []
  const flags: string[] = []
  if (phase === 1) {
    for (const g of SHIFT_GROUPS) {
      const left = SHIFT_ITEMS.filter((s) => s.group === g.key && !shiftsDone.includes(s.item))
      // Customer service shifts come last: offer them once Hot Bar and Middle shifts are done.
      if (g.key === 'customer_service' && !(groupDone(shiftsDone, 'hot_bar') && groupDone(shiftsDone, 'middle'))) continue
      if (left.length) next.push(left[0].label)
      else if (!testsPassed.includes(g.key)) next.push(`${g.label} test`)
    }
    if (shiftsDone.length === TOTAL_SHIFTS && !testsPassed.includes('comprehensive')) next.push('Comprehensive test')
    if (shiftsDone.length === TOTAL_SHIFTS && PHASE1_TESTS.every((t) => testsPassed.includes(t))) next.push('Phase I evaluation')
  } else if (phase === 2) {
    if (!testsPassed.includes('critical_thinking')) next.push(shiftsSincePhase1 >= CRITICAL_AFTER_SHIFTS.min ? 'Critical thinking test' : `Critical thinking test after ${CRITICAL_AFTER_SHIFTS.min}–${CRITICAL_AFTER_SHIFTS.max} shifts`)
    else next.push('Phase II decision')
  }
  const weeksInPhase2 = phase === 2 && phase1On ? Math.floor(daysBetween(phase1On, today) / 7) : null
  if (phase === 2 && phase1On) {
    if (daysBetween(phase1On, today) > PHASE2_WEEKS.max * 7) flags.push(`Over ${PHASE2_WEEKS.max} weeks in Phase II`)
    if (!testsPassed.includes('critical_thinking') && shiftsSincePhase1 > CRITICAL_AFTER_SHIFTS.max) flags.push(`${shiftsSincePhase1} shifts since Phase I without the critical thinking test`)
  }
  for (const [item, n] of Object.entries(retakes)) if (n >= 2 && !testsPassed.includes(item)) flags.push(`${TESTS.find((t) => t.item === item)?.label ?? item}: ${n} retakes`)
  return { phase, startedOn, shiftsDone, testsPassed, retakes, phase1On, phase2On, weeksInPhase2, shiftsSincePhase1: phase === 2 ? shiftsSincePhase1 : null, next, flags }
}

/** Why a new entry can't be recorded yet, or null when it's fine. */
export function entryProblem(entries: TrainingEntry[], e: { kind: TrainingKind; item: string; result: TrainingResult }): string | null {
  const s = trainingStatus(entries, '9999-12-31')
  if (s.phase === 'not_fit') return 'Training was closed as not a fit.'
  if (s.phase === 3) return 'Training is finished.'
  if (e.kind === 'shift') {
    const it = SHIFT_ITEMS.find((x) => x.item === e.item)
    if (!it || e.result !== 'done') return 'Pick a training shift.'
    if (s.phase !== 1) return 'Phase I is already passed.'
    if (s.shiftsDone.includes(e.item)) return `${it.label} is already logged.`
    if (it.group === 'customer_service' && !(groupDone(s.shiftsDone, 'hot_bar') && groupDone(s.shiftsDone, 'middle'))) return 'Customer service shifts come after the Hot Bar and Middle training shifts.'
    return null
  }
  if (e.kind === 'test') {
    if (!TESTS.some((t) => t.item === e.item) || !['passed', 'retake'].includes(e.result)) return 'Pick a test and a result.'
    if (s.testsPassed.includes(e.item)) return 'That test is already passed.'
    if (e.item === 'critical_thinking') return s.phase === 2 ? null : 'The critical thinking test comes after Phase I.'
    if (s.phase !== 1) return 'Phase I is already passed.'
    if (e.item === 'comprehensive') return s.shiftsDone.length === TOTAL_SHIFTS ? null : 'The comprehensive test comes after all 8 training shifts.'
    const g = SHIFT_GROUPS.find((x) => x.key === e.item)!
    return groupDone(s.shiftsDone, g.key) ? null : `The ${g.label} test comes after the ${g.label} training shifts.`
  }
  if (e.kind === 'phase1') {
    if (!['passed', 'not_yet'].includes(e.result)) return 'Pick Passed or Not yet.'
    if (s.phase !== 1) return 'Phase I is already passed.'
    if (s.shiftsDone.length < TOTAL_SHIFTS) return 'Log all 8 training shifts first.'
    if (!PHASE1_TESTS.every((t) => s.testsPassed.includes(t))) return 'All four Phase I tests need to be passed first.'
    return null
  }
  if (e.kind === 'phase2') {
    if (!['ready', 'not_fit'].includes(e.result)) return 'Pick Ready for Barista or Not a fit.'
    if (s.phase !== 2) return 'Phase I needs to be passed first.'
    if (e.result === 'ready' && !s.testsPassed.includes('critical_thinking')) return 'The critical thinking test needs to be passed first.'
    return null
  }
  return 'Unknown entry.'
}
