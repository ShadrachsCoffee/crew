// The printed shop evaluation (docs/shop-evaluations.md, Dec 21, 2026): taken to the shop on a clipboard, or printed
// afterward with the scores filled in. Crew fills in what it knows: the shop, the evaluator, the store manager, who's on
// the schedule that day, and what scored low last time. Black on white, letter size; each print is logged.
import { useState, type ReactNode } from 'react'
import { useRoute } from 'wouter'
import { POSITION_LABEL, ROLE_LABEL, type Position, type Role } from '../../../shared/constants'
import { fmtDate, fmtDateLong, fmtMinutesOfDay } from '../../../shared/dates'
import { DEFAULT_EVAL_SETTINGS, EVAL_CATEGORIES, EVAL_ITEMS, FINE_LABEL, fmtCarTime, type FineKind } from '../../../shared/evaluations'
import { useApp } from '../App'
import { api, useApi } from '../lib/api'
import { localToday } from '../lib/util'
import { ErrorNote, Input, Loading } from '../ui/kit'
import type { EvalFull } from './Evaluations'
import { Sheet } from './Print'

interface SheetData {
  store: { id: number; name: string }
  date: string
  manager: { id: number; name: string } | null
  shifts: { name: string; role: string | null; startMin: number; endMin: number; positions: string[] }[]
  lastVisit: { id: number; date: string; letter: string | null; low: { key: string; label: string; score: number; note: string | null }[] } | null
  openFollowUps: { id: number; note: string; dueDate: string }[]
}

const H = ({ children, right }: { children: ReactNode; right?: ReactNode }) => (
  <div className="mt-3 flex items-baseline justify-between bg-neutral-800 px-2 py-1 text-[11px] font-bold uppercase tracking-wide text-white print:bg-neutral-800" style={{ printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}>
    <span>{children}</span>
    {right && <span className="text-[9.5px] font-normal normal-case tracking-normal">{right}</span>}
  </div>
)
const Blank = ({ w = 'flex-1', children }: { w?: string; children?: ReactNode }) => <span className={`${w} inline-block min-h-[16px] border-b border-neutral-500 px-1`}>{children}</span>
const Lines = ({ n }: { n: number }) => (
  <div>
    {Array.from({ length: n }, (_, i) => (
      <div key={i} className="h-[20px] border-b border-neutral-400" />
    ))}
  </div>
)
const timeOf = (m: number | null) => (m == null ? '' : fmtMinutesOfDay(m))

/** Blank sheet: /print/evaluation?store=ID. Filled: /print/evaluation/:id. */
export function EvaluationPrintPage() {
  const [, params] = useRoute('/print/evaluation/:id')
  const id = params?.id ? Number(params.id) : null
  const filled = useApi<EvalFull>(id ? `/evaluations/${id}` : null)
  const storeId = id ? filled.data?.storeId : Number(new URLSearchParams(location.search).get('store'))
  const [date, setDate] = useState(localToday())
  const sheet = useApi<SheetData>(!id && storeId ? `/evaluations/sheet?storeId=${storeId}&date=${date}` : null)
  const { me } = useApp()
  if (filled.error || sheet.error) return <ErrorNote error={filled.error ?? sheet.error} />
  const e = filled.data
  const s = sheet.data
  if (id ? !e : !s) return <Loading />
  const store = e ? e.store : s!.store.name
  const print = () => {
    api('/evaluations/printed', { method: 'POST', body: { storeId, evaluationId: id } }).catch(() => undefined)
    window.print()
  }
  const car = DEFAULT_EVAL_SETTINGS.carSeconds
  const circle = (key: string, n: number) => e != null && e.scores[key] === n
  return (
    <Sheet
      title={`Shop evaluation: ${store}`}
      sub="Score each item: 1 Fail · 2 Weak · 3 Average · 4 Good · 5 Great. Star (★) a 5 that was amazing. N/A if not seen."
      back={e ? `/evaluations/${e.id}` : '/evaluations'}
      onPrint={print}
      controls={
        !e && (
          <label className="flex items-center gap-2 text-[13px] text-muted">
            Visit date
            <Input type="date" value={date} onChange={(x) => setDate(x.target.value)} className="w-auto" />
          </label>
        )
      }
    >
      <div className="grid grid-cols-2 gap-x-6 gap-y-1.5">
        <div className="flex gap-1">
          Shop: <Blank>{store}</Blank>
        </div>
        <div className="flex gap-1">
          Date / time: <Blank>{e ? `${fmtDateLong(e.visitDate)} ${timeOf(e.visitMin)}` : `${fmtDateLong(date)}`}</Blank>
        </div>
        <div className="flex gap-1">
          Evaluator: <Blank>{e ? e.evaluator : `${me.user.firstName} ${me.user.lastName}`}</Blank>
        </div>
        <div className="flex gap-1">
          Visit: {e ? <Blank>{e.announced ? 'Announced' : 'Unannounced'}</Blank> : <span>Announced &nbsp;/&nbsp; Unannounced</span>}
        </div>
        <div className="flex gap-1">
          Manager on duty: <Blank>{e?.managerOnDutyName ?? ''}</Blank>
        </div>
        <div className="flex gap-1">
          Cars in line on arrival: <Blank w="w-16">{e?.carsInLine ?? ''}</Blank>
        </div>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
        <span>Time a car from order to window:</span>
        {[0, 1, 2].map((i) => (
          <span key={i} className="flex gap-1">
            Car {i + 1} <Blank w="w-14">{e?.carSeconds[i] != null ? fmtCarTime(e.carSeconds[i]) : ''}</Blank>
          </span>
        ))}
        <span className="text-[9.5px] text-neutral-600">
          Time in line: 5 under {fmtCarTime(car[0])} · 4 under {fmtCarTime(car[1])} · 3 under {fmtCarTime(car[2])} · 2 under {fmtCarTime(car[3])} · 1 slower
        </span>
      </div>

      {s && (
        <div className="mt-2 grid grid-cols-2 gap-4 text-[10px]">
          <div>
            <div className="font-semibold">On the schedule {fmtDate(s.date, true)}{s.manager ? ` · store manager ${s.manager.name}` : ''}</div>
            {s.shifts.length ? (
              <table className="w-full">
                <tbody>
                  {s.shifts.map((x, i) => (
                    <tr key={i} className="border-b border-neutral-200">
                      <td className="py-[1px] pr-1">{x.name}</td>
                      <td className="pr-1 text-neutral-600">{x.role ? ROLE_LABEL[x.role as Role] : ''}</td>
                      <td className="pr-1">{x.positions.map((p) => POSITION_LABEL[p as Position] ?? p).join(', ')}</td>
                      <td className="whitespace-nowrap text-right tabular-nums">
                        {fmtMinutesOfDay(x.startMin, true)}–{fmtMinutesOfDay(x.endMin, true)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="text-neutral-600">Nobody scheduled that day.</div>
            )}
          </div>
          <div>
            <div className="font-semibold">Check again{s.lastVisit ? ` (last visit ${fmtDate(s.lastVisit.date, true)}, ${s.lastVisit.letter ?? '—'})` : ''}</div>
            {s.lastVisit?.low.length ? (
              <ul className="list-disc pl-4">
                {s.lastVisit.low.map((l) => (
                  <li key={l.key}>
                    {l.label}: {l.score}
                    {l.note ? ` (${l.note})` : ''}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="text-neutral-600">{s.lastVisit ? 'Nothing scored under 3 last time.' : 'First evaluation in Crew.'}</div>
            )}
            {s.openFollowUps.length > 0 && (
              <>
                <div className="mt-1 font-semibold">Open follow-ups</div>
                <ul className="list-disc pl-4">
                  {s.openFollowUps.map((f) => (
                    <li key={f.id}>
                      {f.note.replace(/^Shop evaluation on [^:]+: /, '')} (due {fmtDate(f.dueDate)})
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      )}

      {EVAL_CATEGORIES.map((c) => (
        <section key={c.key} className="break-inside-avoid">
          <H right={c.bonus ? c.what : 'Not part of the bonus'}>{c.label}</H>
          <table className="w-full">
            <tbody>
              {EVAL_ITEMS.filter((i) => i.category === c.key).map((i) => (
                <tr key={i.key} className="border-b border-neutral-300 align-top">
                  <td className="py-1 pr-2">
                    <div className="font-medium">{i.label}</div>
                    <div className="text-[8.5px] leading-tight text-neutral-600">
                      1 {i.one} · 3 {i.three} · 5 {i.five}
                    </div>
                  </td>
                  <td className="w-[128px] whitespace-nowrap py-1 tabular-nums">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <span key={n} className={`mr-[5px] inline-flex h-[17px] w-[17px] items-center justify-center rounded-full ${circle(i.key, n) ? 'border-[1.5px] border-black font-bold' : ''}`}>
                        {n}
                      </span>
                    ))}
                    <span className={`text-[9px] ${e && e.scores[i.key] === null ? 'font-bold underline' : 'text-neutral-500'}`}>N/A</span>
                  </td>
                  <td className="w-[18px] py-1 text-center">{i.star ? (e?.stars.includes(i.key) ? '★' : '☆') : ''}</td>
                  <td className="w-[34%] border-l border-neutral-300 py-1 pl-1.5 text-[9.5px]">{e?.itemNotes[i.key] ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}

      <section className="break-inside-avoid">
        <H right="Each comes off the whole shop's monthly bonus">Fines seen during the visit</H>
        <div className="mt-1 flex gap-8">
          {(Object.keys(FINE_LABEL) as FineKind[]).map((k) => (
            <span key={k} className="flex gap-1">
              {FINE_LABEL[k]}: <Blank w="w-10">{e ? (e.fines.find((f) => f.kind === k)?.count ?? 0) : ''}</Blank>
            </span>
          ))}
        </div>
      </section>

      <section className="break-inside-avoid">
        <H>Scoring</H>
        <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1">
          <span className="flex gap-1">
            Total points <Blank w="w-12">{e?.result.total ?? ''}</Blank>
          </span>
          <span className="flex gap-1">
            Items scored <Blank w="w-12">{e?.result.scored ?? ''}</Blank>
          </span>
          <span className="flex gap-1">
            Average <Blank w="w-12">{e?.average ?? ''}</Blank>
          </span>
          <span className="flex gap-1">
            Grade <Blank w="w-10">{e?.letter ?? ''}</Blank>
          </span>
          <span className="text-[9.5px] text-neutral-600">A 4.5–5.0 · B 3.5–4.4 · C 2.5–3.4 · F below 2.5</span>
        </div>
        <div className="mt-0.5 text-[9.5px] text-neutral-600">Any item scored 1 is a follow-up for the store manager within 7 days, whatever the average. Crew works out each area's 1–5 for the bonus when the scores are entered.</div>
      </section>

      <section className="break-inside-avoid">
        <div className="mt-3 font-semibold">What this shop is doing well</div>
        {e?.doingWell ? <p className="whitespace-pre-wrap">{e.doingWell}</p> : <Lines n={2} />}
        <div className="mt-2 font-semibold">What must improve, and by when{e?.improveBy ? `: ${fmtDateLong(e.improveBy)}` : ''}</div>
        {e?.mustImprove ? <p className="whitespace-pre-wrap">{e.mustImprove}</p> : <Lines n={2} />}
        <div className="mt-2 font-semibold">Notes</div>
        {e?.notes ? <p className="whitespace-pre-wrap">{e.notes}</p> : <Lines n={2} />}
        <div className="mt-4 grid grid-cols-2 gap-8">
          <div>
            <div className="h-6 border-b border-neutral-600" />
            <div className="text-[9.5px] text-neutral-600">Evaluator</div>
          </div>
          <div>
            <div className="h-6 border-b border-neutral-600" />
            <div className="text-[9.5px] text-neutral-600">Manager on duty</div>
          </div>
        </div>
      </section>
    </Sheet>
  )
}
