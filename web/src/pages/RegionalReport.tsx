// Regional manager report (requested by Dustin, Dec 21, 2026; docs/owner.md §4): one row per regional manager for the
// chosen period, compared with the one before. Admins and the owner only (the server checks); regionals never see it.
// Rules in shared/regionalStats.ts.
import { useApi } from '../lib/api'
import { Empty, Loading, Panel } from '../ui/kit'
import type { RegionalRow } from '../../../shared/regionalStats'
import { RecsPanel, Was, type ReportDatesValue } from './ReportDates'

interface Report {
  names: { now: string; before: string }
  rows: { id: number; name: string; shops: string[]; now: RegionalRow; before: RegionalRow }[]
  recs: { store: string; text: string }[]
}

const pct = (x: number | null) => (x == null ? '—' : `${Math.round(x * 100)}%`)
const days = (x: number | null) => (x == null ? '—' : `${x} days`)
const num = (x: number | null) => (x == null ? '—' : String(Math.round(x)))

export function RegionalReportPage({ dates }: { storeIds?: number[]; dates?: ReportDatesValue }) {
  const q = useApi<Report>(`/reports/regionals${dates ? `?${dates.query}` : ''}`)
  const d = q.data
  if (q.isLoading || !d) return <Loading />
  if (!d.rows.length) return <Empty title="No regional managers yet" icon="users" />
  return (
    <div>
      <div className="mb-4">
        <h2 className="text-[20px] font-semibold">Regional managers</h2>
        <p className="text-[13px] text-muted">
          How each regional's shops are doing and how they keep up with what waits on them · {d.names.now}, compared with {d.names.before}
        </p>
      </div>
      <RecsPanel recs={d.recs} period={d.names.now} />
      <Panel pad={false}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] border-collapse text-left">
            <thead>
              <tr className="border-b border-line align-bottom text-[11px] font-medium uppercase tracking-wide text-faint">
                <th className="px-3 py-2.5">Regional manager</th>
                <th className="px-2 py-2.5 text-right" title="The average of their shops' grades for the period (new shops left out)">Shop grade</th>
                <th className="px-2 py-2.5 text-right" title="Shop-months with an evaluation, of every shop in every month that ended in the period; how many they did themselves">Evaluations</th>
                <th className="px-2 py-2.5 text-right" title="Raise and promotion requests from their shops decided in the period: the median days from request to decision; and those waiting now">Raise decisions</th>
                <th className="px-2 py-2.5 text-right" title="Store managers' admin time weeks they approved: the median days after the week ended">Admin time</th>
                <th className="px-2 py-2.5 text-right" title="Schedule weeks at their shops published after the deadline">Late schedules</th>
                <th className="px-2 py-2.5 text-right" title="Pay periods at their shops finished after the Tuesday deadline">Late payroll</th>
                <th className="px-2 py-2.5 text-right" title="People hired at their shops, people who left, and how many of those left within 90 days of hire">Hired · left</th>
                <th className="px-3 py-2.5 text-right" title="Ready for the next role, waiting for a spot, at their shops now">Bench</th>
              </tr>
            </thead>
            <tbody>
              {d.rows.map(({ id, name, shops, now: n, before: b }) => (
                <tr key={id} className="border-b border-line align-top text-[13.5px] tabular-nums last:border-0">
                  <td className="px-3 py-2.5">
                    <div className="text-[14px] font-medium">{name}</div>
                    <div className="max-w-[16rem] text-[12px] text-muted" title={shops.join(', ')}>
                      {shops.length} shop{shops.length === 1 ? '' : 's'}
                    </div>
                  </td>
                  <td className="px-2 py-2.5 text-right">
                    {num(n.grade)}
                    <Was v={b.grade != null ? num(b.grade) : null} />
                  </td>
                  <td className="px-2 py-2.5 text-right">
                    {n.evaluations.expected ? `${n.evaluations.done} of ${n.evaluations.expected}` : '—'}
                    <span className="block text-[11px] text-muted">{n.evaluations.expected ? `${pct(n.evaluations.pct)} · ${n.evaluations.byThem} by them` : 'no month ended yet'}</span>
                    <Was v={b.evaluations.expected ? pct(b.evaluations.pct) : null} />
                  </td>
                  <td className="px-2 py-2.5 text-right">
                    {days(n.raises.medianDays)}
                    <span className="block text-[11px] text-muted">
                      {n.raises.decided} decided{n.raises.waiting ? ` · ${n.raises.waiting} waiting, oldest ${n.raises.oldestDays} days` : ''}
                    </span>
                    <Was v={b.raises.medianDays != null ? days(b.raises.medianDays) : null} />
                  </td>
                  <td className="px-2 py-2.5 text-right">
                    {days(n.adminTime.medianDays)}
                    <span className="block text-[11px] text-muted">{n.adminTime.weeks} weeks approved</span>
                    <Was v={b.adminTime.medianDays != null ? days(b.adminTime.medianDays) : null} />
                  </td>
                  <td className="px-2 py-2.5 text-right">
                    {pct(n.schedulesLatePct)}
                    <Was v={b.schedulesLatePct != null ? pct(b.schedulesLatePct) : null} />
                  </td>
                  <td className="px-2 py-2.5 text-right">
                    {pct(n.payrollLatePct)}
                    <Was v={b.payrollLatePct != null ? pct(b.payrollLatePct) : null} />
                  </td>
                  <td className="px-2 py-2.5 text-right">
                    {n.hired} · {n.left}
                    <span className="block text-[11px] text-muted">{n.leftEarly} within 90 days</span>
                    <Was v={`${b.hired} · ${b.left}`} />
                  </td>
                  <td className="px-3 py-2.5 text-right">{n.bench}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <p className="mt-3 text-[12px] text-muted">
        Counts and medians only, from Crew's records. Evaluations count each shop once a month, for months that have ended. A regional sees their own shops' numbers on their pages, but not this report.
      </p>
    </div>
  )
}
