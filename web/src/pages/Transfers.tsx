import { useMemo, useState } from 'react'
import { addDays, fmtDate, fmtMoney } from '../../../shared/dates'
import { MAX_ORDER_QTY } from '../../../shared/orders'
import { describeDifference, MAX_UNIT_COST_CENTS, TRANSFER_BACKDATE_DAYS, TRANSFER_CONFIRM_DAYS, TRANSFER_STATUS_LABEL, transferDifferences, type TransferStatus } from '../../../shared/transfers'
import { useApp } from '../App'
import { api, useAction, useApi } from '../lib/api'
import { Button, Checkbox, cx, Empty, ErrorNote, Field, Input, Loading, Modal, PageHeader, Panel, Pill, Row, Segmented, Select, Stat, Textarea, toast, type Status } from '../ui/kit'

/**
 * Transfers between shops (docs/orders.md §3, built Dec 15, 2026): the shop that gave product records it, the shop that
 * got it confirms or says it doesn't match, and the Regional Manager sorts out a mismatch on the Order report.
 */

interface TLine {
  productId: number
  quantity: number
  receivedQuantity: number | null
  name: string
  unit: string
  category: string | null
  costCents: number | null
}
export interface Transfer {
  id: number
  fromStoreId: number
  fromStore: string
  toStoreId: number
  toStore: string
  status: TransferStatus
  transferDate: string
  note: string | null
  createdBy: string
  createdAt: number
  answeredBy: string | null
  answeredAt: number | null
  mismatchNote: string | null
  resolvedBy: string | null
  resolvedAt: number | null
  resolveNote: string | null
  overdue: boolean
  pricedAt: number | null
  pricedBy: string | null
  valueCents: number | null // null until every line has a price
  items: TLine[]
}
interface TransferPage {
  store: { id: number; name: string; timezone: string }
  today: string
  stores: { id: number; name: string }[]
  products: { id: number; name: string; unit: string; category: string | null }[]
  transfers: Transfer[]
}

const STATUS_PILL: Record<TransferStatus, Status> = { sent: 'pending', confirmed: 'success', mismatch: 'accent', resolved: 'neutral', cancelled: 'inert' }
const units = (t: Transfer) => t.items.reduce((a, i) => a + i.quantity, 0)
const summary = (t: Transfer) => `${t.items.length} item${t.items.length === 1 ? '' : 's'} · ${units(t)} total`

function useTransferStore() {
  const { me, store } = useApp()
  const ids = me.orderStoreIds
  return store && ids.includes(store.id) ? store.id : (me.homeStore && ids.includes(me.homeStore.id) ? me.homeStore.id : ids[0]) ?? null
}

export function TransfersPage() {
  const storeId = useTransferStore()
  const q = useApi<TransferPage>(storeId ? `/transfers?storeId=${storeId}` : null)
  const [recording, setRecording] = useState(false)
  if (!storeId) return <Empty title="No shop to transfer for" icon="store" />
  if (q.error) return <ErrorNote error={q.error} />
  if (!q.data) return <Loading />
  const d = q.data
  if (recording) return <TransferBuilder d={d} onDone={() => setRecording(false)} />
  const waiting = d.transfers.filter((t) => t.toStoreId === d.store.id && t.status === 'sent')
  const rest = d.transfers.filter((t) => !waiting.includes(t))
  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Transfer product"
        subtitle={`${d.store.name} · product given to or from another shop`}
        actions={
          <Button variant="primary" icon="plus" onClick={() => setRecording(true)}>
            Record a transfer
          </Button>
        }
      />
      {waiting.length > 0 && (
        <Panel title={`Waiting for you to confirm (${waiting.length})`} className="mb-4">
          <p className="mb-2 text-[12.5px] text-muted">Check what came in. If it doesn’t match, say what arrived; your regional manager sorts it out.</p>
          <div className="flex flex-col gap-2">
            {waiting.map((t) => (
              <IncomingRow key={t.id} t={t} />
            ))}
          </div>
        </Panel>
      )}
      <Panel title="Transfers, last 90 days">
        {!rest.length ? (
          <div className="text-[13px] text-muted">No transfers yet. When you give product to another shop, record it here; their manager confirms it arrived.</div>
        ) : (
          <div className="flex flex-col gap-2">
            {rest.map((t) => (
              <HistoryRow key={t.id} t={t} storeId={d.store.id} />
            ))}
          </div>
        )}
      </Panel>
    </div>
  )
}

function Lines({ t }: { t: Transfer }) {
  const diffs = transferDifferences(t.items)
  return (
    <div className="mt-1 flex flex-col gap-0.5 text-[12.5px]">
      {t.items.map((i) => (
        <div key={i.productId}>
          {i.quantity} × {i.name} <span className="text-faint">({i.unit})</span>
          {i.receivedQuantity != null && i.receivedQuantity !== i.quantity && <span className="text-accent"> · arrived {i.receivedQuantity}</span>}
        </div>
      ))}
      {t.note && <div className="text-muted">Note: {t.note}</div>}
      {t.mismatchNote && (
        <div className="text-accent">
          Doesn’t match ({t.answeredBy}): {t.mismatchNote}
          {diffs.length > 0 && ` · ${diffs.map(describeDifference).join('; ')}`}
        </div>
      )}
      {t.resolveNote && (
        <div className="text-muted">
          Sorted out by {t.resolvedBy}: {t.resolveNote}
        </div>
      )}
    </div>
  )
}

function IncomingRow({ t }: { t: Transfer }) {
  const confirm = useAction(() => api(`/transfers/${t.id}/confirm`, { body: {} }))
  const [mismatch, setMismatch] = useState(false)
  return (
    <Row
      title={
        <span className="flex flex-wrap items-center gap-1.5">
          From {t.fromStore}
          {t.overdue && <Pill status="accent">Over {TRANSFER_CONFIRM_DAYS} days</Pill>}
        </span>
      }
      meta={`${fmtDate(t.transferDate, true)} · ${summary(t)} · recorded by ${t.createdBy}`}
      actions={
        <span className="flex gap-1.5">
          <Button size="sm" variant="ghost" onClick={() => setMismatch(true)}>
            Doesn’t match
          </Button>
          <Button size="sm" variant="primary" loading={confirm.isPending} onClick={() => confirm.mutate(undefined, { onSuccess: () => toast('Confirmed.') })}>
            Confirm
          </Button>
        </span>
      }
    >
      <Lines t={t} />
      <ErrorNote error={confirm.error} />
      {mismatch && <MismatchModal t={t} onClose={() => setMismatch(false)} />}
    </Row>
  )
}

function MismatchModal({ t, onClose }: { t: Transfer; onClose: () => void }) {
  const [got, setGot] = useState<Record<number, string>>(() => Object.fromEntries(t.items.map((i) => [i.productId, String(i.quantity)])))
  const [note, setNote] = useState('')
  const save = useAction(() =>
    api(`/transfers/${t.id}/mismatch`, { body: { note, received: t.items.map((i) => ({ productId: i.productId, quantity: Math.min(MAX_ORDER_QTY, Number(got[i.productId] || 0)) })) } }),
  )
  return (
    <Modal
      open
      onClose={onClose}
      title={`Doesn’t match: from ${t.fromStore}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} disabled={!note.trim()} onClick={() => save.mutate(undefined, { onSuccess: () => (toast('Sent to your regional manager.'), onClose()) })}>
            Send to regional manager
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="text-[13px] text-muted">Enter what actually arrived.</div>
        <div className="flex flex-col">
          {t.items.map((i) => (
            <div key={i.productId} className="flex items-center gap-3 border-b border-line py-1.5 text-[13.5px] last:border-b-0">
              <div className="min-w-0 flex-1">
                {i.name} <span className="text-faint">· {i.unit} · sent {i.quantity}</span>
              </div>
              <Input aria-label={`${i.name} arrived`} inputMode="numeric" className="h-8 w-16 text-center tabular-nums" value={got[i.productId]} onChange={(e) => setGot({ ...got, [i.productId]: e.target.value.replace(/\D/g, '') })} />
            </div>
          ))}
        </div>
        <Field label="What didn’t match">
          <Textarea rows={3} maxLength={500} value={note} placeholder="e.g. Only 4 bags of Colombian came, and a case of Coke we didn’t ask for" onChange={(e) => setNote(e.target.value)} />
        </Field>
        <ErrorNote error={save.error} />
      </div>
    </Modal>
  )
}

function HistoryRow({ t, storeId }: { t: Transfer; storeId: number }) {
  const [open, setOpen] = useState(false)
  const out = t.fromStoreId === storeId
  const cancel = useAction(() => api(`/transfers/${t.id}/cancel`, { body: {} }))
  return (
    <Row
      title={
        <span className="flex flex-wrap items-center gap-1.5">
          {out ? `To ${t.toStore}` : `From ${t.fromStore}`}
          <Pill status={STATUS_PILL[t.status]}>{TRANSFER_STATUS_LABEL[t.status]}</Pill>
          {out && t.overdue && <Pill status="pending">Not confirmed yet</Pill>}
        </span>
      }
      meta={`${fmtDate(t.transferDate, true)} · ${summary(t)} · recorded by ${t.createdBy}${t.answeredBy && t.status === 'confirmed' ? ` · confirmed by ${t.answeredBy}` : ''}`}
      actions={
        out && t.status === 'sent' ? (
          <Button size="sm" variant="ghost" loading={cancel.isPending} onClick={(e) => (e.stopPropagation(), cancel.mutate(undefined, { onSuccess: () => toast('Cancelled.') }))}>
            Cancel
          </Button>
        ) : undefined
      }
      onClick={() => setOpen(!open)}
    >
      {open && <Lines t={t} />}
      <ErrorNote error={cancel.error} />
    </Row>
  )
}

function TransferBuilder({ d, onDone }: { d: TransferPage; onDone: () => void }) {
  const [to, setTo] = useState<number | ''>('')
  const [date, setDate] = useState(d.today)
  const [note, setNote] = useState('')
  const [qty, setQty] = useState<Record<number, number>>({})
  const [filter, setFilter] = useState('')
  const items = Object.entries(qty)
    .filter(([, n]) => n > 0)
    .map(([id, n]) => ({ productId: Number(id), quantity: n }))
  const save = useAction(() => api('/transfers', { body: { storeId: d.store.id, toStoreId: to, transferDate: date, note, items } }))
  const groups = useMemo(() => {
    const f = filter.trim().toLowerCase()
    const m = new Map<string, TransferPage['products']>()
    for (const p of d.products) if (!f || p.name.toLowerCase().includes(f) || (p.category ?? '').toLowerCase().includes(f)) m.set(p.category ?? 'Other', [...(m.get(p.category ?? 'Other') ?? []), p])
    return [...m.entries()]
  }, [d.products, filter])
  const set = (id: number, n: number) => setQty({ ...qty, [id]: Math.max(0, Math.min(MAX_ORDER_QTY, Math.round(n) || 0)) })
  const count = items.reduce((a, i) => a + i.quantity, 0)
  const toName = d.stores.find((s) => s.id === to)?.name
  return (
    <div className="animate-fade-in">
      <PageHeader title="Record a transfer" subtitle={`Product ${d.store.name} gave another shop`} actions={<Button onClick={onDone}>Cancel</Button>} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Panel title="Items" actions={<Input aria-label="Find an item" placeholder="Find an item" className="h-8 w-44" value={filter} onChange={(e) => setFilter(e.target.value)} />}>
          <div className="flex flex-col gap-4">
            {groups.map(([cat, list]) => (
              <section key={cat}>
                <div className="mb-1 text-[12px] font-medium uppercase tracking-wide text-faint">{cat}</div>
                <div className="flex flex-col">
                  {list.map((p) => (
                    <div key={p.id} className={cx('flex items-center gap-3 border-b border-line py-1.5 last:border-b-0', qty[p.id] > 0 && 'font-medium')}>
                      <div className="min-w-0 flex-1 text-[13.5px]">
                        {p.name} <span className="font-normal text-faint">· {p.unit}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button size="sm" variant="ghost" aria-label={`One less ${p.name}`} disabled={!qty[p.id]} onClick={() => set(p.id, (qty[p.id] ?? 0) - 1)}>
                          −
                        </Button>
                        <Input aria-label={`${p.name} quantity`} inputMode="numeric" className="h-8 w-14 text-center tabular-nums" value={qty[p.id] ? String(qty[p.id]) : ''} placeholder="0" onChange={(e) => set(p.id, Number(e.target.value.replace(/\D/g, '')))} />
                        <Button size="sm" variant="ghost" aria-label={`One more ${p.name}`} onClick={() => set(p.id, (qty[p.id] ?? 0) + 1)}>
                          +
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </Panel>
        <div className="order-first flex flex-col gap-4 lg:sticky lg:top-4 lg:order-none lg:self-start">
          <Panel title="Transfer">
            <div className="flex flex-col gap-3">
              <Field label="Went to">
                <Select value={to} onChange={(e) => setTo(e.target.value ? Number(e.target.value) : '')}>
                  <option value="">Pick a shop</option>
                  {d.stores.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Day it went" hint={`Today or up to ${TRANSFER_BACKDATE_DAYS} days back.`}>
                <Input type="date" value={date} min={addDays(d.today, -TRANSFER_BACKDATE_DAYS)} max={d.today} onChange={(e) => setDate(e.target.value)} />
              </Field>
              <Field label="Note (optional)" hint="Anything not on the product list goes here.">
                <Textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
              <div className="text-[13px] text-muted">{items.length ? `${items.length} item${items.length === 1 ? '' : 's'} · ${count} total` : 'Nothing added yet.'}</div>
              <ErrorNote error={save.error} />
              <Button variant="primary" icon="transfer" disabled={!items.length || !to || !date} loading={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => (toast(`Recorded. ${toName}’s manager will confirm it.`), onDone()) })}>
                Record transfer
              </Button>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Pricing (Admins): a transfer with a product that has no cost waits here to be priced and pushed through
// (Dustin, Dec 15, 2026). Regional Managers don't price; they see the values in the report.
// ---------------------------------------------------------------------------

type PricingTransfer = Omit<Transfer, 'items'> & { items: (TLine & { productCostCents: number | null })[] }

export function TransferPricingPage() {
  const [show, setShow] = useState<'unpriced' | 'all'>('unpriced')
  const q = useApi<{ transfers: PricingTransfer[] }>(`/transfers/pricing?show=${show}`)
  const [pricing, setPricing] = useState<PricingTransfer | null>(null)
  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Transfer pricing"
        subtitle="Transfers with a product that has no price wait here. Price them to push them through to the reports."
        actions={
          <Segmented
            value={show}
            onChange={setShow}
            options={[
              { value: 'unpriced', label: 'Needs a price' },
              { value: 'all', label: 'All, last 90 days' },
            ]}
          />
        }
      />
      {!q.data ? (
        <Loading />
      ) : !q.data.transfers.length ? (
        <Empty title={show === 'unpriced' ? 'Nothing to price' : 'No transfers'} icon="check">
          {show === 'unpriced' ? 'Every transfer has a price. Transfers whose products all have prices are priced when they’re recorded.' : 'No transfers in the last 90 days.'}
        </Empty>
      ) : (
        <div className="flex flex-col gap-2">
          {q.data.transfers.map((t) => (
            <Row
              key={t.id}
              attention={t.valueCents == null}
              title={
                <span className="flex flex-wrap items-center gap-1.5">
                  {t.fromStore} → {t.toStore}
                  <Pill status={STATUS_PILL[t.status]}>{TRANSFER_STATUS_LABEL[t.status]}</Pill>
                  {t.valueCents == null ? <Pill status="pending">Needs a price</Pill> : <span className="font-medium tabular-nums">{fmtMoney(t.valueCents)}</span>}
                </span>
              }
              meta={`${fmtDate(t.transferDate, true)} · ${summary(t)} · recorded by ${t.createdBy}${t.pricedBy ? ` · priced by ${t.pricedBy}` : ''}`}
              actions={
                <Button size="sm" variant={t.valueCents == null ? 'primary' : 'ghost'} onClick={() => setPricing(t)}>
                  {t.valueCents == null ? 'Price it' : 'Change price'}
                </Button>
              }
            >
              <Lines t={t} />
            </Row>
          ))}
        </div>
      )}
      {pricing && <PriceModal t={pricing} onClose={() => setPricing(null)} />}
    </div>
  )
}

const toCents = (v: string) => (v.trim() === '' ? null : Math.round(Number(v) * 100))

function PriceModal({ t, onClose }: { t: PricingTransfer; onClose: () => void }) {
  const [price, setPrice] = useState<Record<number, string>>(() => Object.fromEntries(t.items.map((i) => [i.productId, i.costCents != null ? (i.costCents / 100).toFixed(2) : i.productCostCents != null ? (i.productCostCents / 100).toFixed(2) : ''])))
  const noProductCost = t.items.filter((i) => i.productCostCents == null)
  const [saveToProducts, setSaveToProducts] = useState(noProductCost.length > 0)
  const cents = t.items.map((i) => toCents(price[i.productId] ?? ''))
  const bad = cents.some((c) => c == null || !Number.isFinite(c) || c < 0 || c > MAX_UNIT_COST_CENTS)
  const total = bad ? null : t.items.reduce((a, i, k) => a + cents[k]! * (i.receivedQuantity ?? i.quantity), 0)
  const save = useAction(() => api<{ productCostsSet: number }>(`/transfers/${t.id}/price`, { body: { lines: t.items.map((i, k) => ({ productId: i.productId, costCents: cents[k] })), saveToProducts } }))
  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={`Price: ${t.fromStore} → ${t.toStore}, ${fmtDate(t.transferDate, true)}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={bad} loading={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: (r) => (toast(r.productCostsSet ? `Priced. ${r.productCostsSet} product price${r.productCostsSet === 1 ? '' : 's'} saved too.` : 'Priced.'), onClose()) })}>
            Save price{total != null ? ` (${fmtMoney(total)})` : ''}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="text-[12.5px] text-muted">Unit price for each item. The transfer’s value is price × what arrived{t.items.some((i) => i.receivedQuantity != null) ? ' (the receiving shop’s count)' : ''}.</div>
        <div className="flex flex-col">
          {t.items.map((i, k) => {
            const qty = i.receivedQuantity ?? i.quantity
            return (
              <div key={i.productId} className="flex flex-wrap items-center gap-3 border-b border-line py-1.5 text-[13.5px] last:border-b-0">
                <div className="min-w-0 flex-1">
                  {qty} × {i.name} <span className="text-faint">· {i.unit}</span>
                  {i.productCostCents == null && <span className="text-faint"> · no product price</span>}
                </div>
                <div className="flex items-center gap-1">
                  <span className="text-faint">$</span>
                  <Input aria-label={`${i.name} unit price`} inputMode="decimal" className="h-8 w-24 text-right tabular-nums" value={price[i.productId] ?? ''} placeholder="0.00" onChange={(e) => setPrice({ ...price, [i.productId]: e.target.value.replace(/[^0-9.]/g, '') })} />
                </div>
                <div className="w-20 text-right tabular-nums text-muted">{cents[k] != null && Number.isFinite(cents[k]) ? fmtMoney(cents[k]! * qty) : '—'}</div>
              </div>
            )
          })}
        </div>
        {noProductCost.length > 0 && <Checkbox checked={saveToProducts} onChange={setSaveToProducts} label={`Also save ${noProductCost.length === 1 ? 'this price' : 'these prices'} on the product list (${noProductCost.map((i) => i.name).join(', ')}), so later transfers and orders are priced automatically`} />}
        <ErrorNote error={save.error} />
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// On the Order report (Regional Managers: their stores; Admins: all): all shops or one shop, values, download
// ---------------------------------------------------------------------------

interface TransferReportRow {
  storeId: number
  store: string
  sent: number
  received: number
  unitsOut: number
  unitsIn: number
  waiting: number
  overdue: number
  mismatches: number
  open: number
  valueOutCents: number
  valueInCents: number
  netCents: number
  unpriced: number
}

// The word joiner keeps the sign on the same line as the amount.
const signedMoney = (c: number) => (c > 0 ? `+\u2060${fmtMoney(c)}` : c < 0 ? `−\u2060${fmtMoney(-c)}` : fmtMoney(0))

export function TransferReport({ weeks, storeIds = [], dates, period }: { weeks: number; storeIds?: number[]; dates?: string; period?: string }) {
  const [shop, setShop] = useState<number | 'all'>('all')
  // A shop picked here must be one of the shops chosen for the report; otherwise go back to all of them.
  const shopId = shop !== 'all' && (!storeIds.length || storeIds.includes(shop)) ? shop : 'all'
  const query = `weeks=${weeks}&storeId=${shopId}${storeIds.length ? `&storeIds=${storeIds.join(',')}` : ''}${dates ? `&${dates}` : ''}`
  const q = useApi<{ stores: { id: number; name: string }[]; totals: { transfers: number; units: number; valueCents: number; unpriced: number; waiting: number; open: number }; rows: TransferReportRow[]; attention: Transfer[]; transfers: Transfer[] }>(`/transfers/report?${query}`)
  const [resolving, setResolving] = useState<Transfer | null>(null)
  if (!q.data) return <Loading />
  const { rows, attention, totals, stores, transfers } = q.data
  const one = shopId !== 'all'
  const active = rows.filter((r) => r.sent || r.received || r.waiting || r.open)
  return (
    <div className="mt-6 flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[17px] font-semibold">Transfers between shops</h2>
          <div className="text-[12.5px] text-muted">Product shops gave each other, {period ?? `last ${weeks} weeks`}. Values are price × what arrived; an admin prices anything without a product price.</div>
        </div>
        <div className="flex items-center gap-2">
          <Select aria-label="Shop" className="w-48" value={shopId} onChange={(e) => setShop(e.target.value === 'all' ? 'all' : Number(e.target.value))}>
            <option value="all">All shops</option>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <a href={`/api/transfers/report.csv?${query}`} className="inline-flex h-9 items-center rounded-[10px] print:hidden border border-line px-3 text-[13px] font-medium hover:bg-hover">
            Download CSV
          </a>
        </div>
      </div>
      {one && active[0] ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Gave" value={fmtMoney(active[0].valueOutCents)} sub={`${active[0].sent} transfer${active[0].sent === 1 ? '' : 's'} · ${active[0].unitsOut} items`} />
          <Stat label="Got" value={fmtMoney(active[0].valueInCents)} sub={`${active[0].received} transfer${active[0].received === 1 ? '' : 's'} · ${active[0].unitsIn} items`} />
          <Stat label="Net" value={signedMoney(active[0].netCents)} sub="got − gave" />
          <Stat label="Waiting for a price" value={String(active[0].unpriced)} sub="not in the values yet" />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Transfers" value={String(totals.transfers)} sub={`${totals.units} items`} />
          <Stat label="Value moved" value={fmtMoney(totals.valueCents)} />
          <Stat label="Waiting for a price" value={String(totals.unpriced)} sub="an admin prices these" />
          <Stat label="To confirm / sort out" value={`${totals.waiting} / ${totals.open}`} />
        </div>
      )}
      {attention.length > 0 && (
        <Panel title="Needs attention">
          <div className="flex flex-col gap-2">
            {attention.map((t) => (
              <Row
                key={t.id}
                attention={t.status === 'mismatch'}
                title={
                  <span className="flex flex-wrap items-center gap-1.5">
                    {t.fromStore} → {t.toStore}
                    {t.status === 'mismatch' ? <Pill status="accent">Doesn’t match</Pill> : <Pill status="pending">Not confirmed after {TRANSFER_CONFIRM_DAYS} days</Pill>}
                  </span>
                }
                meta={`${fmtDate(t.transferDate, true)} · ${summary(t)} · recorded by ${t.createdBy}`}
                actions={
                  t.status === 'mismatch' ? (
                    <Button size="sm" onClick={() => setResolving(t)}>
                      Sort out
                    </Button>
                  ) : undefined
                }
              >
                <Lines t={t} />
              </Row>
            ))}
          </div>
        </Panel>
      )}
      {!one && (
        <Panel title="By shop">
          {!active.length ? (
            <div className="text-[13px] text-muted">No transfers in the last {weeks} weeks.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-line text-left text-[12px] text-faint">
                    <th className="py-2 pr-2 font-medium">Shop</th>
                    <th className="px-2 py-2 text-right font-medium">Gave</th>
                    <th className="px-2 py-2 text-right font-medium">Got</th>
                    <th className="px-2 py-2 text-right font-medium">Net</th>
                    <th className="hidden px-2 py-2 text-right font-medium sm:table-cell">Waiting</th>
                    <th className="hidden px-2 py-2 text-right font-medium sm:table-cell">Didn’t match</th>
                    <th className="hidden px-2 py-2 text-right font-medium md:table-cell">No price yet</th>
                  </tr>
                </thead>
                <tbody>
                  {active.map((r) => (
                    <tr key={r.storeId} className="cursor-pointer border-b border-line last:border-b-0 hover:bg-hover" onClick={() => setShop(r.storeId)}>
                      <td className="py-2.5 pr-2 font-medium">{r.store}</td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right tabular-nums">
                        {fmtMoney(r.valueOutCents)} <span className="text-faint">({r.sent})</span>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right tabular-nums">
                        {fmtMoney(r.valueInCents)} <span className="text-faint">({r.received})</span>
                      </td>
                      <td className={cx('whitespace-nowrap px-2 py-2.5 text-right tabular-nums', r.netCents < 0 && 'text-accent')}>{signedMoney(r.netCents)}</td>
                      <td className={cx('hidden px-2 py-2.5 text-right tabular-nums sm:table-cell', r.overdue > 0 && 'font-medium text-accent')}>
                        {r.waiting}
                        {r.overdue > 0 && ` (${r.overdue} late)`}
                      </td>
                      <td className={cx('hidden px-2 py-2.5 text-right tabular-nums sm:table-cell', r.open > 0 && 'font-medium text-accent')}>
                        {r.mismatches}
                        {r.open > 0 && ` (${r.open} open)`}
                      </td>
                      <td className="hidden px-2 py-2.5 text-right tabular-nums text-muted md:table-cell">{r.unpriced}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-2 text-[12px] text-faint">Transfer counts in brackets. Net = what the shop got minus what it gave. Click a shop for its transfers.</div>
            </div>
          )}
        </Panel>
      )}
      {one && (
        <Panel title={`${stores.find((s) => s.id === shop)?.name ?? ''} transfers`}>
          {!transfers.length ? (
            <div className="text-[13px] text-muted">No transfers in the last {weeks} weeks.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-line text-left text-[12px] text-faint">
                    <th className="py-2 pr-2 font-medium">Date</th>
                    <th className="px-2 py-2 font-medium">Gave to / got from</th>
                    <th className="hidden px-2 py-2 font-medium md:table-cell">Items</th>
                    <th className="px-2 py-2 font-medium">Status</th>
                    <th className="px-2 py-2 text-right font-medium">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {transfers.map((t) => {
                    const out = t.fromStoreId === shop
                    return (
                      <tr key={t.id} className="border-b border-line align-top last:border-b-0">
                        <td className="whitespace-nowrap py-2.5 pr-2">{fmtDate(t.transferDate, true)}</td>
                        <td className="px-2 py-2.5">{out ? `Gave to ${t.toStore}` : `Got from ${t.fromStore}`}</td>
                        <td className="hidden px-2 py-2.5 text-muted md:table-cell">{t.items.map((i) => `${i.receivedQuantity ?? i.quantity} × ${i.name}`).join(', ')}</td>
                        <td className="px-2 py-2.5">
                          <Pill status={STATUS_PILL[t.status]}>{TRANSFER_STATUS_LABEL[t.status]}</Pill>
                        </td>
                        <td className="whitespace-nowrap px-2 py-2.5 text-right tabular-nums">{t.valueCents == null ? <span className="text-faint">No price yet</span> : `${out ? '−' : '+'}\u2060${fmtMoney(t.valueCents)}`}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <button type="button" className="mt-2 cursor-pointer text-[12.5px] text-accent hover:underline" onClick={() => setShop('all')}>
                Back to all shops
              </button>
            </div>
          )}
        </Panel>
      )}
      {resolving && <ResolveModal t={resolving} onClose={() => setResolving(null)} />}
    </div>
  )
}
function ResolveModal({ t, onClose }: { t: Transfer; onClose: () => void }) {
  const [note, setNote] = useState('')
  const save = useAction(() => api(`/transfers/${t.id}/resolve`, { body: { note } }))
  return (
    <Modal
      open
      onClose={onClose}
      title={`Sort out: ${t.fromStore} → ${t.toStore}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} disabled={!note.trim()} onClick={() => save.mutate(undefined, { onSuccess: () => (toast('Marked sorted out.'), onClose()) })}>
            Mark sorted out
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Lines t={t} />
        <Field label="How it was sorted out">
          <Textarea rows={3} maxLength={500} value={note} placeholder="e.g. Talked to both managers; the 2 missing bags went back to Hilltop" onChange={(e) => setNote(e.target.value)} />
        </Field>
        <ErrorNote error={save.error} />
      </div>
    </Modal>
  )
}
