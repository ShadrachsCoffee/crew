// Shift swaps (docs/shift-swaps.md): crew give away or trade shifts on My schedule; managers approve.
import { useState } from 'react'
import { fmtDate, fmtDuration, fmtMinutesOfDay } from '../../../shared/dates'
import { pastCutoff, SWAP_STATUS_LABEL, type SwapStatus } from '../../../shared/shiftSwaps'
import { api, useAction, useApi } from '../lib/api'
import { Button, ErrorNote, Field, Modal, Pill, Textarea, toast, type Status } from '../ui/kit'

export interface SwapShift {
  id: number
  userId: number
  date: string
  startMin: number
  endMin: number
  startsAt: number
}
interface Check {
  blocked: string[]
  warnings: string[]
  weekBefore: number
  weekAfter: number
}
export interface SwapReq {
  id: number
  kind: 'give' | 'trade'
  status: SwapStatus
  note: string | null
  decisionNote: string | null
  fromUserId: number
  fromName: string
  toUserId: number | null
  toName: string | null
  shift: SwapShift | null
  target: SwapShift | null
  to: Check | null
  from: Check | null
  mine: boolean
}
interface Pickup {
  id: number
  fromName: string
  shift: SwapShift
  warnings: string[]
}
export interface MySwaps {
  requests: SwapReq[]
  pickups: Pickup[]
}

const OPEN: SwapStatus[] = ['offered', 'asked', 'waiting']
const first = (n: string | null) => (n ?? '').split(' ')[0]
export const shiftLine = (s: SwapShift) => `${fmtDate(s.date, true)} · ${fmtMinutesOfDay(s.startMin)} – ${fmtMinutesOfDay(s.endMin)}`
const STATUS_PILL: Record<SwapStatus, Status> = { offered: 'pending', asked: 'pending', waiting: 'pending', approved: 'success', denied: 'inert', declined: 'inert', cancelled: 'neutral', expired: 'neutral' }

/** Shifts I can pick up, trades asked of me, and shifts I picked up (waiting for the manager). Shown above My schedule. */
export function MySwapPanels({ data }: { data: MySwaps }) {
  const pickup = useAction((id: number) => api(`/swaps/${id}/pickup`, { method: 'POST' }))
  const accept = useAction((id: number) => api(`/swaps/${id}/accept`, { method: 'POST' }))
  const decline = useAction((id: number) => api(`/swaps/${id}/decline`, { method: 'POST' }))
  const release = useAction((id: number) => api(`/swaps/${id}/release`, { method: 'POST' }))
  const asked = data.requests.filter((r) => !r.mine && r.kind === 'trade' && r.status === 'asked')
  const taking = data.requests.filter((r) => !r.mine && r.status === 'waiting')
  const err = pickup.error ?? accept.error ?? decline.error ?? release.error
  if (!asked.length && !taking.length && !data.pickups.length) return null
  return (
    <div className="mb-3 flex flex-col gap-2">
      {err && <ErrorNote error={err} />}
      {asked.map((r) => (
        <Box key={r.id} title={`${first(r.fromName)} asked to trade`}>
          <div>
            You'd work <b>{r.shift && shiftLine(r.shift)}</b>
            <br />
            instead of <b>{r.target && shiftLine(r.target)}</b>
          </div>
          <div className="mt-1 flex gap-2">
            <Button size="sm" variant="primary" loading={accept.isPending} onClick={() => accept.mutate(r.id, { onSuccess: () => toast('Accepted. Your manager will decide.') })}>
              Accept
            </Button>
            <Button size="sm" onClick={() => decline.mutate(r.id, { onSuccess: () => toast('Declined.') })}>
              Decline
            </Button>
          </div>
        </Box>
      ))}
      {taking.map((r) => (
        <Box key={r.id} title={r.kind === 'give' ? `You picked up ${first(r.fromName)}'s shift` : `You accepted ${first(r.fromName)}'s trade`}>
          <div>
            <b>{r.shift && shiftLine(r.shift)}</b> · waiting for your manager. It's still {first(r.fromName)}'s shift until then.
          </div>
          {r.kind === 'give' && (
            <div className="mt-1">
              <Button size="sm" onClick={() => release.mutate(r.id, { onSuccess: () => toast("You let it go. It's up for grabs again.") })}>
                Let it go
              </Button>
            </div>
          )}
        </Box>
      ))}
      {data.pickups.length > 0 && (
        <Box title="Shifts you can pick up">
          {data.pickups.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 first:border-0 first:pt-0">
              <div>
                <div className="font-medium tabular-nums">{shiftLine(p.shift)}</div>
                <div className="text-[12.5px] text-muted">
                  {first(p.fromName)} is giving it away
                </div>
                {p.warnings.map((w) => (
                  <div key={w} className="text-[12px]" style={{ color: 'var(--status-warning)' }}>
                    {w}
                  </div>
                ))}
              </div>
              <Button size="sm" variant="primary" loading={pickup.isPending && pickup.variables === p.id} onClick={() => pickup.mutate(p.id, { onSuccess: () => toast('Picked up. Your manager will decide.') })}>
                Pick up
              </Button>
            </div>
          ))}
        </Box>
      )}
    </div>
  )
}

function Box({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5 rounded-xl border bg-surface p-3.5 text-[13px]" style={{ borderLeft: '3px solid var(--accent)' }}>
      <div className="text-[14px] font-medium">{title}</div>
      {children}
    </section>
  )
}

/** A small text link with a finger-sized tap area on phones (the visible text stays small). */
const TAP_LINK = "relative font-medium text-accent hover:underline after:absolute after:-inset-x-1.5 after:-inset-y-3 after:content-['']"

/** Under one of my shifts: Give away / Trade, or where its request stands. */
export function ShiftSwapControls({ shift, requests, published }: { shift: SwapShift; requests: SwapReq[]; published: boolean }) {
  const [open, setOpen] = useState<'give' | 'trade' | null>(null)
  const cancel = useAction((id: number) => api(`/swaps/${id}/cancel`, { method: 'POST' }))
  const mine = requests.filter((r) => r.mine && (r.shift?.id === shift.id || r.target?.id === shift.id))
  const current = mine.find((r) => OPEN.includes(r.status))
  const last = current ?? mine.sort((a, b) => b.id - a.id)[0]
  // A trade someone asked of me on this shift is shown in the panels above.
  if (!published || shift.startsAt <= Date.now()) return null
  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px]">
      {current ? (
        <>
          <Pill status={STATUS_PILL[current.status]}>{statusText(current)}</Pill>
          <button type="button" className={TAP_LINK} onClick={() => cancel.mutate(current.id, { onSuccess: () => toast('Request cancelled. The shift is still yours.') })}>
            Cancel request
          </button>
        </>
      ) : (
        <>
          {last && last.status === 'denied' && (
            <span className="text-muted">
              Swap not approved{last.decisionNote ? `: "${last.decisionNote}"` : ''}
            </span>
          )}
          {pastCutoff(shift.startsAt, Date.now()) ? (
            <span className="text-faint">Starts within 12 hours: call your manager to swap it.</span>
          ) : (
            <>
              <button type="button" className={TAP_LINK} onClick={() => setOpen('give')}>
                Give away
              </button>
              <button type="button" className={TAP_LINK} onClick={() => setOpen('trade')}>
                Trade
              </button>
            </>
          )}
        </>
      )}
      {open === 'give' && <GiveModal shift={shift} onClose={() => setOpen(null)} />}
      {open === 'trade' && <TradeModal shift={shift} onClose={() => setOpen(null)} />}
    </div>
  )
}

function statusText(r: SwapReq) {
  if (r.status === 'offered') return 'Up for grabs'
  if (r.status === 'asked') return `Trade asked · waiting for ${first(r.toName)}`
  if (r.status === 'waiting') return `${first(r.toName)} ${r.kind === 'give' ? 'picked it up' : 'accepted'} · waiting for your manager`
  return SWAP_STATUS_LABEL[r.status]
}

function GiveModal({ shift, onClose }: { shift: SwapShift; onClose: () => void }) {
  const [note, setNote] = useState('')
  const give = useAction(() => api('/swaps', { body: { kind: 'give', shiftId: shift.id, note } }))
  return (
    <Modal
      open
      onClose={onClose}
      title="Give away this shift"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!note.trim()} loading={give.isPending} onClick={() => give.mutate(undefined, { onSuccess: () => (onClose(), toast("It's up for grabs. You'll get a text when your manager decides.")) })}>
            Give away
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-[13.5px]">
        <div className="font-medium tabular-nums">{shiftLine(shift)}</div>
        <div className="text-muted">Teammates who can work it will see it and can pick it up. Your manager approves. Until then it's still your shift.</div>
        <Field label="Why are you giving it away?" hint="Only your manager (or whoever covers for them) sees this.">
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        </Field>
        {give.error && <ErrorNote error={give.error} />}
      </div>
    </Modal>
  )
}

interface TradeOption {
  shift: SwapShift
  name: string
  ok: boolean
  why: string[]
}

function TradeModal({ shift, onClose }: { shift: SwapShift; onClose: () => void }) {
  const q = useApi<{ options: TradeOption[] }>(`/swaps/trade-options?shiftId=${shift.id}`)
  const [pick, setPick] = useState<number | null>(null)
  const [note, setNote] = useState('')
  const [showAll, setShowAll] = useState(false)
  const ask = useAction(() => api('/swaps', { body: { kind: 'trade', shiftId: shift.id, targetShiftId: pick, note } }))
  const options = q.data?.options ?? []
  const ok = options.filter((o) => o.ok)
  const shown = showAll ? options : ok
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Trade this shift"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={pick == null || !note.trim()} loading={ask.isPending} onClick={() => ask.mutate(undefined, { onSuccess: () => (onClose(), toast('Trade asked. Your teammate accepts, then your manager decides.')) })}>
            Ask to trade
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-[13.5px]">
        <div>
          Your shift: <span className="font-medium tabular-nums">{shiftLine(shift)}</span>
        </div>
        <div className="text-muted">Pick a teammate's shift this week. They accept, then your manager approves.</div>
        {q.isLoading ? (
          <div className="text-muted">Loading…</div>
        ) : !ok.length && !showAll ? (
          <div className="text-muted">No shift this week can be traded for yours.</div>
        ) : null}
        <div className="flex max-h-[45vh] flex-col overflow-y-auto rounded-xl border">
          {shown.map((o) => (
            <button
              key={o.shift.id}
              type="button"
              disabled={!o.ok}
              onClick={() => setPick(o.shift.id)}
              className="flex items-start justify-between gap-3 border-t border-line px-3 py-2.5 text-left first:border-0 enabled:hover:bg-sunken disabled:cursor-not-allowed"
              style={pick === o.shift.id ? { background: 'var(--accent-wash)' } : undefined}
            >
              <div>
                <div className={o.ok ? 'font-medium' : 'text-muted'}>{o.name}</div>
                <div className="text-[12.5px] tabular-nums text-muted">
                  {shiftLine(o.shift)} · {fmtDuration(o.shift.endMin - o.shift.startMin)}
                </div>
                {o.why.map((w) => (
                  <div key={w} className="text-[12px] text-faint">
                    {w}
                  </div>
                ))}
              </div>
              {pick === o.shift.id && <Pill status="accent">Picked</Pill>}
            </button>
          ))}
        </div>
        {options.length > ok.length && (
          <button type="button" className="self-start text-[12.5px] font-medium text-accent hover:underline" onClick={() => setShowAll(!showAll)}>
            {showAll ? 'Only shifts that work' : `Show all ${options.length} (and why the others can't)`}
          </button>
        )}
        <Field label="Why do you want to trade?" hint="Only your manager (or whoever covers for them) sees this.">
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} rows={2} />
        </Field>
        {ask.error && <ErrorNote error={ask.error} />}
      </div>
    </Modal>
  )
}

/** For store managers (and regionals, admins): swaps waiting for a decision at a store. */
export function SwapApprovals({ storeId, compact }: { storeId: number; compact?: boolean }) {
  const q = useApi<{ requests: SwapReq[] }>(`/swaps?storeId=${storeId}`)
  const approve = useAction((id: number) => api(`/swaps/${id}/approve`, { method: 'POST' }))
  const [denying, setDenying] = useState<SwapReq | null>(null)
  const rows = q.data?.requests ?? []
  if (!rows.length) return null
  return (
    <section className={compact ? 'flex flex-col' : 'mb-4 flex flex-col rounded-xl border bg-surface p-3.5'}>
      {!compact && <div className="mb-1 text-[14px] font-medium">Shift swaps to approve ({rows.length})</div>}
      {approve.error && <ErrorNote error={approve.error} />}
      {rows.map((r) => (
        <div key={r.id} className="flex flex-col gap-1 border-t border-line py-2.5 text-[13px] first:border-0">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              {r.kind === 'give' ? (
                <>
                  <b>{r.toName}</b> takes <b>{first(r.fromName)}</b>'s shift
                  <div className="tabular-nums text-muted">{r.shift && shiftLine(r.shift)}</div>
                </>
              ) : (
                <>
                  <b>{r.fromName}</b> and <b>{r.toName}</b> trade
                  <div className="tabular-nums text-muted">
                    {first(r.fromName)}: {r.shift && shiftLine(r.shift)} → {first(r.toName)}
                    <br />
                    {first(r.toName)}: {r.target && shiftLine(r.target)} → {first(r.fromName)}
                  </div>
                </>
              )}
              {r.note && (
                <div>
                  <span className="text-muted">Why:</span> {r.note}
                </div>
              )}
            </div>
            <div className="flex gap-2">
              <Button size="sm" onClick={() => setDenying(r)}>
                Deny
              </Button>
              <Button size="sm" variant="primary" loading={approve.isPending && approve.variables === r.id} onClick={() => approve.mutate(r.id, { onSuccess: () => toast('Approved. Both were texted.') })}>
                Approve
              </Button>
            </div>
          </div>
          <CheckLine name={first(r.toName)} c={r.to} />
          <CheckLine name={first(r.fromName)} c={r.from} />
        </div>
      ))}
      {denying && <DenyModal r={denying} onClose={() => setDenying(null)} />}
    </section>
  )
}

function CheckLine({ name, c }: { name: string; c: Check | null }) {
  if (!c) return null
  return (
    <div className="text-[12.5px]">
      <span className="text-muted">
        {name}: {fmtDuration(c.weekBefore)} → {fmtDuration(c.weekAfter)} this week
      </span>
      {[...c.blocked, ...c.warnings].map((w) => (
        <span key={w} className="ml-2" style={{ color: 'var(--status-warning)' }}>
          · {w}
        </span>
      ))}
    </div>
  )
}

function DenyModal({ r, onClose }: { r: SwapReq; onClose: () => void }) {
  const [note, setNote] = useState('')
  const deny = useAction(() => api(`/swaps/${r.id}/deny`, { body: { note } }))
  return (
    <Modal
      open
      onClose={onClose}
      title="Deny this swap"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!note.trim()} loading={deny.isPending} onClick={() => deny.mutate(undefined, { onSuccess: () => (onClose(), toast('Denied. Both were texted.')) })}>
            Deny
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-[13.5px]">
        <div className="text-muted">Both people get a text with your note.</div>
        <Field label="Why">
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} autoFocus />
        </Field>
        {deny.error && <ErrorNote error={deny.error} />}
      </div>
    </Modal>
  )
}
