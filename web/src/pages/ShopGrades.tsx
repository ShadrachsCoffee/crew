// Shop grades (docs/shop-grades.md): A–F per shop and area for regionals and admins. Every letter opens the numbers
// behind it. Letter grades are a new pattern in the design system: Robby to OK. Math in shared/shopGrades.ts.
import { Fragment, useState } from 'react'
import { AREA_LABEL, AREA_SHORT, AREAS, gradeGuide, type Area, type AreaResult, type Letter, type MeasureResult, type ShopGrade } from '../../../shared/shopGrades'
import { fmtDate, fmtMoney } from '../../../shared/dates'
import { useApi } from '../lib/api'
import type { Settings } from '../../../shared/constants'
import { Button, cx, Loading, Panel, type Status } from '../ui/kit'

export interface GradesReport {
  range: { from: string; to: string }
  prevRange: { from: string; to: string }
  shops: (ShopGrade & { store: string })[]
}

const TONE: Record<Letter, Status | 'accent'> = { A: 'success', B: 'success', C: 'warning', D: 'accent', F: 'accent' }

export function LetterBadge({ letter, size = 'sm' }: { letter: Letter | null; size?: 'sm' | 'md' }) {
  if (!letter) return <span className="text-[12px] text-faint">—</span>
  const color = TONE[letter] === 'accent' ? 'var(--accent)' : `var(--status-${TONE[letter]})`
  return (
    <span
      className={cx('inline-flex items-center justify-center rounded-md font-semibold tabular-nums', size === 'md' ? 'h-7 w-8 text-[15px]' : 'h-6 w-7 text-[13px]')}
      style={{ color, background: `color-mix(in srgb, ${color} calc(var(--status-tint) * 100%), transparent)`, fontWeight: letter === 'F' ? 700 : 600 }}
    >
      {letter}
    </span>
  )
}

export function Trend({ t }: { t: ShopGrade['trend'] }) {
  if (!t) return null
  return (
    <span className={cx('text-[12px]', t === 'up' ? 'text-[var(--status-success)]' : 'text-accent')} title={t === 'up' ? 'Better than the 13 weeks before' : 'Worse than the 13 weeks before'}>
      {t === 'up' ? '▲' : '▼'}
    </span>
  )
}

function value(m: MeasureResult): string {
  if (m.value == null) return '—'
  switch (m.unit) {
    case 'pct':
      return `${m.value}%`
    case 'pts':
      return `${m.value} pts`
    case 'days':
      return `${m.value} days`
    case 'cents':
      return fmtMoney(m.value)
    case 'secs':
      return `${m.value} s`
    default:
      return String(m.value)
  }
}

function AreaDetail({ a }: { a: AreaResult }) {
  return (
    <div className="rounded-lg border border-line p-3">
      <div className="mb-2 flex items-center gap-2">
        <LetterBadge letter={a.letter} />
        <span className="font-medium">{AREA_LABEL[a.area]}</span>
        <span className="text-[12px] text-muted">
          {a.weight}% of the grade{a.score != null ? ` · ${Math.floor(a.score)} of 100` : ' · not enough data yet'}
        </span>
      </div>
      <table className="w-full text-left text-[12.5px]">
        <tbody>
          {a.measures.map((m) => (
            <tr key={m.key} className="border-t border-line align-top">
              <td className="py-1.5 pr-2">
                {m.label}
                <div className="text-[11.5px] text-faint">
                  {m.basis}
                  {m.note ? ` · ${m.note}` : ''}
                </div>
              </td>
              <td className="py-1.5 pr-2 text-right tabular-nums">{value(m)}</td>
              <td className="w-[72px] py-1.5 text-right tabular-nums text-muted">{m.score == null ? <span className="text-faint">left out</span> : `${Math.round(m.score)}/100`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function GradesPanel({ className, storeIds = [], query }: { className?: string; storeIds?: number[]; query?: string }) {
  const q = useApi<GradesReport>(`/reports/grades${query ? `?${query}` : ''}`)
  const [open, setOpen] = useState<{ storeId: number; area: Area | null } | null>(null)
  if (q.isLoading) return <Panel className={className} title="Shop grades"><Loading /></Panel>
  if (!q.data?.shops.length) return null
  // Grades are always worked out across all the viewer's shops; a shop selection only narrows the rows shown.
  const d = storeIds.length ? { ...q.data, shops: q.data.shops.filter((s) => storeIds.includes(s.storeId)) } : q.data
  const toggle = (storeId: number, area: Area | null) => setOpen(open?.storeId === storeId && open.area === area ? null : { storeId, area })
  return (
    <Panel className={className} title="Shop grades" pad={false} actions={<span className="text-[12px] text-muted">{fmtDate(d.range.from)} – {fmtDate(d.range.to)}</span>}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-left">
          <thead>
            <tr className="border-b border-line text-[11px] font-medium uppercase tracking-wide text-faint">
              <th className="px-3 py-2.5">Shop</th>
              <th className="px-3 py-2.5 text-center">Overall</th>
              {AREAS.map((a) => (
                <th key={a} className="px-2 py-2.5 text-center" title={AREA_LABEL[a]}>
                  {AREA_SHORT[a]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {d.shops.map((s) => {
              const sel = open?.storeId === s.storeId
              return (
                <Fragment key={s.storeId}>
                  <tr className={cx('border-b border-line', sel && 'bg-sunken/60')}>
                    <td className="px-3 py-2 text-[14px] font-medium">{s.store}</td>
                    {s.isNew ? (
                      <td colSpan={AREAS.length + 1} className="px-3 py-2 text-center text-[12.5px] text-muted">
                        New: grades after 4 weeks on Crew
                      </td>
                    ) : (
                      <>
                        <td className="px-3 py-2 text-center">
                          <button className="inline-flex items-center gap-1.5" onClick={() => toggle(s.storeId, null)} title={s.score != null ? `${Math.floor(s.score)} of 100. Show everything` : undefined}>
                            <LetterBadge letter={s.letter} size="md" />
                            <Trend t={s.trend} />
                          </button>
                        </td>
                        {s.areas.map((a) => (
                          <td key={a.area} className="px-2 py-2 text-center">
                            <button onClick={() => toggle(s.storeId, a.area)} title={`${AREA_LABEL[a.area]}: show the numbers`} className={cx('rounded-md p-0.5', sel && open?.area === a.area && 'ring-1 ring-line-strong')}>
                              <LetterBadge letter={a.letter} />
                            </button>
                          </td>
                        ))}
                      </>
                    )}
                  </tr>
                  {sel && !s.isNew && (
                    <tr className="border-b border-line bg-sunken/30">
                      <td colSpan={AREAS.length + 2} className="p-3">
                        <div className="grid gap-3 lg:grid-cols-2">
                          {s.areas
                            .filter((a) => open!.area == null || a.area === open!.area)
                            .map((a) => (
                              <AreaDetail key={a.area} a={a} />
                            ))}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="border-t border-line px-3 py-2.5 text-[11.5px] text-faint">
        Last 13 weeks (turnover: 12 months). A 90+, B 80+, C 70+, D 60+. Sales count as growth against the shop's own history; other numbers against a target or the other shops. Numbers without enough data are left out; a letter needs at least 4 of the 5 areas. Arrows compare with the 13 weeks before, on the numbers both have. Click a letter to see why. How grades work is on Reports → Shops.
      </p>
    </Panel>
  )
}

/** Shop report column: the overall letter and arrow, with the area letters on hover. */
export function useGrades() {
  return useApi<GradesReport>('/reports/grades')
}

/** How grades work (Reports → Shops): the areas, their weights and how each number is scored, from the live settings. */
export function HowGradesWork() {
  const q = useApi<{ settings: Settings }>('/admin/settings')
  const [open, setOpen] = useState(false)
  const t = q.data?.settings.shopGrades
  return (
    <Panel title="How grades work" actions={<Button size="sm" variant="ghost" onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show'}</Button>}>
      <p className="text-[13.5px] text-muted">
        Each shop gets a score out of 100 for the last 13 weeks (turnover: 12 months): A 90+, B 80+, C 70+, D 60+, F below. Each area is the average of its numbers; the overall grade weighs the areas
        {t ? ` (${AREAS.map((a) => `${AREA_SHORT[a]} ${t.weights[a]}%`).join(', ')})` : ''}. Numbers without enough data are left out and their weight is shared out; a shop needs at least 4 of the 5 areas to get a letter. Some numbers have a target; others are ranked
        against the other shops (100 in the top tenth, 0 in the bottom tenth). An arrow means the overall score moved {t?.trendPoints ?? 3}+ points from the 13 weeks before. Shops in their first 4 weeks show New. Admins set the weights and targets.
      </p>
      {open && t && (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {gradeGuide(t).map((a) => (
            <div key={a.area}>
              <h3 className="text-[13.5px] font-semibold">
                {a.label} <span className="font-normal text-muted">· {a.weight}%</span>
              </h3>
              <ul className="mt-1 flex flex-col gap-1 text-[13px]">
                {a.measures.map((m) => (
                  <li key={m.label}>
                    <span className="font-medium">{m.label}</span> <span className="text-muted">· {m.how}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </Panel>
  )
}

/** Every area of one shop's grade with the numbers behind it (the Overview's grade window). */
export function GradeBreakdown({ shop }: { shop: ShopGrade }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] text-muted">
        {shop.score != null ? `${Math.floor(shop.score)} of 100 over the last 13 weeks` : 'Not enough data yet'}
        {shop.change != null ? ` · ${Math.abs(shop.change) < 1 ? 'about the same as' : `${shop.change > 0 ? 'up' : 'down'} ${Math.abs(Math.round(shop.change))} points from`} the 13 weeks before` : ''}. How grades work is on Reports → Shops.
      </p>
      <div className="grid gap-3 lg:grid-cols-2">
        {shop.areas.map((a) => (
          <AreaDetail key={a.area} a={a} />
        ))}
      </div>
    </div>
  )
}
