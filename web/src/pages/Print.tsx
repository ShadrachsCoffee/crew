// Printouts (requested by Dustin, Dec 17, 2026; docs/shop-grades.md §4): a check-in sheet for one person and a
// one-page store summary. Plain black on white, letter size, opened outside the app's menu and printed with the
// browser (which can also save a PDF). Each print is logged. Nothing here shows wages or labor cost in dollars.
import { useState, type ReactNode } from 'react'
import { Link, useRoute } from 'wouter'
import { POSITION_LABEL, POSITIONS, ROLE_LABEL, WEEKDAYS, type Position, type Role } from '../../../shared/constants'
import { fmtDate, fmtDateLong, fmtMinutesOfDay, fmtMoney } from '../../../shared/dates'
import { MARK_LABEL, type ScoreLine } from '../../../shared/scorecard'
import { PART_LABEL, type Period } from '../../../shared/storeData'
import { RATING_LABEL } from '../../../shared/teamRecords'
import { useApp } from '../App'
import { api, useApi } from '../lib/api'
import { localToday } from '../lib/util'
import { Button, Checkbox, ErrorNote, Loading, Segmented } from '../ui/kit'
import type { StoreData } from './StoreData'

/** The printable page. `embedded` shows it inside the app (the Reports tabs): no Back link, no full-screen frame. */
export function Sheet({ title, sub, back, controls, onPrint, children, embedded }: { title: string; sub: string; back: string; controls?: ReactNode; onPrint: () => void; children: ReactNode; embedded?: boolean }) {
  const { me } = useApp()
  return (
    <div className={embedded ? 'print:bg-white' : 'min-h-screen bg-sunken print:bg-white'}>
      <div className={embedded ? 'flex flex-wrap items-center gap-3 print:hidden' : 'sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-3 print:hidden'}>
        {!embedded && (
          <Link href={back} className="text-[13px] text-muted hover:text-ink">
            ← Back
          </Link>
        )}
        <div className="flex-1" />
        {controls}
        <Button variant="primary" icon="print" onClick={onPrint}>
          Print
        </Button>
      </div>
      <div className={`print-sheet mx-auto ${embedded ? 'mb-6 mt-4 rounded-sm border border-line' : 'my-6'} w-full max-w-[8.5in] bg-white px-[0.6in] py-[0.5in] text-[11.5px] leading-snug text-black shadow print:my-0 print:max-w-none print:p-0 print:shadow-none`}>
        <header className="mb-3 flex items-center gap-3 border-b-2 border-black pb-3">
          <img src="/CircleS-LightMode.svg" alt="" className="h-9 w-9" />
          <div className="flex-1">
            <div className="text-[18px] font-bold leading-tight">{title}</div>
            <div className="text-[11.5px] text-neutral-600">{sub}</div>
          </div>
        </header>
        {children}
        <footer className="mt-4 flex justify-between border-t border-neutral-300 pt-2 text-[9.5px] text-neutral-600">
          <span>
            Printed by {me.user.firstName} {me.user.lastName} on {fmtDateLong(localToday())}
          </span>
          <span className="font-semibold">Confidential · Shadrach's Coffee</span>
        </footer>
      </div>
    </div>
  )
}

const H = ({ children }: { children: ReactNode }) => <h2 className="mb-1 mt-3 border-b border-neutral-400 pb-0.5 text-[11.5px] font-bold uppercase tracking-wide">{children}</h2>
const Th = ({ children, right }: { children?: ReactNode; right?: boolean }) => <th className={`border-b border-neutral-400 py-1 pr-2 text-[10.5px] font-semibold ${right ? 'text-right' : 'text-left'}`}>{children}</th>
const Td = ({ children, right, muted }: { children?: ReactNode; right?: boolean; muted?: boolean }) => (
  <td className={`border-b border-neutral-200 py-[3px] pr-2 align-top ${right ? 'text-right tabular-nums' : ''} ${muted ? 'text-neutral-600' : ''}`}>{children}</td>
)
const Lines = ({ n }: { n: number }) => (
  <div className="flex flex-col">
    {Array.from({ length: n }, (_, i) => (
      <div key={i} className="h-[22px] border-b border-neutral-400" />
    ))}
  </div>
)

// ---------------------------------------------------------------------------
// Check-in sheet: safe to show the person. No wages, coaching notes, warnings, readiness or other people.
// ---------------------------------------------------------------------------

interface PersonData {
  person: { id: number; firstName: string; lastName: string; role: string | null; storeName: string | null; hireDate: string | null; daysEmployed: number | null }
  latestReview: { date: string; ratings: Record<string, number>; strengths: string; workOn: string; goals: string | null } | null
  reviewAreas: string[]
  recent: { late30: number; late90: number; noShow90: number }
}
interface Insights {
  facts: { shifts: number; checked: number; onTimePct: number | null; positions: Partial<Record<Position, number>>; opensOrCloses: number }
}
interface Card {
  range: { from: string; to: string } | null
  lines: ScoreLine[]
  summary: string | null
}

function scoreValue(v: number | null, l: ScoreLine) {
  if (v == null) return '—'
  if (l.unit === 'cents') return fmtMoney(v)
  if (l.unit === 'pct') return `${Math.round(v)}%`
  if (l.unit === 'secs') return `${Math.round(v)} s`
  if (l.unit === 'pace') return v === 0 ? 'usual' : `${v > 0 ? '+' : '−'}${Math.round(Math.abs(v) * 100)}%`
  return String(v)
}

const tenure = (days: number | null) => (days == null ? '' : days < 60 ? `${days} days` : days < 730 ? `${Math.round(days / 30.4)} months` : `${Math.round((days / 365) * 10) / 10} years`)

export function PersonPrintPage() {
  const [, params] = useRoute('/print/person/:id')
  const id = Number(params?.id)
  const p = useApi<PersonData>(`/people/${id}`)
  const ins = useApi<Insights>(`/people/${id}/insights`)
  const card = useApi<Card>(`/store-data/person/${id}`)
  if (p.isLoading) return <Loading />
  if (p.error || !p.data) return <div className="p-8"><ErrorNote error={p.error} /></div>
  const d = p.data
  const name = `${d.person.firstName} ${d.person.lastName}`
  const print = () => {
    api(`/people/${id}/printed`, { method: 'POST' }).catch(() => undefined)
    window.print()
  }
  const f = ins.data?.facts
  const lines = (card.data?.lines ?? []).filter((l) => l.mark !== 'thin')
  const positions = f ? POSITIONS.filter((x) => (f.positions[x] ?? 0) > 0) : []
  const r = d.latestReview
  return (
    <Sheet
      title={`Check-in: ${name}`}
      sub={[d.person.role ? ROLE_LABEL[d.person.role as Role] : null, d.person.storeName, d.person.hireDate ? `with us ${tenure(d.person.daysEmployed)}` : null].filter(Boolean).join(' · ')}
      back={`/team/${id}`}
      onPrint={print}
    >
      {card.data?.summary && <p className="mb-2 text-[13px] font-semibold">{card.data.summary}</p>}

      <H>How it's going{card.data?.range ? `, ${fmtDate(card.data.range.from)} – ${fmtDate(card.data.range.to)}` : ''}</H>
      {lines.length ? (
        <table className="w-full">
          <thead>
            <tr>
              <Th />
              <Th right>You</Th>
              <Th right>Shop</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.key}>
                <Td>
                  {l.label}
                  {l.estimate ? ' (estimate)' : ''}
                </Td>
                <Td right>{scoreValue(l.them, l)}</Td>
                <Td right muted>
                  {l.shop == null ? '' : scoreValue(l.shop, l)}
                </Td>
                <Td>{l.mark === 'info' ? '' : MARK_LABEL[l.mark]}</Td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-neutral-600">Not enough Touchpoint data yet to compare with the shop.</p>
      )}

      <H>Shifts, last 90 days</H>
      {f ? (
        <div className="grid grid-cols-2 gap-x-6 gap-y-1">
          <div>Shifts worked: {f.shifts}</div>
          <div>On time: {f.onTimePct == null ? '—' : `${f.onTimePct}%`}{f.checked ? ` of ${f.checked} with timecards` : ''}</div>
          <div>Late clock-ins: {d.recent.late90}</div>
          <div>No clock-ins: {d.recent.noShow90}</div>
          <div className="col-span-2">Positions: {positions.length ? positions.map((x) => `${POSITION_LABEL[x]} ${f.positions[x]}`).join(' · ') : '—'}</div>
          <div>Opens or closes: {f.opensOrCloses}</div>
        </div>
      ) : (
        <p className="text-neutral-600">Loading…</p>
      )}

      <H>Last review{r ? `, ${fmtDateLong(r.date)}` : ''}</H>
      {r ? (
        <>
          <div className="mb-1.5 grid grid-cols-2 gap-x-6 gap-y-0.5">
            {d.reviewAreas.map((a) => (
              <div key={a}>
                {a}: <b>{r.ratings[a] != null ? RATING_LABEL[r.ratings[a]] : '—'}</b>
              </div>
            ))}
          </div>
          {r.strengths && <p className="mb-1"><b>Strengths:</b> {r.strengths}</p>}
          {r.workOn && <p className="mb-1"><b>To work on:</b> {r.workOn}</p>}
          {r.goals && <p className="mb-1"><b>Goals:</b> {r.goals}</p>}
        </>
      ) : (
        <p className="text-neutral-600">No review written yet.</p>
      )}

      <H>What's going well</H>
      <Lines n={2} />
      <H>What we'll work on next</H>
      <Lines n={3} />
      <H>Anything you need from us?</H>
      <Lines n={2} />
      <div className="mt-7 grid grid-cols-2 gap-8 text-[10.5px] text-neutral-600">
        <div className="border-t border-black pt-1">Manager · date</div>
        <div className="border-t border-black pt-1">{name} · date</div>
      </div>
    </Sheet>
  )
}

// ---------------------------------------------------------------------------
// Store summary: one page. Shop numbers only, unless the manager adds people (top people by position).
// ---------------------------------------------------------------------------

const money0 = (c: number | null | undefined) => (c == null ? '—' : `$${Math.round(c / 100).toLocaleString()}`)
const pctOf = (v: number | null | undefined) => (v == null ? '—' : `${v}%`)
const chg = (v: number | null, unit = '%') => (v == null ? '' : `${v > 0 ? '+' : ''}${v}${unit}`)

export function StoreDataPrintPage() {
  const { store } = useApp()
  const [period, setPeriod] = useState<Period>('4w')
  const [withPeople, setWithPeople] = useState(false)
  const q = useApi<StoreData>(store ? `/store-data?storeId=${store.id}&period=${period}` : null)
  if (!store) return null
  const d = q.data
  const print = () => {
    api('/store-data/printed', { method: 'POST', body: { storeId: store.id, withPeople } }).catch(() => undefined)
    window.print()
  }
  const team = d?.team.filter((t) => t.scheduledMinutes > 0 || t.workedMinutes > 0) ?? []
  const teamOnTime = team.filter((t) => t.onTimePct != null)
  // Busiest hours: the top 5 weekday-hours by average sales.
  const busiest = d ? [...d.heat].filter((c) => c.avgSalesCents > 0).sort((a, b) => b.avgSalesCents - a.avgSalesCents).slice(0, 5) : []
  return (
    <Sheet
      title={`Store summary: ${store.name}`}
      sub={d ? `${fmtDate(d.range.from)} – ${fmtDate(d.range.to)} · compared with ${fmtDate(d.prevRange.from)} – ${fmtDate(d.prevRange.to)}` : ''}
      back="/store-data"
      onPrint={print}
      controls={
        <>
          <Segmented value={period} onChange={setPeriod} options={[{ value: 'week', label: 'Last week' }, { value: '4w', label: '4 weeks' }, { value: '13w', label: '13 weeks' }]} />
          <Checkbox checked={withPeople} onChange={setWithPeople} label="Include top people by position" />
        </>
      }
    >
      {q.isLoading || !d ? (
        <Loading />
      ) : !d.has.sales ? (
        <p>No Touchpoint sales for these weeks yet.</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2">
            {[
              ['Net sales', money0(d.now.salesCents), chg(d.changes.salesCents)],
              ['Orders', d.now.orders == null ? '—' : d.now.orders.toLocaleString(), chg(d.changes.orders)],
              ['Average ticket', d.now.avgTicketCents == null ? '—' : fmtMoney(d.now.avgTicketCents), chg(d.changes.avgTicketCents)],
              ['Sales per labor hour', money0(d.now.splhCents), chg(d.changes.splhCents)],
              ['Labor cost', pctOf(d.now.laborPct), chg(d.changes.laborPts, ' pts')],
              ['On time', pctOf(d.now.onTimePct), d.prev.onTimePct == null ? '' : `before ${d.prev.onTimePct}%`],
            ].map(([label, v, c]) => (
              <div key={label} className="border border-neutral-400 px-2 py-1.5">
                <div className="text-[9.5px] font-semibold uppercase tracking-wide text-neutral-600">{label}</div>
                <div className="text-[16px] font-bold tabular-nums">{v}</div>
                <div className="text-[10px] text-neutral-600">{c ? `${c} vs before` : 'Nothing to compare yet'}</div>
              </div>
            ))}
          </div>

          <H>Week by week</H>
          <table className="w-full">
            <thead>
              <tr>
                <Th>Week of</Th>
                <Th right>Sales</Th>
                <Th right>Orders</Th>
                <Th right>Avg ticket</Th>
                <Th right>Sales / labor hr</Th>
                <Th right>Labor</Th>
              </tr>
            </thead>
            <tbody>
              {d.weeks
                .filter((w) => w.salesCents > 0)
                .map((w) => (
                  <tr key={w.weekStart}>
                    <Td>{fmtDate(w.weekStart)}</Td>
                    <Td right>{money0(w.salesCents)}</Td>
                    <Td right>{w.orders == null ? '—' : w.orders.toLocaleString()}</Td>
                    <Td right>{w.avgTicketCents == null ? '—' : fmtMoney(w.avgTicketCents)}</Td>
                    <Td right>{money0(w.splhCents)}</Td>
                    <Td right>{pctOf(w.laborPct)}</Td>
                  </tr>
                ))}
            </tbody>
          </table>

          <div className="grid grid-cols-2 gap-6">
            <div>
              <H>Busiest hours</H>
              <table className="w-full">
                <tbody>
                  {busiest.map((c) => (
                    <tr key={`${c.weekday}-${c.hour}`}>
                      <Td>
                        {WEEKDAYS[c.weekday]} {fmtMinutesOfDay(c.hour * 60, true)}
                      </Td>
                      <Td right>{money0(c.avgSalesCents)} avg</Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <H>Most and least efficient shifts</H>
              <table className="w-full">
                <tbody>
                  {[...d.parts.best.slice(0, 3).map((x) => ['Best', x] as const), ...d.parts.worst.slice(0, 3).map((x) => ['Least', x] as const)].map(([k, x]) => (
                    <tr key={`${k}${x.date}${x.part}`}>
                      <Td muted>{k}</Td>
                      <Td>
                        {fmtDate(x.date)} {PART_LABEL[x.part]}
                      </Td>
                      <Td right>{money0(x.splhCents)}/labor hr</Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <H>Team</H>
          <div className="grid grid-cols-3 gap-x-6">
            <div>People who worked: {team.length}</div>
            <div>On time: {teamOnTime.length ? `${Math.round(teamOnTime.reduce((a, t) => a + t.onTimePct!, 0) / teamOnTime.length)}% average` : '—'}</div>
            <div>
              Late / no clock-ins: {team.reduce((a, t) => a + t.lates, 0)} / {team.reduce((a, t) => a + t.noShows, 0)}
            </div>
          </div>

          {withPeople && (
            <>
              <H>Top people by position</H>
              <div className="grid grid-cols-2 gap-x-6">
                {d.positions
                  .filter((p) => p.people.length)
                  .map((p) => (
                    <div key={p.position} className="mb-1">
                      <b>{POSITION_LABEL[p.position]}:</b> {p.people.map((x) => x.name ?? 'Someone who left').join(', ')}
                    </div>
                  ))}
              </div>
              <p className="mt-1 text-[10px] text-neutral-600">Ranked by rush-hour pace, an estimate from sales per labor hour in the busiest hours.</p>
            </>
          )}
        </>
      )}
    </Sheet>
  )
}
