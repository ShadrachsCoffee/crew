// Station workload (docs/touchpoint-import.md §3), in two parts since Dec 17, 2026:
// - WorkloadSection, on Store data: people needed at Hot Bar and Middle by weekday and hour, the busiest
//   station-hours, and which station the auto-schedule's midday shift goes to. Store managers and above.
// - WorkloadSetup, at the bottom of Store data for regionals and admins: measured pace, station timing and capacity, and the drink mix on file.
//   Regionals and admins (the server checks who can change timing).
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { WEEKDAYS } from '../../../shared/constants'
import { fmtDate, fmtMinutesOfDay, fmtMoney } from '../../../shared/dates'
import { TIMING_LABEL, TIMING_STEPS, busierStation, type MeasuredPace, type StationTiming, type Workload, type WorkloadCell } from '../../../shared/workload'
import { api, useAction, useApi } from '../lib/api'
import { Button, Empty, ErrorNote, Input, Loading, Panel, Pill, toast } from '../ui/kit'

interface Data {
  store: { id: number; name: string }
  timing: StationTiming
  defaults: StationTiming
  capacity: number
  defaultCapacity: number
  custom: boolean
  workload: Workload | null
  pace: MeasuredPace | null
  feedMix: { days: number; from: string; to: string; hourly: boolean } | null
  pulls: { id: number; from: string; to: string; hourFrom: number | null; hourTo: number | null; hotBar: number; middle: number; both: number; total: number }[]
  salesFrom: string | null
  salesTo: string | null
}

const hr = (h: number) => fmtMinutesOfDay(h * 60, true)
const range = (a: string, b: string) => (a === b ? fmtDate(a, true) : `${fmtDate(a)} – ${fmtDate(b)}`)
const useWorkload = (storeId: number) => useApi<Data>(`/workload?storeId=${storeId}`)

/** Which station the auto-schedule's midday shift (4 to 10 hours after opening) goes to, per weekday. */
function middayByWeekday(w: Workload) {
  return WEEKDAYS.map((day: string, wd) => {
    const hours = w.cells.filter((c) => c.weekday === wd).map((c) => c.hour)
    if (!hours.length) return null
    const open = Math.min(...hours)
    const s = busierStation(w, wd, open + 4, open + 10)
    return s ? { day, station: s === 'middle' ? 'Middle' : 'Hot Bar' } : null
  }).filter((x): x is { day: string; station: string } => !!x)
}

/** Joins weekdays that share a station: "Mon–Fri Middle · Sat Hot Bar". */
function middayLine(list: { day: string; station: string }[]) {
  const runs: { from: string; to: string; station: string }[] = []
  for (const x of list) {
    const last = runs[runs.length - 1]
    if (last && last.station === x.station) last.to = x.day
    else runs.push({ from: x.day, to: x.day, station: x.station })
  }
  return runs.map((r) => `${r.from === r.to ? r.from : `${r.from}–${r.to}`} ${r.station}`).join(' · ')
}

export function WorkloadSection({ storeId, isOverseer }: { storeId: number; isOverseer: boolean }) {
  const q = useWorkload(storeId)
  const [how, setHow] = useState(false)
  const d = q.data
  const w = d?.workload
  return (
    <Panel title="Station workload" actions={<span className="text-[12px] text-muted">{w ? `${range(w.from, w.to)} · people needed each hour` : 'people needed each hour'}</span>}>
      {q.isLoading ? (
        <Loading />
      ) : q.error || !d ? (
        <ErrorNote error={q.error} />
      ) : !w ? (
        <Empty title="Not enough Touchpoint data yet" icon="chart">
          Once a few weeks of Touchpoint sales and drink mix are in, this shows how many people Hot Bar and Middle need each hour.
        </Empty>
      ) : (
        <div className="flex flex-col gap-5">
          <div className="grid gap-5 xl:grid-cols-2">
            <HeatMap w={w} station="hotBar" />
            <HeatMap w={w} station="middle" />
          </div>
          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <h3 className="mb-2 text-sm font-semibold">Busiest station-hours</h3>
              <ul className="flex flex-col gap-1.5 text-sm">
                {w.busiest.map((b, i) => (
                  <li key={i} className="flex items-center justify-between gap-3">
                    <span>
                      {WEEKDAYS[b.weekday]} {hr(b.hour)} · <b>{b.station}</b>
                    </span>
                    <span className="tabular-nums text-muted">
                      {b.people} {b.people === 1 ? 'person' : 'people'}, {b.busy}% busy
                      {b.over && <b style={{ color: 'var(--accent)' }}> · over capacity</b>}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="text-sm">
              <h3 className="mb-2 font-semibold">Midday shifts</h3>
              <p>{middayLine(middayByWeekday(w)) || 'No drink work in those hours yet.'}</p>
              <p className="mt-1 text-[12.5px] text-muted">Auto-schedule puts the midday shift (4 to 10 hours after opening) at whichever station has more drink work then.</p>
            </div>
          </div>
          <div className="border-t border-line pt-3 text-[12.5px] text-muted">
            <button type="button" className="font-medium text-ink hover:underline" onClick={() => setHow(!how)} aria-expanded={how}>
              How this is worked out {how ? '▴' : '▾'}
            </button>
            {how && (
              <div className="mt-2 flex flex-col gap-2">
                <p>
                  Average of {range(w.from, w.to)} Touchpoint sales, turned into drinks at {fmtMoney(w.salesPerDrinkCents)} per drink (from the drink mix over the same dates).
                  {d.feedMix?.hourly ? ' Each hour uses its own drink mix from the Touchpoint feed.' : w.hourWindowPulls > 0 ? ` ${w.hourWindowPulls} hour-specific All Options pulls use their own mix for the hours they cover.` : ''} Each cell is the minutes of drink work that hour ÷ {d.capacity} minutes per person, rounded up to a whole person: any drink work needs someone there, and anything over one person's hour needs another. Hover a cell (or press and hold on a phone) to see how busy that is. Window isn't counted.
                </p>
                <p>
                  {w.caps ? `A station never needs more people than can work it at once: ${w.caps.hotBar} at Hot Bar, ${w.caps.middle} at Middle (set by admins). ` : ''}A cell marked + has more drink work than that: more people won't help there, so expect slower service, or look at what slows that station down.
                </p>
                <p>
                  Seconds of work per drink{d.custom ? ' (set for this shop)' : ' (defaults)'}: {TIMING_STEPS.map((k) => `${TIMING_LABEL[k].label} ${d.timing[k]}`).join(' · ')}. {isOverseer ? 'Change them under Station workload setup below.' : 'Your regional manager sets them.'}
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </Panel>
  )
}

export function WorkloadSetup({ storeId, storeName }: { storeId: number; storeName: string }) {
  const q = useWorkload(storeId)
  const [edit, setEdit] = useState<Partial<Record<string, string>>>({})
  const [cap, setCap] = useState<string | null>(null)
  const save = useAction((v: { timing?: Record<string, number>; capacity?: number; reset?: boolean }) => api('/workload/timing', { method: 'PUT', body: { storeId, ...v } }))
  if (q.isLoading) return <Loading />
  if (q.error || !q.data) return <ErrorNote error={q.error} />
  const d = q.data
  const dirty = Object.keys(edit).length > 0 || cap != null
  const done = (m: string) => () => (setEdit({}), setCap(null), toast(m))

  return (
    <>
      <Panel title="Station timing" actions={d.custom ? <Pill status="info">Custom</Pill> : <Pill>Defaults</Pill>}>
        <div className="flex flex-col gap-3 text-sm">
          <p className="text-muted">Seconds of hands-on work per drink, for Station workload on Store data and the auto-schedule's midday station.</p>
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

      <Panel title="Measured pace">
        {!d.pace ? (
          <p className="text-sm text-muted">With a few weeks of timecards and sales for the same dates (at least 40 hours with crew on the clock), Crew measures {storeName}'s real pace from its fastest busy hours.</p>
        ) : (
          <div className="flex flex-col gap-3 text-sm">
            <p className="text-muted">
              {d.pace.days} days with timecards and sales, {range(d.pace.from, d.pace.to)}.
            </p>
            <p>
              At the fastest busy hours ({d.pace.hoursUsed} hours with {d.pace.busyDrinks}+ drinks), the crew made about <b>{Math.round(d.pace.avgDrinks)} drinks an hour with {Math.round(d.pace.avgCrew)} people</b> on the clock. That's about <b>{d.pace.capacity} minutes of drink work an hour</b> for each person besides Window
              {d.pace.capacity === d.capacity ? ', which is what Station workload uses now.' : ` (Station workload uses ${d.capacity}).`}
            </p>
            {d.pace.capacity !== d.capacity && (
              <Button className="self-start" loading={save.isPending} onClick={() => save.mutate({ capacity: d.pace!.capacity }, { onSuccess: done(`${storeName} now uses ${d.pace!.capacity} minutes.`) })}>
                Use {d.pace.capacity} minutes for {storeName}
              </Button>
            )}
          </div>
        )}
      </Panel>

      <Panel title="Drink mix on file">
        {d.feedMix && (
          <p className="mb-2 text-sm">
            From the Touchpoint feed: {d.feedMix.days} days, {range(d.feedMix.from, d.feedMix.to)}
            {d.feedMix.hourly ? ', by hour' : ''}.
          </p>
        )}
        {!d.pulls.length ? (
          <p className="text-sm text-muted">{d.feedMix ? 'No All Options files uploaded (none needed while the feed runs).' : 'No All Options pulls imported yet.'}</p>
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
    </>
  )
}

// Cell details: on a computer they appear next to the cursor after resting on a cell; on a phone or tablet,
// after pressing and holding. 400 ms is long enough not to flicker while the mouse passes over the grid, and
// close to the phone's own long-press.
const TIP_DELAY = 400

interface Tip {
  x: number
  y: number
  touch: boolean
  title: string
  people: number
  busy: number
  drinks: number
  minutes: number
  over: boolean
}

function useCellTip() {
  const [tip, setTip] = useState<Tip | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const pos = useRef({ x: 0, y: 0 })
  const shown = useRef(false)
  shown.current = !!tip
  const clear = () => window.clearTimeout(timer.current)
  // A touch tip stays until the next tap or scroll anywhere.
  useEffect(() => {
    if (!tip?.touch) return
    const close = () => setTip(null)
    const t = window.setTimeout(() => {
      document.addEventListener('pointerdown', close)
      window.addEventListener('scroll', close, true)
    })
    return () => (window.clearTimeout(t), document.removeEventListener('pointerdown', close), window.removeEventListener('scroll', close, true))
  }, [tip?.touch])
  useEffect(() => clear, [])
  const handlers = (data: Omit<Tip, 'x' | 'y' | 'touch'>) => ({
    onPointerEnter: (e: ReactPointerEvent) => {
      if (e.pointerType !== 'mouse') return
      pos.current = { x: e.clientX, y: e.clientY }
      clear()
      // Already showing one: move straight to this cell.
      if (shown.current) setTip({ ...data, ...pos.current, touch: false })
      else timer.current = window.setTimeout(() => setTip({ ...data, ...pos.current, touch: false }), TIP_DELAY)
    },
    onPointerMove: (e: ReactPointerEvent) => {
      if (e.pointerType !== 'mouse') return
      pos.current = { x: e.clientX, y: e.clientY }
      if (shown.current) setTip((t) => (t && !t.touch ? { ...t, ...pos.current } : t))
    },
    onPointerLeave: (e: ReactPointerEvent) => {
      if (e.pointerType !== 'mouse') return
      clear()
      setTip(null)
    },
    onPointerDown: (e: ReactPointerEvent) => {
      if (e.pointerType === 'mouse') return
      const at = { x: e.clientX, y: e.clientY }
      clear()
      timer.current = window.setTimeout(() => setTip({ ...data, ...at, touch: true }), TIP_DELAY)
    },
    // Lifting the finger early, or scrolling, cancels it.
    onPointerUp: clear,
    onPointerCancel: clear,
    onContextMenu: (e: { preventDefault: () => void }) => e.preventDefault(),
  })
  return { tip, handlers }
}

function CellTip({ tip }: { tip: Tip }) {
  const w = 208
  // Mouse: below-right of the cursor (flipped near the right edge). Touch: above the finger, where it can be seen.
  const left = tip.touch ? Math.min(Math.max(8, tip.x - w / 2), window.innerWidth - w - 8) : tip.x + 14 + w > window.innerWidth - 8 ? tip.x - 14 - w : tip.x + 14
  const style = tip.touch ? { left, top: tip.y - 16, transform: 'translateY(-100%)' } : { left, top: tip.y + 16 }
  const over = tip.busy > 100
  // Into <body>: the page's fade-in animation would otherwise shift a fixed-position box.
  return createPortal(
    <div role="tooltip" className="animate-scale-in pointer-events-none fixed z-50 rounded-[10px] border border-line bg-surface px-3 py-2.5 text-[12.5px] shadow-md" style={{ ...style, width: w }}>
      <div className="font-medium">{tip.title}</div>
      <div className="mt-1.5 flex items-baseline justify-between gap-2">
        <span className="text-muted">Busy</span>
        <span className="text-[15px] font-semibold tabular-nums" style={over ? { color: 'var(--accent)' } : undefined}>
          {tip.busy}%
        </span>
      </div>
      {tip.over && <p className="mt-0.5 font-medium" style={{ color: 'var(--accent)' }}>Over capacity: more work than {tip.people} people can keep up with here</p>}
      <p className="mt-0.5 text-muted">
        {tip.people === 0
          ? 'No drink work'
          : tip.people === 1
            ? "Of one person's hour"
            : `Of one person's hour, so ${tip.people} people (about ${Math.round(tip.busy / tip.people)}% each)`}
      </p>
      <p className="mt-1.5 tabular-nums text-faint">
        {Math.round(tip.drinks)} drinks · {Math.round(tip.minutes)} min of work
      </p>
    </div>,
    document.body,
  )
}

function HeatMap({ w, station }: { w: Workload; station: 'hotBar' | 'middle' }) {
  const { tip, handlers } = useCellTip()
  const name = station === 'hotBar' ? 'Hot Bar' : 'Middle'
  const get = (c: WorkloadCell) => (station === 'hotBar' ? { min: c.hotBarMinutes, ppl: c.hotBarPeople, busy: c.hotBarBusy, over: !!c.hotBarOver } : { min: c.middleMinutes, ppl: c.middlePeople, busy: c.middleBusy, over: !!c.middleOver })
  const byKey = new Map(w.cells.map((c) => [`${c.weekday}|${c.hour}`, c]))
  const max = Math.max(1, ...w.cells.map((c) => get(c).min))
  return (
    <div className="min-w-0">
      <h3 className="mb-1 text-sm font-semibold">{name}</h3>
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
                  if (!c) return <td key={wd} className="h-9 rounded-md bg-sunken" />
                  const v = get(c)
                  const pct = Math.round((v.min / max) * 85)
                  return (
                    <td
                      key={wd}
                      {...handlers({ title: `${WEEKDAYS[wd]} ${hr(h)} · ${name}`, people: v.ppl, busy: v.busy, drinks: c.drinks, minutes: v.min, over: v.over })}
                      aria-label={`${WEEKDAYS[wd]} ${hr(h)}: ${v.ppl} ${v.ppl === 1 ? 'person' : 'people'}${v.over ? ', over capacity' : ''}, ${v.busy}% busy, ${Math.round(c.drinks)} drinks`}
                      className="h-9 cursor-default select-none rounded-md text-center [-webkit-touch-callout:none]"
                      style={{ background: `color-mix(in srgb, var(--accent) ${pct}%, var(--bg-sunken))`, color: pct > 50 ? 'var(--accent-fg)' : undefined }}
                    >
                      {v.ppl}
                      {v.over && '+'}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {tip && <CellTip tip={tip} />}
    </div>
  )
}
