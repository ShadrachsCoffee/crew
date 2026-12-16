import { useState } from 'react'
import type { DayVerse } from '../../../shared/verses'
import { MAX_REFERENCE, MAX_VERSE_TEXT } from '../../../shared/verses'
import { addDays, fmtDate, weekdayIndex } from '../../../shared/dates'
import { api, useAction, useApi } from '../lib/api'
import { localToday } from '../lib/util'
import { Button, ErrorNote, Field, Icon, Input, Loading, Modal, Panel, Pill, Textarea, toast } from '../ui/kit'

/** Verse of the day (shared/verses.ts): KJV, the same for every shop. */

export interface VersePayload {
  hidden: boolean
  verses: Record<string, DayVerse>
}

export const useVerses = (from: string, to: string = from) => useApi<VersePayload>(`/verses?from=${from}&to=${to}`)

function useHide() {
  return useAction((hidden: boolean) => api('/verses/hidden', { method: 'PUT', body: { hidden } }))
}

/** Dashboards: today's verse, with Hide. When hidden, a small link to show it again. */
export function VerseCard() {
  const today = localToday()
  const q = useVerses(today)
  const hide = useHide()
  const v = q.data?.verses[today]
  if (!q.data || !v) return null
  if (q.data.hidden)
    return (
      <div className="mb-4 text-right">
        <button type="button" className="cursor-pointer text-[12px] text-faint hover:underline" onClick={() => hide.mutate(false)}>
          Show the daily verse
        </button>
      </div>
    )
  return (
    <div className="mb-4 flex items-start gap-3 rounded-xl border border-line bg-surface px-4 py-3">
      <Icon name="book" className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
      <div className="min-w-0 flex-1 text-[13.5px]">
        <span>{v.text}</span> <span className="whitespace-nowrap font-medium">{v.reference} KJV</span>
      </div>
      <button type="button" className="shrink-0 cursor-pointer text-[12px] text-faint hover:underline" onClick={() => hide.mutate(true, { onSuccess: () => toast('Daily verse hidden. Show it again from the link on this page.') })}>
        Hide
      </button>
    </div>
  )
}

/** My schedule: the verse line inside a day's card. */
export function VerseLine({ v }: { v: DayVerse | undefined }) {
  if (!v) return null
  return (
    <div className="mt-2 flex items-start gap-1.5 border-t border-line pt-2 text-[12.5px] text-muted">
      <Icon name="book" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
      <span>
        {v.text} <span className="whitespace-nowrap font-medium text-ink">{v.reference}</span>
      </span>
    </div>
  )
}

/** My schedule: hide or show the daily verse (below the week). */
export function VerseToggle({ hidden }: { hidden: boolean }) {
  const hide = useHide()
  return (
    <div className="mt-3 text-center">
      <button type="button" className="cursor-pointer text-[12px] text-faint hover:underline" onClick={() => hide.mutate(!hidden)}>
        {hidden ? 'Show the daily Bible verse' : 'Hide the daily Bible verse'}
      </button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Admins: Settings → Daily verse
// ---------------------------------------------------------------------------

const WEEKS = 6

export function DailyVersesPanel() {
  const today = localToday()
  const [start, setStart] = useState(today)
  const end = addDays(start, WEEKS * 7 - 1)
  const q = useVerses(start, end)
  const [editing, setEditing] = useState<string | null>(null)
  const days = q.data ? Object.keys(q.data.verses).filter((d) => weekdayIndex(d) !== 6) : []
  return (
    <div className="flex flex-col gap-4">
      <Panel
        title="Daily verse"
        actions={
          <div className="flex gap-2">
            <Button size="sm" disabled={start <= today} onClick={() => setStart(addDays(start, -WEEKS * 7))}>
              Earlier
            </Button>
            <Button size="sm" onClick={() => setStart(addDays(start, WEEKS * 7))}>
              Later
            </Button>
          </div>
        }
      >
        <p className="mb-3 max-w-2xl text-[13px] text-muted">
          One King James verse a day, the same for every shop. It shows on everyone's My schedule and on the manager and regional dashboards. Days you haven't chosen use the starter list in rotation. Anyone can hide it for themselves.
        </p>
        {q.isLoading ? (
          <Loading />
        ) : (
          <div className="flex flex-col">
            {days.map((d) => {
              const v = q.data!.verses[d]
              return (
                <div key={d} className="flex flex-col gap-1 border-t border-line py-2.5 first:border-0 sm:flex-row sm:items-start sm:gap-4">
                  <div className="w-28 shrink-0 text-[13px] font-medium">
                    {fmtDate(d, true)}
                    {d === today && <span className="ml-1.5 text-[11.5px] text-accent">Today</span>}
                  </div>
                  <div className="min-w-0 flex-1 text-[13px]">
                    <span className="font-medium">{v.reference}</span> <span className="text-muted">{v.text}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {v.chosen ? <Pill status="success">Chosen</Pill> : <Pill status="inert">Starter</Pill>}
                    <Button size="sm" onClick={() => setEditing(d)}>
                      Change
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </Panel>
      {editing && q.data && <VerseModal date={editing} v={q.data.verses[editing]} onClose={() => setEditing(null)} />}
    </div>
  )
}

function VerseModal({ date, v, onClose }: { date: string; v: DayVerse; onClose: () => void }) {
  const [reference, setReference] = useState(v.chosen ? v.reference : '')
  const [text, setText] = useState(v.chosen ? v.text : '')
  const save = useAction(() => api(`/verses/${date}`, { method: 'PUT', body: { reference, text } }))
  const reset = useAction(() => api(`/verses/${date}`, { method: 'DELETE' }))
  return (
    <Modal
      open
      onClose={onClose}
      title={`Verse for ${fmtDate(date, true)}`}
      footer={
        <>
          {v.chosen && (
            <Button variant="ghost" loading={reset.isPending} onClick={() => reset.mutate(undefined, { onSuccess: () => (toast('Back to the starter verse.'), onClose()) })}>
              Use starter verse
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => (toast('Verse saved.'), onClose()) })}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {!v.chosen && (
          <p className="text-[12.5px] text-muted">
            Starter verse for this day: <span className="font-medium text-ink">{v.reference}</span> {v.text}
          </p>
        )}
        <Field label="Reference" hint="For example Psalm 118:24 or Proverbs 3:5–6.">
          <Input value={reference} maxLength={MAX_REFERENCE} onChange={(e) => setReference(e.target.value)} placeholder="Psalm 118:24" />
        </Field>
        <Field label="Verse (King James Version)">
          <Textarea rows={4} value={text} maxLength={MAX_VERSE_TEXT} onChange={(e) => setText(e.target.value)} />
        </Field>
        <ErrorNote error={save.error ?? reset.error} />
      </div>
    </Modal>
  )
}
