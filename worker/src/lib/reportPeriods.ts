// Report periods (Dec 17, 2026): the dates every Reports tab runs on, checked the same way for each.
import { fail } from './core'
import { todayIn } from '../../../shared/dates'
import { USUAL_NAMES, type PeriodNames } from '../../../shared/ownerReport'
import { DEFAULT_PRESET, compareRange, parseRange, presetRange, rangeName, type DateRange } from '../../../shared/reportRange'

/** A report's period and the one it's compared with, from `from`/`to` and `cfrom`/`cto` (Dec 17, 2026). Blank: the
 *  report's usual period. Without compare dates, the same number of weeks just before. */
export function reportPeriods(q: (k: string) => string | undefined, today = todayIn('America/Chicago')): { range?: DateRange; compare?: DateRange; names: PeriodNames } {
  try {
    const range = parseRange(q('from'), q('to'), today)
    if (!range) return { names: USUAL_NAMES }
    const compare = parseRange(q('cfrom'), q('cto'), today) ?? compareRange('previous', 'custom', range)
    return { range, compare, names: { now: rangeName(range), before: rangeName(compare) } }
  } catch (e) {
    return fail(400, (e as Error).message)
  }
}

/** The same, always with both periods: the usual last 13 weeks and the 13 before when no dates were sent. */
export function reportPeriodsOrUsual(q: (k: string) => string | undefined, today = todayIn('America/Chicago')): { range: DateRange; compare: DateRange; names: PeriodNames } {
  const p = reportPeriods(q, today)
  if (p.range && p.compare) return { range: p.range, compare: p.compare, names: p.names }
  const range = presetRange(DEFAULT_PRESET, today)
  const compare = compareRange('previous', DEFAULT_PRESET, range)
  return { range, compare, names: { now: rangeName(range), before: rangeName(compare) } }
}
