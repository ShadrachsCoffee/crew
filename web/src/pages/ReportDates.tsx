// Report dates (requested by Dustin, Dec 17, 2026): the period every Reports tab runs on and the one it's compared
// with. Picked once and kept for every tab while the browser tab is open. Rules in shared/reportRange.ts.
import { useEffect, useState } from 'react'
import { COMPARE_LABEL, DEFAULT_PRESET, PRESET_LABEL, compareRange, parseRange, presetRange, rangeName, type CompareMode, type DateRange, type RangePreset } from '../../../shared/reportRange'
import { localToday } from '../lib/util'
import { Button, Input, cx } from '../ui/kit'

export interface DatesChoice {
  preset: RangePreset
  compare: CompareMode
  custom?: DateRange
  compareCustom?: DateRange
}

/** What the report pages get: the two periods, their names, and the query string for the API. */
export interface ReportDatesValue {
  range: DateRange
  compare: DateRange
  names: { now: string; before: string }
  /** `from=…&to=…&cfrom=…&cto=…` */
  query: string
}

const KEY = 'crew.reports.dates'
const saved = (): DatesChoice => {
  try {
    const d = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as DatesChoice | null
    if (d && d.preset in PRESET_LABEL && d.compare in COMPARE_LABEL) return d
  } catch {
    // ignore
  }
  return { preset: DEFAULT_PRESET, compare: 'previous' }
}

export function resolveDates(c: DatesChoice, today = localToday()): ReportDatesValue {
  const range = presetRange(c.preset, today, c.custom)
  const compare = compareRange(c.compare, c.preset, range, c.compareCustom)
  return {
    range,
    compare,
    names: { now: rangeName(range), before: rangeName(compare) },
    query: `from=${range.from}&to=${range.to}&cfrom=${compare.from}&cto=${compare.to}`,
  }
}

/** The chosen dates, shared by the Reports tabs (and kept for the browser tab). */
export function useReportDates() {
  const [choice, setChoice] = useState<DatesChoice>(saved)
  useEffect(() => sessionStorage.setItem(KEY, JSON.stringify(choice)), [choice])
  return { choice, setChoice, value: resolveDates(choice) }
}

/** The button that opens the date picker; shows the period. */
export function DatesButton({ choice, open, onToggle }: { choice: DatesChoice; open: boolean; onToggle: () => void }) {
  const v = resolveDates(choice)
  return (
    <Button icon="calendar" aria-expanded={open} onClick={onToggle}>
      {choice.preset === 'custom' ? v.names.now : PRESET_LABEL[choice.preset]} ▾
    </Button>
  )
}

const PRESETS: RangePreset[] = ['last-week', 'last-4', 'last-13', 'last-quarter', 'this-quarter', 'ytd', 'last-year', 'custom']
const COMPARES: CompareMode[] = ['previous', 'last-year', 'custom']

/** The picker: the period, what to compare it with, and both as dates. */
export function DatesPanel({ choice, onChange, note, paper }: { choice: DatesChoice; onChange: (c: DatesChoice) => void; note?: string; paper?: boolean }) {
  const v = resolveDates(choice)
  const today = localToday()
  const problem = (r: DateRange) => {
    try {
      parseRange(r.from, r.to, today)
      return null
    } catch (e) {
      return (e as Error).message
    }
  }
  const issue = problem(v.range) ?? problem(v.compare)
  // On the Owner report's printable page (always black on white) the picker uses plain paper colors.
  const chip = (on: boolean) =>
    cx('h-8 rounded-lg border px-2.5 text-[12.5px] font-medium transition-colors', paper ? (on ? 'border-[#b2292e] bg-[#b2292e]/10 text-black' : 'border-neutral-300 text-neutral-600 hover:text-black') : on ? 'border-accent bg-accent-wash text-ink' : 'border-line text-muted hover:text-ink')
  const dates = (r: DateRange, set: (r: DateRange) => void) => (
    <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
      <Input aria-label="From" type="date" className="w-40" max={today} value={r.from} onChange={(e) => e.target.value && set({ ...r, from: e.target.value })} />
      to
      <Input aria-label="To" type="date" className="w-40" max={today} value={r.to} onChange={(e) => e.target.value && set({ ...r, to: e.target.value })} />
    </div>
  )
  return (
    <div className={cx('mb-5 flex flex-col gap-3 rounded-xl border p-3 print:hidden', paper ? 'border-neutral-300 bg-white text-black' : 'border-line bg-surface')}>
      <div>
        <div className="mb-1.5 text-[12.5px] font-semibold">Period</div>
        <div className="flex flex-wrap gap-1.5">
          {PRESETS.map((p) => (
            <button key={p} type="button" className={chip(choice.preset === p)} onClick={() => onChange({ ...choice, preset: p, custom: p === 'custom' ? (choice.custom ?? v.range) : choice.custom })}>
              {PRESET_LABEL[p]}
            </button>
          ))}
        </div>
        {choice.preset === 'custom' && <div className="mt-2">{dates(choice.custom ?? v.range, (r) => onChange({ ...choice, custom: r }))}</div>}
      </div>
      <div>
        <div className="mb-1.5 text-[12.5px] font-semibold">Compare with</div>
        <div className="flex flex-wrap gap-1.5">
          {COMPARES.map((m) => (
            <button key={m} type="button" className={chip(choice.compare === m)} onClick={() => onChange({ ...choice, compare: m, compareCustom: m === 'custom' ? (choice.compareCustom ?? v.compare) : choice.compareCustom })}>
              {COMPARE_LABEL[m]}
            </button>
          ))}
        </div>
        {choice.compare === 'custom' && <div className="mt-2">{dates(choice.compareCustom ?? v.compare, (r) => onChange({ ...choice, compareCustom: r }))}</div>}
      </div>
      {issue && <p className="text-[12.5px] font-medium text-accent">{issue}</p>}
      <p className={cx('text-[12.5px]', paper ? 'text-neutral-600' : 'text-muted')}>
        <b className={paper ? 'text-black' : 'text-ink'}>{v.names.now}</b> compared with <b className={paper ? 'text-black' : 'text-ink'}>{v.names.before}</b>. A period of a year or less. Numbers show only where there's data: sales from when the Touchpoint feed started, schedules and timecards from when each shop started on Crew.
        {note ? ` ${note}` : ''}
      </p>
    </div>
  )
}

/** "What to do": up to 3 recommendations written from rules (shared/reportRecs.ts), always with their numbers. */
export function RecsPanel({ recs, period }: { recs: { store: string; text: string; alsoAt?: string[] }[]; period: string }) {
  return (
    <div className="mb-4 rounded-xl border border-line bg-surface p-4 break-inside-avoid">
      <div className="mb-1.5 text-[14px] font-semibold">What to do</div>
      {recs.length ? (
        <ol className="ml-5 list-decimal text-[13px] leading-relaxed">
          {recs.map((r, i) => (
            <li key={i}>
              <b>{r.store}:</b> {r.text}
              {r.alsoAt?.length ? <span className="text-muted"> Also at {r.alsoAt.join(', ')}.</span> : null}
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-[13px] text-muted">Nothing stands out for {period}.</p>
      )}
      <p className="mt-1.5 text-[11.5px] text-muted">Written by Crew from the numbers, not by AI; meant to start a conversation.</p>
    </div>
  )
}

/** The compare period's value under a number: "was 82%". */
export function Was({ v }: { v: string | null }) {
  return v == null ? null : <span className="block text-[11px] font-normal text-muted">was {v}</span>
}
