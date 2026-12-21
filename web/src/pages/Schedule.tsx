import { BirthdayHeaderBadge } from './Birthdays'
import { Avatar } from '../ui/Avatar'
import { useMemo, useState } from 'react'
import { SwapApprovals } from './Swaps'
import { POSITION_BASE, POSITION_LABEL, POSITION_SHORT, ROLE_LABEL, ROLES, SHIFT_POSITIONS, type Role, type ShiftPosition } from '../../../shared/constants'
import { dowLabel, fmtDate, fmtDuration, fmtMinutesOfDay, fmtWeek } from '../../../shared/dates'
import { coverage, shiftLengthWarnings, shiftMinutes } from '../../../shared/rules'
import { rankCandidates } from '../../../shared/candidates'
import type { FairCounts } from '../../../shared/fairness'
import { ISSUE_LABEL, scheduleIssues, type Issue, type IssueKind } from '../../../shared/scheduleCheck'
import { useApp } from '../App'
import { api, useAction, useApi, type SchedulePayload, type Segment, type Shift } from '../lib/api'
import { fromTimeInput, toTimeInput, useWeekParam } from '../lib/util'
import { Button, Checkbox, cx, ErrorNote, Field, Icon, IconButton, Input, Loading, Modal, PageHeader, Pill, PositionLegend, PositionSwatch, SegmentBar, Select, toast, Textarea } from '../ui/kit'
import { useForecast, WeatherCompact } from '../ui/Weather'
import { WeekPicker } from '../ui/WeekPicker'
import { availabilityWarnings, dayFor, dayText, DAY_NAMES, POSITION_PREF_LABEL, preferenceSummary } from '../../../shared/availability'
import { weekdayIndex } from '../../../shared/dates'
import { dayHoursShort, dayHoursText, storeHoursWarning } from '../../../shared/calendar'
import { Link } from 'wouter'
import { promosOn } from '../../../shared/promos'
import { PromoHeaderBadge } from './Promos'
import { DeadlineBanner } from '../ui/DeadlineBanner'
import { AutoScheduleBar } from './AutoSchedule'


/** Promo-day columns are tinted with the brand red (docs/promos.md §2). */
const PROMO_TINT = { background: 'var(--accent-wash)' }
export function SchedulePage() {
  const { store, covering } = useApp()
  const [week, setWeek] = useWeekParam()
  const forecast = useForecast(store?.id)
  const [roleFilter, setRoleFilter] = useState<Role | ''>('')
  const [editing, setEditing] = useState<ShiftInit | null>(null)
  const [confirm, setConfirm] = useState<'clear' | 'publish' | null>(null)
  const q = useApi<SchedulePayload>(store ? `/schedule?storeId=${store.id}&week=${week}` : null)
  const copy = useAction(() => api<{ copied: number; skipped: string[] }>('/schedule/copy', { body: { storeId: store!.id, week } }))
  const clear = useAction(() => api<{ removed: number; locked: number }>('/schedule/clear', { body: { storeId: store!.id, week } }))
  const publish = useAction(() => api<{ notified: number }>('/schedule/publish', { body: { storeId: store!.id, week } }))
  const [copyDay, setCopyDay] = useState<string | null>(null)
  const [dropAt, setDropAt] = useState<string | null>(null)
  // Drag a shift to another person or day to move it; hold Option (Alt) while dropping to copy it instead.
  const drop = useAction((a: { shift: Shift; userId: number; date: string; copy: boolean }) => {
    const payload = { storeId: a.shift.storeId, userId: a.userId, date: a.date, startMin: a.shift.startMin, endMin: a.shift.endMin, segments: a.shift.segments, note: a.shift.note }
    return a.copy ? api('/schedule/shifts', { body: payload }) : api(`/schedule/shifts/${a.shift.id}`, { method: 'PUT', body: payload })
  })

  const d = q.data
  const hours = useMemo(() => {
    const m = new Map<number, number>()
    for (const s of d?.shifts ?? []) m.set(s.userId, (m.get(s.userId) ?? 0) + shiftMinutes(s))
    return m
  }, [d])
  const cov = useMemo(() => coverage(d?.shifts ?? []), [d])

  if (!store) return null
  if (q.isLoading || !d) return <Loading />

  const people = d.people
    .filter((p) => !roleFilter || p.role === roleFilter)
    .sort((a, b) => ROLES.indexOf(b.role ?? 'trainee') - ROLES.indexOf(a.role ?? 'trainee') || a.name.localeCompare(b.name))
  const totalMinutes = d.shifts.reduce((a, s) => a + shiftMinutes(s), 0)
  // Header cells stay solid (they stick while scrolling), so tints are layered over the surface color.
  const headTint = (day: string) =>
    promosOn(day, d.promos).length
      ? { backgroundImage: 'linear-gradient(var(--accent-wash), var(--accent-wash))' }
      : day === d.today
        ? { backgroundImage: 'linear-gradient(color-mix(in srgb, var(--bg-sunken) 60%, transparent), color-mix(in srgb, var(--bg-sunken) 60%, transparent))' }
        : undefined
  // The shop's positions, plus any older ones still on this week's shifts (e.g. after the layout changed).
  const usedThisWeek = new Set(d.shifts.flatMap((s) => s.segments.map((x) => x.position)))
  const shownPositions = [...d.positions, ...SHIFT_POSITIONS.filter((p) => !d.positions.includes(p) && usedThisWeek.has(p))]
  const issues = scheduleIssues(d)
  const offOn = (userId: number, date: string) => d.timeOff.find((t) => t.userId === userId && t.startDate <= date && date <= t.endDate)

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Schedule"
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            {store.name} · Mon–Sat (closed Sundays)
            {d.status === 'published' ? <Pill status="success">Published</Pill> : <Pill status="neutral">Draft</Pill>}
            {d.editedSincePublish && <Pill status="pending">Edited since publishing</Pill>}
          </span>
        }
        actions={<WeekPicker week={week} onChange={setWeek} ahead={13} />}
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Select aria-label="Filter by role" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value as Role | '')} className="w-44">
          <option value="">All roles</option>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}
            </option>
          ))}
        </Select>
        <Button
          icon="copy"
          disabled={!d.editable}
          loading={copy.isPending}
          onClick={() =>
            copy.mutate(undefined, {
              onSuccess: (r) => toast(r.skipped.length ? `Copied ${r.copied} shifts. Skipped ${r.skipped.length} that broke a rule.` : `Copied ${r.copied} shifts from last week.`),
              onError: (e) => toast(e.message),
            })
          }
        >
          Copy last week
        </Button>
        <Button icon="trash" disabled={!d.editable || d.shifts.length === 0} onClick={() => setConfirm('clear')}>
          Clear week
        </Button>
        <div className="ml-auto flex items-center gap-3">
          <span className="text-[12.5px] tabular-nums text-muted">
            {d.shifts.length} shifts · {fmtDuration(totalMinutes)}
            {d.labor?.pct != null && (
              <span
                className={cx(d.labor.targetPct != null && d.labor.pct > d.labor.targetPct && 'font-medium text-accent')}
                title={`Wages for this week ÷ about $${Math.round(d.labor.salesCents / 100).toLocaleString('en-US')} projected sales${d.labor.targetPct != null ? ` · target ${d.labor.targetPct}% or lower` : ''}`}
              >
                {' '}· labor {d.labor.pct}%
              </span>
            )}
          </span>
          <Button variant="primary" icon="send" disabled={!d.editable || (d.status === 'published' && !d.editedSincePublish)} onClick={() => setConfirm('publish')}>
            {d.status === 'published' ? 'Republish' : 'Publish'}
          </Button>
        </div>
      </div>
      {copy.data?.skipped.length ? (
        <div className="mb-4 rounded-xl border border-line bg-surface p-3 text-[12.5px] text-muted">
          <div className="mb-1 font-medium text-ink">Not copied</div>
          {copy.data.skipped.map((s) => (
            <div key={s}>{s}</div>
          ))}
        </div>
      ) : null}
      <DeadlineBanner storeId={store.id} currentWeek={week} compact />
      <SwapApprovals storeId={store.id} />
      <AutoScheduleBar data={d} week={week} onFill={(u) => setEditing({ date: u.date, startMin: u.startMin, endMin: u.endMin, position: u.position })} />
      {d.unreadAlerts > 0 && !covering && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border border-line bg-surface px-3 py-2 text-[13px]" style={{ borderLeft: '3px solid var(--status-warning)' }}>
          <span>
            <span className="font-medium">
              {d.unreadAlerts} new update{d.unreadAlerts === 1 ? '' : 's'} from your regional manager.
            </span>{' '}
            <span className="text-muted">Store hours, holidays or promo days changed.</span>
          </span>
          <Link href="/dashboard" className="font-medium text-accent hover:underline">
            Review on Dashboard
          </Link>
        </div>
      )}
      {!d.editable && <div className="mb-4 text-[12.5px] text-muted">This week can’t be edited (it’s in the past or more than 13 weeks out).</div>}

      <div className="overflow-x-auto rounded-xl border border-line bg-surface lg:overflow-visible">
        <table className="w-full min-w-[760px] table-fixed border-collapse text-left lg:min-w-0 max-sm:min-w-[690px]">
          <thead>
            <tr>
              <th className="sticky left-0 z-20 w-24 sm:w-28 rounded-tl-xl bg-surface px-2 pb-2 pt-2.5 align-top shadow-[inset_0_-1px_0_var(--line)] lg:top-0 xl:w-44 xl:px-3 text-[11px] font-medium uppercase tracking-wide text-faint">Team member</th>
              {d.days.map((day) => (
                <th key={day} className="bg-surface px-1 pb-2 pt-2.5 align-top font-normal shadow-[inset_0_-1px_0_var(--line)] lg:sticky lg:top-0 lg:z-10 xl:px-1.5" style={headTint(day)}>
                  <div className="text-[11px] font-medium uppercase tracking-wide text-faint">{dowLabel(day)}</div>
                  <div className={cx('text-[14.5px] font-medium tabular-nums', day === d.today && 'text-accent')}>{fmtDate(day)}</div>
                  {d.dayHours[day] && (
                    <div
                      className={cx('mt-0.5 truncate text-[11.5px] font-normal tabular-nums', d.dayHours[day].closed ? 'font-medium text-accent' : d.dayHours[day].kind === 'special' ? 'text-ink' : 'text-faint')}
                      title={dayHoursText(d.dayHours[day])}
                    >
                      {d.dayHours[day].closed && d.dayHours[day].name ? `Closed · ${d.dayHours[day].name}` : dayHoursShort(d.dayHours[day])}
                      {d.dayHours[day].kind === 'special' && <span className="block truncate text-[11px] text-muted">{d.dayHours[day].name}</span>}
                    </div>
                  )}
                  {forecast.get(day) && <WeatherCompact day={forecast.get(day)!} className="mt-1 overflow-hidden whitespace-nowrap" />}
                  <PromoHeaderBadge promos={promosOn(day, d.promos)} />
                  <BirthdayHeaderBadge birthdays={d.birthdays.filter((b) => b.date === day)} />
                  {d.editable && day >= d.today && d.shifts.some((x) => x.date === day) && (
                    <button type="button" onClick={() => setCopyDay(day)} className="mt-1 cursor-pointer text-[11.5px] font-medium text-accent hover:underline">
                      Copy day
                    </button>
                  )}
                </th>
              ))}
              <th className="w-[4.5rem] rounded-tr-xl bg-surface px-1.5 pb-2 pt-2.5 text-right align-top shadow-[inset_0_-1px_0_var(--line)] lg:sticky lg:top-0 lg:z-10 xl:w-24 xl:px-3 text-[11px] font-medium uppercase tracking-wide text-faint">Hours</th>
            </tr>
          </thead>
          <tbody>
            {people.map((p) => {
              const mins = hours.get(p.id) ?? 0
              const wants = d.availability[p.id]?.weekMinutes
              const over = mins > d.overtimeMinutes
              const overWanted = wants != null && mins > wants
              return (
                <tr key={p.id} className="border-b border-line last:border-b-0">
                  <td className="sticky left-0 z-10 bg-surface px-2 py-2 align-top xl:px-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <Avatar id={p.id} name={p.name} size="sm" className="hidden sm:inline-flex" />
                      <div className="min-w-0">
                        <div className="break-words text-[14px] font-medium leading-snug sm:truncate">{p.name}</div>
                        <div className="text-[12px] text-muted">{p.role ? ROLE_LABEL[p.role] : '—'}</div>
                      </div>
                    </div>
                    {d.preferences[p.id] && preferenceSummary(d.preferences[p.id]) !== 'No strong preferences' && <div className="mt-0.5 hidden truncate text-[11px] text-faint 2xl:block" title={preferenceSummary(d.preferences[p.id])}>{preferenceSummary(d.preferences[p.id])}</div>}
                  </td>
                  {d.days.map((day) => {
                    const shifts = d.shifts.filter((s) => s.userId === p.id && s.date === day)
                    const off = offOn(p.id, day)
                    const avail = d.availability[p.id]
                    const unavailable = !!avail && !dayFor(avail, day)?.on
                    const closed = d.dayHours[day]?.closed
                    return (
                      <td
                        key={day}
                        className={cx('group/cell px-0.5 py-1.5 align-top xl:px-1', day === d.today && 'bg-sunken/60', closed && 'bg-sunken/40', dropAt === `${p.id}|${day}` && 'outline-2 -outline-offset-2 outline-accent outline-dashed')}
                        style={!closed && promosOn(day, d.promos).length ? PROMO_TINT : undefined}
                        onDragOver={(e) => {
                          if (!d.editable || closed || day < d.today || !e.dataTransfer.types.includes('application/x-crew-shift')) return
                          e.preventDefault()
                          e.dataTransfer.dropEffect = e.altKey ? 'copy' : 'move'
                          setDropAt(`${p.id}|${day}`)
                        }}
                        onDragLeave={() => setDropAt((x) => (x === `${p.id}|${day}` ? null : x))}
                        onDrop={(e) => {
                          e.preventDefault()
                          setDropAt(null)
                          const shift = d.shifts.find((x) => x.id === Number(e.dataTransfer.getData('application/x-crew-shift')))
                          if (!shift) return
                          const copy = e.altKey
                          if (!copy && shift.userId === p.id && shift.date === day) return
                          drop.mutate(
                            { shift, userId: p.id, date: day, copy },
                            { onSuccess: () => toast(`${copy ? 'Copied' : 'Moved'} to ${p.firstName}, ${dowLabel(day)}.`), onError: (err) => toast(err.message) },
                          )
                        }}
                      >
                        <div className="flex flex-col gap-1">
                          {off && <Pill status={off.status === 'approved' ? 'inert' : 'pending'}>{off.status === 'approved' ? 'Time off' : 'Requested off'}</Pill>}
                          {shifts.map((s) => (
                            <ShiftChip
                              key={s.id}
                              shift={s}
                              unavailable={unavailable}
                              draggable={d.editable && s.date >= d.today}
                              onClick={() => d.editable && setEditing({ shift: s })}
                            />
                          ))}
                          {closed && <span className="px-1 py-1 text-[11.5px] text-faint">Closed</span>}
                          {!closed && !off && !shifts.length && unavailable && <span className="px-1 pt-1 text-[11.5px] text-faint">Unavailable</span>}
                          {d.editable && !closed && !(off?.status === 'approved') && (
                            <button
                              type="button"
                              aria-label={`Add shift for ${p.name}, ${dowLabel(day)} ${fmtDate(day)}`}
                              onClick={() => setEditing({ userId: p.id, date: day })}
                              className="flex h-7 cursor-pointer items-center justify-center rounded-lg text-faint transition-[background-color,color,opacity] duration-150 hover:bg-hover hover:text-ink focus-visible:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/cell:opacity-100"
                            >
                              <Icon name="plus" className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    )
                  })}
                  <td className="px-1.5 py-2 text-right align-top xl:px-3">
                    <div className={cx('whitespace-nowrap text-[13px] font-medium tabular-nums xl:text-[14px]', (over || overWanted) && 'text-accent')} title={overWanted && !over ? 'Over their requested weekly hours' : undefined}>
                      {fmtDuration(mins)}
                    </div>
                    {over && <div className="text-[11px] text-accent">Over {d.overtimeMinutes / 60}h</div>}
                    <div className="text-[11px] text-faint">{wants != null ? `wants ${fmtDuration(wants)}` : 'no availability'}</div>
                    <FairLine counts={d.fairness.counts[p.id]} avg={d.fairness.avg} from={d.fairness.from} />
                  </td>
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            <tr className="border-t border-line-strong bg-sunken/40">
              <td className="sticky left-0 z-10 bg-surface px-2 py-2.5 align-top xl:px-3">
                <div className="text-[11px] font-medium uppercase tracking-wide text-faint">Coverage</div>
                <div className="text-[12px] text-muted">People per position</div>
              </td>
              {d.days.map((day) => {
                const c = cov.get(day) ?? {}
                return (
                  <td key={day} className="px-1.5 py-2 align-top">
                    <div className="flex flex-col gap-0.5">
                      {shownPositions.map((pos) => {
                        const n = c[pos] ?? 0
                        const needed = d.positions.includes(pos) && !d.dayHours[day]?.closed
                        return (
                          <div key={pos} className={cx('flex items-center gap-1.5 whitespace-nowrap text-[12px] tabular-nums', n === 0 && needed ? 'font-medium text-accent' : 'text-muted')}>
                            <PositionSwatch position={pos} className="h-2 w-2 rounded-[2px]" />
                            <span className="w-10">{POSITION_SHORT[pos]}</span>
                            <span>{n === 0 ? 'none' : n}</span>
                          </div>
                        )
                      })}
                    </div>
                  </td>
                )
              })}
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <PositionLegend positions={shownPositions} />
        {!covering && (
          <Link href="/settings?tab=layout" className="text-[12.5px] font-medium text-accent hover:underline">
            Change shop layout
          </Link>
        )}
      </div>

      {editing && <ShiftModal data={d} init={editing} onClose={() => setEditing(null)} />}
      {copyDay && <CopyDayModal data={d} from={copyDay} onClose={() => setCopyDay(null)} />}

      <Modal
        open={confirm === 'clear'}
        onClose={() => setConfirm(null)}
        title="Clear this week?"
        footer={
          <>
            <Button onClick={() => setConfirm(null)}>Cancel</Button>
            <Button variant="primary" loading={clear.isPending} onClick={() => clear.mutate(undefined, { onSuccess: (r) => (setConfirm(null), toast(`Removed ${r.removed} shifts.${r.locked ? ` ${r.locked} locked shift${r.locked === 1 ? '' : 's'} stayed.` : ''}`)) })}>
              Clear week
            </Button>
          </>
        }
      >
        <p className="text-[13.5px] text-muted">
          This removes the {d.shifts.filter((x) => !x.locked).length} shifts for {fmtWeek(week)} at {store.name}
          {d.shifts.some((x) => x.locked) ? ` (${d.shifts.filter((x) => x.locked).length} locked ones stay)` : ''}. You can’t undo it.
        </p>
      </Modal>
      <Modal
        open={confirm === 'publish'}
        onClose={() => setConfirm(null)}
        title={d.status === 'published' ? 'Republish schedule?' : 'Publish schedule?'}
        footer={
          <>
            <Button onClick={() => setConfirm(null)}>Cancel</Button>
            <Button variant="primary" loading={publish.isPending} onClick={() => publish.mutate(undefined, { onSuccess: (r) => (setConfirm(null), toast(`Published. Texted ${r.notified} people.`)) })}>
              {issues.length ? 'Publish anyway' : 'Publish & text team'}
            </Button>
          </>
        }
      >
        <p className="text-[13.5px] text-muted">Everyone scheduled for {fmtWeek(week)} can see their shifts and gets a text.</p>
        <IssueList
          issues={issues}
          onOpen={(x) => {
            setConfirm(null)
            const shift = x.shiftId != null ? d.shifts.find((sh) => sh.id === x.shiftId) : undefined
            if (shift) setEditing({ shift })
            else if (x.kind === 'uncovered' && x.date) setEditing({ date: x.date, position: d.positions.find((pos) => !cov.get(x.date!)?.[pos]) })
          }}
        />
      </Modal>
    </div>
  )
}

function ShiftChip({ shift, unavailable, draggable, onClick }: { shift: Shift; unavailable?: boolean; draggable?: boolean; onClick: () => void }) {
  const hybrid = shift.segments.length > 1
  const positions = shift.segments.map((s) => POSITION_LABEL[s.position]).join(' → ')
  return (
    <button
      type="button"
      onClick={onClick}
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.setData('application/x-crew-shift', String(shift.id))
        e.dataTransfer.effectAllowed = 'copyMove'
      }}
      title={`${draggable ? 'Drag to move · hold Option (Alt) to copy\n' : ''}${fmtMinutesOfDay(shift.startMin, true)}–${fmtMinutesOfDay(shift.endMin, true)} · ${positions}${unavailable ? ' · outside availability' : ''}${shift.locked ? ' · Locked' : ''}${shift.source === 'auto' ? ` · Auto${shift.note ? `: ${shift.note}` : ''}` : ''}`}
      className="flex w-full min-w-0 cursor-pointer flex-col gap-1 rounded-lg border border-line bg-bg px-1 py-1.5 text-left xl:px-1.5 transition-[background-color,border-color] duration-150 hover:border-line-strong hover:bg-hover"
    >
      <span className="flex items-center gap-1">
        <span className="truncate whitespace-nowrap text-[12px] font-medium leading-tight tabular-nums tracking-tight xl:text-[12.5px]">
          {fmtMinutesOfDay(shift.startMin, true)}–{fmtMinutesOfDay(shift.endMin, true)}
        </span>
        {shift.locked ? <Icon name="lock" className="ml-auto h-3 w-3 shrink-0 text-muted" /> : shift.source === 'auto' && <Icon name="wand" className="ml-auto h-3 w-3 shrink-0 text-faint" />}
      </span>
      <SegmentBar segments={shift.segments} />
      <span className="truncate text-[11.5px] leading-tight text-muted">{hybrid ? shift.segments.map((s) => POSITION_SHORT[s.position]).join(' → ') : POSITION_LABEL[shift.segments[0]?.position]}</span>
      {shift.trainerId ? <span className="truncate text-[11px] font-medium leading-tight text-accent">Training</span> : null}
      {unavailable && <span className="truncate text-[11px] font-medium leading-tight text-accent">Unavailable</span>}
    </button>
  )
}

// ---------------------------------------------------------------------------
// Add / edit shift
// ---------------------------------------------------------------------------

/** What the shift window opens with: an existing shift, a cell (person and day), or an unfilled spot (day, times, position). */
type ShiftInit = { shift?: Shift; userId?: number; date?: string; startMin?: number; endMin?: number; position?: ShiftPosition }

function ShiftModal({ data, init, onClose }: { data: SchedulePayload; init: ShiftInit; onClose: () => void }) {
  const s = init.shift
  // An unfilled spot opens with nobody picked, so the manager chooses from Who can work this.
  const [userId, setUserId] = useState<number>(s?.userId ?? init.userId ?? (init.startMin != null ? 0 : data.people[0]?.id))
  const [date, setDate] = useState(s?.date ?? init.date ?? data.days[0])
  const initialOpen = data.dayHours[s?.date ?? init.date ?? data.days[0]]?.open ?? 6 * 60
  const [start, setStart] = useState(toTimeInput(s?.startMin ?? init.startMin ?? initialOpen - 30))
  const [end, setEnd] = useState(toTimeInput(s?.endMin ?? init.endMin ?? initialOpen + 7 * 60 + 30))
  const [segs, setSegs] = useState<{ position: ShiftPosition; hours: string }[]>(
    s ? s.segments.map((x) => ({ position: x.position, hours: String(x.minutes / 60) })) : [{ position: init.position ?? data.positions[0], hours: '' }],
  )
  // Only the shop's positions, plus one an existing shift still uses (so it shows; saving asks for a new one).
  const options = (current: ShiftPosition) => (data.positions.includes(current) ? data.positions : [...data.positions, current])
  const nextPosition = () => data.positions.find((p) => !segs.some((x) => x.position === p)) ?? data.positions[0]
  const [note, setNote] = useState(s?.note ?? '')
  const [locked, setLocked] = useState(s?.locked ?? false)
  const [trainerId, setTrainerId] = useState<number>(s?.trainerId ?? 0)
  const startMin = fromTimeInput(start)
  const endMin = fromTimeInput(end)
  const total = endMin - startMin

  // All segments but the last take the hours typed; the last gets whatever is left.
  const segments: Segment[] = useMemo(() => {
    if (!(total > 0)) return []
    if (segs.length === 1) return [{ position: segs[0].position, minutes: total }]
    const fixed = segs.slice(0, -1).map((x) => ({ position: x.position, minutes: Math.round((Number(x.hours) || 0) * 60) }))
    const used = fixed.reduce((a, x) => a + x.minutes, 0)
    return [...fixed, { position: segs[segs.length - 1].position, minutes: total - used }]
  }, [segs, total])

  const save = useAction(() => {
    const payload = { storeId: data.store.id, userId, date, startMin, endMin, segments, note, locked, trainerId: isTrainee ? trainerId || null : null }
    return s ? api(`/schedule/shifts/${s.id}`, { method: 'PUT', body: payload }) : api('/schedule/shifts', { body: payload })
  })
  const remove = useAction(() => api(`/schedule/shifts/${s!.id}`, { method: 'DELETE' }))
  const localError = !userId
    ? 'Pick who works it.'
    : data.dayHours[date]?.closed
    ? 'The store is closed that day.'
    : !(total > 0) ? 'End time must be after start time.' : total > data.maxShiftMinutes ? `Shifts can’t be longer than ${data.maxShiftMinutes / 60} hours.` : segments.some((x) => x.minutes <= 0) ? 'Each position needs some time.' : null
  const off = data.timeOff.find((t) => t.userId === userId && t.startDate <= date && date <= t.endDate)
  const person = data.people.find((p) => p.id === userId)
  const isTrainee = person?.role === 'trainee'
  const trainers = data.people.filter((p) => p.id !== userId && p.role !== 'trainee')
  // Warning only: the trainer should be working the whole training shift.
  const trainerCovers = !trainerId || data.shifts.some((x) => x.userId === trainerId && x.date === date && x.startMin <= startMin && x.endMin >= endMin)
  const avail = data.availability[userId] ?? null
  const prefs = data.preferences[userId] ?? null
  const day = data.dayHours[date]
  const hoursWarning = total > 0 && day ? storeHoursWarning(day, startMin, endMin, data.hoursLimits) : null
  // The same person's other shifts that day at this store (not this one, if editing).
  const sameDay = data.shifts.filter((x) => x.userId === userId && x.date === date && x.id !== s?.id)
  const warnings = [
    ...(total > 0 && person ? availabilityWarnings(avail, person.firstName, { date, startMin, endMin }) : []),
    ...(hoursWarning ? [hoursWarning] : []),
    ...(person ? shiftLengthWarnings(person.firstName, { startMin, endMin }, sameDay) : []),
  ]
  const avoided = prefs ? segments.filter((x) => prefs.positions[POSITION_BASE[x.position]] === 'avoid').map((x) => POSITION_LABEL[x.position]) : []
  // Availability, store hours, short shifts and long days are soft rules: warn once, then save on the second press.
  const [warned, setWarned] = useState('')
  const warnKey = warnings.join('|')
  const needsConfirm = warnings.length > 0 && warned !== warnKey

  return (
    <Modal
      open
      onClose={onClose}
      title={s ? 'Edit shift' : 'Add shift'}
      footer={
        <>
          {s && (
            <Button className="mr-auto" icon="trash" loading={remove.isPending} onClick={() => remove.mutate(undefined, { onSuccess: () => (onClose(), toast('Shift removed.')) })}>
              Delete
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} disabled={!!localError} onClick={() => (needsConfirm ? setWarned(warnKey) : save.mutate(undefined, { onSuccess: onClose }))}>
            {warnings.length && !needsConfirm ? 'Schedule anyway' : s ? 'Save' : 'Add shift'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Team member">
            <Select value={userId} onChange={(e) => setUserId(Number(e.target.value))}>
              {!userId && <option value={0}>Pick someone…</option>}
              {data.people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Day">
            <Select value={date} onChange={(e) => setDate(e.target.value)}>
              {data.days.map((d) => (
                <option key={d} value={d}>
                  {fmtDate(d, true)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Start">
            <Input type="time" step={900} value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label="End" hint={total > 0 ? fmtDuration(total) : undefined}>
            <Input type="time" step={900} value={end} onChange={(e) => setEnd(e.target.value)} />
          </Field>
        </div>
        <Templates
          data={data}
          current={total > 0 && segments.length === 1 ? { startMin, endMin, position: segments[0].position } : null}
          onPick={(t) => {
            setStart(toTimeInput(t.startMin))
            setEnd(toTimeInput(t.endMin))
            setSegs([{ position: t.position, hours: '' }])
          }}
        />
        {total > 0 && segments.length > 0 && (
          <WhoCanWork data={data} date={date} startMin={startMin} endMin={endMin} position={segments[0].position} ignoreShiftId={s?.id} replacing={!!s} picked={userId} onPick={setUserId} />
        )}
        {off && <Pill status={off.status === 'approved' ? 'warning' : 'pending'}>{off.status === 'approved' ? 'Has approved time off this day' : 'Has requested this day off'}</Pill>}
        {day && (
          <div className={cx('-mt-1 text-[12.5px]', day.closed ? 'font-medium text-accent' : 'text-muted')}>
            {day.closed ? `The store is closed ${DAY_NAMES[weekdayIndex(date)] ?? 'that day'}${day.name ? ` (${day.name})` : ''}. Shifts can't be added.` : `Store hours ${dowLabel(date)}: ${dayHoursText(day)}`}
            {day.note && <span className="block text-muted">{day.note}</span>}
          </div>
        )}
        {person && (
          <div className="-mt-1 flex flex-col gap-0.5 text-[12.5px] text-muted">
            <span>{avail ? `${person.firstName}'s ${DAY_NAMES[weekdayIndex(date)]} availability: ${dayText(dayFor(avail, date))}` : `${person.firstName} hasn't set availability yet.`}</span>
            {prefs && <span>Preferences: {preferenceSummary(prefs)}</span>}
            {avoided.length > 0 && <span className="text-accent">{person.firstName} would {POSITION_PREF_LABEL.avoid.toLowerCase()} work {avoided.join(', ')}.</span>}
          </div>
        )}
        {warned === warnKey && warnings.length > 0 && (
          <div className="border border-line p-2.5 text-[12.5px]" style={{ borderLeft: '3px solid var(--status-warning)' }}>
            {warnings.join(' ')} Press Schedule anyway to keep it.
          </div>
        )}

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[13.5px]">{segs.length > 1 ? 'Positions, in order (hybrid shift)' : 'Position'}</span>
            <Button size="sm" variant="ghost" icon="plus" onClick={() => setSegs([...segs, { position: nextPosition(), hours: '' }])}>
              Split into another position
            </Button>
          </div>
          {segs.map((seg, i) => {
            const last = i === segs.length - 1
            return (
              <div key={i} className="flex items-center gap-2">
                <Select value={seg.position} onChange={(e) => setSegs(segs.map((x, j) => (j === i ? { ...x, position: e.target.value as ShiftPosition } : x)))}>
                  {options(seg.position).map((p) => (
                    <option key={p} value={p}>
                      {POSITION_LABEL[p]}
                      {data.positions.includes(p) ? '' : ' (not in shop layout)'}
                    </option>
                  ))}
                </Select>
                {segs.length > 1 &&
                  (last ? (
                    <span className="w-28 shrink-0 text-right text-[13px] tabular-nums text-muted">{segments[i] ? `${fmtDuration(segments[i].minutes)} (rest)` : ''}</span>
                  ) : (
                    <Input className="w-28 shrink-0" type="number" min={0.25} step={0.25} placeholder="Hours" value={seg.hours} onChange={(e) => setSegs(segs.map((x, j) => (j === i ? { ...x, hours: e.target.value } : x)))} />
                  ))}
                {segs.length > 1 && <IconButton icon="x" label="Remove position" onClick={() => setSegs(segs.filter((_, j) => j !== i))} />}
              </div>
            )
          })}
          {segments.length > 0 && <SegmentBar segments={segments} className="mt-1 h-2.5" />}
        </div>

        {isTrainee && (
          <Field label="Training shift" hint={trainerId ? (trainerCovers ? 'Shows as training on their schedule. Put what to study before it in the note.' : `${trainers.find((t) => t.id === trainerId)?.name ?? 'The trainer'} isn't scheduled for this whole shift.`) : 'For Phase I training shifts with a trainer watching.'}>
            <Select value={trainerId} onChange={(e) => setTrainerId(Number(e.target.value))}>
              <option value={0}>Not a training shift</option>
              {trainers.map((t) => (
                <option key={t.id} value={t.id}>
                  Training with {t.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Note (optional)">
          <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={isTrainee && trainerId ? 'e.g. Study the Hot Bar section before this shift' : 'e.g. Bring the new menu boards'} />
        </Field>
        <Checkbox checked={locked} onChange={setLocked} label={<span>Lock this shift <span className="text-muted">· Generate and Clear week leave it alone</span></span>} />
        <ErrorNote error={save.error ?? remove.error ?? (localError && total !== 0 ? localError : null)} />
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Who can work this? (shared/candidates.ts)
// ---------------------------------------------------------------------------

function WhoCanWork(props: { data: SchedulePayload; date: string; startMin: number; endMin: number; position: ShiftPosition; ignoreShiftId?: number; replacing: boolean; picked: number; onPick: (id: number) => void }) {
  const { data } = props
  const [all, setAll] = useState(false)
  const list = useMemo(
    () =>
      rankCandidates({
        people: data.people,
        shifts: data.shifts,
        timeOff: data.timeOff,
        availability: data.availability,
        preferences: data.preferences,
        overtimeMinutes: data.overtimeMinutes,
        date: props.date,
        startMin: props.startMin,
        endMin: props.endMin,
        position: props.position,
        ignoreShiftId: props.ignoreShiftId,
      }),
    [data, props.date, props.startMin, props.endMin, props.position, props.ignoreShiftId],
  )
  const others = list.filter((c) => !(props.replacing && c.id === props.picked))
  const good = others.filter((c) => c.fit === 'good').length
  const shown = all ? others : others.slice(0, Math.max(4, Math.min(good, 6)))
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[13.5px]">{props.replacing ? 'Replace with' : 'Who can work this?'}</span>
        <span className="text-[12px] text-muted">
          {good} good fit{good === 1 ? '' : 's'}
        </span>
      </div>
      <div className="flex max-h-64 flex-col gap-1 overflow-y-auto">
        {shown.map((c) => (
          <button
            key={c.id}
            type="button"
            disabled={c.fit === 'blocked'}
            onClick={() => props.onPick(c.id)}
            className={cx(
              'flex w-full cursor-pointer flex-col gap-0.5 rounded-lg border px-2.5 py-1.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50',
              c.id === props.picked ? 'border-accent bg-accent-wash' : 'border-line hover:bg-hover',
            )}
          >
            <span className="flex items-center gap-2 text-[13px]">
              <span className="font-medium">{c.name}</span>
              <span className="text-[12px] text-muted">{c.role ? ROLE_LABEL[c.role] : ''}</span>
              {c.fit === 'good' && <Pill status="success">Good fit</Pill>}
              {c.fit === 'blocked' && <Pill status="inert">Can't</Pill>}
            </span>
            <span className="flex flex-wrap gap-x-2 text-[12px] leading-snug">
              {c.notes.map((n, i) => (
                <span key={i} className={n.tone === 'warn' ? 'text-accent' : n.tone === 'good' ? 'text-ink' : 'text-muted'}>
                  {n.text}
                </span>
              ))}
            </span>
          </button>
        ))}
      </div>
      {others.length > shown.length && (
        <button type="button" onClick={() => setAll(true)} className="cursor-pointer self-start text-[12px] font-medium text-accent hover:underline">
          Show everyone ({others.length})
        </button>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Check before publishing (shared/scheduleCheck.ts)
// ---------------------------------------------------------------------------

function IssueList({ issues, onOpen }: { issues: Issue[]; onOpen: (x: Issue) => void }) {
  if (!issues.length) return <p className="mt-3 text-[13px] text-muted">Nothing to look at: every shift fits availability, store hours and the hour limits, and every position is covered.</p>
  const kinds = [...new Set(issues.map((x) => x.kind))] as IssueKind[]
  return (
    <div className="mt-3 flex flex-col gap-2">
      <div className="text-[13.5px] font-medium">
        {issues.length} thing{issues.length === 1 ? '' : 's'} to look at first
        <span className="font-normal text-muted"> · {kinds.map((k) => `${ISSUE_LABEL[k]} ${issues.filter((x) => x.kind === k).length}`).join(' · ')}</span>
      </div>
      <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
        {issues.map((x, i) => (
          <li key={i} className="flex items-center justify-between gap-2 rounded-lg border border-line px-2.5 py-1.5 text-[12.5px]">
            <span className="min-w-0">
              <span className="font-medium text-accent">{ISSUE_LABEL[x.kind]}</span> <span className="text-muted">{x.text}</span>
            </span>
            {(x.shiftId != null || x.kind === 'uncovered') && (
              <Button size="sm" onClick={() => onOpen(x)}>
                {x.kind === 'uncovered' ? 'Add' : 'Open'}
              </Button>
            )}
          </li>
        ))}
      </ul>
      <p className="text-[12.5px] text-muted">You can still publish: these are reminders, not blocks.</p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Shift templates: the shop's usual shifts, one tap to fill the times and position
// ---------------------------------------------------------------------------

type Template = SchedulePayload['templates'][number]

function Templates({ data, current, onPick }: { data: SchedulePayload; current: { startMin: number; endMin: number; position: ShiftPosition } | null; onPick: (t: Template) => void }) {
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  const [editing, setEditing] = useState(false)
  const add = useAction(() => api('/schedule/templates', { body: { storeId: data.store.id, name, ...current } }))
  const remove = useAction((id: number) => api(`/schedule/templates/${id}`, { method: 'DELETE' }))
  const matches = (t: Template) => !!current && t.startMin === current.startMin && t.endMin === current.endMin && t.position === current.position
  const saved = data.templates.some(matches)
  return (
    <div className="-mt-1 flex flex-col gap-1.5">
      {data.templates.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {data.templates.map((t) => (
            <span key={t.id} className="inline-flex items-center">
              <button
                type="button"
                onClick={() => onPick(t)}
                className={cx('inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1 text-[12px] transition-colors', matches(t) ? 'border-accent bg-accent-wash' : 'border-line hover:bg-hover')}
                title={`${fmtMinutesOfDay(t.startMin, true)}–${fmtMinutesOfDay(t.endMin, true)} · ${POSITION_LABEL[t.position]}`}
              >
                <PositionSwatch position={t.position} className="h-2 w-2 rounded-[2px]" />
                <span className="font-medium">{t.name}</span>
                <span className="tabular-nums text-muted">
                  {fmtMinutesOfDay(t.startMin, true)}–{fmtMinutesOfDay(t.endMin, true)}
                </span>
              </button>
              {editing && <IconButton icon="x" label={`Remove ${t.name}`} onClick={() => remove.mutate(t.id, { onSuccess: () => toast(`Removed ${t.name}.`) })} />}
            </span>
          ))}
        </div>
      )}
      {naming ? (
        <div className="flex items-center gap-2">
          <Input className="max-w-48" autoFocus maxLength={30} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Opener" />
          <Button size="sm" variant="primary" disabled={!name.trim()} loading={add.isPending} onClick={() => add.mutate(undefined, { onSuccess: () => (setNaming(false), setName(''), toast('Template saved for this shop.')) })}>
            Save
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setNaming(false)}>
            Cancel
          </Button>
        </div>
      ) : (
        <div className="flex gap-3 text-[12px]">
          {current && !saved && (
            <button type="button" onClick={() => setNaming(true)} className="cursor-pointer font-medium text-accent hover:underline">
              Save these times as a template
            </button>
          )}
          {data.templates.length > 0 && (
            <button type="button" onClick={() => setEditing(!editing)} className="cursor-pointer text-muted hover:underline">
              {editing ? 'Done' : 'Edit templates'}
            </button>
          )}
        </div>
      )}
      <ErrorNote error={add.error ?? remove.error} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Copy a day to other days of the week
// ---------------------------------------------------------------------------

function CopyDayModal({ data, from, onClose }: { data: SchedulePayload; from: string; onClose: () => void }) {
  const targets = data.days.filter((x) => x !== from && x >= data.today && !data.dayHours[x]?.closed)
  const [to, setTo] = useState<string[]>([])
  const copy = useAction(() => api<{ copied: number; skipped: string[] }>('/schedule/copy-day', { body: { storeId: data.store.id, from, to } }))
  const n = data.shifts.filter((x) => x.date === from).length
  return (
    <Modal
      open
      onClose={onClose}
      title={`Copy ${dowLabel(from)} ${fmtDate(from)}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            icon="copy"
            disabled={!to.length}
            loading={copy.isPending}
            onClick={() =>
              copy.mutate(undefined, {
                onSuccess: (r) => (onClose(), toast(r.skipped.length ? `Copied ${r.copied} shifts. Skipped ${r.skipped.length} that broke a rule (time off or overlaps).` : `Copied ${r.copied} shifts.`)),
              })
            }
          >
            Copy to {to.length || ''} day{to.length === 1 ? '' : 's'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-[13.5px]">
        <p className="text-muted">Adds the {n} shift{n === 1 ? '' : 's'} on this day to the days you pick, same people and times. Shifts already there stay; anyone off or already on at that time is skipped.</p>
        <div className="flex flex-col gap-1.5">
          {targets.map((x) => (
            <label key={x} className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" className="accent-[var(--accent)]" checked={to.includes(x)} onChange={(e) => setTo(e.target.checked ? [...to, x] : to.filter((y) => y !== x))} />
              <span>
                {dowLabel(x)} {fmtDate(x)}
                <span className="text-muted"> · {data.shifts.filter((s) => s.date === x).length} shifts now</span>
              </span>
            </label>
          ))}
          {!targets.length && <span className="text-muted">No other open days left this week.</span>}
        </div>
        <ErrorNote error={copy.error} />
      </div>
    </Modal>
  )
}

/** Closes and Saturdays over the last 4 weeks; red when well above the team's average (shared/fairness.ts). */
function FairLine({ counts, avg, from }: { counts?: FairCounts; avg: FairCounts; from: string }) {
  const c = counts ?? { opens: 0, closes: 0, saturdays: 0 }
  const high = c.closes - avg.closes >= 2 || c.saturdays - avg.saturdays >= 2
  const r = (n: number) => (Math.round(n * 10) / 10).toString()
  return (
    <div
      className={cx('text-[11px] tabular-nums', high ? 'font-medium text-accent' : 'text-faint')}
      title={`Since ${fmtDate(from)} (4 weeks): ${c.opens} opens, ${c.closes} closes, ${c.saturdays} Saturdays. Team average: ${r(avg.opens)} opens, ${r(avg.closes)} closes, ${r(avg.saturdays)} Saturdays.`}
    >
      {c.closes} close{c.closes === 1 ? "" : "s"} · {c.saturdays} Sat
    </div>
  )
}
