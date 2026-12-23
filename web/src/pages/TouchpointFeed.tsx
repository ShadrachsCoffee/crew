// The automatic Touchpoint feed for one shop (docs/touchpoint-import.md), shown on Store data: when it last ran,
// Update now, which Touchpoint store the shop reads, and people on the timecards who aren't matched to anyone yet.
// The old Touchpoint data page (file uploads) was removed Dec 17, 2026: the feed brings everything in.
import { useState } from 'react'
import { fmtDate, fmtMoney } from '../../../shared/dates'
import { api, useAction, useApi } from '../lib/api'
import { Button, ErrorNote, Eyebrow, Field, Loading, Panel, Pill, Row, Select, toast } from '../ui/kit'

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

interface FeedDay {
  date: string
  timecards: number
  salesCents: number
  drinks: number
  salesComplete: boolean
}
interface Feed {
  problem: string | null
  sourceError: string | null
  serviceId: string | null
  linkedName: string | null
  canPick: boolean
  state: { lastRunAt: number; lastChangedAt: number | null; lastError: string | null; sourceSyncedAt: number | null; sourceFullDay: string | null } | null
  days: FeedDay[]
  sources: { serviceId: string; name: string; usedBy: string | null; syncedAt: number | null }[]
  unmatched: { employeeId: string; name: string; role: string | null; timecards: number; lastDate: string; suggested: { id: number; name: string; store: string } | null }[]
  people: { id: number; name: string; touchpointEmployeeId: string | null }[]
}

function ago(ms: number | null | undefined) {
  if (!ms) return 'never'
  const m = Math.round((Date.now() - ms) / 60_000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 36) return `${h} hr ago`
  return `${Math.round(h / 24)} days ago`
}

export function FeedPanel({ storeId, storeName }: { storeId: number; storeName: string }) {
  const q = useApi<Feed>(`/touchpoint/feed?storeId=${storeId}`)
  const sync = useAction(() => api<{ changed: string[]; unmatched: number }>('/touchpoint/feed/sync', { body: { storeId } }))
  const setService = useAction((serviceId: string | null) => api('/touchpoint/feed/service', { method: 'PUT', body: { storeId, serviceId } }))
  const match = useAction((v: { employeeId: string; userId: number }) => api('/touchpoint/feed/match', { body: { storeId, ...v } }))
  const [picked, setPicked] = useState<Record<string, string>>({})
  const f = q.data
  const linked = f?.sources.find((s) => s.serviceId === f.serviceId)
  const behind = f?.state?.sourceSyncedAt != null && Date.now() - f.state.sourceSyncedAt > 3 * 3600_000

  const doSync = () =>
    sync.mutate(undefined, {
      onSuccess: (r) => toast(r.changed.length ? `Updated ${plural(r.changed.length, 'day')}.` : 'Already up to date.'),
    })

  return (
    <Panel
      title="Automatic feed"
      actions={
        f && !f.problem && f.serviceId ? (
          <Button size="sm" loading={sync.isPending} onClick={doSync}>
            Update now
          </Button>
        ) : undefined
      }
    >
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorNote error={q.error} />
      ) : !f ? null : f.problem ? (
        <p className="text-sm text-muted">{f.problem}</p>
      ) : (
        <div className="flex flex-col gap-4">
          {f.sourceError && <ErrorNote error={new Error(f.sourceError)} />}
          {!f.canPick ? (
            <p className="text-sm">
              Touchpoint store: <b>{f.serviceId ? `${f.linkedName ?? f.serviceId} (${f.serviceId})` : 'Not connected yet'}</b>
              {!f.serviceId && <span className="text-muted"> · an admin connects it</span>}
            </p>
          ) : (
            <Field label="Touchpoint store" hint="Which Touchpoint location is this shop. Admins only. Data comes from the Shadrach's Insights sync, which reads Touchpoint for every shop.">
            <Select
              value={f.serviceId ?? ''}
              disabled={setService.isPending}
              onChange={(e) => setService.mutate(e.target.value || null, { onSuccess: () => toast('Saved.') })}
              className="max-w-80"
            >
              <option value="">Not connected</option>
              {f.serviceId && !linked && <option value={f.serviceId}>{f.serviceId}</option>}
              {f.sources.map((s) => (
                <option key={s.serviceId} value={s.serviceId} disabled={!!s.usedBy}>
                  {s.name} ({s.serviceId}){s.usedBy ? ` · used by ${s.usedBy}` : ''}
                </option>
              ))}
            </Select>
            </Field>
          )}
          {setService.error && <ErrorNote error={setService.error} />}
          {sync.error && <ErrorNote error={sync.error} />}

          {f.serviceId && (
            <>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                <span>
                  Touchpoint read <b>{ago(f.state?.sourceSyncedAt ?? linked?.syncedAt)}</b>
                </span>
                <span className="text-muted">Crew checked {ago(f.state?.lastRunAt)}</span>
                {behind && <Pill status="pending">Behind</Pill>}
                {f.state?.lastError && <Pill status="accent">Last check failed</Pill>}
              </div>
              {f.days.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm tabular-nums">
                    <thead>
                      <tr className="text-left text-xs text-muted">
                        <th className="py-1.5 pr-3 font-medium">Day</th>
                        <th className="py-1.5 pr-3 text-right font-medium">Timecards</th>
                        <th className="py-1.5 pr-3 text-right font-medium">Net sales</th>
                        <th className="py-1.5 pr-3 text-right font-medium">Drinks</th>
                        <th className="py-1.5 font-medium" />
                      </tr>
                    </thead>
                    <tbody>
                      {f.days.map((d) => (
                        <tr key={d.date} className="border-t border-line">
                          <td className="py-1.5 pr-3">{fmtDate(d.date, true)}</td>
                          <td className="py-1.5 pr-3 text-right">{d.timecards || '–'}</td>
                          <td className="py-1.5 pr-3 text-right">{d.salesCents ? fmtMoney(d.salesCents) : '–'}</td>
                          <td className="py-1.5 pr-3 text-right">{d.drinks ? d.drinks.toLocaleString() : '–'}</td>
                          <td className="py-1.5 text-right">{!d.timecards && !d.salesCents ? <span className="text-xs text-muted">Closed or no data</span> : !d.salesComplete && <span className="text-xs text-muted">So far</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-muted">Nothing read for {storeName} yet. Crew checks every hour, or choose Update now.</p>
              )}

              {f.unmatched.length > 0 && (
                <div className="flex flex-col gap-2">
                  <Eyebrow>Not matched to anyone in Crew</Eyebrow>
                  <p className="text-sm text-muted">Their Touchpoint shifts aren't counted, or paid, until they're matched. Most people match by name automatically. Someone helping from another shop is suggested here: check it's really them, then choose Match.</p>
                  {f.unmatched.map((u) => (
                    <Row key={u.employeeId} title={u.name} meta={`${u.role ?? 'No role'} · ${plural(u.timecards, 'timecard')} in 8 weeks, last ${fmtDate(u.lastDate, true)}`}>
                      <div className="flex items-center gap-2 px-3 py-2">
                        <Select value={picked[u.employeeId] ?? (u.suggested ? String(u.suggested.id) : '')} onChange={(e) => setPicked({ ...picked, [u.employeeId]: e.target.value })} className="w-48 shrink-0" aria-label={`Crew person for ${u.name}`}>
                          <option value="">Pick a person</option>
                          {u.suggested && (
                            <option value={u.suggested.id}>
                              {u.suggested.name} (from {u.suggested.store})
                            </option>
                          )}
                          {f.people.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </Select>
                        <Button size="sm" disabled={!(picked[u.employeeId] ?? u.suggested?.id)} loading={match.isPending && match.variables?.employeeId === u.employeeId} onClick={() => match.mutate({ employeeId: u.employeeId, userId: Number(picked[u.employeeId] ?? u.suggested?.id) }, { onSuccess: () => toast(`Matched ${u.name}.`) })}>
                          Match
                        </Button>
                      </div>
                    </Row>
                  ))}
                  {match.error && <ErrorNote error={match.error} />}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </Panel>
  )
}
