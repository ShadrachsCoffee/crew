// Store data (docs/store-data.md): one shop's dashboard from Touchpoint and Crew, for its store manager,
// regionals and admins. Numbers come from shared/storeData.ts via GET /store-data.
import { useState, type ReactNode } from 'react'
import { POSITION_LABEL, WEEKDAYS, type Position } from '../../../shared/constants'
import { addDays, fmtDate, fmtMinutesOfDay } from '../../../shared/dates'
import { PART_LABEL, type DayPart, type HeatCell, type Period } from '../../../shared/storeData'
import { useLocation } from 'wouter'
import { useApp } from '../App'
import { WorkloadSection } from './Workload'
import { useApi } from '../lib/api'
import { Button, Empty, ErrorNote, Eyebrow, Loading, PageHeader, Panel, PositionSwatch, Segmented, Stat } from '../ui/kit'
import { FeedPanel } from './TouchpointFeed'
import { WorkloadSetup } from './Workload'

interface Totals {
  salesCents: number
  orders: number | null
  avgTicketCents: number | null
  laborMinutes: number
  splhCents: number | null
  laborCostCents: number
  laborPct: number | null
  days: number
  clockDays: number
  registerDays: number
  onTimePct?: number | null
}
interface RegisterRow {
  userId: number | null
  name: string | null
  orders: number
  salesCents: number
  avgTicketCents: number
  addonPct: number | null
  foodPct: number
  itemsPerOrder: number
  ringSecs: number | null
}
interface PositionPerson {
  userId: number
  name: string | null
  minutes: number
  rushHours: number
  pace: number | null
  onTimePct: number | null
  review: { date: string; avg: number | null } | null
  register: RegisterRow | null
}
interface PartRow {
  date: string
  part: DayPart
  salesCents: number
  laborMinutes: number
  splhCents: number
  crew: (string | null)[]
}
export interface StoreData {
  store: { id: number; name: string }
  period: Period
  range: { from: string; to: string }
  prevRange: { from: string; to: string }
  has: { sales: boolean; register: boolean; clock: boolean }
  now: Totals
  prev: Totals
  changes: { salesCents: number | null; orders: number | null; avgTicketCents: number | null; splhCents: number | null; laborPts: number | null }
  weeks: (Totals & { weekStart: string })[]
  heat: HeatCell[]
  parts: { best: PartRow[]; worst: PartRow[]; rated: number }
  register: { shop: Omit<RegisterRow, 'userId' | 'name'> | null; people: RegisterRow[] }
  positions: { position: Position; people: PositionPerson[]; others: number }[]
  team: { userId: number; name: string; role: string | null; workedMinutes: number; scheduledMinutes: number; onTimePct: number | null; lates: number; noShows: number; missingClockOuts: number; matched: boolean }[]
}

const money0 = (c: number | null | undefined) => (c == null ? '—' : `$${Math.round(c / 100).toLocaleString()}`)
const money = (c: number | null | undefined) => (c == null ? '—' : `$${(c / 100).toFixed(2)}`)
const hrs = (m: number) => `${Math.round(m / 6) / 10}h`
const pct = (v: number | null | undefined) => (v == null ? '—' : `${v}%`)
const hr = (h: number) => fmtMinutesOfDay(h * 60, true)
const range = (a: string, b: string) => `${fmtDate(a)} – ${fmtDate(b)}`

/** A change, in green when it's good. `lowerIsBetter` for labor %. */
function Change({ v, unit = '%', lowerIsBetter = false }: { v: number | null; unit?: string; lowerIsBetter?: boolean }) {
  if (v == null) return null
  const good = lowerIsBetter ? v <= 0 : v >= 0
  return (
    <span style={{ color: good ? 'var(--status-success)' : 'var(--accent)' }}>
      {v > 0 ? '▲' : v < 0 ? '▼' : ''} {Math.abs(v)}
      {unit}
    </span>
  )
}

/** Compared with the shop: green above, red below (or the other way for ring time). */
function Vs({ v, shop, fmt, lowerIsBetter = false }: { v: number | null; shop: number | null | undefined; fmt: (x: number) => string; lowerIsBetter?: boolean }) {
  if (v == null) return <span className="text-faint">—</span>
  if (shop == null || shop === 0) return <span>{fmt(v)}</span>
  const d = (v - shop) / shop
  const tone = Math.abs(d) < 0.03 ? undefined : (lowerIsBetter ? d < 0 : d > 0) ? 'var(--status-success)' : 'var(--accent)'
  return <span style={{ color: tone }}>{fmt(v)}</span>
}

export function StoreDataPage() {
  const { store, isOverseer } = useApp()
  const [, navigate] = useLocation()
  const [period, setPeriod] = useState<Period>('4w')
  const q = useApi<StoreData>(store ? `/store-data?storeId=${store.id}&period=${period}` : null)
  if (!store) return <Empty title="No store assigned" />
  const d = q.data
  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Store data"
        subtitle={d ? `${store.name} · ${range(d.range.from, d.range.to)} · compared with ${range(d.prevRange.from, d.prevRange.to)}` : store.name}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              value={period}
              onChange={setPeriod}
              options={[
                { value: 'week', label: 'Last week' },
                { value: '4w', label: '4 weeks' },
                { value: '13w', label: '13 weeks' },
              ]}
            />
            <Button icon="print" onClick={() => navigate('/print/store-data')}>
              Print summary
            </Button>
          </div>
        }
      />
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorNote error={q.error} />
      ) : !d ? null : (
        <div className="flex flex-col gap-5">
          {!d.has.sales ? (
            <Panel>
              <Empty title="No Touchpoint sales for these weeks yet" icon="chart">
                {isOverseer ? 'Pick the shop\'s Touchpoint store in Automatic feed below; sales come in by themselves after that.' : 'Sales come in from Touchpoint by themselves once the shop is connected. Ask your regional manager.'}
              </Empty>
            </Panel>
          ) : (
            <>
              <Tiles d={d} />
              <Weeks d={d} />
              <PeopleByPosition d={d} />
              {d.has.register && <Register d={d} />}
              <Busiest cells={d.heat} />
              <WorkloadSection storeId={store.id} isOverseer={isOverseer} />
              <Parts d={d} />
            </>
          )}
          <Team d={d} />
          <div className="max-w-3xl">
            <FeedPanel storeId={store.id} storeName={store.name} />
          </div>
          {isOverseer && (
            <>
              <h2 className="mt-2 text-[13px] font-semibold uppercase tracking-wide text-muted">Station workload setup</h2>
              <WorkloadSetup storeId={store.id} storeName={store.name} />
            </>
          )}
        </div>
      )}
    </div>
  )
}

function Tiles({ d }: { d: StoreData }) {
  const n = d.now
  const vs = (v: number | null, unit = '%', lowerIsBetter = false): ReactNode => (v == null ? 'Nothing to compare yet' : <><Change v={v} unit={unit} lowerIsBetter={lowerIsBetter} /> vs before</>)
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <Stat label="Net sales" value={money0(n.salesCents)} sub={vs(d.changes.salesCents)} />
      <Stat label="Orders" value={n.orders == null ? '—' : n.orders.toLocaleString()} sub={n.orders == null ? 'No register data yet' : vs(d.changes.orders)} />
      <Stat label="Average ticket" value={money(n.avgTicketCents)} sub={n.avgTicketCents == null ? 'No register data yet' : vs(d.changes.avgTicketCents)} />
      <Stat label="Sales per labor hour" value={money0(n.splhCents)} sub={n.splhCents == null ? 'No timecards yet' : vs(d.changes.splhCents)} />
      <Stat label="Labor cost" value={pct(n.laborPct)} sub={n.laborPct == null ? 'No timecards yet' : vs(d.changes.laborPts, ' pts', true)} />
      <Stat label="On time" value={pct(n.onTimePct)} sub={n.onTimePct == null ? 'No timecards yet' : `Before: ${pct(d.prev.onTimePct)}`} />
    </div>
  )
}

function Weeks({ d }: { d: StoreData }) {
  const rows = d.weeks.filter((w) => w.salesCents > 0)
  const max = Math.max(1, ...rows.map((w) => w.salesCents))
  if (!rows.length) return null
  return (
    <Panel title="Week by week">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-[13px] tabular-nums">
          <thead>
            <tr className="text-left text-[12px] text-muted">
              <th className="py-1.5 pr-3 font-medium">Week</th>
              <th className="py-1.5 pr-3 font-medium">Net sales</th>
              <th className="py-1.5 pr-3 text-right font-medium">Orders</th>
              <th className="py-1.5 pr-3 text-right font-medium">Avg ticket</th>
              <th className="py-1.5 pr-3 text-right font-medium">Labor hours</th>
              <th className="py-1.5 pr-3 text-right font-medium">Sales / labor hr</th>
              <th className="py-1.5 text-right font-medium">Labor cost</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((w) => (
              <tr key={w.weekStart} className="border-t border-line">
                <td className="py-1.5 pr-3 whitespace-nowrap">{range(w.weekStart, addDays(w.weekStart, 5))}</td>
                <td className="py-1.5 pr-3">
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 w-28 shrink-0 overflow-hidden rounded-full bg-sunken">
                      <div className="h-full rounded-full bg-accent" style={{ width: `${(w.salesCents / max) * 100}%` }} />
                    </div>
                    {money0(w.salesCents)}
                  </div>
                </td>
                <td className="py-1.5 pr-3 text-right">{w.orders == null ? '—' : w.orders.toLocaleString()}</td>
                <td className="py-1.5 pr-3 text-right">{money(w.avgTicketCents)}</td>
                <td className="py-1.5 pr-3 text-right">{w.laborMinutes ? hrs(w.laborMinutes) : '—'}</td>
                <td className="py-1.5 pr-3 text-right">{money0(w.splhCents)}</td>
                <td className="py-1.5 text-right">{pct(w.laborPct)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

function PeopleByPosition({ d }: { d: StoreData }) {
  const shown = d.positions.filter((p) => p.people.length)
  return (
    <Panel title="Top people by position" actions={<span className="text-[12px] text-muted">{range(d.range.from, d.range.to)}</span>}>
      {!shown.length ? (
        <p className="text-[13px] text-muted">Nobody has worked a scheduled position with Touchpoint timecards in these weeks yet.</p>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {shown.map((p) => (
              <div key={p.position} className="rounded-xl border border-line p-3">
                <div className="mb-2 flex items-center gap-2 text-[13.5px] font-semibold">
                  <PositionSwatch position={p.position} />
                  {POSITION_LABEL[p.position]}
                </div>
                <ol className="flex flex-col gap-2">
                  {p.people.map((x, i) => (
                    <li key={x.userId} className="flex gap-2 text-[13px]">
                      <span className="w-4 shrink-0 text-faint">{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                          <span className="font-medium">{x.name}</span>
                          {x.pace != null ? (
                            <span className="tabular-nums" style={{ color: x.pace >= 0.03 ? 'var(--status-success)' : x.pace <= -0.03 ? 'var(--accent)' : undefined }}>
                              {x.pace > 0 ? '+' : ''}
                              {Math.round(x.pace * 100)}% rush pace
                            </span>
                          ) : (
                            <span className="text-[12px] text-faint">{x.rushHours} of 10 rush hours</span>
                          )}
                        </div>
                        <div className="text-[12px] text-muted">
                          {hrs(x.minutes)} here · on time {pct(x.onTimePct)}
                          {x.review?.avg != null && <> · review {x.review.avg.toFixed(1)} of 4</>}
                          {x.register && <> · {money(x.register.avgTicketCents)} ticket, {pct(x.register.addonPct)} add-ons</>}
                        </div>
                      </div>
                    </li>
                  ))}
                </ol>
                {p.others > 0 && <div className="mt-2 text-[12px] text-faint">{p.others} more worked it</div>}
              </div>
            ))}
          </div>
          <p className="mt-3 max-w-3xl text-[12px] text-muted">
            <b>Rush pace</b> is an estimate: in this shop's busiest hours, sales per person on the clock while they worked that position, compared with usual for that weekday and hour. It shows after 10 rush hours there, and fewer hours are pulled toward usual. It's one signal, not a grade: read it with time at the position, on time and their review.
          </p>
        </>
      )}
    </Panel>
  )
}

function Register({ d }: { d: StoreData }) {
  const s = d.register.shop!
  return (
    <Panel title="At the register" actions={<span className="text-[12px] text-muted">from Touchpoint, by who rang the order</span>}>
      {!d.register.people.length ? (
        <p className="text-[13px] text-muted">Nobody rang 50 orders in these weeks. This shop's register may use one shared login.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-[13px] tabular-nums">
            <thead>
              <tr className="text-left text-[12px] text-muted">
                <th className="py-1.5 pr-3 font-medium">Person</th>
                <th className="py-1.5 pr-3 text-right font-medium">Orders</th>
                <th className="py-1.5 pr-3 text-right font-medium">Avg ticket</th>
                <th className="py-1.5 pr-3 text-right font-medium">Add-ons</th>
                <th className="py-1.5 pr-3 text-right font-medium">Food</th>
                <th className="py-1.5 pr-3 text-right font-medium">Items / order</th>
                <th className="py-1.5 text-right font-medium">Ring time</th>
              </tr>
            </thead>
            <tbody>
              {d.register.people.map((p) => (
                <tr key={`${p.userId}-${p.name}`} className="border-t border-line">
                  <td className="py-1.5 pr-3">{p.name ?? <span className="text-muted">Not matched in Crew</span>}</td>
                  <td className="py-1.5 pr-3 text-right">{p.orders.toLocaleString()}</td>
                  <td className="py-1.5 pr-3 text-right">
                    <Vs v={p.avgTicketCents} shop={s.avgTicketCents} fmt={money} />
                  </td>
                  <td className="py-1.5 pr-3 text-right">
                    <Vs v={p.addonPct} shop={s.addonPct} fmt={(x) => `${x}%`} />
                  </td>
                  <td className="py-1.5 pr-3 text-right">
                    <Vs v={p.foodPct} shop={s.foodPct} fmt={(x) => `${x}%`} />
                  </td>
                  <td className="py-1.5 pr-3 text-right">
                    <Vs v={p.itemsPerOrder} shop={s.itemsPerOrder} fmt={(x) => x.toFixed(2)} />
                  </td>
                  <td className="py-1.5 text-right">
                    <Vs v={p.ringSecs} shop={s.ringSecs} fmt={(x) => `${x}s`} lowerIsBetter />
                  </td>
                </tr>
              ))}
              <tr className="border-t border-line-strong font-medium">
                <td className="py-1.5 pr-3">Shop</td>
                <td className="py-1.5 pr-3 text-right">{s.orders.toLocaleString()}</td>
                <td className="py-1.5 pr-3 text-right">{money(s.avgTicketCents)}</td>
                <td className="py-1.5 pr-3 text-right">{pct(s.addonPct)}</td>
                <td className="py-1.5 pr-3 text-right">{pct(s.foodPct)}</td>
                <td className="py-1.5 pr-3 text-right">{s.itemsPerOrder.toFixed(2)}</td>
                <td className="py-1.5 text-right">{s.ringSecs == null ? '—' : `${s.ringSecs}s`}</td>
              </tr>
            </tbody>
          </table>
          <p className="mt-2 text-[12px] text-muted">Green is better than the shop, red is behind it. Add-ons are drinks with a paid add-on; food is orders with food; ring time is from opening to closing the order. People with at least 50 orders.</p>
        </div>
      )}
    </Panel>
  )
}

function Busiest({ cells }: { cells: HeatCell[] }) {
  const [mode, setMode] = useState<'sales' | 'splh'>('sales')
  if (!cells.length) return null
  const byKey = new Map(cells.map((c) => [`${c.weekday}|${c.hour}`, c]))
  const hours = [...new Set(cells.map((c) => c.hour))].sort((a, b) => a - b)
  const val = (c: HeatCell) => (mode === 'sales' ? c.avgSalesCents : c.splhCents)
  const vals = cells.map(val).filter((v): v is number => v != null)
  const max = Math.max(1, ...vals)
  const min = Math.min(...vals)
  return (
    <Panel
      title="Busiest hours"
      actions={
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: 'sales', label: 'Sales' },
            { value: 'splh', label: 'Sales / labor hr' },
          ]}
        />
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[420px] border-separate border-spacing-1 text-[12.5px] tabular-nums">
          <thead className="text-faint">
            <tr>
              <th className="w-14 font-normal" />
              {WEEKDAYS.slice(0, 6).map((d) => (
                <th key={d} className="font-normal">
                  {d}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {hours.map((h) => (
              <tr key={h}>
                <td className="pr-1 text-right text-faint">{hr(h)}</td>
                {[0, 1, 2, 3, 4, 5].map((wd) => {
                  const c = byKey.get(`${wd}|${h}`)
                  const v = c ? val(c) : null
                  if (v == null) return <td key={wd} className="h-9 rounded-md bg-sunken" />
                  const p = Math.round(((v - min) / Math.max(1, max - min)) * 80) + 5
                  return (
                    <td
                      key={wd}
                      title={`${WEEKDAYS[wd]} ${hr(h)}: ${money0(c!.avgSalesCents)} average sales${c!.splhCents != null ? `, ${money0(c!.splhCents)} per labor hour` : ''}`}
                      className="h-9 rounded-md text-center"
                      style={{ background: `color-mix(in srgb, var(--accent) ${p}%, var(--bg-sunken))`, color: p > 50 ? 'var(--accent-fg)' : undefined }}
                    >
                      {money0(v).replace('$', '')}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[12px] text-muted">
        {mode === 'sales' ? 'Average net sales in each hour, in dollars.' : 'Sales per person on the clock, in dollars. Pale hours may have more people than needed; dark hours may need another person.'}
      </p>
    </Panel>
  )
}

function Parts({ d }: { d: StoreData }) {
  if (d.parts.rated < 2) return null
  const row = (r: PartRow) => (
    <tr key={`${r.date}-${r.part}`} className="border-t border-line">
      <td className="py-1.5 pr-3 whitespace-nowrap">{fmtDate(r.date, true)}</td>
      <td className="py-1.5 pr-3">{PART_LABEL[r.part]}</td>
      <td className="py-1.5 pr-3 text-right">{money0(r.splhCents)}</td>
      <td className="py-1.5 pr-3 text-right">{money0(r.salesCents)}</td>
      <td className="py-1.5 pr-3 text-right">{hrs(r.laborMinutes)}</td>
      <td className="py-1.5 text-muted">{r.crew.filter(Boolean).join(', ')}</td>
    </tr>
  )
  const head = (
    <tr className="text-left text-[12px] text-muted">
      <th className="py-1.5 pr-3 font-medium">Day</th>
      <th className="py-1.5 pr-3 font-medium">Part</th>
      <th className="py-1.5 pr-3 text-right font-medium">Sales / labor hr</th>
      <th className="py-1.5 pr-3 text-right font-medium">Sales</th>
      <th className="py-1.5 pr-3 text-right font-medium">Labor</th>
      <th className="py-1.5 font-medium">Crew</th>
    </tr>
  )
  return (
    <Panel title="Most and least efficient shifts">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-[13px] tabular-nums">
          <thead>{head}</thead>
          <tbody>
            {d.parts.best.map(row)}
            <tr>
              <td colSpan={6} className="pt-4 pb-1">
                <Eyebrow>Least efficient</Eyebrow>
              </td>
            </tr>
            {d.parts.worst.map(row)}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[12px] text-muted">Sales per labor hour for each day part: Open before 10 AM, Mid 10 AM – 2 PM, Close after 2 PM. Crew is listed by time on the clock.</p>
    </Panel>
  )
}

function Team({ d }: { d: StoreData }) {
  if (!d.team.length) return null
  return (
    <Panel title="Team" actions={<span className="text-[12px] text-muted">{range(d.range.from, d.range.to)} · on time over 90 days</span>}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[620px] text-[13px] tabular-nums">
          <thead>
            <tr className="text-left text-[12px] text-muted">
              <th className="py-1.5 pr-3 font-medium">Person</th>
              <th className="py-1.5 pr-3 text-right font-medium">Worked</th>
              <th className="py-1.5 pr-3 text-right font-medium">Scheduled</th>
              <th className="py-1.5 pr-3 text-right font-medium">On time</th>
              <th className="py-1.5 pr-3 text-right font-medium">Late</th>
              <th className="py-1.5 pr-3 text-right font-medium">No clock-in</th>
              <th className="py-1.5 text-right font-medium">Missed clock-outs</th>
            </tr>
          </thead>
          <tbody>
            {d.team.map((t) => (
              <tr key={t.userId} className="border-t border-line">
                <td className="py-1.5 pr-3">
                  <span className="font-medium">{t.name}</span> <span className="text-[12px] text-muted">{t.role}</span>
                  {!t.matched && <span className="ml-1 text-[12px] text-faint">· not matched to Touchpoint</span>}
                </td>
                <td className="py-1.5 pr-3 text-right">{t.workedMinutes ? hrs(t.workedMinutes) : '—'}</td>
                <td className="py-1.5 pr-3 text-right">{t.scheduledMinutes ? hrs(t.scheduledMinutes) : '—'}</td>
                <td className="py-1.5 pr-3 text-right">{pct(t.onTimePct)}</td>
                <td className="py-1.5 pr-3 text-right">{t.lates || '—'}</td>
                <td className="py-1.5 pr-3 text-right">{t.noShows || '—'}</td>
                <td className="py-1.5 text-right">{t.missingClockOuts || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}
