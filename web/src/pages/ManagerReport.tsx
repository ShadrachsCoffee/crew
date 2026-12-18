// Manager report (regional managers and admins): how long people stay Trainees and turnover, per Store Manager.
import { useState } from 'react'
import { LEFT_REASON_LABEL, ROLE_LABEL, type LeftReason, type Role } from '../../../shared/constants'
import { fmtDateLong } from '../../../shared/dates'
import type { ManagerRow } from '../../../shared/managerStats'
import { useApi } from '../lib/api'
import { cx, Empty, Eyebrow, Loading, Modal, PageHeader, Panel, Pill, Segmented } from '../ui/kit'
import { RecsPanel, Was, type ReportDatesValue } from './ReportDates'
import { Note, Table } from './LaborReport'
import type { FollowThrough } from '../../../shared/reportRecs'

interface Report {
  months: number
  from: string
  to: string
  rows: Row[]
  stores: Row[]
  averages: {
    traineeAvgDays: number | null
    traineeMedianDays: number | null
    graduated: number
    left: number
    early: number
    annualRate: number | null
    avgTeam: number
    toAnimalMedianDays: number | null
    toAnimal: number
    leaders: number
    hiresCounted: number
    hiresLeftEarly: number
    testsTaken: number
    retakes: number
  }
  noManager: string[]
  /** Follow-through in the period, per shop (counts only). */
  followThrough?: { now: FollowThrough[]; before: FollowThrough[] | null }
  recs?: { store: string; text: string }[]
  /** The compare period (Reports dates): its averages and By store rows. */
  compare?: { from: string; to: string; averages: Report['averages']; stores: Row[] } | null
}
type Row = ManagerRow & { store: string }

const pct = (x: number | null) => (x == null ? '—' : `${Math.round(x * 100)}%`)
const days = (d: number | null) => (d == null ? '—' : `${d} days`)
const ratio = (a: number, b: number) => (b > 0 ? a / b : null)
const reasons = (r: ManagerRow['turnover']['byReason']) =>
  Object.entries(r)
    .map(([k, n]) => `${n} ${k === 'unknown' ? 'reason not recorded' : LEFT_REASON_LABEL[k as LeftReason].toLowerCase()}`)
    .join(', ')

/** Above the average by this much is worth a look. */
const worse = (v: number | null, avg: number | null, margin: number) => v != null && avg != null && v > avg * margin

export function ManagerReportPage({ storeIds = [], dates }: { storeIds?: number[]; dates?: ReportDatesValue }) {
  const [months, setMonths] = useState<'3' | '6' | '12'>('12')
  const [by, setBy] = useState<'store' | 'manager'>('store')
  // Reports dates (Dec 17, 2026) replace the 3/6/12-month choice and add the compare period.
  const q = useApi<Report>(`/reports/managers?months=${months}${storeIds.length ? `&storeIds=${storeIds.join(',')}` : ''}${dates ? `&${dates.query}` : ''}`)
  const [open, setOpen] = useState<Row | null>(null)
  const d = q.data
  const rows = d ? (by === 'store' ? d.stores : d.rows) : []
  const a = d?.averages
  const ca = d?.compare?.averages
  const cs = (r: Row) => (by === 'store' ? d?.compare?.stores.find((x) => x.storeId === r.storeId) : undefined)
  const name = (r: Row) =>
    by === 'store' ? (
      <>
        <div className="font-medium">{r.store}</div>
        <div className="text-xs text-ink-muted">{r.manager}</div>
      </>
    ) : (
      <>
        <div className="font-medium">{r.manager}</div>
        <div className="text-xs text-ink-muted">
          {r.store} · {r.current ? `since ${fmtDateLong(r.managingSince)}` : `until ${fmtDateLong(r.to)}`}
        </div>
      </>
    )
  const head = (cols: string[]) => (
    <thead className="text-left text-xs text-ink-muted">
      <tr className="border-b border-line">
        <th className="px-4 py-2 font-medium">{by === 'store' ? 'Store' : 'Manager'}</th>
        {cols.map((c) => (
          <th key={c} className="px-3 py-2 font-medium">
            {c}
          </th>
        ))}
      </tr>
    </thead>
  )
  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Manager report"
        subtitle={`How fast people grow, and how many stay, at each store${dates ? ` · ${dates.names.now}, compared with ${dates.names.before}` : ''}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Segmented
              value={by}
              onChange={setBy}
              options={[
                { value: 'store', label: 'By store' },
                { value: 'manager', label: 'By manager' },
              ]}
            />
            {!dates && <Segmented
              value={months}
              onChange={setMonths}
              options={[
                { value: '3', label: '3 months' },
                { value: '6', label: '6 months' },
                { value: '12', label: '12 months' },
              ]}
            />}
          </div>
        }
      />
      {q.isLoading || !d || !a ? (
        <Loading />
      ) : !rows.length ? (
        <Empty title="Nothing to show" icon="users" />
      ) : (
        <div className="flex flex-col gap-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Tile label="Trainee → Barista" value={days(a.traineeMedianDays)} sub={`median · ${a.graduated} promoted · average ${days(a.traineeAvgDays)}`} was={ca && `${days(ca.traineeMedianDays)} (${ca.graduated} promoted)`} />
            <Tile label="Barista → Animal" value={days(a.toAnimalMedianDays)} sub={`median · ${a.toAnimal} promoted`} was={ca && `${days(ca.toAnimalMedianDays)} (${ca.toAnimal} promoted)`} />
            <Tile label="Turnover, per year" value={pct(a.annualRate)} sub={`${a.left} left of ~${Math.round(a.avgTeam)} people`} was={ca && `${pct(ca.annualRate)} (${ca.left} left)`} />
            <Tile label="New hires lost in 90 days" value={pct(ratio(a.hiresLeftEarly, a.hiresCounted))} sub={`${a.hiresLeftEarly} of ${a.hiresCounted} hired at least 90 days ago`} was={ca && `${pct(ratio(ca.hiresLeftEarly, ca.hiresCounted))} (${ca.hiresLeftEarly} of ${ca.hiresCounted})`} />
          </div>
          {d.recs && <RecsPanel recs={d.recs} period={dates?.names.now ?? `the last ${months} months`} />}
          {d.followThrough && d.followThrough.now.length > 0 && <FollowThroughPanel f={d.followThrough} />}

          <Panel title="Growing people" pad={false}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-sm">
                {head(['Trainee → Barista', 'Barista → Animal', 'Training (Phase I · II)', 'Test retakes', 'Leaders grown', 'Stalled now'])}
                <tbody>
                  {rows.map((r) => (
                    <tr key={`${r.managerId}-${r.storeId}-${r.from}`} className="cursor-pointer border-b border-line last:border-0 hover:bg-sunken" onClick={() => setOpen(r)}>
                      <td className="px-4 py-3">{name(r)}</td>
                      <td className={cx('px-3 py-3', worse(r.trainee.medianDays, a.traineeMedianDays, 1.25) && 'font-medium text-accent')}>
                        {days(r.trainee.medianDays)}
                        {r.trainee.graduated > 0 && <span className="text-xs text-ink-muted"> · {r.trainee.graduated}</span>}
                        {cs(r) && <Was v={days(cs(r)!.trainee.medianDays)} />}
                      </td>
                      <td className={cx('px-3 py-3', worse(r.growth.toAnimalMedianDays, a.toAnimalMedianDays, 1.25) && 'font-medium text-accent')}>
                        {days(r.growth.toAnimalMedianDays)}
                        {r.growth.toAnimal > 0 && <span className="text-xs text-ink-muted"> · {r.growth.toAnimal}</span>}
                        {cs(r) && <Was v={days(cs(r)!.growth.toAnimalMedianDays)} />}
                      </td>
                      <td className="px-3 py-3">
                        {r.growth.phase1MedianDays == null && r.growth.phase2MedianDays == null ? '—' : `${days(r.growth.phase1MedianDays)} · ${days(r.growth.phase2MedianDays)}`}
                        {r.growth.notFit > 0 && <span className="text-xs text-ink-muted"> · {r.growth.notFit} not a fit</span>}
                      </td>
                      <td className={cx('px-3 py-3', worse(ratio(r.growth.retakes, r.growth.testsTaken), ratio(a.retakes, a.testsTaken), 1.5) && 'font-medium text-accent')}>
                        {r.growth.testsTaken ? `${pct(ratio(r.growth.retakes, r.growth.testsTaken))} of ${r.growth.testsTaken}` : '—'}
                      </td>
                      <td className="px-3 py-3">{r.growth.leaders}</td>
                      <td className={cx('px-3 py-3', r.growth.stalledTrainees + r.growth.stalledBaristas >= 3 && 'font-medium text-accent')}>
                        {r.current ? `${r.growth.stalledTrainees} Trainee${r.growth.stalledTrainees === 1 ? '' : 's'} · ${r.growth.stalledBaristas} Barista${r.growth.stalledBaristas === 1 ? '' : 's'}` : '—'}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-sunken text-ink-muted">
                    <td className="px-4 py-3 font-medium">All your stores</td>
                    <td className="px-3 py-3">{days(a.traineeMedianDays)}</td>
                    <td className="px-3 py-3">{days(a.toAnimalMedianDays)}</td>
                    <td className="px-3 py-3" />
                    <td className="px-3 py-3">{a.testsTaken ? pct(ratio(a.retakes, a.testsTaken)) : '—'}</td>
                    <td className="px-3 py-3">{a.leaders}</td>
                    <td className="px-3 py-3" />
                  </tr>
                </tbody>
              </table>
            </div>
          </Panel>

          <Panel title="Keeping people" pad={false}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                {head(['Trainees now', 'Left as Trainee', 'Left', 'New hires lost in 90 days', 'Turnover / year'])}
                <tbody>
                  {rows.map((r) => (
                    <tr key={`${r.managerId}-${r.storeId}-${r.from}`} className="cursor-pointer border-b border-line last:border-0 hover:bg-sunken" onClick={() => setOpen(r)}>
                      <td className="px-4 py-3">{name(r)}</td>
                      <td className="px-3 py-3">{r.current ? `${r.trainee.current}${r.trainee.longestCurrentDays != null ? ` · longest ${r.trainee.longestCurrentDays}d` : ''}` : '—'}</td>
                      <td className="px-3 py-3">{r.trainee.leftAsTrainee}</td>
                      <td className="px-3 py-3">
                        {r.turnover.left}
                        <span className="text-xs text-ink-muted"> of ~{Math.round(r.turnover.avgTeam)}</span>
                        {cs(r) && <Was v={String(cs(r)!.turnover.left)} />}
                      </td>
                      <td className={cx('px-3 py-3', worse(ratio(r.growth.hiresLeftEarly, r.growth.hiresCounted), ratio(a.hiresLeftEarly, a.hiresCounted), 1.25) && 'font-medium text-accent')}>
                        {r.growth.hiresCounted ? `${r.growth.hiresLeftEarly} of ${r.growth.hiresCounted} (${pct(ratio(r.growth.hiresLeftEarly, r.growth.hiresCounted))})` : '—'}
                        {cs(r) && <Was v={cs(r)!.growth.hiresCounted ? `${cs(r)!.growth.hiresLeftEarly} of ${cs(r)!.growth.hiresCounted}` : '—'} />}
                      </td>
                      <td className={cx('px-3 py-3', worse(r.turnover.annualRate, a.annualRate, 1.25) && 'font-medium text-accent')}>
                        {pct(r.turnover.annualRate)}
                        {cs(r) && <Was v={pct(cs(r)!.turnover.annualRate)} />}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-sunken text-ink-muted">
                    <td className="px-4 py-3 font-medium">All your stores</td>
                    <td className="px-3 py-3" />
                    <td className="px-3 py-3" />
                    <td className="px-3 py-3">{a.left}</td>
                    <td className="px-3 py-3">{a.hiresCounted ? `${a.hiresLeftEarly} of ${a.hiresCounted} (${pct(ratio(a.hiresLeftEarly, a.hiresCounted))})` : '—'}</td>
                    <td className="px-3 py-3">{pct(a.annualRate)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Panel>

          <p className="text-sm text-ink-muted">
            Red means more than 25% above the average across your stores (50% for test retakes; 3+ people stalled). Times are medians: Trainee → Barista from hire to first promotion, Barista → Animal from becoming a Barista. Training is the median days for Phase I (first training shift to the evaluation) and Phase II (to Ready for Barista), from the training tracker. Stalled: Trainees past 90 days, Baristas past 6 months in the role. Leaders grown: promotions to Shift Leader or above. New hires lost: of people hired in this period at least 90 days ago, how many left within 90 days. Turnover is people who left ÷ the average team size (not counting the manager), scaled to a year. {by === 'manager' ? 'Each promotion or departure counts for whoever was Store Manager that day.' : 'By store counts the whole period, whoever was manager.'} Click a row for the names.
            {d.noManager.length > 0 && ` No Store Manager on record: ${d.noManager.join(', ')}.`}
          </p>
        </div>
      )}
      {open && <ManagerDetail row={open} title={by === 'store' ? `${open.store} · ${open.manager}` : `${open.manager} · ${open.store}`} onClose={() => setOpen(null)} />}
    </div>
  )
}

function Tile({ label, value, sub, was }: { label: string; value: string; sub: string; was?: string | null }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-4">
      <div className="text-xs text-ink-muted">{label}</div>
      <div className="mt-1 text-2xl font-semibold">{value}</div>
      <div className="mt-0.5 text-xs text-ink-muted">{sub}</div>
      {was && <div className="mt-0.5 text-xs text-ink-muted">was {was}</div>}
    </div>
  )
}

function ManagerDetail({ row: r, title, onClose }: { row: Row; title: string; onClose: () => void }) {
  return (
    <Modal open wide onClose={onClose} title={title}>
      <div className="flex flex-col gap-5 text-sm">
        <p className="text-ink-muted">
          {fmtDateLong(r.from)} – {fmtDateLong(r.to)}
          {r.current ? ` · Store Manager since ${fmtDateLong(r.managingSince)}` : ''}
        </p>
        <section>
          <Eyebrow className="mb-2">Trainees</Eyebrow>
          <p className="mb-2">
            {r.trainee.graduated} promoted, average {days(r.trainee.avgDays)} (median {days(r.trainee.medianDays)}) · {r.trainee.leftAsTrainee} left as a Trainee
            {r.current && ` · ${r.trainee.current} Trainees now`}
          </p>
          {r.trainee.list.length === 0 ? (
            <p className="text-ink-muted">No Trainees in this period.</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {r.trainee.list.map((t) => (
                <li key={t.personId} className="flex flex-wrap items-center gap-2">
                  <Pill status={t.outcome === 'graduated' ? 'success' : t.outcome === 'left' ? 'inert' : 'info'}>{t.outcome === 'graduated' ? 'Promoted' : t.outcome === 'left' ? 'Left' : 'Still a Trainee'}</Pill>
                  <span>
                    <b>{t.name}</b> · {t.days} days
                    <span className="text-ink-muted">
                      {' '}
                      (hired {fmtDateLong(t.start)}
                      {t.end ? `, ${t.outcome === 'graduated' ? `${t.toRole ? ROLE_LABEL[t.toRole as Role] : 'promoted'}` : 'left'} ${fmtDateLong(t.end)}` : ''})
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section>
          <Eyebrow className="mb-2">Growing people</Eyebrow>
          <ul className="flex list-disc flex-col gap-1 pl-5">
            <li>Barista → Animal: {r.growth.toAnimal} promoted{r.growth.toAnimal ? `, median ${days(r.growth.toAnimalMedianDays)}` : ''}</li>
            <li>Leaders grown (to Shift Leader or above): {r.growth.leaders}</li>
            <li>
              Training: Phase I median {days(r.growth.phase1MedianDays)}, Phase II median {days(r.growth.phase2MedianDays)} · {r.growth.testsTaken} tests, {r.growth.retakes} retakes{r.growth.notFit ? ` · ${r.growth.notFit} not a fit` : ''}
            </li>
            {r.current && <li>Stalled now: {r.growth.stalledTrainees} Trainees past 90 days, {r.growth.stalledBaristas} Baristas past 6 months</li>}
            <li>New hires: {r.growth.hires} in this period; {r.growth.hiresLeftEarly} of {r.growth.hiresCounted} counted left within 90 days</li>
          </ul>
        </section>
        <section>
          <Eyebrow className="mb-2">People who left</Eyebrow>
          <p className="mb-2">
            {r.turnover.left} of an average team of {r.turnover.avgTeam} ({pct(r.turnover.rate)} for these days, {pct(r.turnover.annualRate)} per year)
            {r.turnover.left > 0 && ` · ${reasons(r.turnover.byReason)}`}
          </p>
          {r.turnover.leavers.length === 0 ? (
            <p className="text-ink-muted">Nobody left in this period.</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {r.turnover.leavers.map((l) => (
                <li key={l.personId} className="flex flex-wrap items-center gap-2">
                  <Pill status={l.early ? 'accent' : 'neutral'}>{l.reason ? LEFT_REASON_LABEL[l.reason] : 'Reason not recorded'}</Pill>
                  <span>
                    <b>{l.name}</b> · last day {fmtDateLong(l.leftDate)}
                    <span className="text-ink-muted"> · {l.daysEmployed != null ? `${l.daysEmployed} days with us${l.early ? ' (first 90 days)' : ''}` : 'hire date unknown'}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Modal>
  )
}

/** Follow-through over the period (Dec 17, 2026): counts only, never what was written. */
function FollowThroughPanel({ f }: { f: { now: FollowThrough[]; before: FollowThrough[] | null } }) {
  const was = (store: string, k: (x: FollowThrough) => string) => {
    const b = f.before?.find((x) => x.store === store)
    return b ? <Was v={k(b)} /> : null
  }
  const onTime = (x: FollowThrough) => (x.followUpsDone ? `${Math.round((x.followUpsOnTime / x.followUpsDone) * 100)}%` : '—')
  const checks = (x: FollowThrough) => (x.raiseDecided + x.raiseWaited ? `${x.raiseDecided} decided · ${x.raiseWaited} waited` : '—')
  return (
    <Panel title="Follow-through" pad={false}>
      <Table
        head={['Shop', 'Reviews written', 'Raise checks', 'Coaching notes', 'Warnings', 'Follow-ups done', 'On time']}
        rows={f.now.map((x) => [
          x.store,
          <span>{x.reviews}{was(x.store, (b) => String(b.reviews))}</span>,
          <span className={cx(x.raiseWaited >= 3 && x.raiseWaited > x.raiseDecided && 'font-medium text-accent')}>{checks(x)}{was(x.store, checks)}</span>,
          <span>{x.coaching}{was(x.store, (b) => String(b.coaching))}</span>,
          <span>{x.warnings}{was(x.store, (b) => String(b.warnings))}</span>,
          <span>{x.followUpsDone}{was(x.store, (b) => String(b.followUpsDone))}</span>,
          <span className={cx(x.followUpsDone >= 5 && x.followUpsOnTime / x.followUpsDone < 0.6 && 'font-medium text-accent')}>{onTime(x)}{was(x.store, onTime)}</span>,
        ])}
      />
      <Note>Counts only; what was written stays on each person's page. Raise checks: decided (recommended, raised, promoted or ready) or put off with Wait. On time: done by the due date. The store manager's own follow-ups only, not the regional's.</Note>
    </Panel>
  )
}
