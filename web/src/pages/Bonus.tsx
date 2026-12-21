// The owner's Shop Bonus Program as a monthly score (docs/shop-bonus.md, Dec 21, 2026). Team standings and each shop's
// score card for regionals (their shops) and admins; a store manager sees their own shop's card and the standings.
// Rules in shared/bonus.ts.
import { useState } from 'react'
import { Link, useLocation, useRoute, useSearch } from 'wouter'
import { fmtDate } from '../../../shared/dates'
import { BONUS_CATEGORIES, BONUS_FINE_LABEL, OWNER_TEAMS, shiftMonth, type BonusCategory, type BonusFineKind, type BonusScore, type BonusSettings, type BonusTeam } from '../../../shared/bonus'
import { api, useAction, useApi } from '../lib/api'
import { localToday } from '../lib/util'
import { Button, cx, Empty, ErrorNote, Field, Input, Loading, Modal, PageHeader, Panel, Pill, Segmented, Select, Textarea, toast } from '../ui/kit'
import { GradeDot } from './Evaluations'
import { ROLE_LABEL, ROLES, type Role } from '../../../shared/constants'

export interface Standing {
  name: string
  shops: { storeId: number; store: string; final: number | null; complete: boolean }[]
  average: number | null
  soFar: number | null
  winner: boolean
}
interface ShopRow {
  storeId: number
  store: string
  team: string | null
  score: BonusScore
  labor: { pct: number | null; targetPct: number; covered: boolean; grade: number | null; set: boolean }
  evaluations: { id: number; visitDate: string }[]
  openComplaints: number
}
interface ListData {
  today: string
  month: string
  view: 'month' | 'quarter'
  payouts: { storeId: number; avgScore: number | null; monthsWon: number; estimate: { cents: number; people: number; byRole: { role: Role; people: number; cents: number }[] } | null }[] | null
  canEdit: boolean
  isAdmin: boolean
  settings: BonusSettings
  months: { month: string; standings: Standing[]; shops: ShopRow[] }[]
}
interface Fine {
  id: number
  date: string
  kind: BonusFineKind
  note: string
  dueDate: string | null
  outcome: 'open' | 'won_back' | 'not_won_back' | null
  outcomeNote: string | null
  outcomeBy: string | null
  fined: boolean
  createdBy: string | null
  removed: { by: string | null; reason: string | null } | null
  canRemove: boolean
}
interface ShopData {
  today: string
  month: string
  store: { id: number; name: string }
  team: string | null
  canEdit: boolean
  canComplaint: boolean
  settings: BonusSettings
  score: BonusScore
  labor: { pct: number | null; targetPct: number; covered: boolean; dataGrade: number | null; set: { grade: number; note: string; by: string | null; setAt: number } | null; grade: number | null }
  evaluations: { id: number; visitDate: string; letter: string | null; average: number | null; categories: { key: string; grade: number | null }[]; fines: { kind: string; count: number }[] }[]
  fines: Fine[]
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const fmtMonth = (m: string, short = false) => {
  const [y, mm] = m.split('-').map(Number)
  const n = MONTHS[mm - 1]
  return short ? `${n.slice(0, 3)}` : `${n} ${y}`
}
const quarterLabel = (m: string) => `Q${Math.floor((Number(m.slice(5, 7)) - 1) / 3) + 1} ${m.slice(0, 4)}`
const pts = (n: number | null | undefined) => (n == null ? '—' : Number.isInteger(n) ? String(n) : n.toFixed(1))

function useMonthParam() {
  const qs = new URLSearchParams(useSearch())
  const m = qs.get('month')
  return { month: m && /^\d{4}-\d{2}$/.test(m) ? m : localToday().slice(0, 7), view: (qs.get('view') === 'quarter' ? 'quarter' : 'month') as 'month' | 'quarter' }
}

function MonthNav({ month, onChange, max, label }: { month: string; onChange: (m: string) => void; max: string; label: string }) {
  return (
    <div className="flex items-center gap-1">
      <Button size="sm" icon="chevronLeft" aria-label="Earlier" onClick={() => onChange(shiftMonth(month, -1))} />
      <span className="min-w-[132px] text-center text-[14px] font-semibold">{label}</span>
      <Button size="sm" icon="chevronRight" aria-label="Later" disabled={month >= max} onClick={() => onChange(shiftMonth(month, 1))} />
    </div>
  )
}

function Final({ score }: { score: BonusScore }) {
  return (
    <span className={cx('tabular-nums', score.complete ? 'font-semibold' : 'text-muted')} title={score.complete ? undefined : `Waiting on ${score.missing.map((k) => BONUS_CATEGORIES.find((c) => c.key === k)?.label).join(', ')}`}>
      {score.complete ? pts(score.final) : 'Not final'}
    </span>
  )
}

export function BonusPage() {
  const { month, view } = useMonthParam()
  const [, navigate] = useLocation()
  const q = useApi<ListData>(`/bonus?month=${month}&view=${view}`)
  const go = (m: string, v = view) => navigate(`/bonus?month=${m}${v === 'quarter' ? '&view=quarter' : ''}`)
  const d = q.data
  const max = localToday().slice(0, 7)
  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Shop bonus"
        subtitle="The owner's Shop Bonus Program: five categories graded 1 to 5 every month, minus fines. Standings reset monthly; bonuses are paid quarterly."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Segmented value={view} onChange={(v) => go(month, v)} options={[{ value: 'month', label: 'Month' }, { value: 'quarter', label: 'Quarter' }]} />
            <MonthNav month={month} max={max} onChange={(m) => go(m)} label={view === 'quarter' ? quarterLabel(month) : fmtMonth(month)} />
          </div>
        }
      />
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : !d ? (
        <Loading />
      ) : view === 'quarter' ? (
        <Quarter d={d} />
      ) : (
        <MonthView d={d} />
      )}
      {d && <HowItWorks s={d.settings} isAdmin={d.isAdmin} />}
    </div>
  )
}

export function Standings({ standings, month, current }: { standings: Standing[]; month: string; current: boolean }) {
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {standings.map((t) => (
        <div key={t.name} className={cx('rounded-xl border bg-surface p-4', t.winner && 'border-[var(--status-success)]')}>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[15px] font-semibold">{t.name}</h3>
            {t.winner ? <Pill status="success">Won {fmtMonth(month, true)}</Pill> : t.average == null ? <Pill status="neutral">{current ? 'In progress' : 'Not final'}</Pill> : null}
          </div>
          <div className="mt-1 text-[26px] font-semibold tabular-nums leading-tight">
            {t.average != null ? pts(t.average) : t.soFar != null ? <span className="text-muted">{pts(t.soFar)}</span> : <span className="text-faint">—</span>}
            <span className="ml-1 text-[13px] font-normal text-muted">{t.average != null ? 'average' : t.soFar != null ? 'so far' : ''}</span>
          </div>
          <div className="mt-2 flex flex-col gap-1 text-[13px]">
            {t.shops.map((s) => (
              <div key={s.storeId} className="flex justify-between gap-2">
                <span>{s.store}</span>
                <span className={cx('tabular-nums', s.complete ? 'font-medium' : 'text-faint')}>{s.complete ? pts(s.final) : 'not final'}</span>
              </div>
            ))}
            {!t.shops.length && <span className="text-faint">No shops on this team.</span>}
          </div>
        </div>
      ))}
    </div>
  )
}

function MonthView({ d }: { d: ListData }) {
  const m = d.months[0]
  const [, navigate] = useLocation()
  const current = d.month === d.today.slice(0, 7)
  return (
    <div className="flex flex-col gap-4">
      <Standings standings={m.standings} month={d.month} current={current} />
      <Panel title="Score cards" pad={false}>
        {m.shops.length === 0 ? (
          <div className="p-4">
            <Empty title="No shops to show">Your shops aren't on a bonus team.</Empty>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-[13.5px]">
              <thead>
                <tr className="border-b border-line text-left text-[12px] text-muted">
                  <th className="px-4 py-2 font-medium">Shop</th>
                  {BONUS_CATEGORIES.map((c) => (
                    <th key={c.key} className="px-2 py-2 text-center font-medium">
                      {c.label}
                      <div className="text-[11px] font-normal text-faint">max {d.settings.weights[c.key]}</div>
                    </th>
                  ))}
                  <th className="px-2 py-2 text-center font-medium">Fines</th>
                  <th className="px-4 py-2 text-right font-medium">Score</th>
                </tr>
              </thead>
              <tbody>
                {m.shops.map((s) => (
                  <tr key={s.storeId} className="cursor-pointer border-b border-line last:border-0 hover:bg-sunken" onClick={() => navigate(`/bonus/${s.storeId}?month=${d.month}`)}>
                    <td className="px-4 py-2.5">
                      <div className="font-medium">{s.store}</div>
                      <div className="text-[12px] text-muted">
                        {s.team}
                        {s.openComplaints > 0 && <span className="text-accent"> · {s.openComplaints} open complaint{s.openComplaints === 1 ? '' : 's'}</span>}
                        {!s.evaluations.length && <span> · no evaluation yet</span>}
                      </div>
                    </td>
                    {s.score.categories.map((c) => (
                      <td key={c.key} className="px-2 py-2.5 text-center">
                        <GradeDot grade={c.grade} />
                      </td>
                    ))}
                    <td className={cx('px-2 py-2.5 text-center tabular-nums', s.score.finePoints > 0 && 'font-semibold text-accent')}>{s.score.finePoints ? `−${pts(s.score.finePoints)}` : '—'}</td>
                    <td className="px-4 py-2.5 text-right">
                      <Final score={s.score} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  )
}

function Quarter({ d }: { d: ListData }) {
  const months = d.months
  const shops = months[months.length - 1]?.shops ?? []
  const teams = months[0]?.standings.map((t) => t.name) ?? []
  return (
    <div className="flex flex-col gap-4">
      <Panel title="Team wins" pad={false}>
        <table className="w-full text-[13.5px]">
          <thead>
            <tr className="border-b border-line text-left text-[12px] text-muted">
              <th className="px-4 py-2 font-medium">Team</th>
              {months.map((m) => (
                <th key={m.month} className="px-2 py-2 text-center font-medium">
                  {fmtMonth(m.month, true)}
                </th>
              ))}
              <th className="px-4 py-2 text-right font-medium">Months won</th>
            </tr>
          </thead>
          <tbody>
            {teams.map((name) => (
              <tr key={name} className="border-b border-line last:border-0">
                <td className="px-4 py-2.5 font-medium">{name}</td>
                {months.map((m) => {
                  const t = m.standings.find((x) => x.name === name)
                  return (
                    <td key={m.month} className="px-2 py-2.5 text-center tabular-nums">
                      {t?.average != null ? <span className={cx(t.winner && 'font-semibold text-[var(--status-success)]')}>{pts(t.average)}{t.winner ? ' ★' : ''}</span> : <span className="text-faint">not final</span>}
                    </td>
                  )
                })}
                <td className="px-4 py-2.5 text-right tabular-nums">{months.filter((m) => m.standings.find((x) => x.name === name)?.winner).length}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
      <Panel title="Shops by month" pad={false}>
        <table className="w-full text-[13.5px]">
          <thead>
            <tr className="border-b border-line text-left text-[12px] text-muted">
              <th className="px-4 py-2 font-medium">Shop</th>
              {months.map((m) => (
                <th key={m.month} className="px-2 py-2 text-center font-medium">
                  {fmtMonth(m.month, true)}
                </th>
              ))}
              <th className="px-4 py-2 text-right font-medium">Quarter average</th>
              {d.payouts && <th className="px-4 py-2 text-right font-medium" title="The role amounts times the quarter average, plus the winning team's extra; new hires counted for the part of the quarter they worked">Payout estimate</th>}
            </tr>
          </thead>
          <tbody>
            {shops.map((s) => {
              const scores = months.map((m) => m.shops.find((x) => x.storeId === s.storeId)?.score)
              const done = scores.filter((x): x is BonusScore => !!x?.complete)
              return (
                <tr key={s.storeId} className="border-b border-line last:border-0">
                  <td className="px-4 py-2.5">
                    <div className="font-medium">{s.store}</div>
                    <div className="text-[12px] text-muted">{s.team}</div>
                  </td>
                  {scores.map((sc, i) => (
                    <td key={i} className="px-2 py-2.5 text-center">
                      {sc ? <Final score={sc} /> : '—'}
                    </td>
                  ))}
                  <td className="px-4 py-2.5 text-right tabular-nums font-semibold">{done.length ? pts(Math.round((done.reduce((a, x) => a + x.final, 0) / done.length) * 10) / 10) : '—'}</td>
                  {d.payouts && <PayoutCell p={d.payouts.find((x) => x.storeId === s.storeId)} />}
                </tr>
              )
            })}
          </tbody>
        </table>
      </Panel>
      <p className="text-[12.5px] text-muted">To get the quarter's bonus, a person must be employed through the last day of the quarter; people hired during it earn from their start month. {d.payouts ? 'Payout estimates use today’s team at each shop; payroll applies the final rules.' : d.isAdmin ? 'Set the bonus amounts per role in Change the rules to see payout estimates.' : 'Payout estimates show once the owner sets the bonus amounts.'}</p>
    </div>
  )
}

function PayoutCell({ p }: { p: ListData['payouts'] extends (infer T)[] | null ? T | undefined : never }) {
  if (!p?.estimate) return <td className="px-4 py-2.5 text-right text-faint">—</td>
  return (
    <td className="px-4 py-2.5 text-right tabular-nums" title={p.estimate.byRole.map((r) => `${ROLE_LABEL[r.role]}: ${r.people} · $${Math.round(r.cents / 100).toLocaleString('en-US')}`).join('\n')}>
      <div className="font-semibold">${Math.round(p.estimate.cents / 100).toLocaleString('en-US')}</div>
      <div className="text-[11.5px] text-muted">{p.estimate.people} people{p.monthsWon ? ` · won ${p.monthsWon}` : ''}</div>
    </td>
  )
}

function HowItWorks({ s, isAdmin }: { s: BonusSettings; isAdmin: boolean }) {
  const [editing, setEditing] = useState(false)
  return (
    <Panel title="How the score works" className="mt-6" actions={isAdmin && <Button size="sm" onClick={() => setEditing(true)}>Change the rules</Button>}>
      <div className="grid gap-4 text-[13px] md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          {BONUS_CATEGORIES.map((c) => (
            <div key={c.key}>
              <b>{c.label}</b> <span className="text-muted">({s.weights[c.key]} points)</span>: {c.what}{' '}
              <span className="text-muted">{c.key === 'labor' ? `Graded from the month's labor % against the shop's labor target: within ${s.laborBands[0]} point${s.laborBands[0] === 1 ? '' : 's'} over or under is a 5, ${s.laborBands[1]} a 4, ${s.laborBands[2]} a 3, ${s.laborBands[3]} a 2, more a 1.` : "From the month's shop evaluation."}</span>
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-1.5 text-muted">
          <p>
            A grade of 5, 4, 3, 2 or 1 earns {s.gradePct.join(' / ')}% of a category's points. Fines come off the total: phone or distraction {s.finePoints.phone} points, dress code {s.finePoints.dress}, a complaint not followed up and won back within {s.complaintDays} days {s.finePoints.complaint}. A complaint isn't fined for happening, only when nobody wins the customer back.
          </p>
          <p>Each team's score is its shops' average. A month's winner is named once every shop on both teams has a full score.</p>
          <p>Cut-offs and fine points are placeholders until the owner sets them.</p>
        </div>
      </div>
      {editing && <RulesModal s={s} onClose={() => setEditing(false)} />}
    </Panel>
  )
}

function RulesModal({ s, onClose }: { s: BonusSettings; onClose: () => void }) {
  const [v, setV] = useState<BonusSettings>(() => structuredClone(s))
  const stores = useApi<{ id: number; name: string; kind?: string }[]>('/admin/stores')
  // Shown as the owner's teams until saved once.
  const [teams, setTeams] = useState<BonusTeam[] | null>(s.teams.length ? s.teams : null)
  const shops = (stores.data ?? []).filter((x) => x.kind !== 'hq')
  const shown: BonusTeam[] =
    teams ??
    OWNER_TEAMS.map((t) => ({ name: t.name, storeIds: t.shops.map((n) => shops.find((x) => x.name.toLowerCase().startsWith(n.toLowerCase()))?.id).filter((x): x is number => x != null) }))
  const teamOf = (id: number) => shown.findIndex((t) => t.storeIds.includes(id))
  const setTeam = (id: number, i: number) => setTeams(shown.map((t, j) => ({ ...t, storeIds: j === i ? [...t.storeIds.filter((x) => x !== id), id] : t.storeIds.filter((x) => x !== id) })))
  const save = useAction(() => api('/bonus/settings', { method: 'PUT', body: { ...v, teams: shown } }))
  const num = (x: string) => Math.max(0, Number(x) || 0)
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Shop bonus rules"
      footer={
        <>
          <ErrorNote error={save.error} />
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => (toast('Bonus rules saved.'), onClose()) })}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5 text-[13px]">
        <div>
          <h4 className="mb-2 font-semibold">Points per category</h4>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {BONUS_CATEGORIES.map((c) => (
              <Field key={c.key} label={c.label}>
                <Input type="number" min={0} value={v.weights[c.key]} onChange={(e) => setV({ ...v, weights: { ...v.weights, [c.key]: num(e.target.value) } as Record<BonusCategory, number> })} />
              </Field>
            ))}
          </div>
          <p className="mt-1 text-[12px] text-muted">Total {BONUS_CATEGORIES.reduce((a, c) => a + v.weights[c.key], 0)} (the owner's add up to 100).</p>
        </div>
        <div>
          <h4 className="mb-2 font-semibold">Share of the points a grade earns (%)</h4>
          <div className="grid grid-cols-5 gap-3">
            {[5, 4, 3, 2, 1].map((g, i) => (
              <Field key={g} label={`A ${g}`}>
                <Input type="number" min={0} max={100} value={v.gradePct[i]} onChange={(e) => setV({ ...v, gradePct: v.gradePct.map((x, j) => (j === i ? Math.min(100, num(e.target.value)) : x)) as BonusSettings['gradePct'] })} />
              </Field>
            ))}
          </div>
        </div>
        <div>
          <h4 className="mb-2 font-semibold">Labor rate: points over or under the shop's target</h4>
          <div className="grid grid-cols-4 gap-3">
            {[5, 4, 3, 2].map((g, i) => (
              <Field key={g} label={`A ${g} within`}>
                <Input type="number" min={0} step="0.5" value={v.laborBands[i]} onChange={(e) => setV({ ...v, laborBands: v.laborBands.map((x, j) => (j === i ? num(e.target.value) : x)) as BonusSettings['laborBands'] })} />
              </Field>
            ))}
          </div>
          <p className="mt-1 text-[12px] text-muted">Further than the last is a 1. Each shop's labor target is set in its auto-schedule rules.</p>
        </div>
        <div>
          <h4 className="mb-2 font-semibold">Fines (points off)</h4>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(Object.keys(BONUS_FINE_LABEL) as BonusFineKind[]).map((k) => (
              <Field key={k} label={BONUS_FINE_LABEL[k]}>
                <Input type="number" min={0} value={v.finePoints[k]} onChange={(e) => setV({ ...v, finePoints: { ...v.finePoints, [k]: num(e.target.value) } })} />
              </Field>
            ))}
            <Field label="Days to win back a complaint">
              <Input type="number" min={1} max={30} value={v.complaintDays} onChange={(e) => setV({ ...v, complaintDays: Math.max(1, num(e.target.value)) })} />
            </Field>
          </div>
        </div>
        <div>
          <h4 className="mb-2 font-semibold">Bonus amounts</h4>
          <p className="mb-2 text-[12px] text-muted">Per person for the quarter at a perfect score (100); a shop's people earn that times the quarter's average. Blank: none yet. Used for payout estimates only.</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {ROLES.map((r) => (
              <Field key={r} label={ROLE_LABEL[r]}>
                <Input
                  type="number"
                  min={0}
                  step={5}
                  value={v.payouts[r] != null ? v.payouts[r]! / 100 : ''}
                  onChange={(e) => {
                    const next = { ...v.payouts }
                    const cents = Math.round(Number(e.target.value) * 100)
                    if (e.target.value === '' || !(cents > 0)) delete next[r]
                    else next[r] = cents
                    setV({ ...v, payouts: next })
                  }}
                />
              </Field>
            ))}
            <Field label="Winning team, per month won">
              <Input type="number" min={0} step={5} value={v.winnerExtraCents ? v.winnerExtraCents / 100 : ''} onChange={(e) => setV({ ...v, winnerExtraCents: Math.max(0, Math.round(Number(e.target.value || 0) * 100)) })} />
            </Field>
          </div>
        </div>
        <div>
          <h4 className="mb-2 font-semibold">Teams</h4>
          <p className="mb-2 text-[12px] text-muted">Only shops on a team are scored.</p>
          {!stores.data ? (
            <Loading />
          ) : (
            <div className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
              {shops.map((x) => (
                <div key={x.id} className="flex items-center justify-between gap-2">
                  <span>{x.name}</span>
                  <Select className="w-32" value={teamOf(x.id)} onChange={(e) => setTeam(x.id, Number(e.target.value))}>
                    <option value={-1}>Not in it</option>
                    {shown.map((t, i) => (
                      <option key={t.name} value={i}>
                        {t.name}
                      </option>
                    ))}
                  </Select>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------

export function BonusShopPage() {
  const [, params] = useRoute('/bonus/:storeId')
  const { month } = useMonthParam()
  const [, navigate] = useLocation()
  const q = useApi<ShopData>(`/bonus/shop/${params?.storeId}?month=${month}`)
  const d = q.data
  if (q.error) return <ErrorNote error={q.error} />
  if (!d) return <Loading />
  const sc = d.score
  return (
    <div className="animate-fade-in">
      <PageHeader
        title={`${d.store.name}${d.team ? ` · ${d.team}` : ''}`}
        subtitle={`Shop bonus score card. Grades 1 to 5 earn ${d.settings.gradePct.join(' / ')}% of each category's points.`}
        actions={<MonthNav month={month} max={d.today.slice(0, 7)} onChange={(m) => navigate(`/bonus/${d.store.id}?month=${m}`)} label={fmtMonth(month)} />}
      />
      <div className="mb-3">
        <Link href={`/bonus?month=${month}`} className="text-[13px] text-muted hover:text-ink">
          ← All shops
        </Link>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <Panel title="Score card" pad={false}>
          <table className="w-full text-[13.5px]">
            <thead>
              <tr className="border-b border-line text-left text-[12px] text-muted">
                <th className="px-4 py-2 font-medium">Category</th>
                <th className="px-2 py-2 text-center font-medium">Grade</th>
                <th className="px-2 py-2 text-right font-medium">Points earned</th>
                <th className="px-4 py-2 text-right font-medium">Lost</th>
              </tr>
            </thead>
            <tbody>
              {sc.categories.map((c) => (
                <tr key={c.key} className="border-b border-line">
                  <td className="px-4 py-2">
                    {c.label} <span className="text-faint">(max {c.weight})</span>
                  </td>
                  <td className="px-2 py-2 text-center">
                    <GradeDot grade={c.grade} />
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">{pts(c.points)}</td>
                  <td className={cx('px-4 py-2 text-right tabular-nums', c.lost ? 'text-accent' : 'text-faint')}>{c.lost ? `−${pts(c.lost)}` : '—'}</td>
                </tr>
              ))}
              <tr className="border-b border-line font-semibold">
                <td className="px-4 py-2" colSpan={2}>
                  Points earned
                </td>
                <td className="px-2 py-2 text-right tabular-nums">{pts(sc.earned)}</td>
                <td />
              </tr>
              {sc.fines.map((f) => (
                <tr key={f.kind} className="border-b border-line">
                  <td className="px-4 py-2" colSpan={2}>
                    Fine: {BONUS_FINE_LABEL[f.kind]}
                    {f.count > 1 ? ` × ${f.count}` : ''}
                  </td>
                  <td />
                  <td className="px-4 py-2 text-right tabular-nums text-accent">−{pts(f.points)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="px-4 py-4">
            <div className="text-[28px] font-semibold tracking-[-0.02em] tabular-nums">
              {sc.complete ? 'Final score' : 'So far'}: {pts(sc.final)} / 100
            </div>
            <div className="text-[13px] text-muted">
              {sc.complete ? `Points left on the table: ${pts(Math.round((100 - sc.final) * 100) / 100)}.` : `Not final: waiting on ${sc.missing.map((k) => BONUS_CATEGORIES.find((c) => c.key === k)?.label).join(', ')}.`}
            </div>
          </div>
        </Panel>
        <div className="flex flex-col gap-4">
          <LaborPanel d={d} month={month} />
          <Panel title="Shop evaluation">
            {d.evaluations.length ? (
              <div className="flex flex-col gap-2 text-[13.5px]">
                {d.evaluations.map((e) => (
                  <Link key={e.id} href={`/evaluations/${e.id}`} className="flex items-center justify-between gap-2 rounded-lg border border-line px-3 py-2 hover:bg-sunken">
                    <span>{fmtDate(e.visitDate, true)}</span>
                    <span className="text-muted">
                      grade {e.letter ?? '—'} · average {e.average ?? '—'}
                    </span>
                  </Link>
                ))}
                <p className="text-[12px] text-muted">Linebusting, Health code, Shop culture and Hustle / speed come from this evaluation.</p>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[13.5px]">
                <span className="text-muted">No evaluation this month yet. Four of the five categories come from it.</span>
                {d.canEdit && month === d.today.slice(0, 7) && (
                  <Button size="sm" variant="primary" onClick={() => navigate(`/evaluations/new?store=${d.store.id}`)}>
                    Enter results
                  </Button>
                )}
              </div>
            )}
          </Panel>
        </div>
      </div>
      <FinesPanel d={d} month={month} />
    </div>
  )
}

function LaborPanel({ d, month }: { d: ShopData; month: string }) {
  const [open, setOpen] = useState(false)
  const [grade, setGrade] = useState<string>(String(d.labor.set?.grade ?? d.labor.dataGrade ?? 3))
  const [note, setNote] = useState(d.labor.set?.note ?? '')
  const save = useAction((g: number | null) => api(`/bonus/shop/${d.store.id}/labor`, { method: 'PUT', body: { month, grade: g, note } }))
  const l = d.labor
  return (
    <Panel title="Labor rate" actions={d.canEdit && <Button size="sm" onClick={() => setOpen(true)}>{l.set ? 'Change grade' : 'Set the grade'}</Button>}>
      <div className="flex flex-col gap-1.5 text-[13.5px]">
        <div>
          Labor <b className="tabular-nums">{l.pct != null ? `${l.pct}%` : '—'}</b> of sales against a target of <b className="tabular-nums">{l.targetPct}%</b>
          {month === d.today.slice(0, 7) && <span className="text-muted"> (month so far)</span>}.
        </div>
        {l.set ? (
          <div className="text-muted">
            Grade <b className="text-ink">{l.set.grade}</b> set by {l.set.by}: “{l.set.note.replace(/[.\s]+$/, '')}”{l.dataGrade != null ? ` (from timecards it would be ${l.dataGrade}).` : '.'}
          </div>
        ) : l.pct != null && !l.covered ? (
          <div className="text-muted">Not graded: Touchpoint timecards don't cover the month's sales days yet. The regional can set the grade.</div>
        ) : l.pct == null ? (
          <div className="text-muted">Not graded: no Touchpoint sales and timecards for the month yet.</div>
        ) : (
          <div className="text-muted">
            {Math.abs(l.pct - l.targetPct).toFixed(1)} points {l.pct > l.targetPct ? 'over' : 'under'} target: a {l.grade}.
          </div>
        )}
      </div>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={`Labor rate grade · ${fmtMonth(month)}`}
        footer={
          <>
            <ErrorNote error={save.error} />
            {l.set && (
              <Button onClick={() => save.mutate(null, { onSuccess: () => (toast('Grade cleared.'), setOpen(false)) })}>Use timecards instead</Button>
            )}
            <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(Number(grade), { onSuccess: () => (toast('Grade saved.'), setOpen(false)) })}>
              Save
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-[13px] text-muted">Set the grade when timecards or sales are missing or wrong. It replaces the grade worked out from Touchpoint and is logged with your note.</p>
          <Field label="Grade">
            <Select value={grade} onChange={(e) => setGrade(e.target.value)}>
              {[5, 4, 3, 2, 1].map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Why">
            <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Timecards missing Dec 2–6; labor from the payroll report was 24%." />
          </Field>
        </div>
      </Modal>
    </Panel>
  )
}

function FinesPanel({ d, month }: { d: ShopData; month: string }) {
  const [adding, setAdding] = useState<BonusFineKind | null>(null)
  const [closing, setClosing] = useState<{ f: Fine; outcome: 'won_back' | 'not_won_back' } | null>(null)
  const [removing, setRemoving] = useState<Fine | null>(null)
  const evalFines = d.evaluations.flatMap((e) => e.fines.filter((f) => f.count > 0).map((f) => ({ ...f, visitDate: e.visitDate, id: e.id })))
  const current = month === d.today.slice(0, 7)
  return (
    <Panel
      title="Fines and complaints"
      className="mt-4"
      actions={
        <div className="flex gap-2">
          {d.canComplaint && <Button size="sm" onClick={() => setAdding('complaint')}>Log a complaint</Button>}
          {d.canEdit && <Button size="sm" onClick={() => setAdding('phone')}>Log a fine</Button>}
        </div>
      }
    >
      <p className="mb-3 text-[12.5px] text-muted">
        Fines come off the whole shop's score. A complaint isn't a fine for happening, only when it isn't followed up and the customer won back within {d.settings.complaintDays} days.
      </p>
      {!d.fines.length && !evalFines.length ? (
        <p className="text-[13.5px] text-faint">Nothing {current ? 'so far this month' : 'this month'}.</p>
      ) : (
        <div className="flex flex-col divide-y divide-line text-[13.5px]">
          {evalFines.map((f, i) => (
            <div key={`e${i}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                {f.count} × {BONUS_FINE_LABEL[f.kind as BonusFineKind]} <span className="text-muted">· seen on the evaluation, {fmtDate(f.visitDate, true)}</span>
              </span>
              <span className="tabular-nums text-accent">−{f.count * (d.settings.finePoints[f.kind as BonusFineKind] ?? 0)}</span>
            </div>
          ))}
          {d.fines.map((f) => (
            <div key={f.id} className={cx('flex flex-wrap items-start justify-between gap-2 py-2.5', f.removed && 'opacity-55')}>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={cx('font-medium', f.removed && 'line-through')}>{BONUS_FINE_LABEL[f.kind] === 'Complaint not won back' ? 'Customer complaint' : BONUS_FINE_LABEL[f.kind]}</span>
                  <span className="text-muted">{fmtDate(f.date, true)}</span>
                  {f.removed ? (
                    <Pill status="inert">Removed</Pill>
                  ) : f.kind === 'complaint' ? (
                    f.outcome === 'won_back' ? (
                      <Pill status="success">Won back</Pill>
                    ) : f.outcome === 'not_won_back' ? (
                      <Pill status="accent">Not won back</Pill>
                    ) : f.fined ? (
                      <Pill status="accent">Not followed up by {fmtDate(f.dueDate!, true)}</Pill>
                    ) : (
                      <Pill status="warning">Follow up by {fmtDate(f.dueDate!, true)}</Pill>
                    )
                  ) : null}
                </div>
                <div className="mt-0.5 text-muted">
                  {f.note} <span className="text-faint">· {f.createdBy}</span>
                </div>
                {f.outcomeNote && (
                  <div className="mt-0.5 text-muted">
                    Follow-up: {f.outcomeNote} <span className="text-faint">· {f.outcomeBy}</span>
                  </div>
                )}
                {f.removed && <div className="mt-0.5 text-faint">Removed by {f.removed.by}: {f.removed.reason}</div>}
                {!f.removed && f.kind === 'complaint' && f.outcome === 'open' && d.canComplaint && (
                  <div className="mt-2 flex gap-2">
                    <Button size="sm" onClick={() => setClosing({ f, outcome: 'won_back' })}>
                      Won back
                    </Button>
                    <Button size="sm" onClick={() => setClosing({ f, outcome: 'not_won_back' })}>
                      Not won back
                    </Button>
                  </div>
                )}
              </div>
              <div className="flex items-center gap-3">
                {f.fined && !f.removed && <span className="tabular-nums text-accent">−{d.settings.finePoints[f.kind]}</span>}
                {f.canRemove && (
                  <button type="button" className="text-[12.5px] text-muted hover:text-ink" onClick={() => setRemoving(f)}>
                    Remove
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {adding && <AddFine d={d} kind={adding} onClose={() => setAdding(null)} />}
      {closing && <CloseComplaint f={closing.f} outcome={closing.outcome} onClose={() => setClosing(null)} />}
      {removing && <RemoveFine f={removing} onClose={() => setRemoving(null)} />}
    </Panel>
  )
}

function AddFine({ d, kind: start, onClose }: { d: ShopData; kind: BonusFineKind; onClose: () => void }) {
  const [kind, setKind] = useState<BonusFineKind>(start)
  const [date, setDate] = useState(d.today)
  const [note, setNote] = useState('')
  const save = useAction(() => api(`/bonus/shop/${d.store.id}/fines`, { method: 'POST', body: { kind, date, note } }))
  const complaint = kind === 'complaint'
  return (
    <Modal
      open
      onClose={onClose}
      title={complaint ? 'Log a customer complaint' : 'Log a fine'}
      footer={
        <>
          <ErrorNote error={save.error} />
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => (toast(complaint ? 'Complaint logged.' : 'Fine logged.'), onClose()) })}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {!complaint && (
          <Field label="What">
            <Select value={kind} onChange={(e) => setKind(e.target.value as BonusFineKind)}>
              <option value="phone">{BONUS_FINE_LABEL.phone}</option>
              <option value="dress">Dress code: inappropriate attire or wrong work shirt</option>
            </Select>
          </Field>
        )}
        <Field label="Date">
          <Input type="date" max={d.today} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label={complaint ? 'What the customer complained about' : 'What you saw'}>
          <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {complaint ? (
          <p className="text-[12.5px] text-muted">The shop has {d.settings.complaintDays} days to follow up and win the customer back. It's only a fine ({d.settings.finePoints.complaint} points) if that doesn't happen.</p>
        ) : (
          <p className="text-[12.5px] text-muted">
            {d.settings.finePoints[kind]} points off {d.store.name}'s score for the month. Fines seen on an evaluation are counted there; don't log them twice.
          </p>
        )}
      </div>
    </Modal>
  )
}

function CloseComplaint({ f, outcome, onClose }: { f: Fine; outcome: 'won_back' | 'not_won_back'; onClose: () => void }) {
  const [note, setNote] = useState('')
  const save = useAction(() => api(`/bonus/fines/${f.id}/outcome`, { method: 'PUT', body: { outcome, note } }))
  return (
    <Modal
      open
      onClose={onClose}
      title={outcome === 'won_back' ? 'Customer won back' : 'Not won back'}
      footer={
        <>
          <ErrorNote error={save.error} />
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => (toast('Complaint updated.'), onClose()) })}>
            Save
          </Button>
        </>
      }
    >
      <Field label="How it was followed up">
        <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={outcome === 'won_back' ? 'e.g. Called her back, remade the drink, free drink card. She came back Friday.' : 'e.g. Called twice, no answer.'} />
      </Field>
      {outcome === 'not_won_back' && <p className="mt-2 text-[12.5px] text-muted">This counts as a fine on the shop's score.</p>}
    </Modal>
  )
}

function RemoveFine({ f, onClose }: { f: Fine; onClose: () => void }) {
  const [reason, setReason] = useState('')
  const save = useAction(() => api(`/bonus/fines/${f.id}`, { method: 'DELETE', body: { reason } }))
  return (
    <Modal
      open
      onClose={onClose}
      title="Remove it?"
      footer={
        <>
          <ErrorNote error={save.error} />
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => (toast('Removed.'), onClose()) })}>
            Remove
          </Button>
        </>
      }
    >
      <p className="mb-3 text-[13px] text-muted">It stays on the list, crossed out, and no longer counts.</p>
      <Field label="Why">
        <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Logged at the wrong shop." />
      </Field>
    </Modal>
  )
}
