import { useState } from 'react'
import { Link } from 'wouter'
import { daysBetween, fmtDate } from '../../../shared/dates'
import {
  CRITICAL_AFTER_SHIFTS,
  PHASE1_TESTS,
  PHASE2_WEEKS,
  SHIFT_GROUPS,
  SHIFT_ITEMS,
  TESTS,
  TOTAL_SHIFTS,
  type TrainingKind,
  type TrainingResult,
  type TrainingStatus,
} from '../../../shared/training'
import { api, useAction, useApi } from '../lib/api'
import { useApp } from '../App'
import { localToday } from '../lib/util'
import { Button, cx, ErrorNote, Eyebrow, Field, Input, Modal, Panel, Pill, Select, Textarea, toast } from '../ui/kit'

/** Training tracker for Trainees (docs/training.md). Progress only: never recipes, study material or test answers. */

interface Entry {
  id: number
  kind: TrainingKind
  item: string
  result: TrainingResult
  date: string
  label: string
  resultLabel: string
  trainer: string | null
  note: string | null
  by: string | null
  canRemove: boolean
}
interface TrainingPayload {
  tracked: boolean
  status: TrainingStatus
  entries: Entry[]
  trainers: { id: number; name: string }[]
}

const weeks = (n: number) => `${n} week${n === 1 ? '' : 's'}`

export function phaseLine(s: TrainingStatus, today = localToday()): string {
  if (s.phase === 'not_fit') return 'Training closed: not a fit'
  if (s.phase === 3) return `Finished training ${fmtDate(s.phase2On!)}: ready for Barista`
  if (s.phase === 2)
    return `Phase II · since ${fmtDate(s.phase1On!)} (${weeks(s.weeksInPhase2 ?? 0)} of ${PHASE2_WEEKS.min}–${PHASE2_WEEKS.max}) · ${s.shiftsSincePhase1 ?? 0} shifts since (critical thinking test after ${CRITICAL_AFTER_SHIFTS.min}–${CRITICAL_AFTER_SHIFTS.max})`
  if (!s.startedOn) return 'Phase I · no training shifts logged yet'
  return `Phase I · ${s.shiftsDone.length} of ${TOTAL_SHIFTS} training shifts · started ${fmtDate(s.startedOn)} (${weeks(Math.floor(daysBetween(s.startedOn, today) / 7))})`
}

export function TrainingPanel({ userId, firstName }: { userId: number; firstName: string }) {
  const q = useApi<TrainingPayload>(`/training/person/${userId}`)
  const [recording, setRecording] = useState(false)
  const { isOwner } = useApp()
  const remove = useAction((id: number) => api(`/training/entry/${id}`, { method: 'DELETE' }))
  if (!q.data?.tracked) return null
  const { status: s, entries } = q.data
  const open = s.phase === 1 || s.phase === 2
  return (
    <Panel
      title="Training"
      actions={
        open && !isOwner ? (
          <Button size="sm" variant="primary" onClick={() => setRecording(true)}>
            Record
          </Button>
        ) : undefined
      }
    >
      <div className="text-[13.5px] font-medium">{phaseLine(s)}</div>
      {s.next.length > 0 && <div className="mt-1 text-[13px] text-muted">Next: {s.next.join(' · ')}</div>}
      {s.flags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {s.flags.map((f) => (
            <Pill key={f} status="warning">
              {f}
            </Pill>
          ))}
        </div>
      )}

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <div className="mb-1 text-[12px] font-medium uppercase tracking-wide text-faint">Phase I training shifts</div>
          {SHIFT_GROUPS.map((g) => (
            <div key={g.key} className="flex items-center justify-between py-0.5 text-[13px]">
              <span>{g.label}</span>
              <span className="flex gap-1">
                {SHIFT_ITEMS.filter((x) => x.group === g.key).map((x) => (
                  <span key={x.item} title={x.label} className={cx('inline-block h-2.5 w-2.5 rounded-full border', s.shiftsDone.includes(x.item) ? 'border-[var(--status-success)] bg-[var(--status-success)]' : 'border-line')} />
                ))}
              </span>
            </div>
          ))}
        </div>
        <div>
          <div className="mb-1 text-[12px] font-medium uppercase tracking-wide text-faint">Tests</div>
          {TESTS.map((t) => (
            <div key={t.item} className="flex items-center justify-between py-0.5 text-[13px]">
              <span>{t.label}</span>
              <span className={s.testsPassed.includes(t.item) ? 'text-[var(--status-success)]' : 'text-faint'}>
                {s.testsPassed.includes(t.item) ? 'Passed' : s.retakes[t.item] ? `Retake ×${s.retakes[t.item]}` : '—'}
              </span>
            </div>
          ))}
        </div>
      </div>

      {entries.length > 0 && (
        <div className="mt-3 flex flex-col border-t border-line pt-2">
          {entries.map((e) => (
            <div key={e.id} className="flex items-start justify-between gap-3 py-1.5 text-[13px]">
              <div className="min-w-0">
                <span className="tabular-nums text-muted">{fmtDate(e.date)}</span> · {e.label}
                {e.kind !== 'shift' && <span className={cx('font-medium', ['passed', 'ready'].includes(e.result) ? 'text-[var(--status-success)]' : 'text-accent')}> · {e.resultLabel}</span>}
                {e.trainer && <span className="text-muted"> · with {e.trainer}</span>}
                {e.note && <div className="text-[12.5px] text-muted">“{e.note}”</div>}
                {e.by && <div className="text-[11.5px] text-faint">Recorded by {e.by}</div>}
              </div>
              {e.canRemove && (
                <button type="button" className="shrink-0 cursor-pointer text-[12px] text-faint hover:underline" onClick={() => remove.mutate(e.id, { onSuccess: () => toast('Entry removed.') })}>
                  Remove
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      <ErrorNote error={remove.error} />
      <p className="mt-2 text-[11.5px] text-faint">Progress only. What to teach and the tests live in the training packet.</p>
      {recording && <RecordModal userId={userId} firstName={firstName} d={q.data} onClose={() => setRecording(false)} />}
    </Panel>
  )
}

type Choice = { value: string; label: string; kind: TrainingKind; item: string; results: TrainingResult[] }

/** What can be recorded next, in the packet's order. The server checks again. */
function choices(s: TrainingStatus): Choice[] {
  const out: Choice[] = []
  if (s.phase === 1) {
    const doneGroup = (g: string) => SHIFT_ITEMS.filter((x) => x.group === g).every((x) => s.shiftsDone.includes(x.item))
    const csReady = doneGroup('hot_bar') && doneGroup('middle') // customer service shifts come last
    for (const x of SHIFT_ITEMS) if (!s.shiftsDone.includes(x.item) && (x.group !== 'customer_service' || csReady)) out.push({ value: `shift:${x.item}`, label: `${x.label} training shift`, kind: 'shift', item: x.item, results: ['done'] })
    for (const t of TESTS) {
      if (s.testsPassed.includes(t.item) || t.item === 'critical_thinking') continue
      const ready = t.item === 'comprehensive' ? s.shiftsDone.length === TOTAL_SHIFTS : doneGroup(t.item)
      if (ready) out.push({ value: `test:${t.item}`, label: t.label, kind: 'test', item: t.item, results: ['passed', 'retake'] })
    }
    if (s.shiftsDone.length === TOTAL_SHIFTS && PHASE1_TESTS.every((t) => s.testsPassed.includes(t))) out.push({ value: 'phase1', label: 'Phase I evaluation', kind: 'phase1', item: 'phase1', results: ['passed', 'not_yet'] })
  }
  if (s.phase === 2) {
    if (!s.testsPassed.includes('critical_thinking')) out.push({ value: 'test:critical_thinking', label: 'Critical thinking test', kind: 'test', item: 'critical_thinking', results: ['passed', 'retake'] })
    out.push({ value: 'phase2', label: 'Phase II decision', kind: 'phase2', item: 'phase2', results: s.testsPassed.includes('critical_thinking') ? ['ready', 'not_fit'] : ['not_fit'] })
  }
  return out
}

const RESULT_TEXT: Record<TrainingResult, string> = { done: 'Done', passed: 'Passed', retake: 'Retake', not_yet: 'Not yet', ready: 'Ready for Barista', not_fit: 'Not a fit' }

function RecordModal({ userId, firstName, d, onClose }: { userId: number; firstName: string; d: TrainingPayload; onClose: () => void }) {
  const opts = choices(d.status)
  const [value, setValue] = useState(opts[0]?.value ?? '')
  const c = opts.find((o) => o.value === value)
  const [result, setResult] = useState<TrainingResult>(c?.results[0] ?? 'done')
  const [date, setDate] = useState(localToday())
  const [trainerId, setTrainerId] = useState(0)
  const [note, setNote] = useState('')
  const pick = (v: string) => (setValue(v), setResult(opts.find((o) => o.value === v)?.results[0] ?? 'done'))
  const save = useAction(() => api(`/training/person/${userId}`, { body: { kind: c!.kind, item: c!.item, result, date, trainerId: trainerId || null, note } }))
  return (
    <Modal
      open
      onClose={onClose}
      title={`Record training for ${firstName}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!c} loading={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => (toast(result === 'ready' ? `Saved. ${firstName}'s raise check is open now.` : 'Saved.'), onClose()) })}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="What">
          <Select value={value} onChange={(e) => pick(e.target.value)}>
            {opts.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
        {c && c.results.length > 1 && (
          <Field label="Result">
            <Select value={result} onChange={(e) => setResult(e.target.value as TrainingResult)}>
              {c.results.map((r) => (
                <option key={r} value={r}>
                  {RESULT_TEXT[r]}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Date">
            <Input type="date" value={date} max={localToday()} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Trainer (optional)">
            <Select value={trainerId} onChange={(e) => setTrainerId(Number(e.target.value))}>
              <option value={0}>—</option>
              {d.trainers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label={result === 'not_fit' ? 'Why? (required)' : 'Note (optional)'} hint="How it went. Never test answers.">
          <Textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {result === 'ready' && <p className="text-[12.5px] text-muted">This opens {firstName}'s raise check now so you can recommend the promotion to Barista. Your regional approves it as usual.</p>}
        {result === 'not_fit' && <p className="text-[12.5px] text-muted">Adds a follow-up to talk it over with your regional manager. Crew doesn't change anything else.</p>}
        <ErrorNote error={save.error} />
      </div>
    </Modal>
  )
}

/** Dashboard: Trainees in training and what's next. */
export function TrainingSection({ storeId }: { storeId: number }) {
  const q = useApi<{ userId: number; name: string; status: TrainingStatus }[]>(`/training/store/${storeId}`)
  if (!q.data?.length) return null
  return (
    <div className="flex flex-col gap-2">
      <Eyebrow>
        Training<span className="ml-1.5 tabular-nums text-muted">{q.data.length}</span>
      </Eyebrow>
      {q.data.map((t) => (
        <Link key={t.userId} href={`/team/${t.userId}`} className="block rounded-lg border border-line px-3 py-2 hover:bg-[var(--surface-hover,transparent)]">
          <div className="flex items-center justify-between gap-2 text-[13.5px]">
            <span className="font-medium">{t.name}</span>
            {t.status.flags.length > 0 && <Pill status="warning">{t.status.flags[0]}</Pill>}
          </div>
          <div className="text-[12.5px] text-muted">{phaseLine(t.status)}</div>
          {t.status.next.length > 0 && <div className="text-[12.5px] text-muted">Next: {t.status.next.join(' · ')}</div>}
        </Link>
      ))}
    </div>
  )
}
