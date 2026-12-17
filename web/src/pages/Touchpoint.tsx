// Touchpoint import for one store (docs/touchpoint-import.md). Regional managers and admins.
// Choose one file or many (Timecard Audit Logs, Gross Revenue, All Options): Crew works out each file's report
// type and dates, the preview lists every file, and nothing is saved until Import.
import { WorkloadSetup } from './Workload'
import { Redirect } from 'wouter'
import { useRef, useState } from 'react'
import { ROLE_LABEL, type Role } from '../../../shared/constants'
import { fmtDate, fmtMinutesOfDay, fmtMoney } from '../../../shared/dates'
import { DRINK_LABEL, DRINK_TYPES, REPORT_LABEL, type DrinkMix, type DrinkType, type ReportKind } from '../../../shared/touchpointReports'
import { useApp } from '../App'
import { api, useAction, useApi } from '../lib/api'
import { Button, Empty, ErrorNote, Eyebrow, Field, IconButton, Input, Loading, Modal, PageHeader, Panel, Pill, Row, Select, Textarea, toast, useToggle } from '../ui/kit'

interface FileIn {
  name: string
  csv: string
  week?: string | null
  from?: string | null
  to?: string | null
  hourFrom?: number | null
  hourTo?: number | null
}

type Flag = { kind: 'missed_out' | 'retro' | 'edit'; name: string; date: string; text: string }
interface GrossDay {
  date: string
  day: string
  totalCents: number
  peakHour: number | null
  peakCents: number
  closed: boolean
}
interface Item {
  index: number
  name: string
  kind: ReportKind | null
  error: string | null
  label: string | null
  timecards?: { from: string; to: string; shifts: number; open: number; duplicates: number; hours: number; flags: Flag[] } | null
  week?: string | null
  weekFrom?: 'picked' | 'file' | 'timecards' | null
  gross?: { days: GrossDay[]; sundayCents: number; totalsCheck: 'ok' | 'mismatch' | 'none'; mismatchDays: string[]; badRows: number; totalCents: number; hours: number } | null
  from?: string | null
  to?: string | null
  hourFrom?: number | null
  hourTo?: number | null
  datesFrom?: 'picked' | 'file' | null
  mix?: DrinkMix | null
}
interface Preview {
  store: { id: number; name: string }
  items: Item[]
  people: { name: string; role: Role; shifts: number; minutes: number; matchId: number | null }[]
  staff: { id: number; name: string }[]
}
interface ImportRow {
  id: number
  kind: ReportKind | 'feed'
  fromDate: string
  toDate: string
  hourFrom: number | null
  hourTo: number | null
  shifts: number
  rows: number
  unmatched: number
  fileName: string | null
  createdAt: number
  by: string
}
interface Done {
  timecards: number
  gross: number
  options: number
  punches: number
  flags: number
  lates: number
  hours: number
  drinks: number
  followUps: number
  skipped: number
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`
const hrLabel = (h: number) => fmtMinutesOfDay(h * 60, true)
const range = (a: string, b: string) => (a === b ? fmtDate(a, true) : `${fmtDate(a)} – ${fmtDate(b)}`)
const FLAG_LABEL = { missed_out: ['Missed clock-out', 'accent'], retro: ['Entered later', 'pending'], edit: ['Edited', 'neutral'] } as const
const HOURS = Array.from({ length: 25 }, (_, h) => h)

export function TouchpointPage() {
  const { store, isOverseer } = useApp()
  const [files, setFiles] = useState<FileIn[]>([])
  const [paste, setPaste] = useState('')
  const [matches, setMatches] = useState<Record<string, number>>({})
  const [oldOpen, openOld, closeOld] = useToggle()
  const history = useApi<ImportRow[]>(store && isOverseer ? `/touchpoint/imports?storeId=${store.id}` : null)
  const preview = useAction((v: { files: FileIn[]; matches: Record<string, number> }) => api<Preview>('/touchpoint/preview', { body: { storeId: store!.id, ...v } }))
  const run = useAction((v: { files: FileIn[]; matches: Record<string, number> }) => api<Done>('/touchpoint/import', { body: { storeId: store!.id, ...v } }))
  // Keep showing the last preview while a date or match change is checked again.
  const last = useRef<Preview | null>(null)
  if (preview.data) last.current = preview.data
  if (preview.isIdle && !preview.data) last.current = null
  if (!store) return <Empty title="No store assigned" />
  // Store managers see the feed on Store data; uploads, history and menu groups stay with regionals and admins.
  if (!isOverseer) return <Redirect to="/store-data" />
  const p = preview.data ?? (preview.isPending ? last.current : null)
  const sending = files.length ? files : paste.trim() ? [{ name: 'Pasted rows', csv: paste }] : []

  const check = (next: FileIn[], m = matches) => {
    setFiles(next)
    run.reset()
    preview.mutate({ files: next, matches: m })
  }
  const onFiles = async (list: FileList | null) => {
    if (!list?.length) return
    const read = await Promise.all([...list].map(async (f) => ({ name: f.name, csv: await f.text() })))
    setMatches({})
    setPaste('')
    check(read, {})
  }
  const edit = (index: number, patch: Partial<FileIn>) => check(sending.map((f, i) => (i === index ? { ...f, ...patch } : f)))
  const clear = () => (setFiles([]), setPaste(''), setMatches({}), preview.reset(), run.reset())
  const ready = p?.items.filter((x) => !x.error) ?? []

  return (
    <div className="animate-fade-in">
      <PageHeader title="Touchpoint data" subtitle={`${store.name} · timecards, sales by hour and drink mix come in from Touchpoint automatically; upload files only for days the feed doesn't have`} />
      <div className="grid gap-5 lg:grid-cols-[1fr_22rem]">
        <div className="flex min-w-0 flex-col gap-5">
          <FeedPanel storeId={store.id} storeName={store.name} />
          <Eyebrow>Upload files (backup)</Eyebrow>
          <Panel title="1. Files from Touchpoint">
            <div className="flex flex-col gap-3">
              <Field label="CSV files" hint="Choose one file, or many at once (weeks or months). Crew works out each file's report type and dates. Re-importing the same dates replaces them.">
                <input type="file" multiple accept=".csv,.txt,.tsv,text/csv" onChange={(e) => (onFiles(e.target.files), (e.target.value = ''))} className="text-sm" />
              </Field>
              {files.length > 0 ? (
                <p className="text-sm">
                  {plural(files.length, 'file')} chosen: <span className="text-muted">{files.map((f) => f.name).join(', ')}</span>
                </p>
              ) : (
                <Field label="Or paste the rows of one report">
                  <Textarea rows={4} value={paste} onChange={(e) => (setPaste(e.target.value), preview.reset())} placeholder="Employee Name,Action,Role ID,Shift ID,Action Time,Shift Start,Shift End" className="font-mono text-xs" />
                </Field>
              )}
              <ErrorNote error={preview.error} />
              <div className="flex gap-2">
                <Button variant="primary" icon="file" disabled={!sending.length} loading={preview.isPending} onClick={() => check(sending)}>
                  Preview
                </Button>
                {(files.length > 0 || paste) && (
                  <Button variant="ghost" onClick={clear}>
                    Clear
                  </Button>
                )}
              </div>
            </div>
          </Panel>

          {p && !run.data && (
            <Panel title={`2. Preview · ${store.name}`}>
              <div className="flex flex-col gap-4 text-sm">
                <p>
                  {plural(p.items.length, 'file')}: {(['timecards', 'gross', 'options'] as const).map((k) => `${p.items.filter((x) => x.kind === k).length} ${REPORT_LABEL[k]}`).join(' · ')}
                  {p.items.length - ready.length > 0 && <b> · {plural(p.items.length - ready.length, 'file')} with problems (skipped)</b>}
                </p>
                {p.items.map((x) => (
                  <FileCard key={x.index} item={x} onEdit={(patch) => edit(x.index, patch)} busy={preview.isPending} />
                ))}

                {p.people.length > 0 && (
                  <div>
                    <Eyebrow className="mb-2">People on the timecards</Eyebrow>
                    <div className="flex flex-col gap-1.5">
                      {p.people.map((x) => {
                        const id = matches[x.name] ?? x.matchId
                        return (
                          <div key={x.name} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line px-3 py-2">
                            <span>
                              <b>{x.name}</b> <span className="text-muted">· {ROLE_LABEL[x.role]} · {plural(x.shifts, 'shift')} · {Math.round(x.minutes / 6) / 10} hrs</span>
                            </span>
                            {x.matchId != null && matches[x.name] == null ? (
                              <Pill status="success">Matched</Pill>
                            ) : (
                              <Select
                                value={id ?? ''}
                                onChange={(e) => {
                                  const m = { ...matches, [x.name]: Number(e.target.value) }
                                  if (!e.target.value) delete m[x.name]
                                  setMatches(m)
                                  check(sending, m)
                                }}
                                className="w-56"
                                aria-label={`Match ${x.name}`}
                              >
                                <option value="">Not in Crew: skip</option>
                                {p.staff.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.name}
                                  </option>
                                ))}
                              </Select>
                            )}
                          </div>
                        )
                      })}
                    </div>
                    {p.people.some((x) => x.matchId == null) && <p className="mt-2 text-muted">Unmatched names are skipped. Pick the person to match them; Crew remembers the match for next time.</p>}
                  </div>
                )}

                <ErrorNote error={run.error} />
                <div>
                  <Button variant="primary" icon="upload" disabled={!ready.length || preview.isPending} loading={run.isPending} onClick={() => run.mutate({ files: sending, matches }, { onSuccess: () => toast('Touchpoint files imported.') })}>
                    Import {plural(ready.length, 'report')} for {store.name}
                  </Button>
                </div>
              </div>
            </Panel>
          )}

          {run.data && (
            <Panel title="Imported" actions={<Button size="sm" variant="ghost" onClick={clear}>Import more</Button>}>
              <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
                {run.data.timecards > 0 && (
                  <>
                    <li>
                      {plural(run.data.timecards, 'Timecard Audit Log')}: {run.data.punches.toLocaleString()} clock-ins and clock-outs saved to timesheets, {plural(run.data.flags, 'timecard problem')}.
                    </li>
                    <li>{plural(run.data.lates, 'late clock-in')} found on published shifts; {plural(run.data.followUps, 'new follow-up')} for the store manager.</li>
                  </>
                )}
                {run.data.gross > 0 && (
                  <li>
                    {plural(run.data.gross, 'week')} of Gross Revenue: {plural(run.data.hours, 'hour')} with sales.
                  </li>
                )}
                {run.data.options > 0 && (
                  <li>
                    {plural(run.data.options, 'All Options pull')}: {plural(run.data.drinks, 'drink')}. See Station workload.
                  </li>
                )}
                {run.data.skipped > 0 && <li>{plural(run.data.skipped, 'file')} skipped.</li>}
              </ul>
            </Panel>
          )}
        </div>

        <div className="flex flex-col gap-5">
          <Panel title="Recent imports">
            {history.isLoading ? (
              <Loading />
            ) : !history.data?.length ? (
              <p className="text-sm text-muted">Nothing imported for {store.name} yet.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {history.data.map((h) => (
                  <Row
                    key={h.id}
                    title={`${h.kind === 'feed' ? 'Automatic feed' : REPORT_LABEL[h.kind]} · ${range(h.fromDate, h.toDate)}${h.hourFrom != null && h.hourTo != null ? ` · ${hrLabel(h.hourFrom)}–${hrLabel(h.hourTo)}` : ''}`}
                    meta={`${h.kind === 'timecards' || h.kind === 'feed' ? `${plural(h.shifts, h.kind === 'feed' ? 'punch' : 'shift', h.kind === 'feed' ? 'punches' : 'shifts')}${h.unmatched ? ` · ${h.unmatched} unmatched` : ''}` : h.kind === 'gross' ? plural(h.rows, 'hour') : 'Drink mix'} · ${h.by}, ${fmtDate(new Date(h.createdAt).toISOString().slice(0, 10))}`}
                  />
                ))}
              </div>
            )}
          </Panel>
          <Panel title="How to pull files">
            <div className="flex flex-col gap-2 text-sm text-muted">
              <p>Only needed for days the automatic feed doesn't have. Pull them for this store and export as CSV:</p>
              <p>
                <b className="text-ink">Timecard Audit Logs</b>, up to 7 days. Dates are in the file. Late clock-ins (more than 5 minutes after the scheduled start) are checked against published schedules.
              </p>
              <p>
                <b className="text-ink">Gross Revenue</b> by hour. It has no dates: Crew uses the date in the file name, or the timecards' week, or you pick the Sunday it starts.
              </p>
              <p>
                <b className="text-ink">All Options</b> (drink mix). Dates come from the file name (like 11_23_2026_-_11_28_2026), or you set them. An extra pull for a time window (e.g. 5–10 AM) gives those hours their own mix.
              </p>
            </div>
          </Panel>
          <Panel title="Older menu groups">
            <p className="text-sm text-muted">All Options from before August 2026 has no “NM - Drink Style” group, so drinks are counted from the size groups instead.</p>
            <Button className="mt-3" size="sm" icon="settings" onClick={openOld}>
              Edit the size groups
            </Button>
          </Panel>
          <h2 className="mt-2 text-[13px] font-semibold uppercase tracking-wide text-muted">Station workload</h2>
          <WorkloadSetup storeId={store.id} storeName={store.name} />
        </div>
      </div>
      <OldMenuModal open={oldOpen} onClose={closeOld} />
    </div>
  )
}

function FileCard({ item: x, onEdit, busy }: { item: Item; onEdit: (p: Partial<FileIn>) => void; busy: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="rounded-xl border border-line">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
        <div className="min-w-0">
          <div className="font-medium">
            {x.kind ? REPORT_LABEL[x.kind] : 'Not used'}
            {x.label && <span className="text-muted"> · {x.label}</span>}
          </div>
          <div className="truncate text-[12.5px] text-muted">{x.name}</div>
        </div>
        {x.error ? <Pill status="warning">Problem</Pill> : <Pill status="success">Ready</Pill>}
      </div>
      <div className="flex flex-col gap-3 border-t border-line px-3.5 py-3">
        {x.error && <ErrorNote error={x.error} />}

        {x.kind === 'gross' && (
          <>
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Week starts Sunday" hint={x.weekFrom === 'file' ? 'From the file name' : x.weekFrom === 'timecards' ? "Matched to the timecards' week" : undefined}>
                <Input type="date" className="w-44" value={x.week ?? ''} disabled={busy} onChange={(e) => e.target.value && onEdit({ week: e.target.value })} />
              </Field>
              {x.gross && (
                <span className="pb-2">
                  {x.gross.totalsCheck === 'ok' ? <Pill status="success">Totals row matches</Pill> : x.gross.totalsCheck === 'mismatch' ? <Pill status="warning">Totals row doesn't match the hours ({x.gross.mismatchDays.join(', ')})</Pill> : <Pill>No Totals row to check</Pill>}
                </span>
              )}
            </div>
            {x.gross && (
              <>
                <table className="w-full text-[13px] tabular-nums">
                  <thead className="text-left text-faint">
                    <tr>
                      <th className="py-1 font-normal">Day</th>
                      <th className="py-1 text-right font-normal">Sales</th>
                      <th className="py-1 pl-4 font-normal">Busiest hour</th>
                    </tr>
                  </thead>
                  <tbody>
                    {x.gross.days.map((d, i) => (
                      <tr key={d.date} className="border-t border-line">
                        <td className="py-1.5">{fmtDate(d.date, true)}</td>
                        <td className="py-1.5 text-right">{fmtMoney(d.totalCents)}</td>
                        <td className="py-1.5 pl-4 text-muted">{i === 0 ? 'Sunday: skipped' : d.closed ? 'No sales: counted as closed' : d.peakHour != null ? `${hrLabel(d.peakHour)} · ${fmtMoney(d.peakCents)}` : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="text-muted">
                  {fmtMoney(x.gross.totalCents)} Monday–Saturday in {plural(x.gross.hours, 'hour')} with sales.{x.gross.badRows > 0 && ` ${plural(x.gross.badRows, 'row')} without a usable hour ignored.`}
                </p>
              </>
            )}
          </>
        )}

        {x.kind === 'options' && (
          <>
            <div className="flex flex-wrap items-end gap-3">
              <Field label="First day" hint={x.datesFrom === 'file' ? 'From the file name' : undefined}>
                <Input type="date" className="w-40" value={x.from ?? ''} disabled={busy} onChange={(e) => e.target.value && onEdit({ from: e.target.value, to: x.to ?? e.target.value })} />
              </Field>
              <Field label="Last day">
                <Input type="date" className="w-40" value={x.to ?? ''} disabled={busy} onChange={(e) => e.target.value && onEdit({ from: x.from ?? e.target.value, to: e.target.value })} />
              </Field>
              <Field label="Hours covered">
                <div className="flex items-center gap-1.5">
                  <Select className="w-28" value={x.hourFrom ?? ''} disabled={busy} aria-label="From hour" onChange={(e) => onEdit(e.target.value === '' ? { hourFrom: null, hourTo: null } : { hourFrom: Number(e.target.value), hourTo: x.hourTo ?? Math.min(24, Number(e.target.value) + 4) })}>
                    <option value="">Whole day</option>
                    {HOURS.slice(0, 24).map((h) => (
                      <option key={h} value={h}>
                        {hrLabel(h)}
                      </option>
                    ))}
                  </Select>
                  {x.hourFrom != null && (
                    <>
                      <span className="text-muted">to</span>
                      <Select className="w-28" value={x.hourTo ?? ''} disabled={busy} aria-label="To hour" onChange={(e) => onEdit({ hourFrom: x.hourFrom, hourTo: Number(e.target.value) })}>
                        {HOURS.filter((h) => h > (x.hourFrom ?? 0)).map((h) => (
                          <option key={h} value={h}>
                            {hrLabel(h)}
                          </option>
                        ))}
                      </Select>
                    </>
                  )}
                </div>
              </Field>
            </div>
            {x.mix && (
              <>
                <div className="flex flex-wrap gap-x-5 gap-y-1">
                  <span>
                    <b>{x.mix.total.toLocaleString()}</b> drinks
                  </span>
                  <span>
                    Hot Bar <b>{x.mix.hotBar.toLocaleString()}</b>
                  </span>
                  <span>
                    Both (iced espresso) <b>{x.mix.both.toLocaleString()}</b>
                  </span>
                  <span>
                    Middle <b>{x.mix.middle.toLocaleString()}</b>
                  </span>
                </div>
                {x.mix.oldMenuDrinks > 0 && <p className="text-muted">{plural(x.mix.oldMenuDrinks, 'drink')} counted from the older menu's size groups.</p>}
                {x.mix.unknownGroups.length > 0 && <p className="text-muted">Size groups Crew doesn't know (not counted): {x.mix.unknownGroups.join(', ')}. Add them under Older menu groups if they are drinks.</p>}
                <button type="button" className="self-start text-[13px] text-muted underline underline-offset-2 hover:text-ink" onClick={() => setOpen(!open)}>
                  {open ? 'Hide' : 'Show'} the drink mix
                </button>
                {open && (
                  <table className="w-full max-w-md text-[13px] tabular-nums">
                    <tbody>
                      {DRINK_TYPES.filter((k) => x.mix!.counts[k] > 0).map((k) => (
                        <tr key={k} className="border-t border-line">
                          <td className="py-1">{DRINK_LABEL[k]}</td>
                          <td className="py-1 text-right">{x.mix!.counts[k].toLocaleString()}</td>
                        </tr>
                      ))}
                      <tr className="border-t border-line text-muted">
                        <td className="py-1">Espresso shots · toppings · 32oz drinks</td>
                        <td className="py-1 text-right">
                          {x.mix.shots.toLocaleString()} · {x.mix.toppings.toLocaleString()} · {x.mix.size32.toLocaleString()}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                )}
              </>
            )}
          </>
        )}

        {x.kind === 'timecards' && x.timecards && (
          <>
            <p>
              {plural(x.timecards.shifts, 'shift')}, {x.timecards.hours} hours on the clock.
              {x.timecards.open > 0 && ` ${x.timecards.open} still clocked in (no clock-out yet).`}
              {x.timecards.duplicates > 0 && ` ${x.timecards.duplicates} shifts under 15 minutes ignored as duplicates.`}
            </p>
            {x.timecards.flags.length === 0 ? (
              <Pill status="success">No timecard problems found</Pill>
            ) : (
              <>
                <button type="button" className="self-start text-[13px] text-muted underline underline-offset-2 hover:text-ink" onClick={() => setOpen(!open)}>
                  {open ? 'Hide' : 'Show'} {plural(x.timecards.flags.length, 'timecard problem')}
                </button>
                {open && (
                  <ul className="flex flex-col gap-1.5">
                    {x.timecards.flags.map((f, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <Pill status={FLAG_LABEL[f.kind][1]}>{FLAG_LABEL[f.kind][0]}</Pill>
                        <span>{f.text}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function OldMenuModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const q = useApi<{ groups: Record<string, DrinkType>; defaults: Record<string, DrinkType> }>(open ? '/touchpoint/old-menu' : null)
  const [rows, setRows] = useState<[string, DrinkType][] | null>(null)
  const save = useAction((v: { groups?: Record<string, DrinkType>; reset?: boolean }) => api('/touchpoint/old-menu', { method: 'PUT', body: v }))
  const list = rows ?? (q.data ? Object.entries(q.data.groups) : [])
  const close = () => (setRows(null), save.reset(), onClose())
  const set = (i: number, r: [string, DrinkType] | null) => setRows(r ? list.map((x, j) => (j === i ? r : x)) : list.filter((_, j) => j !== i))
  return (
    <Modal
      open={open}
      onClose={close}
      wide
      title="Older menu groups"
      footer={
        <>
          <Button variant="ghost" className="mr-auto" loading={save.isPending} onClick={() => save.mutate({ reset: true }, { onSuccess: () => (toast('Size groups reset to defaults.'), close()) })}>
            Reset to defaults
          </Button>
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" disabled={!rows} loading={save.isPending} onClick={() => save.mutate({ groups: Object.fromEntries(list.filter(([n]) => n.trim())) }, { onSuccess: () => (toast('Size groups saved.'), close()) })}>
            Save
          </Button>
        </>
      }
    >
      {q.isLoading ? (
        <Loading />
      ) : (
        <div className="flex flex-col gap-3 text-sm">
          <p className="text-muted">Used for All Options pulls without the “NM - Drink Style” group (before August 2026). Each Touchpoint size group counts as one drink type. These apply to every store.</p>
          <ErrorNote error={save.error ?? q.error} />
          <div className="flex flex-col gap-1.5">
            {list.map(([name, type], i) => (
              <div key={i} className="flex items-center gap-2">
                <Input value={name} onChange={(e) => set(i, [e.target.value, type])} aria-label="Touchpoint group" className="min-w-0 flex-1" />
                <Select value={type} onChange={(e) => set(i, [name, e.target.value as DrinkType])} className="w-56" aria-label="Drink type">
                  {DRINK_TYPES.map((k) => (
                    <option key={k} value={k}>
                      {DRINK_LABEL[k]}
                    </option>
                  ))}
                </Select>
                <IconButton icon="trash" label={`Remove ${name}`} onClick={() => set(i, null)} />
              </div>
            ))}
          </div>
          <Button size="sm" icon="plus" className="self-start" onClick={() => setRows([...list, ['', 'hot']])}>
            Add a group
          </Button>
        </div>
      )}
    </Modal>
  )
}

// ---- Automatic feed ----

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
  unmatched: { employeeId: string; name: string; role: string | null; timecards: number; lastDate: string }[]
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

export function FeedPanel({ storeId, storeName, canUpload = true }: { storeId: number; storeName: string; canUpload?: boolean }) {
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
        <p className="text-sm text-muted">{f.problem} {canUpload ? 'Until then, upload files below.' : 'Until then, your regional manager can upload Touchpoint files.'}</p>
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
                  <p className="text-sm text-muted">Their Touchpoint shifts aren't counted until they're matched. Most people match by name automatically.</p>
                  {f.unmatched.map((u) => (
                    <Row key={u.employeeId} title={u.name} meta={`${u.role ?? 'No role'} · ${plural(u.timecards, 'timecard')} in 8 weeks, last ${fmtDate(u.lastDate, true)}`}>
                      <div className="flex items-center gap-2 px-3 py-2">
                        <Select value={picked[u.employeeId] ?? ''} onChange={(e) => setPicked({ ...picked, [u.employeeId]: e.target.value })} className="w-48 shrink-0" aria-label={`Crew person for ${u.name}`}>
                          <option value="">Pick a person</option>
                          {f.people.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </Select>
                        <Button size="sm" disabled={!picked[u.employeeId]} loading={match.isPending && match.variables?.employeeId === u.employeeId} onClick={() => match.mutate({ employeeId: u.employeeId, userId: Number(picked[u.employeeId]) }, { onSuccess: () => toast(`Matched ${u.name}.`) })}>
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
