// Employee scorecard (docs/shop-grades.md §2): this person against their shop, Ahead / On par / Behind with both
// numbers. Never a letter grade. On the person page and in raise checks; managers, regionals and admins only.
import type { Mark, ScoreLine } from '../../../shared/scorecard'
import { MARK_LABEL } from '../../../shared/scorecard'
import { fmtDate, fmtMoney } from '../../../shared/dates'
import { useApi } from '../lib/api'
import { Eyebrow, Panel, Pill, type Status } from '../ui/kit'

interface Card {
  range: { from: string; to: string } | null
  store?: string
  lines: ScoreLine[]
  summary: string | null
}

const TONE: Record<Mark, Status> = { ahead: 'success', par: 'neutral', behind: 'accent', thin: 'inert', info: 'inert' }
const GROUP = { register: 'At the register', positions: 'By position', reliability: 'Reliability' } as const

function value(v: number | null, l: ScoreLine): string {
  if (v == null) return '—'
  switch (l.unit) {
    case 'cents':
      return fmtMoney(v)
    case 'pct':
      return `${Math.round(v)}%`
    case 'secs':
      return `${Math.round(v)} s`
    case 'pace':
      return v === 0 ? 'usual' : `${v > 0 ? '+' : '−'}${Math.round(Math.abs(v) * 100)}%`
    default:
      return String(v)
  }
}

function Body({ d }: { d: Card }) {
  if (!d.range || !d.lines.length) return <p className="text-[13px] text-muted">Not enough data yet. The scorecard fills in from Touchpoint as they work.</p>
  const groups = (['register', 'positions', 'reliability'] as const).filter((g) => d.lines.some((l) => l.group === g))
  return (
    <div className="flex flex-col gap-3 text-[13px]">
      {d.summary && <p className="font-medium">{d.summary}</p>}
      {groups.map((g) => (
        <div key={g} className="overflow-x-auto">
          <table className="w-full min-w-[420px] text-left">
            <thead>
              <tr className="text-[11.5px] uppercase tracking-wide text-faint">
                <th className="py-1 font-semibold">{GROUP[g]}</th>
                <th className="py-1 text-right font-semibold">Them</th>
                <th className="py-1 text-right font-semibold">Shop</th>
                <th className="w-[150px] py-1 pl-3 font-semibold" />
              </tr>
            </thead>
            <tbody>
              {d.lines
                .filter((l) => l.group === g)
                .map((l) => (
                  <tr key={l.key} className="border-t border-line align-top">
                    <td className="py-1.5">
                      {l.label}
                      {l.estimate && <span className="text-faint"> (estimate)</span>}
                      {l.note && <div className="text-[11.5px] text-faint">{l.note}</div>}
                    </td>
                    <td className="py-1.5 text-right tabular-nums">{value(l.them, l)}</td>
                    <td className="py-1.5 text-right tabular-nums text-muted">{l.shop == null ? '' : value(l.shop, l)}</td>
                    <td className="py-1.5 pl-3">{l.mark !== 'info' && <Pill status={TONE[l.mark]}>{MARK_LABEL[l.mark]}</Pill>}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ))}
      <p className="text-[11.5px] text-faint">
        {fmtDate(d.range.from)} – {fmtDate(d.range.to)}, compared with {d.store ?? 'their shop'}. Rush pace is an estimate: sales per labor hour in the shop's busiest hours when they were at that position, against the usual. Within 5% (3 points for percentages) is On par. No grade: use it to know what to coach.
      </p>
    </div>
  )
}

export function ScorecardPanel({ userId }: { userId: number }) {
  const q = useApi<Card>(`/store-data/person/${userId}`)
  if (!q.data) return null
  return <Panel title="Scorecard · last 13 weeks">{<Body d={q.data} />}</Panel>
}

/** For raise checks: the same, without the panel. Hidden when it can't load. */
export function ScorecardCompact({ userId }: { userId: number }) {
  const q = useApi<Card>(`/store-data/person/${userId}`)
  if (!q.data || !q.data.lines.length) return null
  return (
    <div className="rounded-lg border border-line p-3">
      <Eyebrow>Scorecard · last 13 weeks</Eyebrow>
      <div className="mt-2">
        <Body d={q.data} />
      </div>
    </div>
  )
}
