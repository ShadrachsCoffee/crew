import { TrainingPanel } from './Training'
import { ScorecardPanel } from './Scorecard'
import { ProfileCard } from './Profile'
// The person page (docs/team-records.md §4): everything about one team member, plus reviews and coaching notes.
import { birthdayText } from '../../../shared/birthdays'
import { useEffect, useState } from 'react'
import { Link, useLocation, useRoute } from 'wouter'
import { POSITION_LABEL, ROLE_LABEL, type Position, type Role } from '../../../shared/constants'
import type { PersonFacts, PersonTrends, RatingSuggestion, Readiness } from '../../../shared/insights'
import { fmtDate, fmtDuration, fmtMoney } from '../../../shared/dates'
import { averageRating, COACHING_KINDS, COACHING_LABEL, RATING_LABEL, RATINGS, type CoachingKind } from '../../../shared/teamRecords'
import { api, useAction, useApi, type Person } from '../lib/api'
import { localToday } from '../lib/util'
import { Button, cx, Empty, ErrorNote, Field, Input, Loading, Modal, PageHeader, Panel, Pill, Segmented, Textarea, toast, type Status } from '../ui/kit'
import { DuePill, PersonModal } from './Team'
import { useApp } from '../App'

export interface Review {
  id: number
  date: string
  ratings: Record<string, number>
  strengths: string
  workOn: string
  goals: string | null
  note: string | null
  byName: string | null
  canCorrect?: boolean
}
interface Coaching {
  id: number
  kind: CoachingKind
  date: string
  what: string
  agreed: string
  followUpId: number | null
  byName: string | null
  canCorrect: boolean
}
type Kind = 'hired' | 'role' | 'pay' | 'raise' | 'review' | 'coaching' | 'follow_up' | 'attendance' | 'time_off' | 'left'
interface HistoryItem {
  date: string
  kind: Kind
  title: string
  detail?: string | null
  by?: string | null
  review?: Review
  coaching?: Coaching
}
interface Profile {
  person: Person & { storeName: string | null; daysEmployed: number | null; leftDate: string | null }
  reviewAreas: string[]
  checklist: { key: string; label: string; done: boolean }[] | null
  recent: { scheduledMinutes: number; workedMinutes: number; upcomingShifts: number; late30: number; late90: number; noShow90: number }
  openFollowUps: { id: number; label: string; note: string; dueDate: string; due: 'overdue' | 'due' | null }[]
  availability: { weekMinutes: number; days: { day: string; text: string }[] } | null
  preferences: string | null
  latestReview: Review | null
  bench: { readyFor: Role | null; since: string | null; note: string | null } | null
  history: HistoryItem[]
}

/** GET /people/:id/insights (docs/team-insights.md). */
export interface Insights {
  facts: PersonFacts
  shopPositions: Position[]
  timecardsThrough: string | null
  readiness: Readiness | null
  ratings: Record<string, RatingSuggestion>
  sentences: { strengths: string[]; workOn: string[] }
  trends: PersonTrends
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const monthLabel = (m: string) => MONTH_SHORT[Number(m.slice(5, 7)) - 1]

/** How someone is changing (docs/team-insights.md §5): by month, reviews over time, and after coaching. Numbers only. */
function TrendsPanel({ t, positions }: { t: PersonTrends; positions: Position[] }) {
  const cell = 'px-1 py-1 text-right tabular-nums sm:px-2'
  const shown = positions.filter((p) => t.months.some((m) => m.positions[p]))
  const dash = <span className="text-faint">–</span>
  return (
    <Panel title="Trends">
      <div className="flex flex-col gap-4 text-[13px]">
        <div className="-mx-1 overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="text-[11.5px] text-muted">
                <th className="px-1 py-1 text-left font-medium" />
                {t.months.map((m) => (
                  <th key={m.month} className={cx(cell, 'font-medium')}>
                    {monthLabel(m.month)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="border-t border-line">
                <td className="px-1 py-1 text-muted">Shifts</td>
                {t.months.map((m) => (
                  <td key={m.month} className={cell}>
                    {m.shifts || dash}
                  </td>
                ))}
              </tr>
              {shown.map((p) => (
                <tr key={p}>
                  <td className="px-1 py-1 pl-3 text-muted whitespace-nowrap">{POSITION_LABEL[p]}</td>
                  {t.months.map((m) => (
                    <td key={m.month} className={cell}>
                      {m.positions[p] ?? dash}
                    </td>
                  ))}
                </tr>
              ))}
              <tr className="border-t border-line">
                <td className="px-1 py-1 text-muted">On time</td>
                {t.months.map((m) => (
                  <td key={m.month} className={cx(cell, m.onTimePct != null && m.onTimePct < 90 && 'text-accent')}>
                    {m.onTimePct != null ? `${m.onTimePct}%` : dash}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <div>
          <span className="text-muted">Reviews:</span>{' '}
          {t.reviews.length ? (
            t.reviews.map((r, i) => (
              <span key={r.date} className="tabular-nums" title={fmtDate(r.date)}>
                {i > 0 && <span className="text-faint"> → </span>}
                {r.avg} <span className="text-[11.5px] text-faint">({withYear(r.date)})</span>
              </span>
            ))
          ) : (
            <span className="text-faint">none written yet</span>
          )}
        </div>
        {t.coaching.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-muted">After coaching (late or missed clock-ins, 30 days before and after):</span>
            {t.coaching.map((c) => (
              <div key={c.id}>
                <span className="font-medium">{COACHING_LABEL[c.kind as CoachingKind]}</span>, {withYear(c.date)}:{' '}
                {c.tooSoon ? (
                  <span className="text-faint">too soon to tell</span>
                ) : (
                  <span className="tabular-nums">
                    {c.before.misses} of {c.before.shifts} shifts before → {c.after.misses} of {c.after.shifts} after
                    {c.after.days < 30 && <span className="text-faint"> (first {c.after.days} days)</span>}
                  </span>
                )}
              </div>
            ))}
            <span className="text-[11.5px] text-faint">Only days with Touchpoint timecards count. Whether it worked is your call.</span>
          </div>
        )}
      </div>
    </Panel>
  )
}

/** Readiness for the next role: what's met, what isn't, and a suggestion. The manager decides. */
export function ReadinessCard({ r, compact }: { r: Readiness; compact?: boolean }) {
  const tone = r.suggestion.kind === 'ready' ? 'success' : r.suggestion.kind === 'not_yet' ? 'pending' : 'neutral'
  const body = (
    <div className="flex flex-col gap-1.5 text-[13px]">
      {r.items.map((x) => (
        <div key={x.key} className="flex gap-2">
          <span className={x.met === true ? 'text-[var(--status-success)]' : x.met === false ? 'text-accent' : 'text-faint'}>{x.met === true ? '✓' : x.met === false ? '✗' : '–'}</span>
          <span>
            {x.label} <span className="text-muted">· {x.detail}</span>
          </span>
        </div>
      ))}
      <div className="mt-1">
        <Pill status={tone}>{r.suggestion.text}</Pill>
      </div>
      <div className="text-[11.5px] text-faint">A suggestion from Crew's data, last 90 days. You decide.</div>
    </div>
  )
  return compact ? body : <Panel title={`Ready for ${ROLE_LABEL[r.target]}?`}>{body}</Panel>
}

/** Tap a suggested sentence to add it to a field. */
function Suggested({ items, value, onAdd }: { items: string[]; value: string; onAdd: (s: string) => void }) {
  const left = items.filter((x) => !value.includes(x))
  if (!left.length) return null
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5">
      {left.map((x) => (
        <button key={x} type="button" onClick={() => onAdd(x)} className="rounded-full border border-line px-2.5 py-0.5 text-left text-[12px] text-muted hover:border-line-strong hover:text-ink">
          + {x}
        </button>
      ))}
    </div>
  )
}

const withYear = (d: string) => `${fmtDate(d)}, ${d.slice(0, 4)}`
function tenure(days: number | null) {
  if (days == null || days < 0) return ''
  if (days < 60) return `${days} days`
  const months = Math.floor(days / 30.44)
  return months < 24 ? `${months} months` : `${Math.floor(months / 12)} yr ${months % 12} mo`
}

const FILTERS: { value: 'all' | Kind | 'pay_role'; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'review', label: 'Reviews' },
  { value: 'coaching', label: 'Coaching' },
  { value: 'follow_up', label: 'Follow-ups' },
  { value: 'attendance', label: 'Attendance' },
  { value: 'pay_role', label: 'Pay & role' },
  { value: 'time_off', label: 'Time off' },
]
const KIND_PILL: Record<Kind, [Status, string]> = {
  hired: ['success', 'Hired'],
  role: ['info', 'Role'],
  pay: ['info', 'Pay'],
  raise: ['info', 'Raise'],
  review: ['accent', 'Review'],
  coaching: ['warning', 'Coaching'],
  follow_up: ['neutral', 'Follow-up'],
  attendance: ['pending', 'Attendance'],
  time_off: ['neutral', 'Time off'],
  left: ['inert', 'Left'],
}

export function PersonPage() {
  const [, params] = useRoute('/team/:id')
  const id = Number(params?.id)
  const [, navigate] = useLocation()
  // The owner reads every record but doesn't write reviews or coaching notes or change anything (docs/owner.md).
  const { isOwner } = useApp()
  const q = useApi<Profile>(`/people/${id}`)
  const [editing, setEditing] = useState(false)
  const [review, setReview] = useState<Review | 'new' | null>(null)
  const [coaching, setCoaching] = useState<Coaching | 'new' | null>(null)
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['value']>('all')
  const ins = useApi<Insights | null>(`/people/${id}/insights`)
  const offBench = useAction(() => api(`/people/${id}/bench`, { method: 'DELETE', body: {} }))
  // From the Dashboard's "Write review": open the form straight away.
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search)
    if (sp.get('review') === '1') {
      setReview('new')
      sp.delete('review')
      window.history.replaceState(null, '', `${window.location.pathname}${sp.size ? `?${sp}` : ''}`)
    }
  }, [])
  if (q.error) return <ErrorNote error={q.error} />
  if (!q.data) return <Loading />
  const d = q.data
  const p = d.person
  const shown = d.history.filter((h) => filter === 'all' || h.kind === filter || (filter === 'pay_role' && (h.kind === 'role' || h.kind === 'pay' || h.kind === 'raise')))

  return (
    <div className="animate-fade-in">
      {isOwner ? (
        <button type="button" onClick={() => window.history.back()} className="mb-2 inline-block cursor-pointer text-[13px] font-medium text-accent hover:underline">
          ← Back
        </button>
      ) : (
        <Link href="/team" className="mb-2 inline-block text-[13px] font-medium text-accent hover:underline">
          ← Team
        </Link>
      )}
      <PageHeader
        title={
          <span>
            {p.name}
            {!p.active && <span className="text-faint"> (former)</span>}
          </span>
        }
        subtitle={[p.role ? ROLE_LABEL[p.role as Role] : null, p.storeName, p.hireDate ? `hired ${withYear(p.hireDate)} (${tenure(p.daysEmployed)})` : null, p.birthday ? `birthday ${birthdayText(p.birthday)}` : null, p.wageCents != null ? `${fmtMoney(p.wageCents)}/hr` : null].filter(Boolean).join(' · ')}
        actions={
          <div className="flex flex-wrap gap-2">
            {!isOwner && <Button onClick={() => setEditing(true)}>Edit</Button>}
            {p.active && (
              <Button icon="print" onClick={() => navigate(`/print/person/${p.id}`)}>
                Check-in sheet
              </Button>
            )}
            {!isOwner && <Button onClick={() => setCoaching('new')}>Coaching note</Button>}
            {!isOwner && (
              <Button variant="primary" onClick={() => setReview('new')}>
                Write review
              </Button>
            )}
          </div>
        }
      />
      <div className="mb-4 flex flex-wrap gap-1.5">
        <DuePill label="Review" state={p.reviewDue} date={p.nextReview} />
        <DuePill label="Raise check" state={p.raiseDue} date={p.nextRaise} />
        {p.leftDate && <Pill status="inert">Left {withYear(p.leftDate)}</Pill>}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <Panel title={`About ${p.firstName}`}>
            <ProfileCard id={p.id} />
          </Panel>
          {d.bench && (
            <Panel
              title="Leadership bench"
              actions={
                !isOwner && <Button size="sm" variant="ghost" loading={offBench.isPending} onClick={() => offBench.mutate(undefined, { onSuccess: () => toast(`${p.firstName} is off the leadership bench.`) })}>
                  Take off the bench
                </Button>
              }
            >
              <div className="text-[13.5px]">
                Ready for {d.bench.readyFor ? ROLE_LABEL[d.bench.readyFor] : 'the next role'}, waiting for a spot{d.bench.since ? ` since ${withYear(d.bench.since)}` : ''}.
              </div>
              {d.bench.note && <div className="mt-1 text-[13px] text-muted">“{d.bench.note}”</div>}
              <ErrorNote error={offBench.error} />
            </Panel>
          )}

          <TrainingPanel userId={p.id} firstName={p.firstName} />
          {ins.data?.readiness && <ReadinessCard r={ins.data.readiness} />}

          {d.checklist && (
            <Panel title="New hire">
              <div className="flex flex-col gap-1.5 text-[13.5px]">
                {d.checklist.map((c) => (
                  <div key={c.key} className="flex items-center gap-2">
                    <span className={c.done ? 'text-[var(--status-success)]' : 'text-faint'}>{c.done ? '✓' : '○'}</span>
                    <span className={c.done ? 'text-muted' : ''}>{c.label}</span>
                  </div>
                ))}
              </div>
            </Panel>
          )}

          {d.latestReview && <ReviewCard r={d.latestReview} title="Latest review" onEdit={d.latestReview.canCorrect ? () => setReview(d.latestReview) : undefined} />}

          <Panel title="History">
            <div className="mb-3 max-w-full">
              <Segmented value={filter} onChange={setFilter} options={FILTERS} />
            </div>
            {shown.length === 0 ? (
              <Empty title="Nothing here yet" icon="clock" />
            ) : (
              <div className="flex flex-col">
                {shown.map((h, i) => (
                  <div key={i} className="flex flex-col gap-1 border-t border-line py-3 first:border-0 first:pt-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[12.5px] tabular-nums text-muted">{withYear(h.date)}</span>
                      <Pill status={KIND_PILL[h.kind][0]}>{KIND_PILL[h.kind][1]}</Pill>
                      <span className="text-[13.5px] font-medium">{h.title}</span>
                      {h.by && <span className="text-[12px] text-faint">by {h.by}</span>}
                    </div>
                    {h.review && <ReviewBody r={h.review} onEdit={h.review.canCorrect ? () => setReview(h.review!) : undefined} />}
                    {h.coaching && (
                      <div className="text-[13px]">
                        <div>
                          <span className="text-muted">What happened:</span> {h.coaching.what}
                        </div>
                        <div>
                          <span className="text-muted">Agreed:</span> {h.coaching.agreed}
                        </div>
                        {h.coaching.canCorrect && (
                          <button type="button" className="mt-0.5 text-[12.5px] font-medium text-accent hover:underline" onClick={() => setCoaching(h.coaching!)}>
                            Correct
                          </button>
                        )}
                      </div>
                    )}
                    {h.detail && <div className="whitespace-pre-line text-[13px] text-muted">{h.detail}</div>}
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Panel title="Last 4 weeks">
            <div className="grid grid-cols-2 gap-3 text-[13px]">
              <Fact label="Scheduled" value={fmtDuration(d.recent.scheduledMinutes)} />
              <Fact label="Worked" value={fmtDuration(d.recent.workedMinutes)} />
              <Fact label="Late (30 days)" value={String(d.recent.late30)} warn={d.recent.late30 > 3} />
              <Fact label="Late (90 days)" value={String(d.recent.late90)} />
              <Fact label="No clock-in (90 days)" value={String(d.recent.noShow90)} warn={d.recent.noShow90 > 0} />
              <Fact label="Shifts coming up" value={String(d.recent.upcomingShifts)} />
            </div>
          </Panel>

          {ins.data && (
            <Panel title="Last 90 days">
              <div className="flex flex-col gap-1.5 text-[13px]">
                <div>
                  <span className="text-muted">On time:</span>{' '}
                  {ins.data.facts.onTimePct != null ? `${ins.data.facts.onTime} of ${ins.data.facts.checked} shifts (${ins.data.facts.onTimePct}%)` : 'no Touchpoint timecards yet'}
                </div>
                <div>
                  <span className="text-muted">Positions:</span>{' '}
                  {ins.data.shopPositions.map((p) => `${POSITION_LABEL[p]} ${ins.data!.facts.positions[p] ?? 0}`).join(' · ') || '—'}
                </div>
                <div>
                  <span className="text-muted">Opened or closed:</span> {ins.data.facts.opensOrCloses} times
                </div>
                <div>
                  <span className="text-muted">Picked up for teammates:</span> {ins.data.facts.pickups90}
                </div>
                {ins.data.facts.missingClockOuts > 0 && (
                  <div>
                    <span className="text-muted">Missing clock-outs:</span> {ins.data.facts.missingClockOuts}
                  </div>
                )}
              </div>
            </Panel>
          )}

          <ScorecardPanel userId={p.id} />

          {ins.data && <TrendsPanel t={ins.data.trends} positions={ins.data.shopPositions} />}

          <Panel title="Open follow-ups">
            {d.openFollowUps.length === 0 ? (
              <div className="text-[13px] text-muted">None.</div>
            ) : (
              <div className="flex flex-col gap-2">
                {d.openFollowUps.map((f) => (
                  <button key={f.id} type="button" onClick={() => navigate(`/team?followup=${f.id}`)} className="flex flex-col items-start rounded-lg text-left hover:bg-hover">
                    <span className="text-[13.5px] font-medium">
                      {f.label} <span className={f.due === 'overdue' ? 'text-accent' : 'text-muted'}>· due {fmtDate(f.dueDate, true)}</span>
                    </span>
                    <span className="line-clamp-2 text-[12.5px] text-muted">{f.note}</span>
                  </button>
                ))}
              </div>
            )}
          </Panel>

          <Panel title="Availability & preferences">
            {d.availability ? (
              <div className="flex flex-col gap-0.5 text-[13px]">
                {d.availability.days.map((x) => (
                  <div key={x.day} className="flex justify-between gap-3">
                    <span className="text-muted">{x.day.slice(0, 3)}</span>
                    <span className="text-right">{x.text}</span>
                  </div>
                ))}
                <div className="mt-1 text-muted">Wants {fmtDuration(d.availability.weekMinutes)} a week</div>
              </div>
            ) : (
              <div className="text-[13px] text-muted">Availability not set.</div>
            )}
            <div className="mt-2 text-[13px]">{d.preferences ?? <span className="text-muted">No preferences set.</span>}</div>
          </Panel>
        </div>
      </div>

      {editing && <PersonModal person={p} onClose={() => setEditing(false)} />}
      {review && <ReviewModal personId={p.id} name={p.firstName} areas={review === 'new' ? d.reviewAreas : Object.keys(review.ratings)} existing={review === 'new' ? null : review} onClose={() => setReview(null)} />}
      {coaching && <CoachingModal personId={p.id} name={p.firstName} existing={coaching === 'new' ? null : coaching} onClose={() => setCoaching(null)} />}
    </div>
  )
}

function Fact({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div>
      <div className="text-[11.5px] uppercase tracking-wide text-faint">{label}</div>
      <div className={warn ? 'text-[15px] font-medium text-accent' : 'text-[15px] font-medium'}>{value}</div>
    </div>
  )
}

/** The ratings and written parts of a review. */
export function ReviewBody({ r, onEdit }: { r: Review; onEdit?: () => void }) {
  const avg = averageRating(r.ratings)
  return (
    <div className="flex flex-col gap-1.5 text-[13px]">
      <div className="flex flex-wrap gap-1.5">
        {Object.entries(r.ratings).map(([area, v]) => (
          <Pill key={area} status={v >= 4 ? 'success' : v === 3 ? 'neutral' : v === 2 ? 'pending' : 'warning'} dot={false}>
            {area}: {RATING_LABEL[v]}
          </Pill>
        ))}
        {avg != null && <span className="text-[12px] text-faint">avg {avg} of 4</span>}
      </div>
      <div>
        <span className="text-muted">Strengths:</span> {r.strengths}
      </div>
      <div>
        <span className="text-muted">To work on:</span> {r.workOn}
      </div>
      {r.goals && (
        <div>
          <span className="text-muted">Goals:</span> {r.goals}
        </div>
      )}
      {r.note && (
        <div>
          <span className="text-muted">Note:</span> {r.note}
        </div>
      )}
      {onEdit && (
        <button type="button" className="self-start text-[12.5px] font-medium text-accent hover:underline" onClick={onEdit}>
          Correct
        </button>
      )}
    </div>
  )
}

export function ReviewCard({ r, title, onEdit }: { r: Review; title: string; onEdit?: () => void }) {
  return (
    <Panel title={title} actions={<span className="text-[12.5px] text-muted">{`${withYear(r.date)}${r.byName ? ` · ${r.byName}` : ''}`}</span>}>
      <ReviewBody r={r} onEdit={onEdit} />
    </Panel>
  )
}

export function ReviewModal({ personId, name, areas, existing, onClose }: { personId: number; name: string; areas: string[]; existing: Review | null; onClose: () => void }) {
  const [date, setDate] = useState(existing?.date ?? localToday())
  const [ratings, setRatings] = useState<Record<string, number>>(existing?.ratings ?? {})
  const [strengths, setStrengths] = useState(existing?.strengths ?? '')
  const [workOn, setWorkOn] = useState(existing?.workOn ?? '')
  const [goals, setGoals] = useState(existing?.goals ?? '')
  const [note, setNote] = useState(existing?.note ?? '')
  const body = { date, ratings, strengths, workOn, goals, note }
  const save = useAction(() => (existing ? api(`/people/reviews/${existing.id}`, { method: 'PUT', body }) : api(`/people/${personId}/reviews`, { body })))
  const ready = areas.every((a) => ratings[a]) && strengths.trim() && workOn.trim()
  // What the data says (docs/team-insights.md §3). Suggestions only; the manager picks every rating.
  const ins = useApi<Insights | null>(existing ? null : `/people/${personId}/insights`)
  const hints = ins.data?.ratings ?? {}
  const fillable = areas.filter((a) => hints[a]?.rating && !ratings[a])
  const add = (cur: string, set: (v: string) => void) => (x: string) => set(cur.trim() ? `${cur.trim()} ${x}` : x)
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={existing ? `Correct ${name}'s review` : `Review for ${name}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!ready} loading={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => (onClose(), toast(existing ? 'Review corrected.' : 'Review saved. The next one is scheduled.')) })}>
            Save review
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Date of the review">
          <Input type="date" className="w-44" value={date} max={localToday()} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <div className="flex flex-col gap-3">
          {fillable.length > 0 && (
            <div>
              <Button size="sm" onClick={() => setRatings({ ...ratings, ...Object.fromEntries(fillable.map((a) => [a, hints[a].rating!])) })}>
                Use suggestions ({fillable.length})
              </Button>
            </div>
          )}
          {areas.map((a) => (
            <div key={a} className="flex flex-col gap-1.5">
              <span className="text-[13.5px]">{a}</span>
              <div className="max-w-full self-start">
                <Segmented value={String(ratings[a] ?? '')} onChange={(v) => setRatings({ ...ratings, [a]: Number(v) })} options={RATINGS.map((n) => ({ value: String(n), label: RATING_LABEL[n] }))} />
              </div>
              {hints[a] && (
                <span className="text-[12px] text-muted">
                  {hints[a].rating ? <b className="font-medium text-ink">Data says {RATING_LABEL[hints[a].rating!]}: </b> : null}
                  {hints[a].why}
                </span>
              )}
            </div>
          ))}
        </div>
        <Field label="Strengths">
          <Textarea value={strengths} onChange={(e) => setStrengths(e.target.value)} maxLength={2000} />
          <Suggested items={ins.data?.sentences.strengths ?? []} value={strengths} onAdd={add(strengths, setStrengths)} />
        </Field>
        <Field label="To work on">
          <Textarea value={workOn} onChange={(e) => setWorkOn(e.target.value)} maxLength={2000} />
          <Suggested items={ins.data?.sentences.workOn ?? []} value={workOn} onAdd={add(workOn, setWorkOn)} />
        </Field>
        <Field label="Goals until the next review (optional)">
          <Textarea value={goals} onChange={(e) => setGoals(e.target.value)} maxLength={2000} rows={2} />
        </Field>
        <Field label="Overall note (optional)" hint={`${name} doesn't see reviews. Your regional manager sees the latest one with any raise request.`}>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} rows={2} />
        </Field>
        {save.error && <ErrorNote error={save.error} />}
      </div>
    </Modal>
  )
}

function CoachingModal({ personId, name, existing, onClose }: { personId: number; name: string; existing: Coaching | null; onClose: () => void }) {
  const [kind, setKind] = useState<CoachingKind>(existing?.kind ?? 'coaching')
  const [date, setDate] = useState(existing?.date ?? localToday())
  const [what, setWhat] = useState(existing?.what ?? '')
  const [agreed, setAgreed] = useState(existing?.agreed ?? '')
  const [checkInOn, setCheckInOn] = useState('')
  const body = { kind, date, what, agreed, checkInOn: checkInOn || null }
  const save = useAction(() => (existing ? api(`/people/coaching/${existing.id}`, { method: 'PUT', body }) : api(`/people/${personId}/coaching`, { body })))
  return (
    <Modal
      open
      onClose={onClose}
      title={existing ? 'Correct coaching note' : `Coaching note for ${name}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!what.trim() || !agreed.trim()} loading={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => (onClose(), toast('Saved.')) })}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="max-w-full self-start">
          <Segmented value={kind} onChange={setKind} options={COACHING_KINDS.map((k) => ({ value: k, label: COACHING_LABEL[k] }))} />
        </div>
        <Field label="Date of the conversation">
          <Input type="date" className="w-44" value={date} max={localToday()} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="What happened">
          <Textarea value={what} onChange={(e) => setWhat(e.target.value)} maxLength={2000} />
        </Field>
        <Field label="What was agreed">
          <Textarea value={agreed} onChange={(e) => setAgreed(e.target.value)} maxLength={2000} />
        </Field>
        {!existing && (
          <Field label="Check in on (optional)" hint="Adds a follow-up for that day.">
            <Input type="date" className="w-44" value={checkInOn} min={localToday()} onChange={(e) => setCheckInOn(e.target.value)} />
          </Field>
        )}
        <div className="text-[12px] text-muted">{name} doesn't see coaching notes. Only managers, your regional manager and admins do.</div>
        {save.error && <ErrorNote error={save.error} />}
      </div>
    </Modal>
  )
}
