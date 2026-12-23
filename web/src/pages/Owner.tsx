// The owner's pages (requested by Dustin, Dec 21, 2026; docs/owner.md). One person, set by an admin. He sees every
// shop, its people and its leaders, read-only, built from the same numbers the regionals see: shop grades, monthly
// evaluations, the Shop Bonus Program and the leadership bench. No schedules, time off or timesheets (the server
// keeps him off those too: worker/src/lib/owner.ts). He can do shop evaluations, change the bonus rules and choose
// the weekly verse, and every page prints.
import { Avatar, WithPhoto } from '../ui/Avatar'
import { PersonIntro } from './Profile'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'wouter'
import { useApp } from '../App'
import { api, useAction, useApi, type Person } from '../lib/api'
import { addDays, fmtDate, fmtPhone } from '../../../shared/dates'
import { ROLE_LABEL, type Role } from '../../../shared/constants'
import { localToday } from '../lib/util'
import { Button, Empty, ErrorNote, Eyebrow, Field, Icon, IconButton, Input, Loading, Modal, PageHeader, Panel, Pill, Textarea, toast, type Status } from '../ui/kit'
import { VerseCard, WeeklyVersesPanel } from './Verses'
import { GradeBreakdown, LetterBadge, Trend, type GradesReport } from './ShopGrades'
import { BenchPanel } from './Regional'
import { Standings, fmtMonth, type Standing } from './Bonus'
import { GradeDot, type EvalSummary, type ListData as EvalList } from './Evaluations'
import { DatesButton, DatesPanel, useReportDates } from './ReportDates'
import { ManagerReportPage } from './ManagerReport'
import { RegionalReportPage } from './RegionalReport'
import type { BonusScore } from '../../../shared/bonus'
import { AREA_LABEL } from '../../../shared/shopGrades'
import { dropInList, THANK_YOU_FOOTER, THANK_YOU_MAX, type Succession, type Targets } from '../../../shared/ownerInsights'

interface BonusList {
  month: string
  months: {
    month: string
    standings: Standing[]
    shops: {
      storeId: number
      store: string
      team: string | null
      score: BonusScore
      openComplaints: number
    }[]
  }[]
}

const DAY = 86_400_000
const daysSince = (date: string) => Math.round((Date.parse(localToday()) - Date.parse(date)) / DAY)

/** Print button: the page as shown (light theme, no menu), logged like the other printouts. */
function PrintButton({ what }: { what: string }) {
  return (
    <Button
      icon="print"
      onClick={() => {
        fetch('/api/reports/printed', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ report: `owner-${what}`, storeIds: [] }),
        }).catch(() => undefined)
        window.print()
      }}
    >
      Print
    </Button>
  )
}

/** Find anyone at the shops by name and open their page (scorecard, reviews, coaching notes, wages, history). */
export function PersonSearch() {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [, navigate] = useLocation()
  const box = useRef<HTMLDivElement>(null)
  const res = useApi<
    {
      id: number
      name: string
      role: string | null
      storeName: string | null
      active: boolean
    }[]
  >(q.trim().length >= 2 ? `/people/search?q=${encodeURIComponent(q.trim())}` : null)
  useEffect(() => {
    const close = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])
  const rows = res.data ?? []
  return (
    <div ref={box} className="relative w-full sm:w-72 print:hidden">
      <Input
        type="search"
        placeholder="Find a person…"
        aria-label="Find a person"
        value={q}
        onChange={(e) => (setQ(e.target.value), setOpen(true))}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => e.key === 'Enter' && rows[0] && navigate(`/team/${rows[0].id}`)}
      />
      {open && q.trim().length >= 2 && (
        <div className="absolute right-0 z-30 mt-1 w-full overflow-hidden rounded-xl border border-line bg-surface shadow-lg">
          {res.isLoading ? (
            <div className="px-3 py-2 text-[13px] text-muted">Looking…</div>
          ) : rows.length ? (
            rows.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => navigate(`/team/${r.id}`)}
                className="flex w-full cursor-pointer items-center gap-2.5 border-b border-line px-3 py-2 text-left last:border-0 hover:bg-hover"
              >
                <Avatar id={r.id} name={r.name} />
                <span className="flex min-w-0 flex-col items-start">
                  <span className="text-[13.5px] font-medium">
                    {r.name}
                    {!r.active && <span className="ml-1.5 text-[12px] font-normal text-muted">(left)</span>}
                  </span>
                  <span className="text-[12px] text-muted">{[r.role, r.storeName].filter(Boolean).join(' · ')}</span>
                </span>
              </button>
            ))
          ) : (
            <div className="px-3 py-2 text-[13px] text-muted">Nobody by that name.</div>
          )}
        </div>
      )}
    </div>
  )
}

/** Shops with their grade, this month's bonus score and last evaluation; shared by Overview and Shops. */
function useShopRows(gradesQuery = '') {
  const grades = useApi<GradesReport>(`/reports/grades${gradesQuery ? `?${gradesQuery}` : ''}`)
  const bonus = useApi<BonusList>('/bonus')
  const evals = useApi<EvalList>('/evaluations')
  const month = bonus.data?.months[0]
  const rows = (grades.data?.shops ?? []).map((g) => {
    const b = month?.shops.find((s) => s.storeId === g.storeId)
    const due = evals.data?.due.find((d) => d.storeId === g.storeId)
    return {
      storeId: g.storeId,
      store: g.store,
      grade: g,
      bonus: b ?? null,
      lastEval: due?.last ?? null,
    }
  })
  return {
    rows,
    grades,
    bonus,
    evals,
    loading: grades.isLoading || bonus.isLoading || evals.isLoading,
  }
}
type ShopRow = ReturnType<typeof useShopRows>['rows'][number]

/** Rules, not opinions (like the Owner report): what's worth a look, always with its number. The lowest grades first;
 *  the same thing at several shops is one line, so nothing pushes a worse shop off the list. */
function worthALook(rows: ShopRow[], evals: EvalSummary[]): { text: string; status: Status; href: string }[] {
  const out: { text: string; status: Status; href: string; w: number }[] = []
  const names = (xs: { store: string }[]) => xs.map((x) => x.store).join(', ')
  const low = rows.filter((r) => !r.grade.isNew && (r.grade.letter === 'D' || r.grade.letter === 'F')).sort((a, b) => (a.grade.score ?? 0) - (b.grade.score ?? 0))
  low.slice(0, 3).forEach((r, i) =>
    out.push({ text: `${r.store} is graded ${r.grade.letter} (${Math.floor(r.grade.score ?? 0)} of 100)`, status: 'accent', href: `/owner/shops/${r.storeId}`, w: 6 - i / 10 }),
  )
  const rest = low.slice(3)
  if (rest.length) out.push({ text: `Also graded D or F: ${rest.map((r) => `${r.store} (${r.grade.letter})`).join(', ')}`, status: 'accent', href: '/owner/shops', w: 5.5 })
  for (const r of rows) {
    const g = r.grade
    if (!low.includes(r) && !g.isNew && g.change != null && g.change <= -5)
      out.push({ text: `${r.store}'s grade fell ${Math.abs(Math.round(g.change))} points, to ${g.letter} (${Math.floor(g.score ?? 0)} of 100)`, status: 'warning', href: `/owner/shops/${r.storeId}`, w: 4 - g.change / 100 })
    if (r.bonus && r.bonus.openComplaints > 0)
      out.push({ text: `${r.store}: ${r.bonus.openComplaints} customer complaint${r.bonus.openComplaints === 1 ? '' : 's'} not won back yet`, status: 'warning', href: `/bonus/${r.storeId}`, w: 3.5 })
  }
  const never = rows.filter((r) => !r.lastEval)
  if (never.length) out.push({ text: never.length === 1 ? `${never[0].store} has no shop evaluation yet` : `${never.length} shops have no shop evaluation yet${never.length <= 4 ? `: ${names(never)}` : ''}`, status: 'warning', href: never.length === 1 ? `/owner/shops/${never[0].storeId}` : '/evaluations', w: 2 })
  const old = rows.filter((r) => r.lastEval && daysSince(r.lastEval.date) > 45).sort((a, b) => daysSince(b.lastEval!.date) - daysSince(a.lastEval!.date))
  if (old.length) out.push({ text: `${old[0].store} last evaluated ${daysSince(old[0].lastEval!.date)} days ago${old.length > 1 ? `; also over 45 days: ${names(old.slice(1))}` : ''}`, status: 'warning', href: `/owner/shops/${old[0].storeId}`, w: 3 })
  for (const e of evals.filter((x) => daysSince(x.visitDate) <= 31 && x.ones > 0))
    out.push({ text: `${e.store}: ${e.ones} item${e.ones === 1 ? '' : 's'} scored 1 on the ${fmtDate(e.visitDate, true)} evaluation`, status: 'accent', href: `/evaluations/${e.id}`, w: 4 + e.ones / 100 })
  return out.sort((a, b) => b.w - a.w).slice(0, 7)
}

// ---------------------------------------------------------------------------

export function OwnerOverviewPage() {
  const { me } = useApp()
  const { rows, bonus, evals, loading } = useShopRows()
  const bench = useApi<unknown[]>('/people/bench')
  const month = bonus.data?.months[0]
  const graded = rows.filter((r) => r.grade.score != null && !r.grade.isNew)
  const avg = graded.length ? graded.reduce((t, r) => t + (r.grade.score ?? 0), 0) / graded.length : null
  const evaluated = evals.data?.due.filter((d) => d.doneThisMonth).length ?? 0
  const look = worthALook(rows, evals.data?.evals ?? [])
  const today = localToday()
  // Where to drop in: the last visit by anyone, and the items scored 1 then.
  const drop = dropInList(
    rows.map((r) => {
      const last = (evals.data?.evals ?? []).filter((e) => e.storeId === r.storeId).sort((a, b) => b.visitDate.localeCompare(a.visitDate))[0]
      return { storeId: r.storeId, store: r.store, score: r.grade.isNew ? null : r.grade.score, trend: r.grade.trend, lastVisit: last?.visitDate ?? null, onesLastVisit: last?.ones ?? 0, openComplaints: r.bonus?.openComplaints ?? 0 }
    }),
    today,
  )
  const lastMonth = addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7)
  return (
    <div className="animate-fade-in print-report">
      <PageHeader
        title={`Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}, ${me.user.firstName}`}
        subtitle={`Every shop · ${fmtDate(localToday())}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <PersonSearch />
            <PrintButton what="overview" />
          </div>
        }
      />
      <VerseCard />
      {Number(today.slice(8, 10)) <= 7 && (
        <Link href={`/owner/letter?month=${lastMonth}`} className="mb-4 flex items-center gap-2 rounded-xl border border-line bg-surface px-4 py-3 text-[13.5px] hover:bg-hover print:hidden">
          <Icon name="file" className="h-4 w-4 text-accent" />
          <span>
            <b>Your letter for {fmtMonth(lastMonth)}</b> is ready: the month on one page, to read or print.
          </span>
          <Icon name="chevronRight" className="ml-auto h-4 w-4 text-faint" />
        </Link>
      )}
      {loading ? (
        <Loading />
      ) : (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile
              label="Shops"
              value={String(rows.length)}
              sub={avg != null ? `average grade ${Math.round(avg)} of 100` : 'no grades yet'}
              href="/owner/shops"
            />
            <Tile label="Evaluated this month" value={`${evaluated} of ${evals.data?.due.length ?? 0}`} sub="monthly shop evaluations" href="/evaluations" />
            <Tile label="Leadership bench" value={String(bench.data?.length ?? '…')} sub="ready for the next role" href="/owner/leaders" />
            <Tile
              label="Shop bonus"
              value={month ? fmtMonth(month.month, true) : '—'}
              sub={month?.standings.map((t) => `${t.name} ${t.average ?? t.soFar ?? '—'}`).join(' · ') || 'no teams'}
              href="/bonus"
            />
          </div>
          <Panel title="Worth a look" actions={<span className="text-[12px] text-muted">From the numbers, never a judgment</span>}>
            {look.length ? (
              <div className="flex flex-col gap-2">
                {look.map((x) => (
                  <Link key={x.text} href={x.href} className="flex items-center gap-2 text-[13.5px] hover:underline">
                    <Pill status={x.status}>{x.status === 'accent' ? 'Low' : 'Watch'}</Pill>
                    {x.text}
                    <Icon name="chevronRight" className="h-4 w-4 text-faint" />
                  </Link>
                ))}
              </div>
            ) : (
              <p className="text-[13.5px] text-muted">
                Nothing stands out. Every shop is graded C or better, evaluated in the last 45 days, with no complaints open.
              </p>
            )}
          </Panel>
          <div className="grid gap-5 lg:grid-cols-2">
            <Panel title="Where to drop in" actions={<span className="text-[12px] text-muted">Where a surprise visit counts most</span>}>
              {drop.length ? (
                <div className="flex flex-col gap-2.5">
                  {drop.map((x) => (
                    <div key={x.storeId} className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <Link href={`/owner/shops/${x.storeId}`} className="text-[14px] font-medium hover:underline">
                          {x.store}
                        </Link>
                        <div className="text-[12.5px] text-muted">{x.reasons.join(' · ')}</div>
                      </div>
                      <Link href={`/print/evaluation?store=${x.storeId}`} className="shrink-0 text-[12.5px] text-accent print:hidden">
                        Print sheet
                      </Link>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[13.5px] text-muted">Every shop was evaluated in the last 30 days, graded C or better, with no complaints open.</p>
              )}
            </Panel>
            <ThanksPanel />
          </div>
          {month && (
            <section>
              <div className="mb-2 flex items-center justify-between">
                <Eyebrow>Shop bonus · {fmtMonth(month.month)}</Eyebrow>
                <Link href="/bonus" className="text-[12.5px] text-accent">
                  Score cards →
                </Link>
              </div>
              <Standings standings={month.standings} month={month.month} current />
            </section>
          )}
          <ShopsTable rows={rows} />
        </div>
      )}
    </div>
  )
}

function Tile({ label, value, sub, href }: { label: string; value: string; sub: string; href: string }) {
  return (
    <Link href={href} className="rounded-xl border border-line bg-surface p-4 transition-colors hover:bg-hover">
      <div className="text-[12px] font-medium uppercase tracking-wide text-faint">{label}</div>
      <div className="mt-1 text-[24px] font-semibold tabular-nums leading-tight">{value}</div>
      <div className="mt-1 truncate text-[12.5px] text-muted">{sub}</div>
    </Link>
  )
}

function ShopsTable({ rows }: { rows: ShopRow[] }) {
  const [, navigate] = useLocation()
  if (!rows.length) return <Empty title="No shops yet" icon="store" />
  return (
    <Panel title="Shops" pad={false} actions={<span className="text-[12px] text-muted">Best grade first · open a shop for more</span>}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[620px] border-collapse text-left">
          <thead>
            <tr className="border-b border-line text-[11px] font-medium uppercase tracking-wide text-faint">
              <th className="px-3 py-2.5">Shop</th>
              <th className="px-2 py-2.5 text-center">Grade</th>
              <th className="px-2 py-2.5 text-right">Bonus this month</th>
              <th className="px-2 py-2.5">Last evaluation</th>
              <th className="px-3 py-2.5">Weakest area</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const weakest = [...r.grade.areas].filter((a) => a.score != null).sort((a, b) => (a.score ?? 0) - (b.score ?? 0))[0]
              return (
                <tr
                  key={r.storeId}
                  onClick={() => navigate(`/owner/shops/${r.storeId}`)}
                  className="cursor-pointer border-b border-line transition-colors last:border-0 hover:bg-hover"
                >
                  <td className="px-3 py-2.5 text-[14px] font-medium">{r.store}</td>
                  <td className="px-2 py-2.5 text-center">
                    {r.grade.isNew ? (
                      <span className="text-[12px] text-muted">New</span>
                    ) : (
                      <span className="inline-flex items-center gap-1" title={r.grade.score != null ? `${Math.floor(r.grade.score)} of 100` : undefined}>
                        <LetterBadge letter={r.grade.letter} />
                        <Trend t={r.grade.trend} />
                      </span>
                    )}
                  </td>
                  <td className="px-2 py-2.5 text-right text-[13.5px] tabular-nums">
                    {r.bonus ? (
                      r.bonus.score.complete ? (
                        `${Math.round(r.bonus.score.final)} / 100`
                      ) : (
                        <span className="text-muted">{Math.round(r.bonus.score.final)} so far</span>
                      )
                    ) : (
                      <span className="text-faint">not on a team</span>
                    )}
                  </td>
                  <td className="px-2 py-2.5 text-[13.5px]">
                    {r.lastEval ? (
                      <span>
                        {fmtDate(r.lastEval.date, true)} {r.lastEval.letter && <b className="ml-1">{r.lastEval.letter}</b>}
                      </span>
                    ) : (
                      <span className="text-faint">none yet</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-[13px] text-muted">{weakest ? `${AREA_LABEL[weakest.area]} (${Math.floor(weakest.score ?? 0)})` : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

// ---------------------------------------------------------------------------

/** Shops: the table for any period (grades follow the dates; the bonus and evaluations are this month's). */
export function OwnerShopsPage() {
  const dates = useReportDates()
  const [choosing, setChoosing] = useState(false)
  const { rows, loading } = useShopRows(dates.value.query)
  return (
    <div className="animate-fade-in print-report">
      <PageHeader
        title="Shops"
        subtitle={`Grades for ${dates.value.names.now}, compared with ${dates.value.names.before}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <PersonSearch />
            <DatesButton choice={dates.choice} open={choosing} onToggle={() => setChoosing(!choosing)} />
            <PrintButton what="shops" />
          </div>
        }
      />
      {choosing && <DatesPanel choice={dates.choice} onChange={dates.setChoice} />}
      {loading ? <Loading /> : <ShopsTable rows={rows} />}
      <div className="mt-5 flex flex-col gap-5">
        <TargetsPanel />
        <EvalHeatMap />
      </div>
      <p className="mt-3 text-[12.5px] text-muted print:hidden">
        For every number behind the grades, see{' '}
        <Link href="/reports/shops" className="text-accent">
          Reports → Shops
        </Link>
        ; for pay (overtime, raises and their yearly cost, average pay by role),{' '}
        <Link href="/reports/labor" className="text-accent">
          Reports → Labor
        </Link>
        ; for a printable summary for any period,{' '}
        <Link href="/reports/owner" className="text-accent">
          Reports → Owner report
        </Link>
        .
      </p>
    </div>
  )
}

/** One shop: its grade and why, its evaluations, its bonus card, its people, and Store data. */
export function OwnerShopPage({ params }: { params: { id: string } }) {
  const id = Number(params.id)
  const { me, setStoreId } = useApp()
  const [, navigate] = useLocation()
  const dates = useReportDates()
  const grades = useApi<GradesReport>(`/reports/grades?${dates.value.query}`)
  const evals = useApi<EvalList>('/evaluations')
  const team = useApi<Person[]>(`/team?storeId=${id}`)
  const shop = me.managedStores.find((s) => s.id === id)
  const grade = grades.data?.shops.find((s) => s.storeId === id)
  const mine = (evals.data?.evals ?? []).filter((e) => e.storeId === id)
  const people = (team.data ?? []).filter((p) => p.active)
  if (!shop) return <Empty title="Shop not found" icon="store" />
  return (
    <div className="animate-fade-in print-report">
      <Link href="/owner/shops" className="mb-2 inline-block text-[13px] text-muted print:hidden">
        ← Shops
      </Link>
      <PageHeader
        title={shop.name}
        subtitle={`${people.length} people · grade for ${dates.value.names.now}`}
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            <Button onClick={() => navigate(`/evaluations/new?store=${id}`)}>Evaluate this shop</Button>
            <Button onClick={() => navigate(`/bonus/${id}`)}>Bonus card</Button>
            <Button onClick={() => (setStoreId(id), navigate('/store-data'))}>Store data</Button>
            <PrintButton what="shop" />
          </div>
        }
      />
      <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
        <Panel title={grade?.letter ? `Grade ${grade.letter}${grade.score != null ? ` · ${Math.floor(grade.score)} of 100` : ''}` : 'Grade'}>
          {grades.isLoading ? (
            <Loading />
          ) : grade && !grade.isNew ? (
            <GradeBreakdown shop={grade} />
          ) : (
            <p className="text-[13px] text-muted">New shops are graded after their first 4 weeks on Crew.</p>
          )}
        </Panel>
        <div className="flex flex-col gap-5">
          <Panel title="Evaluations" pad={false}>
            {mine.length ? (
              mine.slice(0, 8).map((e) => (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => navigate(`/evaluations/${e.id}`)}
                  className="flex w-full cursor-pointer items-center gap-3 border-b border-line px-4 py-2.5 text-left last:border-0 hover:bg-hover"
                >
                  <span className="w-20 text-[13.5px]">{fmtDate(e.visitDate, true)}</span>
                  <LetterBadge letter={e.letter} />
                  <span className="flex gap-1">
                    {e.categories
                      .filter((c) => c.key !== 'outside')
                      .map((c) => (
                        <GradeDot key={c.key} grade={c.grade} />
                      ))}
                  </span>
                  <span className="ml-auto truncate text-[12px] text-muted">{e.evaluator}</span>
                </button>
              ))
            ) : (
              <p className="px-4 py-3 text-[13px] text-muted">No evaluations yet.</p>
            )}
          </Panel>
          <Panel title="People" pad={false} actions={<span className="text-[12px] text-muted">Most senior first</span>}>
            {team.isLoading ? (
              <Loading />
            ) : (
              <div className="max-h-[420px] overflow-y-auto">
                {people.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => navigate(`/team/${p.id}`)}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 border-b border-line px-4 py-2 text-left last:border-0 hover:bg-hover"
                  >
                    <span className="text-[13.5px] font-medium">
                      <WithPhoto id={p.id} name={p.name} size="xs" />
                    </span>
                    <span className="text-[12px] text-muted">
                      {p.role ? ROLE_LABEL[p.role] : ''}
                      {p.hireDate ? ` · since ${fmtDate(p.hireDate, true)}` : ''}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------

/** Leaders: regional managers, store managers (the Manager report) and the leadership bench. */
export function OwnerLeadersPage() {
  const dates = useReportDates()
  const [choosing, setChoosing] = useState(false)
  return (
    <div className="animate-fade-in print-report">
      <PageHeader
        title="Leaders"
        subtitle={`Regional managers, store managers and the leadership bench · ${dates.value.names.now}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <PersonSearch />
            <DatesButton choice={dates.choice} open={choosing} onToggle={() => setChoosing(!choosing)} />
            <PrintButton what="leaders" />
          </div>
        }
      />
      {choosing && <DatesPanel choice={dates.choice} onChange={dates.setChoice} />}
      <div className="flex flex-col gap-5">
        <RegionalReportPage dates={dates.value} />
        <SuccessionPanel />
        <AtRiskPanel />
        <section>
          <Eyebrow className="mb-2">Store managers</Eyebrow>
          <ManagerReportPage dates={dates.value} />
        </section>
        <BenchPanel />
        <EvaluatorsPanel />
      </div>
    </div>
  )
}

/** The weekly Bible verse (CLAUDE.md): the owner chooses verses ahead. */
export function OwnerVersePage() {
  return (
    <div className="animate-fade-in">
      <PageHeader title="Weekly verse" subtitle="One Bible verse each week, the same at every shop" />
      <WeeklyVersesPanel />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Owner insights (Dec 21, 2026; docs/owner.md §5). Rules in shared/ownerInsights.ts, data from /owner/*.
// ---------------------------------------------------------------------------

interface PeopleData {
  shops: {
    storeId: number
    store: string
    team: number
    succession: Succession
    risk: { id: number; name: string; role: Role | null; level: 'at_risk' | 'watch'; signals: string[] }[]
    thanks: { id: number; name: string; firstName: string; role: Role | null; phone: string; reasons: string[]; lastThankedAt: number | null }[]
  }[]
}
const useOwnerPeople = () => useApi<PeopleData>('/owner/people')

/** People to thank: promotions, work anniversaries, picking up shifts, perfect attendance, a standout review. */
/** Clear someone off People to thank without thanking them (no reason asked); they stay off for 30 days. */
function useDismissThanks() {
  const run = useAction((userId: number) => api('/owner/thanks/dismiss', { method: 'POST', body: { userId } }))
  return (p: { id: number; firstName: string }) => run.mutate(p.id, { onSuccess: () => toast(`${p.firstName} is off the list for 30 days.`), onError: (e) => toast(e.message) })
}

function ThanksPanel() {
  const q = useOwnerPeople()
  const rows = (q.data?.shops ?? []).flatMap((s) => s.thanks.map((t) => ({ ...t, store: s.store }))).sort((a, b) => b.reasons.length - a.reasons.length)
  const [all, setAll] = useState(false)
  const [openId, setOpenId] = useState<number | null>(null)
  const open = rows.find((r) => r.id === openId) ?? null
  const dismiss = useDismissThanks()
  return (
    <Panel title="People to thank" actions={<span className="text-[12px] text-muted">A note or a stop-by goes a long way</span>}>
      {q.isLoading ? (
        <Loading />
      ) : rows.length ? (
        <div className="flex flex-col gap-2">
          {(all ? rows : rows.slice(0, 6)).map((p) => (
            <div key={p.id} className="flex items-start gap-2.5">
              <button type="button" className="cursor-pointer" onClick={() => setOpenId(p.id)} aria-label={`Thank ${p.name}`}>
                <Avatar id={p.id} name={p.name} />
              </button>
              <div className="min-w-0">
                <button type="button" className="cursor-pointer text-[13.5px] font-medium hover:underline" onClick={() => setOpenId(p.id)}>
                  {p.name}
                </button>
                <span className="text-[12.5px] text-muted"> · {[p.role ? ROLE_LABEL[p.role] : null, p.store].filter(Boolean).join(', ')}</span>
                <div className="text-[12.5px] text-muted">{p.reasons.join(' · ')}</div>
              </div>
              <IconButton icon="x" label={`Clear ${p.firstName} from the list`} className="ml-auto shrink-0 print:hidden" onClick={() => dismiss(p)} />
            </div>
          ))}
          {rows.length > 6 && (
            <button type="button" className="cursor-pointer self-start text-[12.5px] text-accent print:hidden" onClick={() => setAll(!all)}>
              {all ? 'Show fewer' : `Show all ${rows.length}`}
            </button>
          )}
        </div>
      ) : (
        <p className="text-[13.5px] text-muted">Nobody this week.</p>
      )}
      {open && <ThankContact p={open} onClose={() => setOpenId(null)} />}
    </Panel>
  )
}

/** Send a thank-you from Crew's number so the owner's own number stays private. One-way: replies aren't read. */
function ThankYouBox({ p }: { p: PeopleData['shops'][number]['thanks'][number] }) {
  const { me } = useApp()
  const [note, setNote] = useState('')
  const send = useAction(() => api<{ status: 'sent' | 'logged' }>('/owner/thanks', { method: 'POST', body: { userId: p.id, note } }))
  const today = new Date().toDateString()
  const last = p.lastThankedAt ? new Date(p.lastThankedAt) : null
  const lastText = last ? (last.toDateString() === today ? 'today' : fmtDate(last.toLocaleDateString('en-CA'), true)) : null
  const recent = p.lastThankedAt != null && Date.now() - p.lastThankedAt < 86_400_000
  return (
    <div>
      <Eyebrow className="mb-1">Send a thank-you from Crew</Eyebrow>
      {lastText && <p className="mb-2 text-[12.5px] text-[var(--status-success)]">You texted {p.firstName} {lastText}.</p>}
      {!recent && (
        <>
          <Textarea rows={3} maxLength={THANK_YOU_MAX} value={note} placeholder={`Thank you, ${p.firstName}…`} onChange={(e) => setNote(e.target.value)} />
          <div className="mt-1 flex items-start justify-between gap-3">
            <p className="text-[12px] text-muted">
              Sent from Crew’s number, ending “— {me.user.firstName} {me.user.lastName}, Shadrach’s Coffee. {THANK_YOU_FOOTER}” Your number stays private.
            </p>
            <span className="shrink-0 text-[11.5px] text-faint tabular-nums">
              {note.trim().length}/{THANK_YOU_MAX}
            </span>
          </div>
          <ErrorNote error={send.error} />
          <Button
            className="mt-2"
            variant="primary"
            disabled={!note.trim()}
            loading={send.isPending}
            onClick={() => send.mutate(undefined, { onSuccess: (r) => (setNote(''), toast(r.status === 'sent' ? `Sent to ${p.firstName}.` : `Saved to the Text log (texting is off here).`)) })}
          >
            Send text
          </Button>
        </>
      )}
    </div>
  )
}

/** Who to thank, why, and how to reach them: a text from Crew, their phone and a Text button, or open their page. */
function ThankContact({ p, onClose }: { p: PeopleData['shops'][number]['thanks'][number] & { store: string }; onClose: () => void }) {
  const dismiss = useDismissThanks()
  return (
    <Modal
      open
      onClose={onClose}
      title={p.name}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <Button variant="ghost" size="sm" onClick={() => (dismiss(p), onClose())}>
            Clear from list
          </Button>
          <Link href={`/team/${p.id}`} className="text-[13px] text-accent" onClick={onClose}>
            Open their page →
          </Link>
        </div>
      }
    >
      <div className="flex flex-col gap-4 text-[13.5px]">
        <PersonIntro id={p.id} name={p.name} sub={[p.role ? ROLE_LABEL[p.role] : null, p.store].filter(Boolean).join(' · ')} />
        <div>
          <Eyebrow className="mb-1">Why thank {p.firstName}</Eyebrow>
          <ul className="ml-5 list-disc">
            {p.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
        <ThankYouBox p={p} />
        <div>
          <Eyebrow className="mb-1">Or from your own phone</Eyebrow>
          <div className="mb-2 text-[15px] font-medium tabular-nums">{fmtPhone(p.phone)}</div>
          <div className="flex gap-2">
            <a href={`sms:${p.phone}`} className="inline-flex items-center rounded-lg border border-line px-4 py-1.5 font-medium hover:bg-hover">
              Text
            </a>
            <button
              type="button"
              className="inline-flex cursor-pointer items-center rounded-lg border border-line px-4 py-1.5 font-medium hover:bg-hover"
              onClick={() => navigator.clipboard.writeText(fmtPhone(p.phone)).then(() => toast('Number copied.'))}
            >
              Copy number
            </button>
          </div>
          <p className="mt-2 text-[12px] text-muted">This shares your own number. Text opens Messages on a phone or a Mac; on another computer, copy the number.</p>
        </div>
      </div>
    </Modal>
  )
}

const STEP_IN: Record<Succession['status'], { label: string; status: Status }> = {
  ready: { label: 'Someone ready', status: 'success' },
  thin: { label: 'Nobody ready yet', status: 'warning' },
  none: { label: 'Nobody in line', status: 'accent' },
}

/** Who could step in if a shop's manager or an Assistant Manager left. */
function SuccessionPanel() {
  const q = useOwnerPeople()
  const order = { none: 0, thin: 1, ready: 2 }
  const shops = [...(q.data?.shops ?? [])].sort((a, b) => order[a.succession.status] - order[b.succession.status] || a.store.localeCompare(b.store))
  return (
    <Panel title="Who could step in" pad={false} actions={<span className="text-[12px] text-muted">If the manager or an Assistant Manager left</span>}>
      {q.isLoading ? (
        <Loading />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-line text-[11px] font-medium uppercase tracking-wide text-faint">
                <th className="px-3 py-2.5">Shop</th>
                <th className="px-2 py-2.5">Manager</th>
                <th className="px-2 py-2.5">Assistant Managers</th>
                <th className="px-2 py-2.5">Shift Leaders</th>
                <th className="px-3 py-2.5">Next in line</th>
              </tr>
            </thead>
            <tbody>
              {shops.map((s) => {
                const x = s.succession
                const st = STEP_IN[x.status]
                return (
                  <tr key={s.storeId} className="border-b border-line align-top last:border-0">
                    <td className="px-3 py-2.5 font-medium">{s.store}</td>
                    <td className="px-2 py-2.5">
                      {x.manager ? (
                        <>
                          <Link href={`/team/${x.manager.id}`} className="hover:underline">
                            <WithPhoto id={x.manager.id} name={x.manager.name} size="xs" />
                          </Link>
                          {x.manager.months != null && <div className="text-[12px] text-muted">{x.manager.months < 12 ? `${x.manager.months} months` : `${Math.floor(x.manager.months / 12)}+ years`} as manager</div>}
                        </>
                      ) : (
                        <span className="text-accent">None</span>
                      )}
                    </td>
                    <td className="px-2 py-2.5">
                      {x.assistants.length
                        ? x.assistants.map((a) => (
                            <div key={a.id}>
                              <Link href={`/team/${a.id}`} className="hover:underline">
                                <WithPhoto id={a.id} name={a.name} size="xs" />
                              </Link>
                              {a.ready && <span className="ml-1 text-[12px] text-[var(--status-success)]">ready</span>}
                            </div>
                          ))
                        : <span className="text-faint">none</span>}
                    </td>
                    <td className="px-2 py-2.5">
                      {x.shiftLeaders.length ? (
                        <span>
                          {x.shiftLeaders.length}
                          {x.shiftLeaders.some((l) => l.ready) && <span className="ml-1 text-[12px] text-[var(--status-success)]">{x.shiftLeaders.filter((l) => l.ready).length} ready</span>}
                        </span>
                      ) : (
                        <span className="text-faint">none</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <Pill status={st.status}>{st.label}</Pill>
                      {x.notes.map((n) => (
                        <div key={n} className="mt-1 text-[12px] text-muted">
                          {n}
                        </div>
                      ))}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}

/** People showing the patterns that come before people quit. Two or more signals is "at risk". */
function AtRiskPanel() {
  const q = useOwnerPeople()
  const [all, setAll] = useState(false)
  const rows = (q.data?.shops ?? []).flatMap((s) => s.risk.map((r) => ({ ...r, store: s.store }))).sort((a, b) => (a.level === b.level ? b.signals.length - a.signals.length : a.level === 'at_risk' ? -1 : 1))
  const byShop = (q.data?.shops ?? []).map((s) => ({ store: s.store, atRisk: s.risk.filter((r) => r.level === 'at_risk').length, watch: s.risk.filter((r) => r.level === 'watch').length, team: s.team })).filter((s) => s.atRisk + s.watch > 0)
  return (
    <Panel title="At risk of leaving" actions={<span className="text-[12px] text-muted">Patterns before people quit · 2+ signals is at risk</span>}>
      {q.isLoading ? (
        <Loading />
      ) : !rows.length ? (
        <p className="text-[13.5px] text-muted">Nobody shows the signs right now.</p>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-2">
            {byShop.map((s) => (
              <span key={s.store} className="rounded-lg border border-line px-2.5 py-1 text-[12.5px]">
                {s.store}: {s.atRisk ? <b className="text-accent">{s.atRisk} at risk</b> : null}
                {s.atRisk && s.watch ? ', ' : ''}
                {s.watch ? `${s.watch} to watch` : ''} <span className="text-muted">of {s.team}</span>
              </span>
            ))}
          </div>
          <div className="flex flex-col gap-2">
            {(all ? rows : rows.slice(0, 8)).map((r) => (
              <div key={r.id} className="flex items-start gap-2.5">
                <Avatar id={r.id} name={r.name} />
                <div className="min-w-0">
                  <Pill status={r.level === 'at_risk' ? 'accent' : 'warning'}>{r.level === 'at_risk' ? 'At risk' : 'Watch'}</Pill>{' '}
                  <Link href={`/team/${r.id}`} className="text-[13.5px] font-medium hover:underline">
                    {r.name}
                  </Link>
                  <span className="text-[12.5px] text-muted"> · {[r.role ? ROLE_LABEL[r.role] : null, r.store].filter(Boolean).join(', ')}</span>
                  <div className="text-[12.5px] text-muted">{r.signals.join(' · ')}</div>
                </div>
              </div>
            ))}
            {rows.length > 8 && (
              <button type="button" className="cursor-pointer self-start text-[12.5px] text-accent print:hidden" onClick={() => setAll(!all)}>
                {all ? 'Show fewer' : `Show all ${rows.length}`}
              </button>
            )}
          </div>
          <p className="text-[12px] text-muted">Signals: wanting 6+ more hours than scheduled, late or missed clock-ins rising, a Trainee past 4 months, a raise check over 2 weeks overdue, or "not yet" 3 times in a row. A conversation starter for the store manager, never a verdict.</p>
        </div>
      )}
    </Panel>
  )
}

interface EvaluatorData {
  months: string[]
  pairs: { store: string; month: string; a: { id: number; evaluator: string; date: string }; b: { id: number; evaluator: string; date: string }; diffs: { key: string; a: number | null; b: number | null }[]; gap: number | null }[]
  heat: { storeId: number; store: string; months: { month: string; average: number | null; visits: number }[]; categories: { key: string; label: string; average: number | null }[] }[]
}
const CAT_SHORT: Record<string, string> = { linebusting: 'Linebusting', hustle: 'Hustle', culture: 'Culture', health: 'Health', outside: 'Outside' }

/** When two people evaluate the same shop in the same month, their category grades side by side. */
function EvaluatorsPanel() {
  const q = useApi<EvaluatorData>('/owner/evaluators')
  const pairs = q.data?.pairs ?? []
  const avgGap = pairs.filter((p) => p.gap != null).map((p) => p.gap!)
  return (
    <Panel title="Do evaluators score the same way?" actions={<span className="text-[12px] text-muted">Same shop, same month, different people</span>}>
      {q.isLoading ? (
        <Loading />
      ) : !pairs.length ? (
        <p className="text-[13.5px] text-muted">No shop has been evaluated by two different people in the same month yet. When you and a regional evaluate the same shop in the same month, the two show here side by side.</p>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-[13px]">
            On average the two evaluations are <b>{(avgGap.reduce((t, x) => t + x, 0) / avgGap.length).toFixed(1)}</b> points apart per category (1–5). Under 0.5 means the 1/3/5 descriptions are doing their job; over 1 is worth a talk about how items are scored.
          </p>
          {pairs.slice(0, 8).map((p, i) => (
            <div key={i} className="rounded-lg border border-line p-3">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[13px]">
                <b>
                  {p.store} · {fmtMonth(p.month)}
                </b>
                <span className={p.gap != null && p.gap > 1 ? 'font-medium text-accent' : 'text-muted'}>{p.gap != null ? `${p.gap} apart` : ''}</span>
              </div>
              <table className="w-full text-[12.5px]">
                <thead>
                  <tr className="text-faint">
                    <th className="py-0.5 text-left font-medium">Evaluator</th>
                    {p.diffs.map((d) => (
                      <th key={d.key} className="py-0.5 text-center font-medium">
                        {CAT_SHORT[d.key] ?? d.key}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(['a', 'b'] as const).map((k) => (
                    <tr key={k}>
                      <td className="py-0.5">
                        <Link href={`/evaluations/${p[k].id}`} className="hover:underline">
                          {p[k].evaluator}
                        </Link>{' '}
                        <span className="text-muted">{fmtDate(p[k].date, true)}</span>
                      </td>
                      {p.diffs.map((d) => (
                        <td key={d.key} className="py-0.5 text-center">
                          <GradeDot grade={d[k]} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}
    </Panel>
  )
}

/** Evaluation grades by shop and month (the last 6 months), and each shop's category averages. */
function EvalHeatMap() {
  const q = useApi<EvaluatorData>('/owner/evaluators')
  const d = q.data
  if (q.isLoading) return <Loading />
  if (!d || !d.months.length) return null
  const tone = (x: number | null) => (x == null ? '' : x >= 4 ? 'var(--status-success)' : x >= 3 ? 'var(--status-warning)' : 'var(--accent)')
  const cell = (x: number | null) => (x == null ? <span className="text-faint">—</span> : <span className="inline-block min-w-[2.4rem] rounded-md px-1.5 py-0.5 font-medium tabular-nums" style={{ color: tone(x), background: `color-mix(in srgb, ${tone(x)} calc(var(--status-tint) * 100%), transparent)` }}>{x.toFixed(1)}</span>)
  const cats = d.heat[0]?.categories ?? []
  return (
    <Panel title="Evaluations by shop" pad={false} actions={<span className="text-[12px] text-muted">Average item score, 1–5</span>}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] border-collapse text-center text-[13px]">
          <thead>
            <tr className="border-b border-line text-[11px] font-medium uppercase tracking-wide text-faint">
              <th className="px-3 py-2.5 text-left">Shop</th>
              {d.months.map((m) => (
                <th key={m} className="px-2 py-2.5">
                  {fmtMonth(m, true)}
                </th>
              ))}
              {cats.map((c) => (
                <th key={c.key} className="px-2 py-2.5 normal-case">
                  {CAT_SHORT[c.key] ?? c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {d.heat.map((s) => (
              <tr key={s.storeId} className="border-b border-line last:border-0">
                <td className="px-3 py-2 text-left font-medium">{s.store}</td>
                {s.months.map((m) => (
                  <td key={m.month} className="px-2 py-2">
                    {cell(m.average)}
                  </td>
                ))}
                {s.categories.map((c) => (
                  <td key={c.key} className="px-2 py-2">
                    {cell(c.average)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

// ---- Yearly targets ----

interface TargetsData {
  year: number
  from: string
  to: string
  all: Targets
  shops: { storeId: number; store: string; actual: Targets; target: Targets; own: Partial<Targets>; status: { sales: boolean | null; labor: boolean | null; turnover: boolean | null } }[]
}

function TargetsPanel() {
  const q = useApi<TargetsData>('/owner/targets')
  const [editing, setEditing] = useState(false)
  const d = q.data
  const mark = (on: boolean | null) => (on == null ? null : on ? <span className="text-[var(--status-success)]"> ✓</span> : <span className="text-accent"> ✗</span>)
  const v = (x: number | null, suffix = '%') => (x == null ? '—' : `${x}${suffix}`)
  const set = d && (d.all.salesGrowthPct != null || d.all.laborPct != null || d.all.turnoverPct != null || d.shops.some((s) => Object.keys(s.own).length))
  return (
    <Panel title={`Yearly targets${d ? ` · ${d.year}` : ''}`} pad={false} actions={<Button size="sm" onClick={() => setEditing(true)}>{set ? 'Change targets' : 'Set targets'}</Button>}>
      {!d ? (
        <Loading />
      ) : (
        <div className="overflow-x-auto">
          <p className="px-4 pt-3 text-[12.5px] text-muted">
            Year to date ({fmtDate(d.from, true)} – {fmtDate(d.to, true)}). Sales growth is against the same dates last year; turnover is people who left ÷ the team, per year.
            {!set && ' No targets set yet: the actual numbers show anyway.'}
          </p>
          <table className="w-full min-w-[620px] border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-line text-[11px] font-medium uppercase tracking-wide text-faint">
                <th className="px-4 py-2.5 text-left">Shop</th>
                <th className="px-2 py-2.5 text-right">Sales growth</th>
                <th className="px-2 py-2.5 text-right">Labor %</th>
                <th className="px-4 py-2.5 text-right">Turnover</th>
              </tr>
            </thead>
            <tbody>
              {d.shops.map((s) => (
                <tr key={s.storeId} className="border-b border-line last:border-0">
                  <td className="px-4 py-2 font-medium">{s.store}</td>
                  <td className="px-2 py-2 text-right tabular-nums">
                    {s.actual.salesGrowthPct == null ? <span className="text-faint" title="Needs last year's sales from Touchpoint">no last year</span> : `${s.actual.salesGrowthPct > 0 ? '+' : ''}${s.actual.salesGrowthPct}%`}
                    {mark(s.status.sales)}
                    {s.target.salesGrowthPct != null && <div className="text-[11px] text-muted">goal +{s.target.salesGrowthPct}%</div>}
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">
                    {v(s.actual.laborPct)}
                    {mark(s.status.labor)}
                    {s.target.laborPct != null && <div className="text-[11px] text-muted">goal {s.target.laborPct}% or less</div>}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {v(s.actual.turnoverPct)}
                    {mark(s.status.turnover)}
                    {s.target.turnoverPct != null && <div className="text-[11px] text-muted">goal {s.target.turnoverPct}% or less</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && d && <TargetsModal d={d} onClose={() => setEditing(false)} />}
    </Panel>
  )
}

function TargetsModal({ d, onClose }: { d: TargetsData; onClose: () => void }) {
  const [all, setAll] = useState<Targets>(d.all)
  const [own, setOwn] = useState<Record<string, Partial<Targets>>>(() => Object.fromEntries(d.shops.filter((s) => Object.keys(s.own).length).map((s) => [String(s.storeId), s.own])))
  const save = useAction(() => api('/owner/targets', { method: 'PUT', body: { year: d.year, all, byStore: own } }))
  const n = (x: string) => (x.trim() === '' ? null : Number(x))
  const KEYS: { k: keyof Targets; label: string }[] = [
    { k: 'salesGrowthPct', label: 'Sales growth % (at least)' },
    { k: 'laborPct', label: 'Labor % (at most)' },
    { k: 'turnoverPct', label: 'Turnover % a year (at most)' },
  ]
  return (
    <Modal
      open
      onClose={onClose}
      title={`Targets for ${d.year}`}
      wide
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => (toast('Targets saved.'), onClose()) })}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 text-[13px]">
        <div>
          <h4 className="mb-2 font-semibold">Every shop</h4>
          <div className="grid gap-3 sm:grid-cols-3">
            {KEYS.map(({ k, label }) => (
              <Field key={k} label={label}>
                <Input type="number" step={0.5} value={all[k] ?? ''} onChange={(e) => setAll({ ...all, [k]: n(e.target.value) })} />
              </Field>
            ))}
          </div>
        </div>
        <div>
          <h4 className="mb-1 font-semibold">A different target for a shop</h4>
          <p className="mb-2 text-[12px] text-muted">Blank uses the target above.</p>
          <table className="w-full">
            <thead>
              <tr className="text-[11.5px] text-faint">
                <th className="py-1 text-left font-medium">Shop</th>
                {KEYS.map(({ k, label }) => (
                  <th key={k} className="px-1 py-1 text-left font-medium">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.shops.map((s) => (
                <tr key={s.storeId}>
                  <td className="py-1 pr-2">{s.store}</td>
                  {KEYS.map(({ k }) => (
                    <td key={k} className="px-1 py-1">
                      <Input
                        type="number"
                        step={0.5}
                        value={own[String(s.storeId)]?.[k] ?? ''}
                        onChange={(e) => {
                          const cur = { ...(own[String(s.storeId)] ?? {}) }
                          const val = n(e.target.value)
                          if (val == null) delete cur[k]
                          else cur[k] = val
                          setOwn({ ...own, [String(s.storeId)]: cur })
                        }}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ErrorNote error={save.error} />
      </div>
    </Modal>
  )
}

// ---- The monthly letter ----

interface LetterData {
  month: string
  shops: { storeId: number; store: string; salesCents: number; lastYearCents: number | null; laborPct: number | null; grade: { score: number | null; letter: string | null; change: number | null } | null; evaluated: boolean }[]
  standings: Standing[]
  evaluations: { done: number; shops: number; ones: number }
  people: { hired: number; left: number; leftEarly: number; promotions: { name: string; store: string; from: Role; to: Role }[]; raises: number; raiseYearCents: number; bench: number }
}
const dollars = (c: number) => `$${Math.round(c / 100).toLocaleString('en-US')}`

/** The month on one page (Dec 21, 2026): written from the numbers, to read or print. New on the Overview the first week of each month. */
export function OwnerLetterPage() {
  const { me } = useApp()
  const today = localToday()
  const lastMonth = addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7)
  const [month, setMonth] = useState(() => new URLSearchParams(window.location.search).get('month') ?? lastMonth)
  const q = useApi<LetterData>(`/owner/letter?month=${month}`)
  const d = q.data
  const prevMonth = addDays(`${month}-01`, -1).slice(0, 7)
  const nextMonth = addDays(`${month}-28`, 7).slice(0, 7)
  const sales = d?.shops.reduce((t, s) => t + s.salesCents, 0) ?? 0
  const ly = d?.shops.every((s) => s.lastYearCents) ? d.shops.reduce((t, s) => t + (s.lastYearCents ?? 0), 0) : null
  const moved = (d?.shops ?? []).filter((s) => s.grade?.score != null && s.grade.change != null && Math.abs(s.grade.change) >= 5).sort((a, b) => a.grade!.change! - b.grade!.change!)
  const winner = d?.standings.find((t) => t.winner)
  const notEvaluated = (d?.shops ?? []).filter((s) => !s.evaluated)
  const labor = (d?.shops ?? []).filter((s) => s.laborPct != null)
  return (
    <div className="animate-fade-in print-report mx-auto max-w-3xl">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div className="flex items-center gap-1">
          <Button size="sm" onClick={() => setMonth(prevMonth)}>
            ←
          </Button>
          <span className="px-2 text-[13.5px] font-medium">{fmtMonth(month)}</span>
          <Button size="sm" disabled={nextMonth > lastMonth} onClick={() => setMonth(nextMonth)}>
            →
          </Button>
        </div>
        <PrintButton what="letter" />
      </div>
      <header className="mb-4 hidden items-center gap-3 border-b-2 border-black pb-2 print:flex">
        <img src="/CircleS-LightMode.svg" alt="" className="h-8 w-8" />
        <div className="flex-1 text-[13px] font-semibold">Shadrach's Coffee</div>
        <div className="text-[11px]">{fmtMonth(month)}</div>
      </header>
      {!d ? (
        <Loading />
      ) : (
        <article className="flex flex-col gap-5 rounded-xl border border-line bg-surface p-6 text-[14px] leading-relaxed print:border-0 print:p-0">
          <div>
            <h1 className="text-[22px] font-semibold">{fmtMonth(month)} at Shadrach's Coffee</h1>
            <p className="text-muted">For {me.user.firstName}, written by Crew from the numbers.</p>
          </div>
          <section>
            <h2 className="mb-1 text-[15px] font-semibold">Sales and labor</h2>
            <p>
              The {d.shops.length} shops sold <b>{dollars(sales)}</b>
              {ly ? (
                <>
                  , {sales >= ly ? 'up' : 'down'} <b>{Math.abs(Math.round(((sales - ly) / ly) * 1000) / 10)}%</b> from {dollars(ly)} in {fmtMonth(`${Number(month.slice(0, 4)) - 1}${month.slice(4)}`)}
                </>
              ) : (
                ' (last year’s sales aren’t in Crew, so there’s no comparison yet)'
              )}
              .{' '}
              {labor.length ? (
                <>
                  Labor ran from <b>{Math.min(...labor.map((s) => s.laborPct!))}%</b> to <b>{Math.max(...labor.map((s) => s.laborPct!))}%</b> of sales; highest at {labor.sort((a, b) => b.laborPct! - a.laborPct!)[0].store}.
                </>
              ) : null}
            </p>
          </section>
          <section>
            <h2 className="mb-1 text-[15px] font-semibold">Shop grades</h2>
            {moved.length ? (
              <ul className="ml-5 list-disc">
                {moved.slice(0, 6).map((s) => (
                  <li key={s.storeId}>
                    {s.store}: {s.grade!.change! > 0 ? 'up' : 'down'} {Math.abs(Math.round(s.grade!.change!))} points, to <b>{s.grade!.letter}</b> ({Math.floor(s.grade!.score!)} of 100)
                  </li>
                ))}
              </ul>
            ) : (
              <p>{d.shops.some((s) => s.grade?.change != null) ? "No shop's grade moved 5 points or more from the month before." : "There isn't enough data yet to compare grades with the month before."}</p>
            )}
          </section>
          <section>
            <h2 className="mb-1 text-[15px] font-semibold">Shop bonus and evaluations</h2>
            <p>
              {winner ? (
                <>
                  <b>{winner.name}</b> won the month with an average of <b>{winner.average}</b>
                  {d.standings.filter((t) => t !== winner && t.average != null).map((t) => ` (${t.name} ${t.average})`)}.{' '}
                </>
              ) : d.standings.length ? (
                'No team winner: not every shop had a final score. '
              ) : null}
              {d.evaluations.done} of {d.evaluations.shops} shops were evaluated
              {d.evaluations.ones ? `, with ${d.evaluations.ones} item${d.evaluations.ones === 1 ? '' : 's'} scored 1` : ''}.
              {notEvaluated.length > 0 && notEvaluated.length <= 6 && ` Not evaluated: ${notEvaluated.map((s) => s.store).join(', ')}.`}
            </p>
          </section>
          <section>
            <h2 className="mb-1 text-[15px] font-semibold">People</h2>
            <p>
              <b>{d.people.hired}</b> hired and <b>{d.people.left}</b> left{d.people.leftEarly ? `, ${d.people.leftEarly} of them within 90 days of starting` : ''}. {d.people.bench} {d.people.bench === 1 ? 'person is' : 'people are'} on the leadership bench, ready for the next role.
              {d.people.raises ? ` ${d.people.raises} raise${d.people.raises === 1 ? '' : 's'} (promotions included) add about ${dollars(d.people.raiseYearCents)} a year in pay at each person's usual hours.` : ''}
            </p>
            {d.people.promotions.length > 0 && (
              <ul className="ml-5 mt-1 list-disc">
                {d.people.promotions.slice(0, 12).map((p, i) => (
                  <li key={i}>
                    {p.name} ({p.store}): {ROLE_LABEL[p.from]} → <b>{ROLE_LABEL[p.to]}</b>
                  </li>
                ))}
                {d.people.promotions.length > 12 && <li>and {d.people.promotions.length - 12} more</li>}
              </ul>
            )}
          </section>
          <section className="break-inside-avoid">
            <h2 className="mb-1 text-[15px] font-semibold">Each shop</h2>
            <table className="w-full text-[12.5px]">
              <thead>
                <tr className="border-b border-line text-left text-faint">
                  <th className="py-1 font-medium">Shop</th>
                  <th className="py-1 text-right font-medium">Sales</th>
                  <th className="py-1 text-right font-medium">vs last year</th>
                  <th className="py-1 text-right font-medium">Labor %</th>
                  <th className="py-1 text-right font-medium">Grade</th>
                </tr>
              </thead>
              <tbody>
                {d.shops.map((s) => (
                  <tr key={s.storeId} className="border-b border-line last:border-0">
                    <td className="py-1">{s.store}</td>
                    <td className="py-1 text-right tabular-nums">{dollars(s.salesCents)}</td>
                    <td className="py-1 text-right tabular-nums">{s.lastYearCents ? `${s.salesCents >= s.lastYearCents ? '+' : ''}${Math.round(((s.salesCents - s.lastYearCents) / s.lastYearCents) * 1000) / 10}%` : '—'}</td>
                    <td className="py-1 text-right tabular-nums">{s.laborPct != null ? `${s.laborPct}%` : '—'}</td>
                    <td className="py-1 text-right">{s.grade?.letter ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <p className="text-[12px] text-muted">Counts and rules only, from Crew's records; nothing here is a judgment of a person. For any other period, see Reports → Owner report.</p>
        </article>
      )}
    </div>
  )
}
