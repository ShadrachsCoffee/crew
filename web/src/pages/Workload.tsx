// Station workload (docs/touchpoint-import.md §3): seconds of work per drink at Hot Bar and Middle, the capacity
// setting, people needed by weekday and hour, and the store's measured pace. Store managers and above.
import { useState } from 'react'
import { WEEKDAYS } from '../../../shared/constants'
import { fmtDate, fmtMinutesOfDay, fmtMoney } from '../../../shared/dates'
import { TIMING_LABEL, TIMING_STEPS, type MeasuredPace, type StationTiming, type Workload, type WorkloadCell } from '../../../shared/workload'
import { useApp } from '../App'
import { api, useAction, useApi } from '../lib/api'
import { Button, Empty, ErrorNote, Input, Loading, PageHeader, Panel, Pill, toast } from '../ui/kit'

interface Data {
  store: { id: number; name: string }
  timing: StationTiming
  defaults: StationTiming
  capacity: number
  defaultCapacity: number
  custom: boolean
  workload: Workload | null
  pace: MeasuredPace | null
  pulls: { id: number; from: string; to: string; hourFrom: number | null; hourTo: number | null; hotBar: number; middle: number; both: number; total: number }[]
  salesFrom: string | null
  salesTo: string | null
}

const hr = (h: number) => fmtMinutesOfDay(h * 60, true)
const range = (a: string, b: string) => (a === b ? fmtDate(a, true) : `${fmtDate(a)} – ${fmtDate(b)}`)

export function WorkloadPage() {
  const { store, isOverseer } = useApp()
  const q = useApi<Data>(store ? `/workload?storeId=${store.id}` : null)
  const [edit, setEdit] = useState<Partial<Record<string, string>>>({})
  const [cap, setCap] = useState<string | null>(null)
  const save = useAction((v: { timing?: Record<string, number>; capacity?: number; reset?: boolean }) => api('/workload/timing', { method: 'PUT', body: { storeId: store!.id, ...v } }))
  if (!store) return <Empty title="No store assigned" />
  if (q.isLoading) return <Loading />
  if (q.error || !q.data) return <ErrorNote error={q.error} />
  const d = q.data
  const dirty = Object.keys(edit).length > 0 || cap != null
  const done = (m: string) => () => (setEdit({}), setCap(null), toast(m))

  return (
    <div className="animate-fade-in">
      <PageHeader title="Station workload" subtitle={`${store.name} · how much drink work Hot Bar and Middle have each hour, from Touchpoint sales and drink mix`} />
      <div className="grid gap-5 lg:grid-cols-[1fr_24rem]">
        <div className="flex min-w-0 flex-col gap-5">
          {!d.workload ? (
            <Panel title="People needed by hour">
              <Empty title="Not enough Touchpoint data yet" icon="chart">
                {isOverseer ? 'Import' : 'Once your regional manager imports'} a few weeks of Gross Revenue and an All Options pull for the same dates{isOverseer ? ' on the Touchpoint import page, and' : ','} this shows the work at each station by weekday and hour.
              </Empty>
            </Panel>
          ) : (
            <>
              <HeatMap w={d.workload} station="hotBar" />
              <HeatMap w={d.workload} station="middle" />
              <Panel title="Busiest station-hours">
                <ul className="flex flex-col gap-1.5 text-sm">
                  {d.workload.busiest.map((b, i) => (
                    <li key={i} className="flex items-center justify-between gap-3">
                      <span>
                        {WEEKDAYS[b.weekday]} {hr(b.hour)} · <b>{b.station}</b>
                      </span>
                      <span className="tabular-nums text-muted">
                        {Math.round(b.minutes)} min of work · {b.people} {b.people === 1 ? 'person' : 'people'}, {b.busy}% busy
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-[12.5px] text-muted">
                  Average of {range(d.workload.from, d.workload.to)} Touchpoint sales, turned into drinks at {fmtMoney(d.workload.salesPerDrinkCents)} per drink (from the drink mix over the same dates). Each cell is the minutes of drink work that hour ÷ {d.workload.capacity} minutes per person, rounded up to a whole person: any drink work needs someone there. Under it, how busy that is as a share of one person's hour (35% leaves time for other jobs; 120% means one person would fall behind). Window isn't counted.
                  {d.workload.hourWindowPulls > 0 ? ` ${d.workload.hourWindowPulls} hour-specific All Options pulls use their own mix for the hours they cover.` : ' Tip: an extra All Options pull for 5–10 AM lets the morning hours use their own mix.'}
                </p>
              </Panel>
            </>
          )}
        </div>

        <div className="flex flex-col gap-5">
          <Panel title="Measured pace">
            {!d.pace ? (
              <p className="text-sm text-muted">With a few weeks of Timecard Audit Logs and Gross Revenue for the same dates (at least 40 hours with crew on the clock), Crew measures {store.name}'s real pace from its fastest busy hours.</p>
            ) : (
              <div className="flex flex-col gap-3 text-sm">
                <p className="text-muted">
                  {d.pace.days} days with timecards and sales, {range(d.pace.from, d.pace.to)}.
                </p>
                <p>
                  At the fastest busy hours ({d.pace.hoursUsed} hours with {d.pace.busyDrinks}+ drinks), the crew made about <b>{Math.round(d.pace.avgDrinks)} drinks an hour with {Math.round(d.pace.avgCrew)} people</b> on the clock. That's about <b>{d.pace.capacity} minutes of drink work an hour</b> for each person besides Window
                  {d.pace.capacity === d.capacity ? ', which is what the grid uses now.' : ` (the grid uses ${d.capacity}).`}
                </p>
                {d.pace.capacity !== d.capacity && (
                  <Button className="self-start" loading={save.isPending} onClick={() => save.mutate({ capacity: d.pace!.capacity }, { onSuccess: done(`${store.name} now uses ${d.pace!.capacity} minutes.`) })}>
                    Use {d.pace.capacity} minutes for {store.name}
                  </Button>
                )}
              </div>
            )}
          </Panel>

          <Panel title="Station timing" actions={d.custom ? <Pill status="info">Custom</Pill> : <Pill>Defaults</Pill>}>
            <div className="flex flex-col gap-3 text-sm">
              <p className="text-muted">Seconds of hands-on work per drink.</p>
              {TIMING_STEPS.map((k) => (
                <div key={k} className="flex items-center justify-between gap-3">
                  <span className="min-w-0">
                    {TIMING_LABEL[k].label}
                    <span className="block text-[12px] text-muted">
                      {TIMING_LABEL[k].station}
                      {d.timing[k] !== d.defaults[k] && ` · default ${d.defaults[k]}`}
                    </span>
                  </span>
                  <Input type="number" inputMode="numeric" min={5} max={600} className="w-20 shrink-0 text-right tabular-nums" aria-label={`${TIMING_LABEL[k].label}, seconds`} value={edit[k] ?? String(d.timing[k])} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} />
                </div>
              ))}
              <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
                <span>
                  Capacity: minutes of drink work one person keeps up with per hour
                  <span className="block text-[12px] text-muted">Default {d.defaultCapacity}</span>
                </span>
                <Input type="number" inputMode="numeric" min={15} max={60} className="w-20 shrink-0 text-right tabular-nums" aria-label="Capacity, minutes per hour" value={cap ?? String(d.capacity)} onChange={(e) => setCap(e.target.value)} />
              </div>
              <ErrorNote error={save.error} />
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="primary"
                  disabled={!dirty}
                  loading={save.isPending}
                  onClick={() => save.mutate({ timing: Object.fromEntries(Object.entries(edit).map(([k, v]) => [k, Number(v)])), ...(cap != null ? { capacity: Number(cap) } : {}) }, { onSuccess: done('Station timing saved.') })}
                >
                  Save
                </Button>
                {dirty && (
                  <Button variant="ghost" onClick={() => (setEdit({}), setCap(null), save.reset())}>
                    Cancel
                  </Button>
                )}
                {d.custom && !dirty && (
                  <Button variant="ghost" loading={save.isPending} onClick={() => save.mutate({ reset: true }, { onSuccess: done('Station timing reset to defaults.') })}>
                    Reset to defaults
                  </Button>
                )}
              </div>
            </div>
          </Panel>

          <Panel title="Drink mix on file">
            {!d.pulls.length ? (
              <p className="text-sm text-muted">No All Options pulls imported yet.</p>
            ) : (
              <ul className="flex flex-col gap-1.5 text-sm">
                {d.pulls.slice(0, 12).map((m) => (
                  <li key={m.id} className="flex justify-between gap-3">
                    <span>
                      {range(m.from, m.to)}
                      {m.hourFrom != null && m.hourTo != null && <span className="text-muted"> · {hr(m.hourFrom)}–{hr(m.hourTo)}</span>}
                    </span>
                    <span className="tabular-nums text-muted">
                      {m.total.toLocaleString()} · HB {Math.round(((m.hotBar + m.both) / (m.total || 1)) * 100)}% · Mid {Math.round(((m.middle + m.both) / (m.total || 1)) * 100)}%
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </div>
  )
}

function HeatMap({ w, station }: { w: Workload; station: 'hotBar' | 'middle' }) {
  const get = (c: WorkloadCell) => (station === 'hotBar' ? { min: c.hotBarMinutes, ppl: c.hotBarPeople, busy: c.hotBarBusy } : { min: c.middleMinutes, ppl: c.middlePeople, busy: c.middleBusy })
  const byKey = new Map(w.cells.map((c) => [`${c.weekday}|${c.hour}`, c]))
  const max = Math.max(1, ...w.cells.map((c) => get(c).min))
  return (
    <Panel title={`${station === 'hotBar' ? 'Hot Bar' : 'Middle'}: people needed`}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[420px] border-separate border-spacing-1 text-[12.5px] tabular-nums">
          <thead className="text-faint">
            <tr>
              <th className="w-14 font-normal" />
              {WEEKDAYS.map((d) => (
                <th key={d} className="font-normal">
                  {d}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {w.hours.map((h) => (
              <tr key={h}>
                <td className="pr-1 text-right text-faint">{hr(h)}</td>
                {WEEKDAYS.map((_, wd) => {
                  const c = byKey.get(`${wd}|${h}`)
                  if (!c) return <td key={wd} className="h-11 rounded-md bg-sunken" />
                  const v = get(c)
                  const pct = Math.round((v.min / max) * 85)
                  return (
                    <td
                      key={wd}
                      title={`${WEEKDAYS[wd]} ${hr(h)}: ${Math.round(c.drinks)} drinks, ${Math.round(v.min)} min of work, ${v.busy}% of one person's hour`}
                      className="h-11 rounded-md text-center leading-tight"
                      style={{ background: `color-mix(in srgb, var(--accent) ${pct}%, var(--bg-sunken))`, color: pct > 50 ? 'var(--accent-fg)' : undefined }}
                    >
                      <div className="text-[13px] font-semibold">{v.ppl}</div>
                      {v.ppl > 0 && <div className="text-[10.5px] opacity-75">{v.busy}%</div>}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}
