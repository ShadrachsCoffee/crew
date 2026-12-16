// Covering for the store manager (docs/covering.md): Store settings → Covering.
import { useState } from 'react'
import { addDays, fmtDate } from '../../../shared/dates'
import { api, useAction, useApi, type Store } from '../lib/api'
import { localToday } from '../lib/util'
import { Button, Empty, ErrorNote, Field, Input, Loading, Panel, Pill, Row, Select, toast } from '../ui/kit'

interface CoverList {
  today: string
  covers: { id: number; userId: number; name: string; fromDate: string; toDate: string; by: string; now: boolean }[]
  candidates: { id: number; name: string }[]
}

const range = (a: string, b: string) => (a === b ? fmtDate(a, true) : `${fmtDate(a, true)} – ${fmtDate(b, true)}`)

export function CoveringPanel({ store }: { store: Store }) {
  const q = useApi<CoverList>(`/covers?storeId=${store.id}`)
  const [userId, setUserId] = useState('')
  const [from, setFrom] = useState(localToday())
  const [to, setTo] = useState(addDays(localToday(), 6))
  const add = useAction(() => api('/covers', { body: { storeId: store.id, userId: Number(userId), fromDate: from, toDate: to } }))
  const end = useAction((id: number) => api(`/covers/${id}/end`, { method: 'POST' }))
  if (q.isLoading || !q.data) return <Loading />
  const d = q.data
  return (
    <div className="flex flex-col gap-4">
      <Panel title="Name someone to cover">
        <p className="mb-4 max-w-2xl text-[13.5px] text-muted">
          When you're away, an Assistant Manager can cover for set dates: approve time off, swaps and availability changes, build and publish the schedule, review attendance, and fix and approve timesheets. They don't see wages, the team pages, reviews or follow-ups, and they can't decide anything about
          themselves or you. It ends on its own after the last day. They get a text.
        </p>
        {d.candidates.length === 0 ? (
          <Empty title="No Assistant Managers at this shop" icon="users" />
        ) : (
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-full sm:w-56">
              <Field label="Assistant Manager">
                <Select value={userId} onChange={(e) => setUserId(e.target.value)}>
                  <option value="">Pick someone</option>
                  {d.candidates.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label="First day">
              <Input type="date" className="w-44" value={from} min={d.today} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <Field label="Last day">
              <Input type="date" className="w-44" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
            </Field>
            <Button variant="primary" disabled={!userId} loading={add.isPending} onClick={() => add.mutate(undefined, { onSuccess: () => (setUserId(''), toast('Saved. They got a text.')) })}>
              Name to cover
            </Button>
          </div>
        )}
        <div className="mt-3">
          <ErrorNote error={add.error} />
        </div>
      </Panel>
      <Panel title="Covering now and coming up" pad={false}>
        {d.covers.length === 0 ? (
          <div className="p-4">
            <Empty title="Nobody is covering" icon="users" />
          </div>
        ) : (
          <div className="flex flex-col gap-2 p-3">
            {d.covers.map((c) => (
              <Row
                key={c.id}
                title={
                  <span className="flex flex-wrap items-center gap-2">
                    {c.name}
                    {c.now ? <Pill status="success">Covering now</Pill> : <Pill status="info">Coming up</Pill>}
                  </span>
                }
                meta={`${range(c.fromDate, c.toDate)} · named by ${c.by}`}
                actions={
                  <Button size="sm" loading={end.isPending && end.variables === c.id} onClick={() => end.mutate(c.id, { onSuccess: () => toast(c.now ? 'Ended.' : 'Removed.') })}>
                    {c.now ? 'End now' : 'Remove'}
                  </Button>
                }
              />
            ))}
          </div>
        )}
        <div className="px-3 pb-3">
          <ErrorNote error={end.error} />
        </div>
      </Panel>
    </div>
  )
}
