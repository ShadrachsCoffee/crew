// Shops tab: call-outs and swaps by weekday and by open / mid / close (requested by Dustin, Dec 17, 2026).
// Rules in shared/reportRecs.ts (callouts, worstDay).
import { WEEKDAYS } from '../../../shared/constants'
import type { CalloutRow, DayPart } from '../../../shared/reportRecs'
import { useApi } from '../lib/api'
import { Panel, cx } from '../ui/kit'
import { Note, Table } from './LaborReport'

interface Shop {
  storeId: number
  store: string
  rows: CalloutRow[]
  parts: { part: DayPart; shifts: number; noClockIn: number; late: number; swaps: number }[]
  worst: number | null
}
const PART: Record<DayPart, string> = { open: 'Opens', mid: 'Mids', close: 'Closes' }
const rate = (n: number, of: number) => (of ? `${Math.round((n / of) * 1000) / 10}%` : '—')

export function CalloutsPanel({ storeIds = [], query }: { storeIds?: number[]; query?: string }) {
  const q = useApi<{ names: { now: string }; shops: Shop[] }>(`/reports/callouts?${storeIds.length ? `storeIds=${storeIds.join(',')}&` : ''}${query ?? ''}`)
  const d = q.data
  if (!d || !d.shops.length) return null
  const cell = (n: number, of: number, flag = false) => (
    <span className={cx(flag && 'font-medium text-accent')}>
      {n}
      <span className="block text-[11px] text-muted">{rate(n, of)}</span>
    </span>
  )
  return (
    <Panel title={`No clock-ins, late clock-ins and swaps · ${d.names.now}`} pad={false}>
      <Table
        head={['Shop', '', ...WEEKDAYS, ...(['open', 'mid', 'close'] as DayPart[]).map((p) => PART[p])]}
        rows={d.shops.flatMap((s) => [
          [s.store, <span className="whitespace-nowrap">No clock-in</span>, ...s.rows.map((r) => cell(r.noClockIn, r.shifts, r.weekday === s.worst)), ...s.parts.map((p) => cell(p.noClockIn, p.shifts))],
          ['', 'Late', ...s.rows.map((r) => cell(r.late, r.shifts)), ...s.parts.map((p) => cell(p.late, p.shifts))],
          ['', 'Swaps', ...s.rows.map((r) => cell(r.swaps, r.shifts)), ...s.parts.map((p) => cell(p.swaps, p.shifts))],
        ])}
      />
      <Note>Per published shift on days with Touchpoint timecards; disregarded flags aren't counted. Opens start before 10 AM, mids before 2 PM, closes after. Red: a weekday with at least twice the shop's usual no clock-ins (3 or more).</Note>
    </Panel>
  )
}
