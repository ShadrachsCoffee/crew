import { describe, expect, it } from 'vitest'
import { entryProblem, trainingStatus, type TrainingEntry, type TrainingKind, type TrainingResult } from '../shared/training'

let id = 0
const e = (kind: TrainingKind, item: string, result: TrainingResult, date = '2026-12-01'): TrainingEntry => ({ id: ++id, kind, item, result, date })
const shifts = (items: string[], date = '2026-12-01') => items.map((i) => e('shift', i, 'done', date))
const ALL_SHIFTS = ['hot_bar_1', 'hot_bar_2', 'hot_bar_3', 'middle_1', 'middle_2', 'middle_3', 'customer_service_1', 'customer_service_2']
const PHASE1_DONE = [
  ...shifts(ALL_SHIFTS),
  e('test', 'hot_bar', 'passed'),
  e('test', 'middle', 'passed'),
  e('test', 'customer_service', 'passed'),
  e('test', 'comprehensive', 'passed'),
  e('phase1', 'phase1', 'passed', '2026-12-02'),
]

describe('training status', () => {
  it('starts in Phase I with Hot Bar and Middle first; customer service waits', () => {
    const s = trainingStatus([], '2026-12-16')
    expect(s.phase).toBe(1)
    expect(s.next).toEqual(['Hot Bar 1', 'Middle 1'])
  })

  it('asks for a group test once its shifts are done', () => {
    const s = trainingStatus(shifts(['hot_bar_1', 'hot_bar_2', 'hot_bar_3', 'middle_1']), '2026-12-16')
    expect(s.next).toEqual(['Hot Bar test', 'Middle 2'])
    expect(s.startedOn).toBe('2026-12-01')
  })

  it('after all 8 shifts and 4 tests, the Phase I evaluation is next', () => {
    const s = trainingStatus(PHASE1_DONE.slice(0, -1), '2026-12-16')
    expect(s.next).toEqual(['Phase I evaluation'])
  })

  it('Phase II counts weeks and shifts and flags overdue', () => {
    const s = trainingStatus(PHASE1_DONE, '2026-12-16', 3)
    expect(s.phase).toBe(2)
    expect(s.weeksInPhase2).toBe(2)
    expect(s.next).toEqual(['Critical thinking test after 4–8 shifts'])
    expect(s.flags).toEqual([])
    const late = trainingStatus(PHASE1_DONE, '2027-01-20', 10)
    expect(late.next).toEqual(['Critical thinking test'])
    expect(late.flags).toEqual(['Over 6 weeks in Phase II', '10 shifts since Phase I without the critical thinking test'])
  })

  it('flags repeated retakes', () => {
    const s = trainingStatus([...shifts(['hot_bar_1', 'hot_bar_2', 'hot_bar_3']), e('test', 'hot_bar', 'retake'), e('test', 'hot_bar', 'retake')], '2026-12-16')
    expect(s.retakes.hot_bar).toBe(2)
    expect(s.flags).toEqual(['Hot Bar test: 2 retakes'])
  })

  it('ready for Barista finishes training; not a fit closes it', () => {
    const ready = [...PHASE1_DONE, e('test', 'critical_thinking', 'passed', '2026-12-14'), e('phase2', 'phase2', 'ready', '2026-12-14')]
    expect(trainingStatus(ready, '2026-12-16')).toMatchObject({ phase: 3, phase2On: '2026-12-14', next: [] })
    expect(trainingStatus([...PHASE1_DONE, e('phase2', 'phase2', 'not_fit')], '2026-12-16').phase).toBe('not_fit')
  })
})

describe('what can be recorded', () => {
  it('a test needs its shifts first; the same shift only once', () => {
    expect(entryProblem([], { kind: 'test', item: 'hot_bar', result: 'passed' })).toBe('The Hot Bar test comes after the Hot Bar training shifts.')
    expect(entryProblem(shifts(['middle_1']), { kind: 'shift', item: 'middle_1', result: 'done' })).toBe('Middle 1 is already logged.')
    expect(entryProblem([], { kind: 'shift', item: 'middle_1', result: 'done' })).toBeNull()
    expect(entryProblem(shifts(['hot_bar_1', 'hot_bar_2', 'hot_bar_3']), { kind: 'shift', item: 'customer_service_1', result: 'done' })).toBe('Customer service shifts come after the Hot Bar and Middle training shifts.')
  })

  it('comprehensive after all 8; Phase I needs all four tests', () => {
    expect(entryProblem(shifts(ALL_SHIFTS.slice(0, 7)), { kind: 'test', item: 'comprehensive', result: 'passed' })).toBe('The comprehensive test comes after all 8 training shifts.')
    expect(entryProblem(shifts(ALL_SHIFTS), { kind: 'phase1', item: 'phase1', result: 'passed' })).toBe('All four Phase I tests need to be passed first.')
    expect(entryProblem(PHASE1_DONE.slice(0, -1), { kind: 'phase1', item: 'phase1', result: 'passed' })).toBeNull()
  })

  it('critical thinking only in Phase II; ready needs it passed', () => {
    expect(entryProblem([], { kind: 'test', item: 'critical_thinking', result: 'passed' })).toBe('The critical thinking test comes after Phase I.')
    expect(entryProblem(PHASE1_DONE, { kind: 'phase2', item: 'phase2', result: 'ready' })).toBe('The critical thinking test needs to be passed first.')
    expect(entryProblem(PHASE1_DONE, { kind: 'phase2', item: 'phase2', result: 'not_fit' })).toBeNull()
    expect(entryProblem([...PHASE1_DONE, e('test', 'critical_thinking', 'passed')], { kind: 'phase2', item: 'phase2', result: 'ready' })).toBeNull()
  })

  it('nothing after training is finished', () => {
    const done = [...PHASE1_DONE, e('test', 'critical_thinking', 'passed'), e('phase2', 'phase2', 'ready')]
    expect(entryProblem(done, { kind: 'test', item: 'critical_thinking', result: 'passed' })).toBe('Training is finished.')
  })
})
