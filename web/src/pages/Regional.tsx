import { VerseCard } from './Verses'
import { PersonIntro } from './Profile'
import { Avatar } from '../ui/Avatar'
import { GradeBreakdown, LetterBadge, Trend, useGrades } from './ShopGrades'
import { useState } from 'react'
import { ReviewBody } from './Person'
import { Redirect, useLocation } from 'wouter'
import { TabLinks } from './Reports'
import { ROLE_LABEL, ROLES, type Role } from '../../../shared/constants'
import { fmtDate, fmtDuration, fmtMoney, fmtWeek } from '../../../shared/dates'
import { percentChange } from '../../../shared/rules'
import { useApp } from '../App'
import { api, useAction, useApi, type RaiseRequest } from '../lib/api'
import { Button, cx, Empty, ErrorNote, Eyebrow, Field, Icon, Input, Loading, Modal, PageHeader, Panel, Pill, Row, Select, Textarea, toast, type Status } from '../ui/kit'
import { localToday } from '../lib/util'
import { changeSummary } from './Team'
import { PayPeriodBanner } from './Payroll'
import { AdminTimePanel } from './AdminTime'

interface StoreOverview {
  id: number
  name: string
  manager: string | null
  teamSize: number
  scheduledMinutes: number
  laborCostCents: number
  projectedSalesCents: number | null // this week, the same projection as the Schedule page
  laborPct: number | null // scheduled labor ÷ projected sales
  lastWeekLaborPct: number | null // last week as it happened (Touchpoint timecards and sales)
  laborTargetPct: number | null
  schedulesOverdue: number
  nextDue: { week: string; at: number; urgent: boolean } | null
  publishedOnTime: { onTime: number; weeks: number }
  timeOffPending: number
  reviewsDue: number
  raisesDue: number // raise checks due for the store manager
  managerRaiseCheck: { id: number; name: string; dueDate: string } | null // the store manager's own, for you
  raiseRequests: number
  followUpsDue: number
  missedPunches: number
  updatesUnread: number
  updatesAckHours: number | null
}

const wholeDollars = (c: number) => `$${Math.round(c / 100).toLocaleString('en-US')}`

/** What needs attention at a store, most serious first, for the Overview's store list. */
function attention(s: StoreOverview): { text: string; status: Status; weight: number }[] {
  const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`
  const out: { text: string; status: Status; weight: number }[] = []
  if (s.schedulesOverdue) out.push({ text: n(s.schedulesOverdue, 'schedule') + ' overdue', status: 'accent', weight: 50 })
  if (s.nextDue?.urgent) out.push({ text: `Week of ${fmtWeek(s.nextDue.week)} due soon`, status: 'pending', weight: 20 })
  if (s.missedPunches) out.push({ text: n(s.missedPunches, 'missed punch', 'missed punches'), status: 'warning', weight: 10 })
  if (s.raiseRequests) out.push({ text: n(s.raiseRequests, 'raise request'), status: 'info', weight: 8 })
  if (s.timeOffPending) out.push({ text: `${s.timeOffPending} time off waiting`, status: 'pending', weight: 6 })
  if (s.raisesDue) out.push({ text: n(s.raisesDue, 'raise check') + ' due', status: 'pending', weight: 5 })
  if (s.reviewsDue) out.push({ text: n(s.reviewsDue, 'review') + ' due', status: 'pending', weight: 4 })
  if (s.followUpsDue) out.push({ text: n(s.followUpsDue, 'follow-up') + ' due', status: 'pending', weight: 3 })
  if (s.updatesUnread) out.push({ text: n(s.updatesUnread, 'update') + ' not acknowledged', status: 'pending', weight: 2 })
  return out.sort((a, b) => b.weight - a.weight)
}

/**
 * Regional overview (reworked Dec 17, 2026 at Dustin's request): what's waiting on the regional at the top, then one
 * row per store, the stores with the most to do first. A row opens that store; its grade opens the breakdown.
 */
export function RegionalPage() {
  const { me, setStoreId } = useApp()
  const [, navigate] = useLocation()
  const q = useApi<StoreOverview[]>('/dashboard/regional')
  const raises = useApi<RaiseRequest[]>('/raises?status=')
  const adminTime = useApi<{ toApprove: number }>('/admin-time/review')
  const grades = useGrades()
  const [gradeOf, setGradeOf] = useState<number | null>(null)
  const isAdmin = me.user.access === 'admin'
  const open = (id: number, to = '/dashboard') => {
    setStoreId(id)
    navigate(to)
  }
  const stores = (q.data ?? []).map((s) => ({ s, items: attention(s), grade: grades.data?.shops.find((g) => g.storeId === s.id) }))
  stores.sort((a, b) => b.items.reduce((t, x) => t + x.weight, 0) - a.items.reduce((t, x) => t + x.weight, 0) || a.s.name.localeCompare(b.s.name))
  const raisesWaiting = raises.data?.filter((r) => r.canDecide).length ?? 0
  const overdueStores = stores.filter((x) => x.s.schedulesOverdue > 0).length
  const needs: { label: string; n: number; go: () => void }[] = [
    { label: raisesWaiting === 1 ? 'raise or promotion to decide' : 'raises and promotions to decide', n: raisesWaiting, go: () => navigate('/approvals/raises') },
    { label: adminTime.data?.toApprove === 1 ? 'week of manager admin time' : 'weeks of manager admin time', n: adminTime.data?.toApprove ?? 0, go: () => navigate('/approvals/admin-time') },
    { label: me.transferIssues === 1 ? "transfer that doesn't match" : "transfers that don't match", n: me.transferIssues, go: () => navigate('/reports/orders') },
    { label: overdueStores === 1 ? 'store with a schedule overdue' : 'stores with a schedule overdue', n: overdueStores, go: () => navigate('/reports/shops') },
    { label: me.evalsDue === 1 ? 'shop to evaluate this month' : 'shops to evaluate this month', n: me.evalsDue, go: () => navigate('/evaluations') },
    // Shop bonus moved to the owner's menu (Dec 21, 2026); regionals still log fines and complaints from the score cards.
    { label: me.openComplaints === 1 ? 'customer complaint not won back yet' : 'customer complaints not won back yet', n: me.openComplaints, go: () => navigate('/bonus') },
  ].filter((x) => x.n > 0)
  const managerChecks = stores.filter((x) => x.s.managerRaiseCheck)
  const shown = gradeOf == null ? null : grades.data?.shops.find((g) => g.storeId === gradeOf)
  return (
    <div className="animate-fade-in">
      <PageHeader title="Regional overview" subtitle={isAdmin ? `All stores · ${q.data?.length ?? '…'}` : `${me.user.firstName} ${me.user.lastName} · ${q.data?.length ?? '…'} stores`} />
      <VerseCard />
      {q.isLoading ? (
        <Loading />
      ) : !q.data?.length ? (
        <Empty title="No stores assigned" icon="store">
          An admin assigns stores to regional managers.
        </Empty>
      ) : (
        <div className="flex flex-col gap-5">
          <PayPeriodBanner overview />
          <section>
            <Eyebrow className="mb-2">Needs you</Eyebrow>
            {needs.length || managerChecks.length ? (
              <div className="flex flex-wrap gap-2">
                {needs.map((x) => (
                  <button key={x.label} type="button" onClick={x.go} className="flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-line bg-surface px-3 text-[13.5px] transition-colors hover:bg-hover">
                    <span className="font-semibold tabular-nums">{x.n}</span>
                    {x.label}
                    <Icon name="chevronRight" className="h-4 w-4 text-faint" />
                  </button>
                ))}
                {managerChecks.map(({ s }) => (
                  <button key={s.id} type="button" onClick={() => open(s.id, `/team?followup=${s.managerRaiseCheck!.id}`)} className="flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-line bg-surface px-3 text-[13.5px] transition-colors hover:bg-hover">
                    Raise check for {s.managerRaiseCheck!.name}
                    <span className="text-muted">· {s.managerRaiseCheck!.dueDate < localToday() ? 'overdue' : `due ${fmtDate(s.managerRaiseCheck!.dueDate, true)}`}</span>
                    <Icon name="chevronRight" className="h-4 w-4 text-faint" />
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-[13.5px] text-muted">Nothing is waiting on you.</p>
            )}
          </section>
          <Panel title="Stores" pad={false} actions={<span className="text-[12px] text-muted">Most to do first · this week</span>}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-line text-[11px] font-medium uppercase tracking-wide text-faint">
                    <th className="px-3 py-2.5">Store</th>
                    <th className="px-2 py-2.5 text-center">Grade</th>
                    <th className="px-2 py-2.5 text-right" title="This week's projected sales, the same projection as the Schedule page">Projected sales</th>
                    <th className="px-2 py-2.5 text-right" title="This week's scheduled wages">Labor</th>
                    <th className="px-2 py-2.5 text-right" title="Scheduled labor ÷ projected sales; underneath, last week as it happened">Labor %</th>
                    <th className="px-3 py-2.5">Needs attention</th>
                  </tr>
                </thead>
                <tbody>
                  {stores.map(({ s, items, grade }) => (
                    <tr key={s.id} onClick={() => open(s.id)} className="cursor-pointer border-b border-line align-top transition-colors last:border-0 hover:bg-hover">
                      <td className="px-3 py-2.5">
                        <div className="text-[14px] font-medium">{s.name}</div>
                        <div className="text-[12px] text-muted" title={`${s.teamSize} people`}>
                          {s.manager ?? 'No manager'}
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-center">
                        {grade?.isNew ? (
                          <span className="text-[12px] text-muted">New</span>
                        ) : (
                          <button
                            type="button"
                            title={grade?.score != null ? `${Math.floor(grade.score)} of 100. Show why` : undefined}
                            onClick={(e) => {
                              e.stopPropagation()
                              if (grade?.letter) setGradeOf(s.id)
                            }}
                            className="inline-flex cursor-pointer items-center gap-1"
                          >
                            <LetterBadge letter={grade?.letter ?? null} />
                            {grade && <Trend t={grade.trend} />}
                          </button>
                        )}
                      </td>
                      <td className="px-2 py-2.5 text-right text-[13.5px] tabular-nums">{s.projectedSalesCents ? wholeDollars(s.projectedSalesCents) : <span className="text-faint">—</span>}</td>
                      <td className="px-2 py-2.5 text-right text-[13.5px] tabular-nums" title={`${fmtDuration(s.scheduledMinutes)} scheduled`}>
                        {wholeDollars(s.laborCostCents)}
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums">
                        <div
                          className={cx('text-[13.5px]', s.laborPct != null && s.laborTargetPct != null && s.laborPct > s.laborTargetPct && 'font-medium text-accent')}
                          title={s.laborTargetPct != null ? `Target ${s.laborTargetPct}% or lower` : undefined}
                        >
                          {s.laborPct != null ? `${s.laborPct}%` : <span className="text-faint">—</span>}
                        </div>
                        <div className={cx('whitespace-nowrap text-[11.5px]', s.lastWeekLaborPct != null && s.laborTargetPct != null && s.lastWeekLaborPct > s.laborTargetPct ? 'text-accent' : 'text-muted')}>
                          last week {s.lastWeekLaborPct != null ? `${s.lastWeekLaborPct}%` : '—'}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        {items.length ? (
                          <div className="flex flex-wrap gap-1.5">
                            {items.slice(0, 2).map((x) => (
                              <Pill key={x.text} status={x.status}>
                                {x.text}
                              </Pill>
                            ))}
                            {items.length > 2 && <span className="self-center text-[12px] text-muted">+{items.length - 2} more</span>}
                          </div>
                        ) : (
                          <Pill status="success">All caught up</Pill>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
          <BenchPanel />
        </div>
      )}
      <Modal open={!!shown} onClose={() => setGradeOf(null)} title={shown ? `${stores.find((x) => x.s.id === shown.storeId)?.s.name ?? ''}: grade ${shown.letter ?? '—'}` : ''} wide>
        {shown && <GradeBreakdown shop={shown} />}
      </Modal>
    </div>
  )
}

// ---------------------------------------------------------------------------

interface BenchRow {
  id: number
  name: string
  storeId: number
  storeName: string
  role: Role
  readyFor: Role | null
  since: string | null
  note: string | null
  holdingTarget: number
}

/** The leadership bench (Dec 16, 2026): who a store manager marked ready for the next role, waiting for a spot. */
export function BenchPanel() {
  const q = useApi<BenchRow[]>('/people/bench')
  const [, navigate] = useLocation()
  const rows = q.data ?? []
  const stores = [...new Set(rows.map((r) => r.storeName))]
  return (
    <Panel title="Leadership bench" actions={<span className="text-[12.5px] text-muted">{rows.length} ready</span>}>
      {q.isLoading ? (
        <Loading />
      ) : rows.length === 0 ? (
        <p className="text-[13px] text-muted">Nobody yet. Store managers mark an Animal or leader "Ready, waiting for a spot" at their raise check.</p>
      ) : (
        <div className="flex flex-col gap-4">
          {stores.map((store) => {
            const mine = rows.filter((r) => r.storeName === store)
            return (
              <div key={store} className="flex flex-col gap-2">
                <Eyebrow>{store}</Eyebrow>
                {mine.map((r) => (
                  <Row
                    key={r.id}
                    onClick={() => navigate(`/team/${r.id}`)}
                    lead={<Avatar id={r.id} name={r.name} />}
                    title={`${r.name} · ${ROLE_LABEL[r.role]} → ${r.readyFor ? ROLE_LABEL[r.readyFor] : '?'}`}
                    meta={[r.since ? `Ready since ${fmtDate(r.since)}` : null, r.readyFor ? `${r.holdingTarget} ${ROLE_LABEL[r.readyFor]}${r.holdingTarget === 1 ? '' : 's'} at this shop now` : null].filter(Boolean).join(' · ')}
                  >
                    {r.note && <div className="mt-1 text-[12.5px] text-muted">“{r.note}”</div>}
                  </Row>
                ))}
              </div>
            )
          })}
        </div>
      )}
    </Panel>
  )
}

// ---------------------------------------------------------------------------

/** Approvals (Dec 17, 2026): the regional's sign-offs in one place, raises and manager admin time, a tab each. */
export function ApprovalsPage({ params }: { params: { tab?: string } }) {
  const raises = useApi<RaiseRequest[]>('/raises')
  const adminTime = useApi<{ toApprove: number }>('/admin-time/review')
  const tab = params.tab === 'admin-time' ? 'admin-time' : params.tab === 'raises' ? 'raises' : null
  if (!tab) return <Redirect to="/approvals/raises" replace />
  return (
    <div className="animate-fade-in">
      <TabLinks
        label="Approvals"
        current={`/approvals/${tab}`}
        tabs={[
          { href: '/approvals/raises', label: 'Raises and promotions', count: raises.data?.filter((r) => r.canDecide).length },
          { href: '/approvals/admin-time', label: 'Manager admin time', count: adminTime.data?.toApprove },
        ]}
      />
      {tab === 'raises' ? <RaiseApprovals /> : <><PageHeader title="Admin time approvals" subtitle="Store managers' work away from the shop, approved a week at a time" /><AdminTimePanel /></>}
    </div>
  )
}

function RaiseApprovals() {
  const q = useApi<RaiseRequest[]>('/raises')
  const [open, setOpen] = useState<RaiseRequest | null>(null)
  const all = q.data ?? []
  const open_ = all.filter((r) => r.status === 'pending' || r.status === 'awaiting_admin').sort((a, b) => Number(!!b.canDecide) - Number(!!a.canDecide))
  const decided = all.filter((r) => r.status === 'approved' || r.status === 'denied')
  return (
    <div className="animate-fade-in">
      <PageHeader title="Raise & promotion approvals" subtitle={`${open_.filter((r) => r.canDecide).length} waiting on you`} />
      {q.isLoading ? (
        <Loading />
      ) : (
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-2">
            {open_.length === 0 ? (
              <Empty title="Nothing waiting" icon="trending" />
            ) : (
              open_.map((r) => (
                <Row
                  key={r.id}
                  attention={r.canDecide}
                  onClick={() => setOpen(r)}
                  lead={<Avatar id={r.userId} name={r.name} />}
                  title={`${r.name} · ${r.storeName ?? ''}`}
                  meta={changeSummary(r, percentChange(r.fromWageCents, r.toWageCents))}
                  actions={
                    r.canDecide ? (
                      <Button size="sm" variant="primary" onClick={() => setOpen(r)}>
                        Review
                      </Button>
                    ) : (
                      <Pill status={r.status === 'awaiting_admin' ? 'info' : 'pending'}>{r.status === 'awaiting_admin' ? 'Waiting on admin' : 'Pending'}</Pill>
                    )
                  }
                >
                  <div className="text-[12px] text-faint">
                    From {r.requestedByName} · {fmtDate(new Date(r.createdAt).toISOString().slice(0, 10))}
                  </div>
                </Row>
              ))
            )}
          </div>
          {decided.length > 0 && (
            <div className="flex flex-col gap-2">
              <Eyebrow>Decided</Eyebrow>
              {decided.map((r) => (
                <Row key={r.id} title={`${r.name} · ${r.storeName ?? ''}`} meta={changeSummary(r, percentChange(r.fromWageCents, r.toWageCents))}>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <Pill status={r.status === 'approved' ? 'success' : 'inert'}>{r.status === 'approved' ? 'Approved' : 'Denied'}</Pill>
                    {r.decidedByName && <span className="text-[12px] text-faint">by {r.decidedByName}</span>}
                  </div>
                  {r.decisionNote && <div className="mt-1 text-[12.5px] text-muted">{r.decisionNote}</div>}
                </Row>
              ))}
            </div>
          )}
        </div>
      )}
      {open && <ReviewModal req={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

function ReviewModal({ req: r, onClose }: { req: RaiseRequest; onClose: () => void }) {
  const [toRole, setToRole] = useState<Role | ''>(r.toRole ?? '')
  const [wage, setWage] = useState(r.toWageCents == null ? '' : (r.toWageCents / 100).toFixed(2))
  const [note, setNote] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const toWageCents = wage.trim() === '' ? null : Math.round(Number(wage) * 100)
  const pct = percentChange(r.fromWageCents, toWageCents)
  const decide = useAction((approve: boolean) =>
    api<{ ok: boolean; awaitingAdmin?: boolean }>(`/raises/${r.id}/decide`, { body: approve ? { approve, toRole: toRole || null, toWageCents, note } : { approve, note } }),
  )
  const run = (approve: boolean) => {
    if (!approve && !note.trim()) return setErr('Add a note for the manager explaining the denial.')
    setErr(null)
    decide.mutate(approve, {
      onSuccess: (res) => {
        toast(res.awaitingAdmin ? 'Sent to an admin for final approval.' : approve ? 'Approved. Wage and role updated.' : 'Denied. The manager will see your note.')
        onClose()
      },
    })
  }
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={`Review: ${r.name}`}
      footer={
        r.canDecide ? (
          <>
            <Button onClick={() => run(false)} loading={decide.isPending && decide.variables === false}>
              Deny
            </Button>
            <Button variant="primary" onClick={() => run(true)} loading={decide.isPending && decide.variables === true}>
              Approve
            </Button>
          </>
        ) : (
          <Button onClick={onClose}>Close</Button>
        )
      }
    >
      <div className="flex flex-col gap-5">
        <PersonIntro id={r.userId} name={r.name} sub={r.storeName ?? undefined} />
        <div className="grid gap-3 text-[13px] sm:grid-cols-2">
          <Detail label="Store" value={r.storeName ?? '—'} />
          <Detail label="Hired" value={r.hireDate ? fmtDate(r.hireDate) : '—'} />
          <Detail label="Requested by" value={r.requestedByName ?? '—'} />
          <Detail label="Role" value={`${r.fromRole ? ROLE_LABEL[r.fromRole] : '—'} → ${r.toRole ? ROLE_LABEL[r.toRole] : '—'}`} />
          <Detail label="Wage" value={`${fmtMoney(r.fromWageCents)} → ${fmtMoney(r.toWageCents)}${percentChange(r.fromWageCents, r.toWageCents) != null ? ` (${percentChange(r.fromWageCents, r.toWageCents)}%)` : ''}`} />
        </div>
        <div className="rounded-xl border border-line bg-surface p-3">
          <Eyebrow>Manager’s note</Eyebrow>
          <p className="mt-1 text-[13.5px]">{r.note}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-3">
          <Eyebrow>Latest review</Eyebrow>
          {r.latestReview ? (
            <div className="mt-1">
              <div className="mb-1 text-[12px] text-faint">
                {fmtDate(r.latestReview.date)}, {r.latestReview.date.slice(0, 4)}
                {r.latestReview.byName ? ` · ${r.latestReview.byName}` : ''}
              </div>
              <ReviewBody r={r.latestReview} />
            </div>
          ) : (
            <p className="mt-1 text-[13px] text-muted">No written review yet.</p>
          )}
        </div>
        <div className="rounded-xl border border-dashed border-line-strong p-3">
          <Eyebrow>Report card</Eyebrow>
          <p className="mt-1 text-[13px] text-muted">No Touchpoint data yet. Report cards appear after the first import.</p>
        </div>
        {r.canDecide && (
          <div className="flex flex-col gap-3 border-t border-line pt-4">
            <Eyebrow>Adjust before approving</Eyebrow>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Role">
                <Select value={toRole} onChange={(e) => setToRole(e.target.value as Role | '')}>
                  <option value="">None</option>
                  {ROLES.map((x) => (
                    <option key={x} value={x}>
                      {ROLE_LABEL[x]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Hourly wage ($)" hint={pct != null ? `${pct > 0 ? '+' : ''}${pct}% from ${fmtMoney(r.fromWageCents)}` : undefined}>
                <Input type="number" min={0} step={0.05} value={wage} onChange={(e) => setWage(e.target.value)} />
              </Field>
            </div>
            <Field label="Note to the manager" hint="Required to deny.">
              <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </div>
        )}
        <ErrorNote error={err ?? decide.error} />
      </div>
    </Modal>
  )
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <Eyebrow>{label}</Eyebrow>
      <div className="mt-0.5 text-[14px] tabular-nums">{value}</div>
    </div>
  )
}
