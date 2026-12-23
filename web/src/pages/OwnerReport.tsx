// Owner report (docs/owner-reports.md): a printable report for regional managers and admins to take to the owner.
// All their shops, one shop or a few to compare, over the last 13 whole weeks: the headline, each shop at a glance,
// trends, a side-by-side comparison, each shop's recommendations, and lists for upper management. Printed with the
// browser (Save as PDF works too) or downloaded as CSV; both are logged.
import { useRef, useState, type ReactNode } from 'react'
import { ROLE_LABEL, type Role } from '../../../shared/constants'
import { fmtDate } from '../../../shared/dates'
import { AREA_LABEL, AREA_SHORT, type Area, type Letter, type ShopGrade } from '../../../shared/shopGrades'
import { TREND_LABEL, type Extras, type Management, type Rec, type Trend, type TrendKey, type Week } from '../../../shared/ownerReport'
import { api, useApi } from '../lib/api'
import { Button, Checkbox, ErrorNote, Loading } from '../ui/kit'
import { Sheet } from './Print'
import { DatesButton, DatesPanel, resolveDates, useReportDates, type DatesChoice } from './ReportDates'

interface Shop extends ShopGrade {
  store: string
  extras: Extras | null
  trends: Trend[]
  recs: Rec[]
  strengths: string[]
}
interface Report {
  range: { from: string; to: string }
  prevRange: { from: string; to: string }
  /** What the two periods are called ("Q3 2026", "Q2 2026"). */
  names: { now: string; before: string }
  /** The period ends within the last two weeks, so today's items (overdue, stalled) count. */
  live: boolean
  allShops: { id: number; name: string }[]
  picked: number[]
  averages: Record<string, number>
  weights: Record<Area, number>
  shops: Shop[]
  recs: Rec[]
  management: Management
}

const money = (c: number | null | undefined) => (c == null ? '—' : `$${Math.round(c / 100).toLocaleString('en-US')}`)
const cents = (c: number | null | undefined) => (c == null ? '—' : `$${(c / 100).toFixed(2)}`)
const pct = (v: number | null | undefined) => (v == null ? '—' : `${Math.round(v * 10) / 10}%`)
const range = (r: { from: string; to: string }) => `${fmtDate(r.from)} – ${fmtDate(r.to)}`
const mv = (s: ShopGrade, key: string) => s.areas.flatMap((a) => a.measures).find((m) => m.key === key)?.value ?? null
const signedPct = (v: number | null) => (v == null ? '—' : `${v > 0 ? '+' : ''}${v}%`)

export function OwnerReportPage({ embedded = false, storeIds, setStoreIds, datesChoice, setDatesChoice }: { embedded?: boolean; storeIds?: number[]; setStoreIds?: (f: (p: number[]) => number[]) => void; datesChoice?: DatesChoice; setDatesChoice?: (c: DatesChoice) => void }) {
  // Inside Reports the dates are shared with the other tabs; the standalone print page keeps its own.
  const ownDates = useReportDates()
  const choice = datesChoice ?? ownDates.choice
  const setChoice = setDatesChoice ?? ownDates.setChoice
  const [datesOpen, setDatesOpen] = useState(false)
  const initial = new URLSearchParams(window.location.search).get('stores')
  const [own, setOwn] = useState<number[]>(initial ? initial.split(',').map(Number).filter(Boolean) : [])
  // Inside Reports the shop selection is shared with the other tabs.
  const picked = storeIds ?? own
  const setPicked = (v: number[] | ((p: number[]) => number[])) => (setStoreIds ?? setOwn)(typeof v === 'function' ? v : () => v)
  const [choosing, setChoosing] = useState(false)
  const q = useApi<Report>(`/reports/owner?${picked.length ? `storeIds=${picked.join(',')}&` : ''}${resolveDates(choice).query}`)
  const d = q.data
  const log = (kind: 'print' | 'csv') => api('/reports/owner/printed', { method: 'POST', body: { storeIds: d?.picked ?? [], kind } }).catch(() => undefined)
  const print = () => {
    log('print')
    window.print()
  }
  // Keep the shop list (and the last report) on screen while a new pick loads.
  const last = useRef<Report | null>(null)
  if (d) last.current = d
  const all = last.current?.allShops ?? []
  const toggle = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  const label = !picked.length ? `All my shops (${all.length})` : picked.length === 1 ? all.find((s) => s.id === picked[0])?.name ?? '1 shop' : `${picked.length} shops`
  return (
    <Sheet
      title={!d ? 'Shop report' : d.shops.length === 1 ? `Shop report: ${d.shops[0].store}` : picked.length ? `Shop comparison: ${d.shops.length} shops` : 'Shop report: all shops'}
      sub={d ? `${d.names.now}${d.names.now.includes('–') ? '' : ` (${range(d.range)})`} · compared with ${d.names.before}${d.names.before.includes('–') ? '' : ` (${range(d.prevRange)})`}` : ''}
      back="/reports/owner"
      embedded={embedded}
      onPrint={print}
      controls={
        <>
          <DatesButton choice={choice} open={datesOpen} onToggle={() => (setDatesOpen(!datesOpen), setChoosing(false))} />
          <Button onClick={() => (setChoosing(!choosing), setDatesOpen(false))}>{label} ▾</Button>
          {d && (
            <Button icon="download" onClick={() => (log('csv'), downloadCsv(d))}>
              Download CSV
            </Button>
          )}
        </>
      }
    >
      {datesOpen && <DatesPanel paper choice={choice} onChange={setChoice} />}
      {choosing && (
        <div className="mb-4 rounded-md border border-neutral-300 p-3 print:hidden">
          <div className="mb-2 flex flex-wrap items-center gap-3 text-[12px]">
            <b>Shops in this report</b>
            <button type="button" className="underline" onClick={() => setPicked([])}>
              All my shops
            </button>
            <span className="text-neutral-500">Grades and "other shops" averages always count all your shops.</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {all.map((s) => (
              <Checkbox key={s.id} checked={picked.includes(s.id)} onChange={() => toggle(s.id)} label={s.name} />
            ))}
          </div>
        </div>
      )}
      {q.isLoading ? <Loading /> : q.error || !d ? <ErrorNote error={q.error} /> : <Body d={d} />}
    </Sheet>
  )
}

function Body({ d }: { d: Report }) {
  const shops = d.shops
  const graded = shops.filter((s) => s.letter)
  const sum = (f: (e: Extras) => number | null) => shops.reduce((a, s) => a + (s.extras ? (f(s.extras) ?? 0) : 0), 0)
  const mean = (xs: (number | null)[]) => {
    const v = xs.filter((x): x is number => x != null)
    return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null
  }
  const sales = sum((e) => e.now.salesCents)
  const hasBefore = shops.some((s) => s.extras?.before)
  const salesBefore = hasBefore ? shops.reduce((a, s) => a + (s.extras?.before?.salesCents ?? 0), 0) : null
  // Days with sales in each period, so a shorter record (the feed started partway) is said, not hidden.
  const daysNow = shops.reduce((a, s) => a + (s.extras?.now.days ?? 0), 0)
  const daysBefore = shops.reduce((a, s) => a + (s.extras?.before?.days ?? 0), 0)
  const short = hasBefore && daysBefore < daysNow * 0.9 ? ` (sales on ${Math.round((daysBefore / Math.max(1, daysNow)) * 100)}% as many days)` : ''
  const was = (f: (e: Extras) => number | null | undefined, fmt: (v: number | null) => string) => (hasBefore ? `was ${fmt(mean(shops.map((s) => (s.extras ? (f(s.extras) ?? null) : null))))}` : '')
  const growth = mean(shops.map((s) => mv(s, 'salesGrowthPct')))
  const spread = (['A', 'B', 'C', 'D', 'F'] as Letter[]).map((l) => [l, graded.filter((s) => s.letter === l).length] as const).filter(([, n]) => n)
  const m = d.management
  const compare = shops.length >= 2 && shops.length <= 6
  return (
    <div className="flex flex-col gap-4">
      <Section title="Headline">
        <div className="grid grid-cols-4 gap-2">
          <Tile label="Sales" value={money(sales)} sub={`${salesBefore != null ? `was ${money(salesBefore)}${short} · ` : ''}${growth == null ? 'no year-ago sales yet' : `${signedPct(growth)} growth (average)`}`} />
          <Tile label="Labor (average)" value={pct(mean(shops.map((s) => s.extras?.now.laborPct ?? null)))} sub={`${was((e) => e.before?.laborPct, pct)}${hasBefore ? ' · ' : ''}${money(mean(shops.map((s) => s.extras?.now.splhCents ?? null)))} sales per labor hour`} />
          <Tile label="Average ticket" value={cents(mean(shops.map((s) => s.extras?.now.avgTicketCents ?? null)))} sub={`${was((e) => e.before?.avgTicketCents, cents)}${hasBefore ? ' · ' : ''}On time ${pct(mean(shops.map((s) => s.extras?.now.onTimePct ?? null)))}`} />
          <Tile label="Money at stake" value={m.moneyTotal.laborOverCents == null && m.moneyTotal.compCents == null ? '—' : money((m.moneyTotal.laborOverCents ?? 0) + (m.moneyTotal.compCents ?? 0))} sub={`Labor over target ${m.moneyTotal.laborOverCents == null ? 'not known yet' : money(m.moneyTotal.laborOverCents)} · comps ${m.moneyTotal.compCents == null ? 'not known yet' : money(m.moneyTotal.compCents)}`} />
        </div>
        {spread.length > 0 && (
          <p className="mt-2">
            <b>Grades:</b> {spread.map(([l, n]) => `${n} ${l}`).join(' · ')}
            {shops.length > graded.length ? ` · ${shops.length - graded.length} new or without enough data` : ''}
          </p>
        )}
        {d.recs.length > 0 && (
          <>
            <h3 className="mt-3 font-bold">Top recommendations</h3>
            <ol className="ml-4 list-decimal">
              {d.recs.map((r, i) => (
                <li key={i} className="mt-1">
                  <b>{r.store}</b>
                  {r.alsoAt?.length ? ` (also ${r.alsoAt.join(', ')})` : ''}: {r.text}
                </li>
              ))}
            </ol>
          </>
        )}
      </Section>

      <Section title="Shops at a glance" note={hasBefore ? `Small numbers underneath: ${d.names.before}. Growth is against the same weeks last year when there's a year of sales.` : undefined}>
        <Table
          head={['Shop', 'Grade', 'Sales', 'Growth', 'Labor %', 'Sales / labor hr', 'Ticket', 'On time', 'Turnover', 'Comps']}
          rows={shops.map((s) => [
            s.store,
            <Grade s={s} />,
            <Two v={money(s.extras?.now.salesCents)} was={s.extras?.before ? `${money(s.extras.before.salesCents)}${s.extras.before.days < s.extras.now.days * 0.9 ? ` (${s.extras.before.days} days)` : ''}` : null} />,
            signedPct(mv(s, 'salesGrowthPct')),
            <Two v={pct(s.extras?.now.laborPct)} was={s.extras?.before ? pct(s.extras.before.laborPct) : null} />,
            <Two v={money(s.extras?.now.splhCents)} was={s.extras?.before ? money(s.extras.before.splhCents) : null} />,
            <Two v={cents(s.extras?.now.avgTicketCents)} was={s.extras?.before ? cents(s.extras.before.avgTicketCents) : null} />,
            <Two v={pct(s.extras?.now.onTimePct)} was={s.extras?.before ? pct(s.extras.before.onTimePct) : null} />,
            pct(mv(s, 'turnoverPct')),
            pct(mv(s, 'compPct')),
          ])}
        />
      </Section>

      <Section title="Money and people" note={hasBefore ? `Small numbers underneath: ${d.names.before}.` : undefined}>
        <Table
          head={['Shop', 'Discounts', 'Comps', 'Labor off the schedule', 'Overtime', 'Hired', 'Left']}
          rows={shops.map((s) => {
            const n = s.extras?.now
            const b = s.extras?.before
            const ofSales = (c: number | null | undefined) => (c == null ? '—' : `${money(c)}${n?.salesCents ? ` (${pct((c / n.salesCents) * 100)})` : ''}`)
            return [
              s.store,
              <Two v={ofSales(n?.discountCents)} was={b ? money(b.discountCents) : null} />,
              <Two v={ofSales(n?.compCents)} was={b ? money(b.compCents) : null} />,
              <Two v={money(n?.offScheduleCents)} was={b ? money(b.offScheduleCents) : null} />,
              <Two v={money(n?.overtimeCents)} was={b ? money(b.overtimeCents) : null} />,
              <Two v={String(n?.hires ?? '—')} was={b ? String(b.hires ?? '—') : null} />,
              <Two v={String(n?.left ?? '—')} was={b ? String(b.left ?? '—') : null} />,
            ]
          })}
        />
        <p className="mt-1 text-[9.5px] text-neutral-600">Discounts and comps from the Touchpoint feed. Labor off the schedule: clocked in early, out late or on days nobody was scheduled (Reports → Labor has who). Overtime at 1.5×.</p>
      </Section>

      {compare && (
        <Section title="Side by side">
          <Table
            head={['', ...shops.map((s) => s.store), 'All my shops']}
            rows={[
              ['Overall', ...shops.map((s) => <Grade s={s} />), '—'],
              ...(Object.keys(AREA_LABEL) as Area[]).map((a) => [`${AREA_LABEL[a]} (${d.weights[a]}%)`, ...shops.map((s) => letterScore(s.areas.find((x) => x.area === a))), '—']),
              ...COMPARE.map(([key, labelText, fmt]) => [labelText, ...shops.map((s) => fmt(mv(s, key))), fmt(d.averages[key] ?? null)]),
            ]}
          />
        </Section>
      )}

      <Section title={hasBefore ? `Trends: ${d.names.now} against ${d.names.before}` : `Trends, ${d.names.now}`} note={`${hasBefore ? 'Sales as an average week, so periods of different lengths compare.' : 'First 4 weeks against the last 4.'} Steady = within 3% (or 1 point for percentages). The line is week by week.`}>
        <Table
          head={['Shop', ...(Object.keys(TREND_LABEL) as TrendKey[]).map((k) => TREND_LABEL[k])]}
          rows={shops.map((s) => [s.store, ...(Object.keys(TREND_LABEL) as TrendKey[]).map((k) => <TrendCell t={s.trends.find((t) => t.key === k)} weeks={s.extras?.weeks ?? []} k={k} />)])}
        />
      </Section>

      {shops.map((s) => (
        <Section key={s.storeId} title={s.store} right={<Grade s={s} />}>
          <p className="text-neutral-700">{s.areas.map((a) => `${AREA_SHORT[a.area]} ${a.letter ?? '—'}`).join(' · ')}</p>
          {s.strengths.length > 0 && (
            <p className="mt-1">
              <b>Going well:</b> {s.strengths.join(' · ')}
            </p>
          )}
          {s.recs.length ? (
            <ol className="ml-4 mt-1 list-decimal">
              {s.recs.map((r, i) => (
                <li key={i} className="mt-0.5">
                  {r.text}
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-1 text-neutral-600">No numbers far enough behind to need a recommendation.</p>
          )}
        </Section>
      ))}

      <Section title="For upper management">
        <div className="grid grid-cols-2 gap-x-6 gap-y-3">
          <List title={`Money at stake (${d.names.now})`} empty="No labor over target or comps on record.">
            {m.money
              .filter((x) => (x.laborOverCents ?? 0) + (x.compCents ?? 0) > 0)
              .sort((a, b) => (b.laborOverCents ?? 0) + (b.compCents ?? 0) - ((a.laborOverCents ?? 0) + (a.compCents ?? 0)))
              .map((x) => `${x.store}: ${[x.laborOverCents != null && `labor over ${money(x.laborOverCents)}`, x.compCents != null && `comps ${money(x.compCents)}`].filter(Boolean).join(', ')}`)}
          </List>
          <List title="Watch list" empty="No grades falling and no sales drops of 5% or more.">
            {m.watch.map((w) => `${w.store}: ${w.why}`)}
          </List>
          <List title="Learn from (best in each area)" empty={shops.length > 1 ? 'No shop is at a B or better in any area yet.' : 'Pick two or more shops to compare.'}>
            {m.learnFrom.map((x) => `${AREA_LABEL[x.area]}: ${x.store} (${x.letter ?? '—'}, ${Math.floor(x.score)})`)}
          </List>
          <List title="Leadership bench (as of today)" empty="Nobody marked ready yet.">
            {[...m.bench.map((b) => `${b.store}: ${b.people.map((p) => `${p.name} (${ROLE_LABEL[p.role as Role] ?? p.role})`).join(', ')}`), ...(m.noBench.length ? [`No one ready at ${m.noBench.length} shop${m.noBench.length === 1 ? '' : 's'}: ${m.noBench.join(', ')}`] : [])]}
          </List>
          <List title="Over capacity (weekly rush hours with more drink work than the station can take)" empty="No station over capacity, or no drink data yet.">
            {m.capacity.map((c) => `${c.store}: ${c.hours} hours, e.g. ${c.example}`)}
          </List>
          <List title="Weakest stretch of the week (sales per labor hour)" empty="Needs a few weeks of timecards.">
            {m.weakestPart.map((w) => `${w.store}: ${w.text}`)}
          </List>
        </div>
      </Section>
      <p className="text-[9.5px] text-neutral-600">Recommendations are written by Crew from the numbers, not by AI, and are meant to start a conversation. Grades and "other shops" averages count all of the viewer's shops. Numbers without enough data are left out.{d.live ? '' : ' This period ended more than two weeks ago, so things only known today (overdue items, people stalled, answer times) aren\'t graded; the leadership bench is as of today.'}</p>
    </div>
  )
}

const COMPARE: [string, string, (v: number | null) => string][] = [
  ['salesGrowthPct', 'Sales growth', signedPct],
  ['avgTicketCents', 'Average ticket', cents],
  ['addonPct', 'Drinks with an add-on', pct],
  ['splhCents', 'Sales per labor hour', money],
  ['laborOverPts', 'Labor over target (points)', (v) => (v == null ? '—' : String(v))],
  ['compPct', 'Comps', pct],
  ['onTimePct', 'On time', pct],
  ['shortHandedPct', 'Rush hours short-handed', pct],
  ['turnoverPct', 'Turnover per year', pct],
  ['overdueItems', 'Overdue reviews and follow-ups', (v) => (v == null ? '—' : String(v))],
]

function letterScore(a: ShopGrade['areas'][number] | undefined) {
  return a?.letter ? `${a.letter} (${Math.floor(a.score ?? 0)})` : '—'
}

function Grade({ s }: { s: ShopGrade }) {
  if (!s.letter) return <span className="text-neutral-500">{s.isNew ? 'New' : '—'}</span>
  return (
    <span className="whitespace-nowrap">
      <b className="inline-block min-w-[1.4em] rounded border border-black px-1 text-center">{s.letter}</b>
      {s.trend === 'up' ? ' ▲' : s.trend === 'down' ? ' ▼' : ''}
    </span>
  )
}

function Two({ v, was }: { v: string; was: string | null }) {
  return (
    <span className="whitespace-nowrap">
      {v}
      {was != null && <span className="block text-[9.5px] text-neutral-500">{was}</span>}
    </span>
  )
}

function TrendCell({ t, weeks, k }: { t: Trend | undefined; weeks: Week[]; k: TrendKey }) {
  const vals = weeks.map((w) => (k === 'salesCents' ? (w.salesCents > 0 ? w.salesCents : null) : w[k]))
  if (!t || t.dir == null) return <span className="text-neutral-500">No data to compare</span>
  const unit = k === 'laborPct' || k === 'onTimePct' ? ' pts' : '%'
  return (
    <span className="flex items-center gap-1.5 whitespace-nowrap">
      <Spark vals={vals} />
      <span style={{ color: t.good === false ? '#b42318' : t.good ? '#067647' : undefined }}>
        {t.dir === 'steady' ? 'Steady' : `${t.dir === 'up' ? '▲' : '▼'} ${Math.abs(t.change!)}${unit}`}
      </span>
    </span>
  )
}

function Spark({ vals }: { vals: (number | null)[] }) {
  const v = vals.map((x, i) => [i, x] as const).filter((p): p is readonly [number, number] => p[1] != null)
  if (v.length < 2) return null
  const lo = Math.min(...v.map((p) => p[1]))
  const hi = Math.max(...v.map((p) => p[1]))
  const pts = v.map(([i, x]) => `${(i / Math.max(1, vals.length - 1)) * 48},${14 - ((x - lo) / (hi - lo || 1)) * 12}`).join(' ')
  return (
    <svg width="50" height="16" aria-hidden className="shrink-0">
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  )
}

function Section({ title, right, note, children }: { title: string; right?: ReactNode; note?: string; children: ReactNode }) {
  return (
    <section className="break-inside-avoid">
      <div className="mb-1.5 flex items-baseline gap-2 border-b border-neutral-400 pb-0.5">
        <h2 className="text-[13.5px] font-bold">{title}</h2>
        {right}
        {note && <span className="ml-auto text-[9.5px] text-neutral-600">{note}</span>}
      </div>
      {children}
    </section>
  )
}

function Tile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded border border-neutral-300 px-2 py-1.5">
      <div className="text-[10px] uppercase tracking-wide text-neutral-600">{label}</div>
      <div className="text-[16px] font-bold tabular-nums">{value}</div>
      <div className="text-[10px] text-neutral-600">{sub}</div>
    </div>
  )
}

function Table({ head, rows }: { head: ReactNode[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[10.5px] tabular-nums">
        <thead>
          <tr className="border-b border-neutral-400 text-left">
            {head.map((h, i) => (
              <th key={i} className="py-0.5 pr-2 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-neutral-200">
              {r.map((c, j) => (
                <td key={j} className={j === 0 ? 'py-0.5 pr-2 font-medium' : 'py-0.5 pr-2'}>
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

function List({ title, empty, children }: { title: string; empty: string; children: string[] }) {
  return (
    <div className="break-inside-avoid">
      <h3 className="font-bold">{title}</h3>
      {children.length ? (
        <ul className="ml-4 list-disc">
          {children.slice(0, 8).map((t, i) => (
            <li key={i}>{t}</li>
          ))}
          {children.length > 8 && <li className="text-neutral-600">and {children.length - 8} more</li>}
        </ul>
      ) : (
        <p className="text-neutral-600">{empty}</p>
      )}
    </div>
  )
}

/** One row per shop with every number, for a spreadsheet. */
function downloadCsv(d: Report) {
  const keys = [...new Set(d.shops.flatMap((s) => s.areas.flatMap((a) => a.measures.map((m) => m.key))))]
  const labels = new Map(d.shops.flatMap((s) => s.areas.flatMap((a) => a.measures.map((m) => [m.key, m.label] as const))))
  const head = ['Shop', 'Grade', 'Score', 'Trend', ...(Object.keys(AREA_LABEL) as Area[]).map((a) => `${AREA_LABEL[a]} grade`), 'Sales', 'Labor %', 'Sales per labor hour', 'Average ticket', 'On time %', 'Labor over target $', 'Comps $', 'Discounts $', 'Labor off the schedule $', 'Overtime $', 'Hired', 'Left', ...keys.map((k) => labels.get(k) ?? k), ...(Object.keys(TREND_LABEL) as TrendKey[]).map((k) => `${TREND_LABEL[k]} change`), 'Recommendations']
  const n = (v: number | null | undefined) => (v == null ? '' : String(v))
  const rows = d.shops.map((s) => [
    s.store,
    s.letter ?? '',
    n(s.score),
    s.trend ?? '',
    ...(Object.keys(AREA_LABEL) as Area[]).map((a) => s.areas.find((x) => x.area === a)?.letter ?? ''),
    n(s.extras ? s.extras.now.salesCents / 100 : null),
    n(s.extras?.now.laborPct),
    n(s.extras?.now.splhCents != null ? s.extras.now.splhCents / 100 : null),
    n(s.extras?.now.avgTicketCents != null ? s.extras.now.avgTicketCents / 100 : null),
    n(s.extras?.now.onTimePct),
    n(s.extras?.laborOverCents != null ? s.extras.laborOverCents / 100 : null),
    n(s.extras?.now.compCents != null ? s.extras.now.compCents / 100 : null),
    n(s.extras?.now.discountCents != null ? s.extras.now.discountCents / 100 : null),
    n(s.extras?.now.offScheduleCents != null ? s.extras.now.offScheduleCents / 100 : null),
    n(s.extras?.now.overtimeCents != null ? s.extras.now.overtimeCents / 100 : null),
    n(s.extras?.now.hires),
    n(s.extras?.now.left),
    ...keys.map((k) => n(mv(s, k))),
    ...(Object.keys(TREND_LABEL) as TrendKey[]).map((k) => n(s.trends.find((t) => t.key === k)?.change)),
    s.recs.map((r) => r.text).join(' | '),
  ])
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  const csv = [head, ...rows].map((r) => r.map((c) => esc(String(c))).join(',')).join('\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
  a.download = `shop-report-${d.range.from}-to-${d.range.to}.csv`
  a.click()
  URL.revokeObjectURL(a.href)
}
