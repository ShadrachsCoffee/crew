import { TrainingSection } from './Training'
import { VerseCard } from './Verses'
import { useState, type ReactNode } from 'react'
import { SwapApprovals, type SwapReq } from './Swaps'
import { DeadlineBanner } from '../ui/DeadlineBanner'
import { deadlineText } from '../../../shared/deadlines'
import { useLocation } from 'wouter'
import { POSITION_LABEL, ROLE_LABEL } from '../../../shared/constants'
import { addDays, fmtDate, fmtDateLong, fmtDuration, fmtMinutesOfDay, fmtTimeIn, fmtWeek } from '../../../shared/dates'
import { WEEK_STATUS_LABEL, type WeekStatus as AdminWeekStatus } from '../../../shared/adminTime'
import { useApp } from '../App'
import { api, useAction, useApi, type FollowUp, type MissedPunch, type RaiseRequest, type Shift, type Store, type TimeOffRequest } from '../lib/api'
import { Button, cx, Empty, ErrorNote, Eyebrow, Loading, PageHeader, Panel, Pill, Row, SegmentBar, type Status } from '../ui/kit'
import type { Suggestion, SuggestionKind } from '../../../shared/insights'
import { PayPeriodBanner } from './Payroll'
import { AvailabilityRequestsPanel } from './Availability'
import { StoreCalendarPanel } from './Calendar'
import { FollowUpModal, KindPill } from './FollowUps'

interface Dash {
  store: Store
  today: string
  timeOff: TimeOffRequest[]
  reviewsDue: { id: number; name: string; role: string | null; nextReview: string; reviewDue: 'due' | 'overdue' }[]
  followUps: FollowUp[]
  raiseRequests: RaiseRequest[]
  missed: MissedPunch[]
  attendanceOpen: number
  noShowsOpen: number
  attendance: { id: number; userId: number; name: string; kind: 'late' | 'no_show'; date: string; minutesLate: number }[]
  autoSchedule: boolean
  adminTime: MyAdminTime | null
  todayShifts: (Shift & { name: string })[]
  suggestions: { total: number; shown: Suggestion[] }
}

interface MyAdminTime {
  clockedIn: { since: number; note: string } | null
  forgotten: { date: string; inAt: number } | null
  weekMinutes: number
  lastWeek: { week: string; minutes: number; status: AdminWeekStatus }
}

/** Rows per section in Needs your attention; the rest are on the section's own page. */
const SHOW = 5

interface WeekStatus {
  week: string
  status: 'empty' | 'draft' | 'published'
  shiftCount: number
  editedSincePublish: boolean
  deadline: { date: string; minutes: number; at: number }
  onTime: boolean | null
}

export function DashboardPage() {
  const { store, me, covering } = useApp()
  const [, navigate] = useLocation()
  const q = useApi<Dash>(store ? `/dashboard?storeId=${store.id}` : null, { refetchInterval: 60_000 })
  const weeks = useApi<WeekStatus[]>(store ? `/schedule/weeks?storeId=${store.id}` : null)
  const swaps = useApi<{ requests: SwapReq[] }>(store ? `/swaps?storeId=${store.id}` : null)
  const swapCount = swaps.data?.requests.length ?? 0
  const [openFollowUp, setOpenFollowUp] = useState<number | null>(null)
  if (!store) return <Empty title="No store assigned">Ask an admin to assign you to a store.</Empty>
  if (q.isLoading || !q.data) return <Loading />
  const d = q.data
  const nothing = d.missed.length + d.attendance.length + d.timeOff.length + d.reviewsDue.length + d.followUps.length + swapCount === 0

  return (
    <div className="animate-fade-in">
      <PageHeader title={store.name} subtitle={fmtDateLong(d.today)} actions={<Button variant="primary" icon="calendar" onClick={() => navigate('/schedule')}>Open schedule</Button>} />

      {covering && me.covering && (
        <div className="mb-4 rounded-xl border border-line bg-surface px-4 py-3 text-[13.5px]">
          <b className="font-medium">You're covering for the store manager until {fmtDateLong(me.covering.toDate)}.</b>{' '}
          <span className="text-muted">Approvals, the schedule, attendance and timesheets. Anything about you or the store manager waits for them.</span>
        </div>
      )}
      <VerseCard />
      <DeadlineBanner storeId={store.id} autoSchedule={d.autoSchedule} />
      {!covering && <PayPeriodBanner storeId={store.id} />}
      {d.adminTime && <AdminTimeCard a={d.adminTime} tz={store.timezone} onOpen={() => navigate('/admin-time')} />}

      <Panel title="Needs your attention" className="mb-5">
        <div className="flex flex-col gap-4">
          {!covering && <TrainingSection storeId={store.id} />}
          {swapCount > 0 && (
            <Section label="Shift swaps" count={swapCount}>
              <SwapApprovals storeId={store.id} compact />
            </Section>
          )}
          {d.missed.length > 0 && (
            <Section label="Missed punches" count={d.missed.length} onAll={() => navigate('/timesheets')}>
              {d.missed.slice(0, SHOW).map((m, i) => (
                <Row key={i} attention title={m.name} meta={`${fmtDate(m.date, true)} · ${m.problem}`} actions={<Button size="sm" onClick={() => navigate(`/timesheets?week=${m.date}`)}>Fix</Button>} />
              ))}
            </Section>
          )}
          {d.attendance.length > 0 && (
            <Section label="Attendance to review" count={d.attendanceOpen} onAll={() => navigate('/attendance')}>
              {d.attendance.slice(0, SHOW).map((a) => (
                <Row
                  key={a.id}
                  attention={a.kind === 'no_show'}
                  title={a.name}
                  meta={`${fmtDate(a.date, true)} · ${a.kind === 'no_show' ? 'No clock-in' : `${a.minutesLate} min late`}`}
                  actions={<Button size="sm" onClick={() => navigate('/attendance')}>Review</Button>}
                />
              ))}
            </Section>
          )}
          {d.timeOff.length > 0 && (
            <Section label="Time off requests" count={d.timeOff.length} onAll={() => navigate('/time-off')}>
              {d.timeOff.slice(0, SHOW).map((t) => (
                <Row key={t.id} title={t.name} meta={`${fmtDate(t.startDate, true)}${t.endDate !== t.startDate ? ` – ${fmtDate(t.endDate, true)}` : ''} · ${t.type}`} actions={<Button size="sm" onClick={() => navigate('/time-off')}>Review</Button>} />
              ))}
            </Section>
          )}
          {d.followUps.length > 0 && (
            <Section label="Follow-ups and raise checks" count={d.followUps.length} sub="Due within 7 days" more={d.followUps.length - SHOW} onMore={() => navigate('/team')}>
              {d.followUps.slice(0, SHOW).map((f) => (
                <Row
                  key={f.id}
                  title={
                    <span className="flex flex-wrap items-center gap-2">
                      {f.name} <KindPill kind={f.kind} />
                    </span>
                  }
                  meta={<span className={cx(f.dueDate < d.today && 'text-accent')}>{`Due ${fmtDate(f.dueDate)} · ${f.note}`}</span>}
                  actions={<Button size="sm" onClick={() => setOpenFollowUp(f.id)}>Open</Button>}
                />
              ))}
            </Section>
          )}
          {d.reviewsDue.length > 0 && (
            <Section label="Reviews" count={d.reviewsDue.length} sub="Due within 14 days" more={d.reviewsDue.length - SHOW} onMore={() => navigate('/team')}>
              {d.reviewsDue.slice(0, SHOW).map((r) => (
                <Row
                  key={`rv${r.id}`}
                  title={r.name}
                  meta={`Review ${r.reviewDue === 'overdue' ? 'overdue since' : 'due'} ${fmtDate(r.nextReview)} · ${r.role ? ROLE_LABEL[r.role as keyof typeof ROLE_LABEL] : ''}`}
                  actions={<Button size="sm" onClick={() => navigate(`/team/${r.id}?review=1`)}>Write review</Button>}
                />
              ))}
            </Section>
          )}
          {d.raiseRequests.length > 0 && (
            <Section label="Raise & promotion requests">
              {d.raiseRequests.slice(0, 5).map((r) => (
                <Row
                  key={r.id}
                  title={r.name}
                  meta={r.decisionNote ? `Note: ${r.decisionNote}` : r.note}
                  actions={<Pill status={r.status === 'approved' ? 'success' : r.status === 'denied' ? 'inert' : r.status === 'awaiting_admin' ? 'info' : 'pending'}>{r.status === 'awaiting_admin' ? 'With admin' : r.status[0].toUpperCase() + r.status.slice(1)}</Pill>}
                />
              ))}
            </Section>
          )}
          {nothing && <Empty title="All caught up" />}
        </div>
      </Panel>

      {d.suggestions.shown.length > 0 && <SuggestionsPanel storeId={store.id} data={d.suggestions} />}
      {!covering && <StoreCalendarPanel storeId={store.id} />}
      <AvailabilityRequestsPanel storeId={store.id} />
      <Panel title="Schedule built ahead" className="mb-5" actions={<span className="text-[12px] text-muted">13 weeks</span>}>
        <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7 lg:grid-cols-13">
          {(weeks.data ?? []).map((w, i) => (
            <button
              key={w.week}
              type="button"
              onClick={() => navigate(`/schedule?week=${w.week}`)}
              title={`${fmtWeek(w.week)} · due ${deadlineText(w.deadline)}${w.onTime === false ? ' · published late' : w.onTime ? ' · published on time' : ''}`}
              className="flex cursor-pointer flex-col gap-1 rounded-lg border border-line px-2 py-1.5 text-left transition-colors hover:bg-hover"
            >
              <span className="text-[11px] tabular-nums text-faint">{i === 0 ? 'This wk' : fmtDate(w.week)}</span>
              <span
                className="h-1.5 rounded-full"
                style={{ background: w.status === 'published' ? (w.editedSincePublish ? 'var(--status-pending)' : 'var(--status-success)') : w.status === 'draft' ? 'var(--status-neutral)' : 'var(--bg-sunken)' }}
              />
              <span className="text-[11px] text-muted">{w.status === 'published' ? (w.editedSincePublish ? 'Edited' : 'Published') : w.status === 'draft' ? 'Draft' : 'Empty'}</span>
              {w.onTime === false && <span className="text-[11px] font-medium text-accent">Late</span>}
            </button>
          ))}
        </div>
      </Panel>

      <Panel title="Today's schedule" actions={<span className="text-[12px] text-muted">{d.todayShifts.length} shift{d.todayShifts.length === 1 ? '' : 's'}</span>}>
        {d.todayShifts.length === 0 ? (
          <Empty title="Nobody scheduled today" icon="calendar" />
        ) : (
          <div className="grid gap-2 lg:grid-cols-2">
            {d.todayShifts.map((s) => (
              <Row key={s.id} title={s.name} meta={`${fmtMinutesOfDay(s.startMin)} – ${fmtMinutesOfDay(s.endMin)} · ${s.segments.map((x) => POSITION_LABEL[x.position]).join(' → ')}`}>
                <div className="mt-1.5 max-w-48">
                  <SegmentBar segments={s.segments} />
                </div>
              </Row>
            ))}
          </div>
        )}
      </Panel>
      {openFollowUp != null && <FollowUpModal id={openFollowUp} onClose={() => setOpenFollowUp(null)} />}
    </div>
  )
}

const SUGGESTION_PILL: Record<SuggestionKind, [Status, string]> = {
  attendance: ['pending', 'Attendance'],
  hours: ['info', 'Hours'],
  coverage: ['neutral', 'Cross-training'],
  stalled: ['pending', 'Growth'],
  bench: ['accent', 'Bench'],
  thanks: ['success', 'Say thanks'],
}

/** Weekly suggestions about the crew (docs/team-insights.md §4). Got it hides one for 30 days. */
function SuggestionsPanel({ storeId, data }: { storeId: number; data: { total: number; shown: Suggestion[] } }) {
  const [, navigate] = useLocation()
  const dismiss = useAction((key: string) => api('/people/suggestions/dismiss', { body: { storeId, key } }))
  return (
    <Panel title="Suggestions" className="mb-5" actions={<span className="text-[12px] text-muted">{data.total > data.shown.length ? `${data.shown.length} of ${data.total}` : `${data.total}`} · from the last 90 days</span>}>
      <div className="flex flex-col gap-2">
        {data.shown.map((x) => (
          <Row
            key={x.key}
            onClick={x.userId ? () => navigate(`/team/${x.userId}`) : undefined}
            title={
              <span className="flex flex-wrap items-center gap-2">
                <Pill status={SUGGESTION_PILL[x.kind][0]}>{SUGGESTION_PILL[x.kind][1]}</Pill>
                {x.title}
              </span>
            }
            actions={
              <Button size="sm" variant="ghost" loading={dismiss.isPending && dismiss.variables === x.key} onClick={() => dismiss.mutate(x.key)}>
                Got it
              </Button>
            }
          >
            <div className="text-[12.5px] text-muted">{x.detail}</div>
          </Row>
        ))}
      </div>
      <ErrorNote error={dismiss.error} />
    </Panel>
  )
}

function Section({ label, count, sub, onAll, more = 0, onMore, children }: { label: string; count?: number; sub?: string; onAll?: () => void; more?: number; onMore?: () => void; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <Eyebrow>
          {label}
          {count != null && <span className="ml-1.5 tabular-nums text-muted">{count}</span>}
          {sub && <span className="ml-1.5 normal-case tracking-normal">· {sub}</span>}
        </Eyebrow>
        {onAll && (
          <button type="button" onClick={onAll} className="cursor-pointer text-[12px] font-medium text-accent hover:underline">
            See all
          </button>
        )}
      </div>
      {children}
      {more > 0 && onMore && (
        <button type="button" onClick={onMore} className="cursor-pointer self-start text-[12px] font-medium text-accent hover:underline">
          {more} more on Team
        </button>
      )}
    </div>
  )
}

/** The store manager's own admin time (docs/manager-admin-time.md): clocked in or not, this week, last week's approval. */
function AdminTimeCard({ a, tz, onOpen }: { a: MyAdminTime; tz: string; onOpen: () => void }) {
  const last = a.lastWeek
  const lastText = last.status === 'none' ? null : `Last week (${fmtDate(last.week)} – ${fmtDate(addDays(last.week, 6))}): ${fmtDuration(last.minutes)} · ${WEEK_STATUS_LABEL[last.status]}`
  return (
    <Panel className="mb-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <Eyebrow>My admin time</Eyebrow>
          <div className="mt-1 text-[15px] font-medium">
            {a.forgotten ? (
              <span className="text-accent">Still clocked in from {fmtDate(a.forgotten.date, true)} at {fmtTimeIn(a.forgotten.inAt, tz)}</span>
            ) : a.clockedIn ? (
              `Clocked in since ${fmtTimeIn(a.clockedIn.since, tz)}`
            ) : (
              'Not clocked in'
            )}
            <span className="font-normal text-muted"> · {fmtDuration(a.weekMinutes)} this week</span>
          </div>
          {a.clockedIn?.note && <div className="text-[13px] text-muted">{a.clockedIn.note}</div>}
          {lastText && <div className={cx('text-[13px]', last.status === 'approved' && 'text-muted')}>{lastText}</div>}
        </div>
        <Button size="sm" icon="clock" onClick={onOpen}>
          {a.forgotten ? 'Set finish time' : a.clockedIn ? 'Clock out' : 'Clock in'}
        </Button>
      </div>
    </Panel>
  )
}
