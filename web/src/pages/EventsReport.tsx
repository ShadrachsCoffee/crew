// Reports → Promos & hours (requested by Dustin, Dec 17, 2026): promo days, holidays and special hours against a
// typical day, and whether each shop's opening and closing hours pay for their labor. Rules in shared/events.ts.
import { WEEKDAYS } from '../../../shared/constants'
import { fmtDate, fmtMinutesOfDay } from '../../../shared/dates'
import { hourLabel, type EdgeHour, type EdgeRow, type EventResult } from '../../../shared/events'
import { useApi } from '../lib/api'
import { Empty, Loading, PageHeader, Panel, cx } from '../ui/kit'
import { Note, Table } from './LaborReport'
import { RecsPanel, type ReportDatesValue } from './ReportDates'

interface Shop {
  storeId: number
  store: string
  promos: { id: number; name: string; startDate: string; endDate: string; extraStaff: number | null; rush: { startMin: number; endMin: number } | null; result: EventResult }[]
  exceptions: { id: number; name: string; type: 'closed' | 'special'; startDate: string; endDate: string; openMin: number | null; closeMin: number | null; result: EventResult }[]
  edges: EdgeRow[]
}
interface Report {
  names: { now: string }
  shops: Shop[]
  recs: { store: string; text: string }[]
}

const dollars = (c: number | null | undefined) => (c == null ? '—' : `$${Math.round(c / 100).toLocaleString('en-US')}`)
const signed = (v: number | null) => (v == null ? '—' : `${v > 0 ? '+' : ''}${v}%`)
const dates = (a: string, b: string) => (a === b ? fmtDate(a, true) : `${fmtDate(a)} – ${fmtDate(b)}`)
const Change = ({ v }: { v: number | null }) => <span className={cx('font-medium', v != null && v < 3 && 'text-accent', v != null && v >= 10 && 'text-[var(--status-success)]')}>{signed(v)}</span>
const Typ = ({ v }: { v: string }) => <span className="block text-[11px] text-muted">typical {v}</span>

export function EventsReportPage({ storeIds = [], dates: d0 }: { storeIds?: number[]; dates?: ReportDatesValue }) {
  const q = useApi<Report>(`/reports/events?${storeIds.length ? `storeIds=${storeIds.join(',')}&` : ''}${d0?.query ?? ''}`)
  const d = q.data
  const shops = d?.shops ?? []
  const promos = shops.flatMap((s) => s.promos.map((p) => ({ ...p, store: s.store })))
  const ex = shops.flatMap((s) => s.exceptions.map((e) => ({ ...e, store: s.store })))
  const edges = shops.flatMap((s) => s.edges.filter((e) => e.open || e.close).map((e) => ({ ...e, store: s.store })))
  const edge = (h: EdgeHour | null) =>
    !h ? (
      '—'
    ) : (
      <span>
        {hourLabel(h.hour)}: {dollars(h.avgSalesCents)} sales, {dollars(h.avgLaborCents)} labor
        <span className={cx('block text-[11px]', h.avgSalesCents > 0 && h.avgLaborCents / h.avgSalesCents >= 0.5 ? 'font-medium text-accent' : 'text-muted')}>
          labor {h.avgSalesCents > 0 ? `${Math.round((h.avgLaborCents / h.avgSalesCents) * 100)}%` : '—'} of sales · {h.days} days
        </span>
      </span>
    )
  return (
    <div className="animate-fade-in">
      <PageHeader title="Promos & hours" subtitle={d ? `How promo days, holidays and opening hours did · ${d.names.now}` : 'How promo days, holidays and opening hours did'} />
      {!d ? (
        <Loading />
      ) : !shops.length ? (
        <Empty title="No shops" icon="store" />
      ) : (
        <div className="flex flex-col gap-4">
          <RecsPanel recs={d.recs} period={d.names.now} />

          <Panel title="Promo days" pad={false}>
            {promos.length ? (
              <Table
                head={['Shop', 'Promo', 'Sales', 'Against typical', 'Rush window', 'Labor %', 'Orders', 'People scheduled']}
                rows={promos.map((p) => [
                  p.store,
                  <span>
                    {p.name}
                    <span className="block text-[11px] text-muted">{dates(p.startDate, p.endDate)}</span>
                  </span>,
                  <span>
                    {dollars(p.result.salesCents)}
                    <Typ v={dollars(p.result.typicalCents)} />
                  </span>,
                  <Change v={p.result.changePct} />,
                  p.rush && p.result.rush ? (
                    <span>
                      {fmtMinutesOfDay(p.rush.startMin, true)}–{fmtMinutesOfDay(p.rush.endMin, true)}: <Change v={p.result.rush.changePct} />
                      <Typ v={`${dollars(p.result.rush.typicalCents)} → ${dollars(p.result.rush.salesCents)}`} />
                    </span>
                  ) : (
                    '—'
                  ),
                  <span>
                    {p.result.laborPct == null ? '—' : `${p.result.laborPct}%`}
                    <Typ v={p.result.typicalLaborPct == null ? '—' : `${p.result.typicalLaborPct}%`} />
                  </span>,
                  <span>
                    {p.result.typicalOrders == null ? '—' : p.result.orders.toLocaleString()}
                    {p.result.typicalOrders != null && <Typ v={p.result.typicalOrders.toLocaleString()} />}
                  </span>,
                  <span>
                    {p.result.shifts}
                    <Typ v={`${p.result.typicalShifts ?? '—'}${p.extraStaff ? ` · asked ${p.extraStaff} extra` : ''}`} />
                  </span>,
                ])}
              />
            ) : (
              <p className="px-4 py-3 text-[13px] text-muted">No promo days in {d.names.now}.</p>
            )}
            <Note>A typical day is the same weekday in the 4 weeks before, skipping other promos, holidays and special hours. Labor and orders count only days that have timecards and register data.</Note>
          </Panel>

          <Panel title="Holidays and special hours" pad={false}>
            {ex.length ? (
              <Table
                head={['Shop', 'Day', 'Hours', 'Sales', 'Against typical']}
                rows={ex.map((e) => [
                  e.store,
                  <span>
                    {e.name}
                    <span className="block text-[11px] text-muted">{dates(e.startDate, e.endDate)}</span>
                  </span>,
                  e.type === 'closed' ? 'Closed' : e.openMin != null && e.closeMin != null ? `${fmtMinutesOfDay(e.openMin, true)}–${fmtMinutesOfDay(e.closeMin, true)}` : 'Special hours',
                  e.type === 'closed' ? (
                    <span>
                      —<Typ v={`${dollars(e.result.typicalCents)} not sold`} />
                    </span>
                  ) : (
                    <span>
                      {dollars(e.result.salesCents)}
                      <Typ v={dollars(e.result.typicalCents)} />
                    </span>
                  ),
                  e.type === 'closed' ? '—' : <Change v={e.result.changePct} />,
                ])}
              />
            ) : (
              <p className="px-4 py-3 text-[13px] text-muted">No holidays or special hours in {d.names.now}.</p>
            )}
            <Note>A closed day shows what a typical day of that weekday sells, to plan next year.</Note>
          </Panel>

          <Panel title="Opening and closing hours" pad={false}>
            {edges.length ? (
              <Table head={['Shop', 'Day', 'First open hour', 'Last open hour']} rows={edges.map((e) => [e.store, WEEKDAYS[e.weekday], edge(e.open), edge(e.close)])} />
            ) : (
              <p className="px-4 py-3 text-[13px] text-muted">Needs at least 3 of each weekday with sales and timecards in the period.</p>
            )}
            <Note>Average sales and labor cost (timecards × wage) in each weekday's first and last hour of regular hours, leaving out promo and holiday days. Red: labor is half the hour's sales or more.</Note>
          </Panel>
        </div>
      )}
    </div>
  )
}
