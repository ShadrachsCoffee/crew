// Monthly shop evaluations (docs/shop-evaluations.md, Dec 21, 2026). Regional managers and admins see which shops are
// due this month, print the sheet, and enter the results; store managers read their own shop's. Rules in
// shared/evaluations.ts.
import { useMemo, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useRoute } from 'wouter'
import { fmtDate, fmtDateLong, fmtMinutesOfDay } from '../../../shared/dates'
import { EVAL_CATEGORIES, EVAL_ITEMS, FINE_LABEL, carScore, fmtCarTime, parseCarTime, scoreEval, type EvalCategory, type EvalResult, type FineKind, type Scores } from '../../../shared/evaluations'
import { useApp } from '../App'
import { api, useApi } from '../lib/api'
import { localToday } from '../lib/util'
import { Button, Checkbox, cx, Empty, ErrorNote, Field, Input, Loading, PageHeader, Panel, Pill, Select, Textarea, toast } from '../ui/kit'
import { LetterBadge } from './ShopGrades'

export interface EvalSummary {
  id: number
  storeId: number
  store: string
  visitDate: string
  letter: 'A' | 'B' | 'C' | 'F' | null
  average: number | null
  categories: { key: EvalCategory; average: number | null; grade: number | null }[]
  ones: number
  fines: number
  announced: boolean
  evaluator: string
}
export interface ListData {
  canEvaluate: boolean
  today: string
  due: { storeId: number; store: string; doneThisMonth: boolean; dueDate: string; missedLastMonth: boolean; last: { id: number; date: string; letter: string | null } | null }[]
  evals: EvalSummary[]
}
export interface EvalFull {
  id: number
  storeId: number
  store: string
  visitDate: string
  visitMin: number | null
  announced: boolean
  evaluator: string
  managerOnDutyId: number | null
  managerOnDuty: string | null
  managerOnDutyName: string | null
  carsInLine: number | null
  carSeconds: number[]
  scores: Scores
  stars: string[]
  itemNotes: Record<string, string>
  fines: { kind: FineKind; count: number }[]
  doingWell: string | null
  mustImprove: string | null
  improveBy: string | null
  notes: string | null
  letter: 'A' | 'B' | 'C' | 'F' | null
  average: number | null
  result: EvalResult
  finePoints: Record<FineKind, number>
  followUps: { id: number; note: string; dueDate: string; done: boolean }[]
  canEdit: boolean
}

const SHORT: Record<EvalCategory, string> = { linebusting: 'Linebusting', hustle: 'Hustle', culture: 'Culture', health: 'Health', outside: 'Outside' }

/** A category's 1–5 grade, as the owner's bonus program grades it. */
export function GradeDot({ grade }: { grade: number | null }) {
  if (grade == null) return <span className="text-faint">—</span>
  const status = grade >= 4 ? 'success' : grade === 3 ? 'warning' : 'accent'
  return (
    <span className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[13px] font-semibold tabular-nums" style={{ color: status === 'accent' ? 'var(--accent)' : `var(--status-${status})`, background: `color-mix(in srgb, ${status === 'accent' ? 'var(--accent)' : `var(--status-${status})`} calc(var(--status-tint) * 100%), transparent)` }}>
      {grade}
    </span>
  )
}

export function EvaluationsPage() {
  const q = useApi<ListData>('/evaluations')
  const [, navigate] = useLocation()
  const { isOverseer, isOwner } = useApp()
  const d = q.data
  const todo = d?.due.filter((x) => !x.doneThisMonth) ?? []
  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Shop evaluations"
        // Shop bonus left the regional's menu for the owner's (Dec 21, 2026); regionals open the score cards from here.
        actions={isOverseer && <Button onClick={() => navigate('/bonus')}>Shop bonus</Button>}
        subtitle={isOwner ? 'Drop in on any shop, any time: print the sheet, walk the shop, then enter the scores. The regionals visit every shop each month.' : d?.canEvaluate ? `One visit per shop every month. ${todo.length ? `${todo.length} to do by ${fmtDate(todo[0].dueDate, true)}.` : 'All done this month.'}` : 'Your regional manager visits every month and scores the shop. Items scored 1 come to you as follow-ups.'}
      />
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : !d ? (
        <Loading />
      ) : (
        <div className="flex flex-col gap-5">
          {d.canEvaluate && (
            <Panel title="This month" pad={false} actions={<span className="text-[12px] text-muted">Print the sheet, walk the shop, then enter the scores</span>}>
              {[...d.due].sort((a, b) => Number(a.doneThisMonth) - Number(b.doneThisMonth) || a.store.localeCompare(b.store)).map((x) => (
                <div key={x.storeId} className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3 last:border-0">
                  <div className="min-w-[160px] flex-1">
                    <div className="text-[14px] font-medium">{x.store}</div>
                    <div className="text-[12px] text-muted">{x.last ? `Last visit ${fmtDate(x.last.date, true)}` : 'Not evaluated in Crew yet'}</div>
                  </div>
                  {x.doneThisMonth ? <Pill status="success">Done this month</Pill> : <Pill status="warning">Due {fmtDate(x.dueDate)}</Pill>}
                  {x.missedLastMonth && <Pill status="accent">Missed last month</Pill>}
                  {x.last && <LetterBadge letter={x.last.letter as 'A'} />}
                  <div className="flex gap-2">
                    <Button size="sm" icon="print" onClick={() => navigate(`/print/evaluation?store=${x.storeId}`)}>
                      Print sheet
                    </Button>
                    <Button size="sm" variant={x.doneThisMonth ? 'secondary' : 'primary'} onClick={() => navigate(`/evaluations/new?store=${x.storeId}`)}>
                      Enter results
                    </Button>
                  </div>
                </div>
              ))}
            </Panel>
          )}
          <Panel title={d.canEvaluate ? 'Evaluations' : 'Your shop’s evaluations'} pad={false}>
            {d.evals.length ? <EvalTable evals={d.evals} showStore={d.canEvaluate} /> : <Empty title="No evaluations yet" icon="store" />}
          </Panel>
        </div>
      )}
    </div>
  )
}

export function EvalTable({ evals, showStore }: { evals: EvalSummary[]; showStore: boolean }) {
  const [, navigate] = useLocation()
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-[13px]">
        <thead>
          <tr className="border-b border-line text-[11px] font-medium uppercase tracking-wide text-faint">
            <th className="px-4 py-2.5">Visit</th>
            {showStore && <th className="px-2 py-2.5">Shop</th>}
            <th className="px-2 py-2.5 text-center">Grade</th>
            {EVAL_CATEGORIES.map((c) => (
              <th key={c.key} className="px-2 py-2.5 text-center" title={c.bonus ? c.what : `${c.what}`}>
                {SHORT[c.key]}
              </th>
            ))}
            <th className="px-2 py-2.5 text-center">1s</th>
            <th className="px-2 py-2.5 text-center">Fines</th>
            <th className="px-4 py-2.5">By</th>
          </tr>
        </thead>
        <tbody>
          {evals.map((e) => (
            <tr key={e.id} onClick={() => navigate(`/evaluations/${e.id}`)} className="cursor-pointer border-b border-line last:border-0 hover:bg-hover">
              <td className="px-4 py-2.5">
                {fmtDate(e.visitDate, true)}
                <span className="block text-[11.5px] text-muted">{e.announced ? 'Announced' : 'Unannounced'}</span>
              </td>
              {showStore && <td className="px-2 py-2.5 font-medium">{e.store}</td>}
              <td className="px-2 py-2.5 text-center">
                <LetterBadge letter={e.letter} />
                <span className="block text-[11px] tabular-nums text-muted">{e.average ?? '—'}</span>
              </td>
              {EVAL_CATEGORIES.map((c) => (
                <td key={c.key} className="px-2 py-2.5 text-center">
                  <GradeDot grade={e.categories.find((x) => x.key === c.key)?.grade ?? null} />
                </td>
              ))}
              <td className={cx('px-2 py-2.5 text-center tabular-nums', e.ones > 0 && 'font-semibold text-accent')}>{e.ones || '—'}</td>
              <td className={cx('px-2 py-2.5 text-center tabular-nums', e.fines > 0 && 'font-semibold text-accent')}>{e.fines || '—'}</td>
              <td className="px-4 py-2.5 text-muted">{e.evaluator}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Entering (or correcting) the results
// ---------------------------------------------------------------------------

interface SheetData {
  store: { id: number; name: string }
  date: string
  manager: { id: number; name: string } | null
  leaders: { id: number; name: string; role: string | null }[]
  shifts: { name: string; role: string | null; startMin: number; endMin: number; positions: string[] }[]
  lastVisit: { id: number; date: string; letter: string | null; low: { key: string; label: string; score: number; note: string | null }[] } | null
  openFollowUps: { id: number; note: string; dueDate: string }[]
}

function ScorePicker({ value, onChange, star, starred, onStar }: { value: number | null | undefined; onChange: (v: number | null | undefined) => void; star?: boolean; starred: boolean; onStar: (v: boolean) => void }) {
  return (
    <div className="flex items-center gap-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => onChange(value === n ? undefined : n)}
          className={cx('h-8 w-8 cursor-pointer rounded-lg border text-[13.5px] font-semibold tabular-nums transition-colors', value === n ? (n === 1 ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-ink bg-ink text-surface') : 'border-line bg-surface text-muted hover:text-ink')}
          aria-pressed={value === n}
        >
          {n}
        </button>
      ))}
      <button type="button" onClick={() => onChange(value === null ? undefined : null)} className={cx('h-8 cursor-pointer rounded-lg border px-2 text-[12px] font-medium transition-colors', value === null ? 'border-ink bg-ink text-surface' : 'border-line bg-surface text-muted hover:text-ink')}>
        N/A
      </button>
      {!star && <span className="h-8 w-8" aria-hidden />}
      {star && (
        <button type="button" disabled={value !== 5} onClick={() => onStar(!starred)} title="A 5 that was amazing" className={cx('h-8 w-8 rounded-lg text-[16px] transition-colors', value !== 5 ? 'cursor-not-allowed text-faint opacity-40' : starred ? 'cursor-pointer text-[var(--status-warning)]' : 'cursor-pointer text-muted hover:text-ink')}>
          {starred ? '★' : '☆'}
        </button>
      )}
    </div>
  )
}

export function EvaluationFormPage() {
  const [, params] = useRoute('/evaluations/:id/edit')
  const editId = params?.id ? Number(params.id) : null
  const existing = useApi<EvalFull>(editId ? `/evaluations/${editId}` : null)
  const storeId = editId ? existing.data?.storeId : Number(new URLSearchParams(location.search).get('store'))
  if (editId && !existing.data) return existing.error ? <ErrorNote error={existing.error} /> : <Loading />
  if (!storeId) return <Empty title="Pick a shop on Shop evaluations" icon="store" />
  return <EvalForm storeId={storeId} existing={existing.data ?? null} />
}

function EvalForm({ storeId, existing }: { storeId: number; existing: EvalFull | null }) {
  const [, navigate] = useLocation()
  const qc = useQueryClient()
  const [visitDate, setVisitDate] = useState(existing?.visitDate ?? localToday())
  const sheet = useApi<SheetData>(`/evaluations/sheet?storeId=${storeId}&date=${visitDate}`)
  const [visitTime, setVisitTime] = useState(existing?.visitMin != null ? `${String(Math.floor(existing.visitMin / 60)).padStart(2, '0')}:${String(existing.visitMin % 60).padStart(2, '0')}` : '')
  const [announced, setAnnounced] = useState(existing?.announced ?? false)
  const [mod, setMod] = useState<string>(existing?.managerOnDutyId ? String(existing.managerOnDutyId) : existing?.managerOnDuty ? 'other' : '')
  const [modOther, setModOther] = useState(existing?.managerOnDutyId ? '' : (existing?.managerOnDuty ?? ''))
  const [cars, setCars] = useState(existing?.carsInLine != null ? String(existing.carsInLine) : '')
  const [times, setTimes] = useState<string[]>(() => {
    const t = (existing?.carSeconds ?? []).map(fmtCarTime)
    return [t[0] ?? '', t[1] ?? '', t[2] ?? '']
  })
  const [scores, setScores] = useState<Record<string, number | null | undefined>>(existing?.scores ?? {})
  const [stars, setStars] = useState<string[]>(existing?.stars ?? [])
  const [notes, setNotes] = useState<Record<string, string>>(existing?.itemNotes ?? {})
  const [fines, setFines] = useState<Record<FineKind, number>>(() => ({ phone: existing?.fines.find((f) => f.kind === 'phone')?.count ?? 0, dress: existing?.fines.find((f) => f.kind === 'dress')?.count ?? 0 }))
  const [doingWell, setDoingWell] = useState(existing?.doingWell ?? '')
  const [mustImprove, setMustImprove] = useState(existing?.mustImprove ?? '')
  const [improveBy, setImproveBy] = useState(existing?.improveBy ?? '')
  const [extra, setExtra] = useState(existing?.notes ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<unknown>(null)

  const secs = times.map(parseCarTime).filter((x): x is number => x != null)
  const avgSecs = secs.length ? secs.reduce((a, b) => a + b, 0) / secs.length : null
  const suggested = avgSecs == null ? null : carScore(avgSecs)
  const clean: Scores = useMemo(() => Object.fromEntries(Object.entries(scores).filter(([, v]) => v !== undefined)) as Scores, [scores])
  const result = scoreEval(clean, stars)
  const set = (k: string, v: number | null | undefined) => {
    setScores((s) => ({ ...s, [k]: v }))
    if (v !== 5) setStars((x) => x.filter((y) => y !== k))
  }

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      const [h, m] = visitTime.split(':').map(Number)
      const body = {
        storeId,
        visitDate,
        visitMin: visitTime ? h * 60 + m : null,
        announced,
        managerOnDutyId: mod && mod !== 'other' ? Number(mod) : null,
        managerOnDuty: mod === 'other' ? modOther : null,
        carsInLine: cars === '' ? null : Number(cars),
        carSeconds: secs,
        scores: clean,
        stars,
        itemNotes: notes,
        fines: (Object.keys(fines) as FineKind[]).filter((k) => fines[k] > 0).map((k) => ({ kind: k, count: fines[k] })),
        doingWell,
        mustImprove,
        improveBy: improveBy || null,
        notes: extra,
      }
      const r = await api<{ id: number; followUps: number }>(existing ? `/evaluations/${existing.id}` : '/evaluations', { method: existing ? 'PUT' : 'POST', body })
      toast(r.followUps ? `Saved. ${r.followUps} follow-up${r.followUps === 1 ? '' : 's'} sent to the store manager.` : 'Saved.')
      await qc.invalidateQueries()
      navigate(`/evaluations/${r.id}`)
    } catch (e) {
      setError(e)
      setSaving(false)
    }
  }

  const s = sheet.data
  return (
    <div className="animate-fade-in">
      <PageHeader title={`${existing ? 'Correct' : 'Enter'} evaluation${s ? ` · ${s.store.name}` : ''}`} subtitle="Score each item 1 to 5 (1 Fail, 2 Weak, 3 Average, 4 Good, 5 Great), or N/A if you didn't see it. A star marks a 5 that was amazing." />
      <div className="flex flex-col gap-4">
        <Panel title="The visit">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Date">
              <Input type="date" value={visitDate} max={localToday()} onChange={(e) => setVisitDate(e.target.value)} />
            </Field>
            <Field label="Time" hint="Optional">
              <Input type="time" value={visitTime} onChange={(e) => setVisitTime(e.target.value)} />
            </Field>
            <Field label="Manager on duty">
              <Select value={mod} onChange={(e) => setMod(e.target.value)}>
                <option value="">Not recorded</option>
                {s?.leaders.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
                <option value="other">Someone else…</option>
              </Select>
              {mod === 'other' && <Input className="mt-2" placeholder="Name" value={modOther} onChange={(e) => setModOther(e.target.value)} />}
            </Field>
            <Field label="Visit">
              <div className="flex h-10 items-center">
                <Checkbox checked={announced} onChange={setAnnounced} label="Announced ahead" />
              </div>
            </Field>
          </div>
          {s?.lastVisit && s.lastVisit.low.length > 0 && (
            <p className="mt-3 text-[12.5px] text-muted">
              Check again from {fmtDate(s.lastVisit.date, true)}: {s.lastVisit.low.map((l) => `${l.label} (${l.score})`).join(', ')}.
            </p>
          )}
        </Panel>

        <Panel title="Timed cars">
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Cars in line when you arrived">
              <Input inputMode="numeric" value={cars} onChange={(e) => setCars(e.target.value.replace(/\D/g, ''))} />
            </Field>
            {times.map((t, i) => (
              <Field key={i} label={`Car ${i + 1}: order to window`} hint="m:ss">
                <Input inputMode="decimal" placeholder="3:45" value={t} onChange={(e) => setTimes((x) => x.map((y, j) => (j === i ? e.target.value : y)))} />
              </Field>
            ))}
          </div>
          {avgSecs != null && (
            <p className="mt-2 text-[12.5px] text-muted">
              Average {fmtCarTime(avgSecs)} a car: a <b>{suggested}</b> for Time in line.{' '}
              {scores.time_in_line !== suggested && (
                <button type="button" className="cursor-pointer font-medium text-accent" onClick={() => set('time_in_line', suggested)}>
                  Use it
                </button>
              )}
            </p>
          )}
        </Panel>

        {EVAL_CATEGORIES.map((c) => {
          const cat = result.categories.find((x) => x.key === c.key)!
          return (
            <Panel
              key={c.key}
              title={
                <span className="flex items-center gap-2">
                  {c.label}
                  {!c.bonus && <span className="text-[11.5px] font-normal text-muted">not part of the bonus</span>}
                </span>
              }
              actions={<span className="flex items-center gap-2 text-[12px] text-muted">{cat.average != null ? <>average {cat.average} <GradeDot grade={cat.grade} /></> : 'not scored yet'}</span>}
              pad={false}
            >
              {EVAL_ITEMS.filter((i) => i.category === c.key).map((i) => (
                <div key={i.key} className="border-b border-line px-4 py-3 last:border-0">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-[220px] flex-1">
                      <div className="text-[14px] font-medium">{i.label}</div>
                      <div className="mt-0.5 text-[12px] text-muted">
                        <b>1</b> {i.one} · <b>3</b> {i.three} · <b>5</b> {i.five}
                      </div>
                    </div>
                    <ScorePicker value={scores[i.key]} onChange={(v) => set(i.key, v)} star={i.star} starred={stars.includes(i.key)} onStar={(v) => setStars((x) => (v ? [...x, i.key] : x.filter((y) => y !== i.key)))} />
                  </div>
                  {(scores[i.key] != null && (scores[i.key] as number) <= 2) || notes[i.key] ? (
                    <Input className="mt-2" placeholder={scores[i.key] === 1 ? 'What you saw (goes on the follow-up)' : 'Note'} value={notes[i.key] ?? ''} onChange={(e) => setNotes((n) => ({ ...n, [i.key]: e.target.value }))} />
                  ) : null}
                </div>
              ))}
            </Panel>
          )
        })}

        <Panel title="Fines seen during the visit">
          <div className="flex flex-wrap gap-6">
            {(Object.keys(FINE_LABEL) as FineKind[]).map((k) => (
              <Field key={k} label={FINE_LABEL[k]}>
                <div className="flex items-center gap-2">
                  <Button size="sm" onClick={() => setFines((f) => ({ ...f, [k]: Math.max(0, f[k] - 1) }))}>
                    −
                  </Button>
                  <span className="w-6 text-center text-[15px] font-semibold tabular-nums">{fines[k]}</span>
                  <Button size="sm" onClick={() => setFines((f) => ({ ...f, [k]: f[k] + 1 }))}>
                    +
                  </Button>
                </div>
              </Field>
            ))}
          </div>
          <p className="mt-2 text-[12px] text-muted">Each comes off the whole shop's monthly bonus score. Complaints not won back are tracked separately.</p>
        </Panel>

        <Panel title="Wrap-up">
          <div className="grid gap-3 lg:grid-cols-2">
            <Field label="What this shop is doing well">
              <Textarea rows={3} value={doingWell} onChange={(e) => setDoingWell(e.target.value)} />
            </Field>
            <Field label="What must improve">
              <Textarea rows={3} value={mustImprove} onChange={(e) => setMustImprove(e.target.value)} />
            </Field>
            <Field label="By when">
              <Input type="date" value={improveBy} min={visitDate} onChange={(e) => setImproveBy(e.target.value)} />
            </Field>
            <Field label="Notes">
              <Textarea rows={3} value={extra} onChange={(e) => setExtra(e.target.value)} />
            </Field>
          </div>
        </Panel>
        <ErrorNote error={error} />
      </div>

      <div className="sticky bottom-0 z-20 mt-4 rounded-xl border border-line bg-surface/95 px-4 py-3 shadow-sm backdrop-blur">
        <div className="flex flex-wrap items-center gap-3">
          <LetterBadge letter={result.letter} size="md" />
          <span className="text-[13px] text-muted">
            {result.scored ? `${result.scored} items · average ${result.average}` : 'Nothing scored yet'}
            {result.ones.length > 0 && <span className="font-medium text-accent"> · {result.ones.length} scored 1 (follow-up for the store manager)</span>}
          </span>
          <div className="flex-1" />
          <Button onClick={() => history.back()}>Cancel</Button>
          <Button variant="primary" loading={saving} disabled={!result.scored} onClick={save}>
            {existing ? 'Save changes' : 'Save evaluation'}
          </Button>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// One evaluation
// ---------------------------------------------------------------------------

export function EvaluationPage() {
  const [, params] = useRoute('/evaluations/:id')
  const q = useApi<EvalFull>(`/evaluations/${params?.id}`)
  const [, navigate] = useLocation()
  const { isOverseer } = useApp()
  const e = q.data
  if (q.error) return <ErrorNote error={q.error} />
  if (!e) return <Loading />
  const fineTotal = e.fines.reduce((a, f) => a + f.count, 0)
  return (
    <div className="animate-fade-in">
      <PageHeader
        title={`${e.store} · ${fmtDateLong(e.visitDate)}`}
        subtitle={`${e.announced ? 'Announced' : 'Unannounced'} visit${e.visitMin != null ? ` at ${fmtMinutesOfDay(e.visitMin)}` : ''} by ${e.evaluator}${e.managerOnDutyName ? ` · manager on duty ${e.managerOnDutyName}` : ''}`}
        actions={
          <div className="flex gap-2">
            <Button icon="print" onClick={() => navigate(`/print/evaluation/${e.id}`)}>
              Print
            </Button>
            {e.canEdit && (
              <Button onClick={() => navigate(`/evaluations/${e.id}/edit`)} variant="primary">
                Correct it
              </Button>
            )}
          </div>
        }
      />
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="flex flex-col items-start gap-1 rounded-xl border bg-surface p-4">
            <span className="text-[11px] font-medium uppercase tracking-wide text-faint">Grade</span>
            <LetterBadge letter={e.letter} size="md" />
            <span className="text-[12px] text-muted">
              average {e.average} · {e.result.scored} items
            </span>
          </div>
          {EVAL_CATEGORIES.map((c) => {
            const x = e.result.categories.find((y) => y.key === c.key)!
            return (
              <div key={c.key} className="flex flex-col items-start gap-1 rounded-xl border bg-surface p-4" title={c.what}>
                <span className="text-[11px] font-medium uppercase tracking-wide text-faint">{c.label}</span>
                <GradeDot grade={x.grade} />
                <span className="text-[12px] text-muted">{x.average != null ? `average ${x.average}` : 'not scored'}{!c.bonus ? ' · not in bonus' : ''}</span>
              </div>
            )
          })}
        </div>

        {(e.carSeconds.length > 0 || e.carsInLine != null || fineTotal > 0) && (
          <Panel>
            <div className="flex flex-wrap gap-x-8 gap-y-2 text-[13.5px]">
              {e.carsInLine != null && (
                <span>
                  <b>{e.carsInLine}</b> cars in line on arrival
                </span>
              )}
              {e.carSeconds.length > 0 && (
                <span>
                  Timed cars: <b>{e.carSeconds.map(fmtCarTime).join(', ')}</b> (average {fmtCarTime(e.carSeconds.reduce((a, b) => a + b, 0) / e.carSeconds.length)})
                </span>
              )}
              {e.fines.map((f) => (
                <span key={f.kind} className="font-medium text-accent">
                  {f.count} × {FINE_LABEL[f.kind]} fine ({f.count * (e.finePoints[f.kind] ?? 0)} points off the bonus)
                </span>
              ))}
            </div>
          </Panel>
        )}

        {EVAL_CATEGORIES.map((c) => (
          <Panel key={c.key} title={c.label} pad={false}>
            {EVAL_ITEMS.filter((i) => i.category === c.key).map((i) => {
              const v = e.scores[i.key]
              return (
                <div key={i.key} className="flex flex-wrap items-baseline gap-3 border-b border-line px-4 py-2.5 last:border-0">
                  <span className={cx('w-10 text-[15px] font-semibold tabular-nums', v === 1 && 'text-accent', v == null && 'text-faint')}>
                    {v ?? (i.key in e.scores ? 'N/A' : '—')}
                    {e.stars.includes(i.key) && <span className="text-[var(--status-warning)]"> ★</span>}
                  </span>
                  <span className="flex-1 text-[13.5px]">
                    {i.label}
                    {e.itemNotes[i.key] && <span className="block text-[12.5px] text-muted">{e.itemNotes[i.key]}</span>}
                  </span>
                </div>
              )
            })}
          </Panel>
        ))}

        {(e.doingWell || e.mustImprove || e.notes) && (
          <Panel title="Wrap-up">
            <dl className="grid gap-3 text-[13.5px] lg:grid-cols-2">
              {e.doingWell && <Block label="Doing well">{e.doingWell}</Block>}
              {e.mustImprove && <Block label={`Must improve${e.improveBy ? `, by ${fmtDate(e.improveBy, true)}` : ''}`}>{e.mustImprove}</Block>}
              {e.notes && <Block label="Notes">{e.notes}</Block>}
            </dl>
          </Panel>
        )}

        {e.followUps.length > 0 && (
          <Panel title="Follow-ups for the store manager" pad={false}>
            {e.followUps.map((f) => (
              <div key={f.id} className="flex items-start gap-3 border-b border-line px-4 py-2.5 text-[13.5px] last:border-0">
                <Pill status={f.done ? 'success' : f.dueDate < localToday() ? 'accent' : 'warning'}>{f.done ? 'Done' : f.dueDate < localToday() ? 'Overdue' : `Due ${fmtDate(f.dueDate)}`}</Pill>
                <span className="flex-1">{f.note}</span>
              </div>
            ))}
          </Panel>
        )}
        <Link href="/evaluations" className="text-[13px] text-muted hover:text-ink">
          ← {isOverseer ? 'Shop evaluations' : 'All evaluations'}
        </Link>
      </div>
    </div>
  )
}

function Block({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-[11px] font-medium uppercase tracking-wide text-faint">{label}</dt>
      <dd className="mt-1 whitespace-pre-wrap">{children}</dd>
    </div>
  )
}

