import { useState } from 'react'
import type { DayVerse } from '../../../shared/verses'
import { MAX_REFERENCE, MAX_VERSE_TEXT } from '../../../shared/verses'
import { addDays, fmtDate, mondayOf } from '../../../shared/dates'
import { api, useAction, useApi } from '../lib/api'
import { localToday } from '../lib/util'
import { Button, ErrorNote, Field, Icon, Input, Loading, Modal, Panel, Pill, Textarea, toast } from '../ui/kit'

/** Weekly Bible verse (shared/verses.ts): KJV, one per Mon–Sat week, the same for every shop. */

export interface VersePayload {
  hidden: boolean
  verses: Record<string, DayVerse> // keyed by Monday
}

export const useVerses = (week: string, count = 1) => useApi<VersePayload>(`/verses?week=${mondayOf(week)}&count=${count}`)

function useHide() {
  return useAction((hidden: boolean) => api('/verses/hidden', { method: 'PUT', body: { hidden } }))
}

/** The week's verse as a card, with Hide. When hidden, a small link to show it again. Dashboards and My schedule. */
export function VerseCard({ week = localToday() }: { week?: string }) {
  const q = useVerses(week)
  const hide = useHide()
  const v = q.data?.verses[mondayOf(week)]
  if (!q.data || !v) return null
  if (q.data.hidden)
    return (
      <div className="mb-4 text-right">
        <button type="button" className="cursor-pointer text-[12px] text-faint hover:underline" onClick={() => hide.mutate(false)}>
          Show the weekly Bible verse
        </button>
      </div>
    )
  return (
    <div className="mb-4 flex items-start gap-3 rounded-xl border border-line bg-surface px-4 py-3">
      <Icon name="book" className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
      <div className="min-w-0 flex-1 text-[13.5px]">
        <div className="mb-0.5 text-[11.5px] font-medium uppercase tracking-wide text-faint">Verse for the week</div>
        <span>{v.text}</span> <span className="whitespace-nowrap font-medium">{v.reference} KJV</span>
      </div>
      <button type="button" className="shrink-0 cursor-pointer text-[12px] text-faint hover:underline" onClick={() => hide.mutate(true, { onSuccess: () => toast('Weekly verse hidden. Show it again from the link on this page.') })}>
        Hide
      </button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Admins: Settings → Weekly verse
// ---------------------------------------------------------------------------

const WEEKS = 12

export function WeeklyVersesPanel() {
  const thisWeek = mondayOf(localToday())
  const [start, setStart] = useState(thisWeek)
  const q = useVerses(start, WEEKS)
  const [editing, setEditing] = useState<string | null>(null)
  const weeks = q.data ? Object.keys(q.data.verses) : []
  return (
    <div className="flex flex-col gap-4">
      <Panel
        title="Weekly verse"
        actions={
          <div className="flex gap-2">
            <Button size="sm" disabled={start <= thisWeek} onClick={() => setStart(addDays(start, -WEEKS * 7))}>
              Earlier
            </Button>
            <Button size="sm" onClick={() => setStart(addDays(start, WEEKS * 7))}>
              Later
            </Button>
          </div>
        }
      >
        <p className="mb-3 max-w-2xl text-[13px] text-muted">
          One King James verse a week, the same for every shop. It shows at the top of everyone's My schedule and on the manager and regional dashboards. Weeks you haven't chosen use the starter list in rotation. Anyone can hide it for themselves.
        </p>
        {q.isLoading ? (
          <Loading />
        ) : (
          <div className="flex flex-col">
            {weeks.map((w) => {
              const v = q.data!.verses[w]
              return (
                <div key={w} className="flex flex-col gap-1 border-t border-line py-2.5 first:border-0 sm:flex-row sm:items-start sm:gap-4">
                  <div className="w-32 shrink-0 text-[13px] font-medium">
                    {fmtDate(w)} – {fmtDate(addDays(w, 5))}
                    {w === thisWeek && <span className="ml-1.5 text-[11.5px] text-accent">This week</span>}
                  </div>
                  <div className="min-w-0 flex-1 text-[13px]">
                    <span className="font-medium">{v.reference}</span> <span className="text-muted">{v.text}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {v.chosen ? <Pill status="success">Chosen</Pill> : <Pill status="inert">Starter</Pill>}
                    <Button size="sm" onClick={() => setEditing(w)}>
                      Change
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </Panel>
      {editing && q.data && <VerseModal week={editing} v={q.data.verses[editing]} onClose={() => setEditing(null)} />}
    </div>
  )
}

function VerseModal({ week, v, onClose }: { week: string; v: DayVerse; onClose: () => void }) {
  const [reference, setReference] = useState(v.chosen ? v.reference : '')
  const [text, setText] = useState(v.chosen ? v.text : '')
  const save = useAction(() => api(`/verses/${week}`, { method: 'PUT', body: { reference, text } }))
  const reset = useAction(() => api(`/verses/${week}`, { method: 'DELETE' }))
  return (
    <Modal
      open
      onClose={onClose}
      title={`Verse for ${fmtDate(week)} – ${fmtDate(addDays(week, 5))}`}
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
            Starter verse for this week: <span className="font-medium text-ink">{v.reference}</span> {v.text}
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
