// Reports → Labor (requested by Dustin, Dec 17, 2026): where labor money goes beyond the schedule, overtime, hours
// against what people asked for, pay against the role wages, and raises. Regional managers and admins. Rules in
// shared/labor.ts.
import type { ReactNode } from 'react'
import { ROLE_LABEL } from '../../../shared/constants'
import type { RolePay } from '../../../shared/labor'
import { fmtMoney } from '../../../shared/dates'
import { useApi } from '../lib/api'
import { Empty, Loading, PageHeader, Panel, Stat, cx } from '../ui/kit'
import { RecsPanel, Was, type ReportDatesValue } from './ReportDates'

interface Named {
  userId: number
  name: string
}
interface Shop {
  storeId: number
  store: string
  laborCostCents: number
  laborPct: number | null
  leaks: { scheduledMin: number; clockedMin: number; earlyMin: number; lateMin: number; unscheduledMin: number; extraCents: number; days: number; people: (Named & { minutes: number; cents: number })[] }
  overtime: { minutes: number; cents: number; people: (Named & { weeks: number; minutes: number; cents: number })[] }
  before: { extraCents: number; days: number; overtimeMin: number; overtimeCents: number; laborCostCents: number; laborPct: number | null }
  short: (Named & { wantedMin: number; gotMin: number })[]
  pay: RolePay[]
  raises: { count: number; promotions: number; avgPct: number | null; yearlyCents: number; list: (Named & { date: string; fromCents: number; toCents: number; promotion: boolean })[] }
}
interface Report {
  names: { now: string; before: string }
  shops: Shop[]
  recs: { store: string; text: string }[]
}

const dollars = (c: number) => `$${Math.round(c / 100).toLocaleString('en-US')}`
const hrs = (m: number) => (!m ? '—' : m < 600 ? `${Math.floor(m / 60) ? `${Math.floor(m / 60)} h ` : ''}${Math.round(m % 60) ? `${Math.round(m % 60)} m` : ''}`.trim() : `${Math.round(m / 60).toLocaleString('en-US')} h`)
const sum = (xs: Shop[], f: (s: Shop) => number) => xs.reduce((a, s) => a + f(s), 0)

export function LaborReportPage({ storeIds = [], dates }: { storeIds?: number[]; dates?: ReportDatesValue }) {
  const q = useApi<Report>(`/reports/labor?${storeIds.length ? `storeIds=${storeIds.join(',')}&` : ''}${dates?.query ?? ''}`)
  const d = q.data
  const shops = d?.shops ?? []
  const roles = [...new Set(shops.flatMap((s) => s.pay.map((p) => p.role)))].sort((a, b) => Object.keys(ROLE_LABEL).indexOf(a) - Object.keys(ROLE_LABEL).indexOf(b))
  const hasBefore = shops.some((s) => s.before.days > 0)
  return (
    <div className="animate-fade-in">
      <PageHeader title="Labor report" subtitle={d ? `Where labor money goes · ${d.names.now}, compared with ${d.names.before}. From Touchpoint timecards and published schedules.` : 'Where labor money goes'} />
      {!d ? (
        <Loading />
      ) : !shops.length ? (
        <Empty title="No shops" icon="store" />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Stat label="Labor cost" value={dollars(sum(shops, (s) => s.laborCostCents))} sub={hasBefore ? `was ${dollars(sum(shops, (s) => s.before.laborCostCents))}` : 'from timecards × wages'} />
            <Stat label="Off the schedule" value={dollars(sum(shops, (s) => s.leaks.extraCents))} sub={hasBefore ? `was ${dollars(sum(shops, (s) => s.before.extraCents))}` : 'early, late and unscheduled'} attention={sum(shops, (s) => s.leaks.extraCents) > 0} />
            <Stat label="Overtime" value={dollars(sum(shops, (s) => s.overtime.cents))} sub={`${hrs(sum(shops, (s) => s.overtime.minutes))}${hasBefore ? ` · was ${dollars(sum(shops, (s) => s.before.overtimeCents))}` : ''}`} />
            <Stat label="Short of their hours" value={String(sum(shops, (s) => s.short.length))} sub="people under 75% of what they asked for" />
            <Stat label="Raises and promotions" value={String(sum(shops, (s) => s.raises.count))} sub={`add ${dollars(sum(shops, (s) => s.raises.yearlyCents))} a year`} />
          </div>
          <RecsPanel recs={d.recs} period={d.names.now} />

          <Panel title="Schedule vs actual" pad={false}>
            <Table
              head={['Shop', 'Scheduled', 'Clocked', 'Clocked in early', 'Clocked out late', 'Not scheduled', 'Cost', 'Most off the schedule']}
              rows={shops.map((s) => [
                s.store,
                hrs(s.leaks.scheduledMin),
                hrs(s.leaks.clockedMin),
                hrs(s.leaks.earlyMin),
                hrs(s.leaks.lateMin),
                hrs(s.leaks.unscheduledMin),
                <span className={cx(s.leaks.extraCents >= 100_00 && 'font-medium text-accent')}>
                  {dollars(s.leaks.extraCents)}
                  {hasBefore && <Was v={dollars(s.before.extraCents)} />}
                </span>,
                s.leaks.people.length ? s.leaks.people.slice(0, 3).map((p) => `${p.name} ${hrs(p.minutes)}`).join(', ') : '—',
              ])}
            />
            <Note>Only days with Touchpoint timecards count. Clocking in or out within 5 minutes of the shift isn't counted. Clocked hours leave out breaks, so they usually run a little under scheduled.</Note>
          </Panel>

          <Panel title="Overtime (over 40 hours in a Mon–Sun week)" pad={false}>
            <Table
              head={['Shop', 'Hours', 'Cost (1.5×)', 'Who']}
              rows={shops.map((s) => [
                s.store,
                hrs(s.overtime.minutes),
                <span>
                  {s.overtime.cents ? dollars(s.overtime.cents) : '—'}
                  {hasBefore && <Was v={s.before.overtimeCents ? dollars(s.before.overtimeCents) : '—'} />}
                </span>,
                s.overtime.people.length ? s.overtime.people.map((p) => `${p.name} (${hrs(p.minutes)}, ${p.weeks} wk${p.weeks === 1 ? '' : 's'})`).join(', ') : '—',
              ])}
            />
          </Panel>

          <Panel title="Hours against what people asked for" pad={false}>
            <Table
              head={['Shop', 'Under 75%', 'Who (gets a week / asked for)']}
              rows={shops.map((s) => [s.store, String(s.short.length), s.short.length ? s.short.slice(0, 6).map((p) => `${p.name} ${hrs(p.gotMin)} / ${hrs(p.wantedMin)}`).join(', ') + (s.short.length > 6 ? ` and ${s.short.length - 6} more` : '') : '—'])}
            />
            <Note>From each person's hours wanted (Me → Availability), people asking for 10 hours or more, against their average clocked week.</Note>
          </Panel>

          <Panel title="Pay by role" pad={false}>
            <Table
              head={['Shop', ...roles.map((r) => ROLE_LABEL[r])]}
              rows={[
                ['Role wage (Settings)', ...roles.map((r) => fmtMoney(shops.flatMap((s) => s.pay).find((p) => p.role === r)?.roleWageCents ?? null))],
                ...shops.map((s) => [
                  s.store,
                  ...roles.map((r) => {
                    const p = s.pay.find((x) => x.role === r)
                    if (!p) return '—'
                    return (
                      <span title={`${p.people} people, ${fmtMoney(p.minCents)} to ${fmtMoney(p.maxCents)}`}>
                        {fmtMoney(p.avgCents)}
                        {p.belowRoleWage > 0 && <span className="block text-[11px] font-medium text-accent">{p.belowRoleWage} under</span>}
                      </span>
                    )
                  }),
                ]),
              ]}
            />
            <Note>Average wage of active people today. Hover for the range.</Note>
          </Panel>

          <Panel title="Raises and promotions" pad={false}>
            <Table
              head={['Shop', 'Pay changes', 'With a promotion', 'Average raise', 'Adds a year', 'Who']}
              rows={shops.map((s) => [
                s.store,
                String(s.raises.count),
                String(s.raises.promotions),
                s.raises.avgPct == null ? '—' : `${s.raises.avgPct}%`,
                s.raises.yearlyCents ? dollars(s.raises.yearlyCents) : '—',
                s.raises.list.length ? s.raises.list.slice(0, 4).map((r) => `${r.name} ${fmtMoney(r.fromCents)} → ${fmtMoney(r.toCents)}`).join(', ') : '—',
              ])}
            />
            <Note>A year's cost is the raise × each person's usual weekly hours in the period × 52.</Note>
          </Panel>
        </div>
      )}
    </div>
  )
}

export function Table({ head, rows }: { head: ReactNode[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px] tabular-nums">
        <thead>
          <tr className="border-b border-line text-left text-[11.5px] uppercase tracking-wide text-faint">
            {head.map((h, i) => (
              <th key={i} className="px-3 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-line align-top last:border-b-0">
              {r.map((c, j) => (
                <td key={j} className={cx('px-3 py-2', j === 0 && 'font-medium')}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Note({ children }: { children: ReactNode }) {
  return <p className="border-t border-line px-3 py-2 text-[12px] text-muted">{children}</p>
}
