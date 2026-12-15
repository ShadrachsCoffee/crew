import { Fragment, useEffect, useMemo, useState } from 'react'
import { fmtDate, fmtMoney, fmtTimeIn, utcToZoned } from '../../../shared/dates'
import { fmtDeadline, MAX_ORDER_QTY, type DeliveryOption } from '../../../shared/orders'
import { useApp } from '../App'
import { api, useAction, useApi } from '../lib/api'
import { Button, Checkbox, cx, Empty, ErrorNote, Field, Icon, Input, Loading, Modal, PageHeader, Panel, Pill, Row, Select, Textarea, toast } from '../ui/kit'

/** Warehouse orders (docs/orders.md): Place order, Products (admins), Order report (regionals and admins), Transfers (next). */

interface Line {
  productId: number
  quantity: number
  name: string
  unit: string
  category: string | null
}
interface OrderOut {
  id: number
  deliveryDate: string
  status: 'draft' | 'sent' | 'delivered'
  note: string | null
  late: boolean
  deadlineAt: number | null
  sentAt: number | null
  sentBy: string | null
  deliveredAt: number | null
  deliveredBy: string | null
  emailStatus: 'sent' | 'not_configured' | 'failed' | null
  items: Line[]
}
interface OrderPage {
  store: { id: number; name: string; timezone: string }
  products: { id: number; name: string; unit: string; category: string | null }[]
  deliveries: DeliveryOption[]
  draft: OrderOut | null
  recent: OrderOut[]
  emailReady: boolean
}

const when = (ms: number, tz: string) => `${fmtDate(utcToZoned(ms, tz).date, true)}, ${fmtTimeIn(ms, tz, true)}`

/** The store this person orders for: the store picked in the menu when they can order for it, else their first. */
function useOrderStore() {
  const { me, store } = useApp()
  const ids = me.orderStoreIds
  const id = store && ids.includes(store.id) ? store.id : (me.homeStore && ids.includes(me.homeStore.id) ? me.homeStore.id : ids[0]) ?? null
  return id
}

export function PlaceOrderPage() {
  const storeId = useOrderStore()
  const q = useApi<OrderPage>(storeId ? `/orders?storeId=${storeId}` : null)
  if (!storeId) return <Empty title="No store to order for">Store managers and assistant managers order for their store.</Empty>
  if (!q.data) return <Loading />
  return <OrderBuilder key={`${storeId}:${q.data.draft?.id ?? 'new'}`} d={q.data} />
}

function OrderBuilder({ d }: { d: OrderPage }) {
  const tz = d.store.timezone
  const [delivery, setDelivery] = useState(d.draft?.deliveryDate && d.deliveries.some((x) => x.date === d.draft!.deliveryDate) ? d.draft.deliveryDate : (d.deliveries.find((x) => !x.late) ?? d.deliveries[0])?.date ?? '')
  const [qty, setQty] = useState<Record<number, number>>(() => Object.fromEntries((d.draft?.items ?? []).map((i) => [i.productId, i.quantity])))
  const [note, setNote] = useState(d.draft?.note ?? '')
  const [filter, setFilter] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [sentEmail, setSentEmail] = useState<{ subject: string; body: string } | null>(null)
  const chosen = d.deliveries.find((x) => x.date === delivery)
  const items = Object.entries(qty).filter(([, n]) => n > 0).map(([id, n]) => ({ productId: Number(id), quantity: n }))
  const save = useAction(() => api<{ draft: OrderOut | null }>('/orders/draft', { method: 'PUT', body: { storeId: d.store.id, deliveryDate: delivery, note, items } }))
  const send = useAction(async () => {
    const r = await api<{ draft: OrderOut | null }>('/orders/draft', { method: 'PUT', body: { storeId: d.store.id, deliveryDate: delivery, note, items } })
    return api<{ late: boolean; emailStatus: string; email: { subject: string; body: string } | null }>(`/orders/${r.draft!.id}/send`, { method: 'POST' })
  })
  const dirty = JSON.stringify(items) !== JSON.stringify((d.draft?.items ?? []).map((i) => ({ productId: i.productId, quantity: i.quantity }))) || note !== (d.draft?.note ?? '') || (d.draft ? delivery !== d.draft.deliveryDate : false)
  // Save the draft a moment after each change, so nothing is lost if they leave the page.
  useEffect(() => {
    if (!dirty || !delivery) return
    const t = setTimeout(() => save.mutate(undefined), 1200)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(items), note, delivery])

  const groups = useMemo(() => {
    const f = filter.trim().toLowerCase()
    const m = new Map<string, OrderPage['products']>()
    for (const p of d.products) if (!f || p.name.toLowerCase().includes(f) || (p.category ?? '').toLowerCase().includes(f)) m.set(p.category ?? 'Other', [...(m.get(p.category ?? 'Other') ?? []), p])
    return [...m.entries()]
  }, [d.products, filter])
  const count = items.reduce((a, i) => a + i.quantity, 0)
  const set = (id: number, n: number) => setQty({ ...qty, [id]: Math.max(0, Math.min(MAX_ORDER_QTY, Math.round(n) || 0)) })

  return (
    <div className="animate-fade-in">
      <PageHeader title="Place order" subtitle={`${d.store.name} · to the warehouse`} />
      {!d.emailReady && (
        <div className="mb-3 border border-line bg-surface px-3 py-2 text-[13px] text-muted">
          The warehouse email isn't set up yet, so orders are saved and marked sent but no email goes out. An admin sets it under Orders → Products.
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Panel title="Items" actions={<Input aria-label="Find an item" placeholder="Find an item" className="h-8 w-44" value={filter} onChange={(e) => setFilter(e.target.value)} />}>
          {!d.products.length ? (
            <div className="text-[13px] text-muted">No products yet. An admin adds them under Orders → Products.</div>
          ) : (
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
          )}
        </Panel>
        <div className="flex flex-col gap-4">
          <Panel title="Delivery">
            <div className="flex flex-col gap-3">
              <Field label="Deliver on">
                <Select value={delivery} onChange={(e) => setDelivery(e.target.value)}>
                  {d.deliveries.map((x) => (
                    <option key={x.date} value={x.date}>
                      {fmtDate(x.date, true)} {x.late ? '(late)' : `· order by ${fmtDeadline(x.deadlineAt, tz)}`}
                    </option>
                  ))}
                </Select>
              </Field>
              {chosen?.late && <div className="text-[12.5px] text-accent">The deadline was {fmtDeadline(chosen.deadlineAt, tz)}. You can still send it; it's marked late on the order report.</div>}
              <Field label="Note for the warehouse (optional)">
                <Textarea rows={3} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
              </Field>
              <div className="text-[13px] text-muted">
                {items.length ? `${items.length} item${items.length === 1 ? '' : 's'} · ${count} total` : 'Nothing added yet.'}
                {save.isPending ? ' · saving…' : d.draft || items.length ? ' · draft saved' : ''}
              </div>
              <ErrorNote error={save.error ?? send.error} />
              <Button variant="primary" icon="send" disabled={!items.length || !delivery} onClick={() => setConfirm(true)}>
                Send to warehouse
              </Button>
            </div>
          </Panel>
          <RecentOrders d={d} />
        </div>
      </div>
      {/* Narrow screens: the Delivery panel sits below the whole list, so keep the count and Send in reach. */}
      <div className="sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-20 -mx-4 mt-3 flex items-center gap-3 border-t border-line bg-surface/95 px-4 py-2 backdrop-blur md:bottom-0 md:-mx-8 md:px-8 lg:hidden">
        <div className="min-w-0 flex-1 text-[13px]">
          <div className="font-medium">{items.length ? `${items.length} item${items.length === 1 ? '' : 's'} · ${count} total` : 'Nothing added yet'}</div>
          {chosen && <div className={cx('truncate text-[12px]', chosen.late ? 'text-accent' : 'text-muted')}>For {fmtDate(chosen.date, true)}{chosen.late ? ' (late)' : ''}</div>}
        </div>
        <Button variant="primary" icon="send" disabled={!items.length || !delivery} onClick={() => setConfirm(true)}>
          Send
        </Button>
      </div>
      {confirm && chosen && (
        <Modal
          open
          onClose={() => setConfirm(false)}
          title={`Send order for ${fmtDate(chosen.date, true)}?`}
          footer={
            <>
              <Button onClick={() => setConfirm(false)}>Keep editing</Button>
              <Button
                variant="primary"
                icon="send"
                loading={send.isPending}
                onClick={() =>
                  send.mutate(undefined, {
                    onSuccess: (r) => {
                      setConfirm(false)
                      toast(r.emailStatus === 'sent' ? 'Order sent to the warehouse.' : 'Order saved as sent.')
                      if (r.email) setSentEmail(r.email)
                    },
                  })
                }
              >
                Send{chosen.late ? ' late' : ''}
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-2 text-[13.5px]">
            <ul className="flex flex-col gap-0.5">
              {items.map((i) => {
                const p = d.products.find((x) => x.id === i.productId)
                return (
                  <li key={i.productId}>
                    {i.quantity} × {p?.name} <span className="text-faint">({p?.unit})</span>
                  </li>
                )
              })}
            </ul>
            {note && <p className="text-muted">Note: {note}</p>}
            {chosen.late && <p className="text-accent">This order is late (deadline {fmtDeadline(chosen.deadlineAt, tz)}).</p>}
            <p className="text-[12.5px] text-muted">Once sent it can't be changed here. For anything you forgot, send another order for the same delivery.</p>
            <ErrorNote error={send.error} />
          </div>
        </Modal>
      )}
      {sentEmail && (
        <Modal open onClose={() => setSentEmail(null)} title="Email not sent" footer={<Button onClick={() => setSentEmail(null)}>Close</Button>}>
          <p className="mb-2 text-[13px] text-muted">The order is saved as sent, but email isn't set up yet. This is what the warehouse will get once it is:</p>
          <div className="text-[13px] font-medium">{sentEmail.subject}</div>
          <pre className="mt-1 whitespace-pre-wrap border border-line bg-sunken p-2 font-sans text-[12.5px]">{sentEmail.body}</pre>
        </Modal>
      )}
    </div>
  )
}

function RecentOrders({ d }: { d: OrderPage }) {
  const [open, setOpen] = useState<number | null>(null)
  const delivered = useAction((id: number) => api(`/orders/${id}/delivered`, { method: 'POST' }))
  return (
    <Panel title="Sent orders">
      {!d.recent.length ? (
        <div className="text-[13px] text-muted">No orders sent yet.</div>
      ) : (
        <div className="flex flex-col gap-2">
          {d.recent.map((o) => (
            <Row
              key={o.id}
              title={
                <span className="flex flex-wrap items-center gap-1.5">
                  {fmtDate(o.deliveryDate, true)}
                  {o.late && <Pill status="accent">Late</Pill>}
                  {o.status === 'delivered' ? <Pill status="success">Delivered</Pill> : <Pill status="info">Sent</Pill>}
                </span>
              }
              meta={`${o.items.length} item${o.items.length === 1 ? '' : 's'} · ${o.sentBy} · ${when(o.sentAt!, d.store.timezone)}`}
              onClick={() => setOpen(open === o.id ? null : o.id)}
            >
              {open === o.id && (
                <div className="mt-1 flex flex-col gap-1 text-[12.5px]">
                  {o.items.map((i) => (
                    <div key={i.productId}>
                      {i.quantity} × {i.name} <span className="text-faint">({i.unit})</span>
                    </div>
                  ))}
                  {o.note && <div className="text-muted">Note: {o.note}</div>}
                  {o.emailStatus !== 'sent' && <div className="text-faint">{o.emailStatus === 'failed' ? 'The email failed to send.' : 'No email sent (not set up yet).'}</div>}
                  {o.status === 'sent' ? (
                    <div>
                      <Button size="sm" loading={delivered.isPending} onClick={(e) => (e.stopPropagation(), delivered.mutate(o.id, { onSuccess: () => toast('Marked delivered.') }))}>
                        Mark delivered
                      </Button>
                    </div>
                  ) : (
                    <div className="text-faint">Delivered {o.deliveredAt ? when(o.deliveredAt, d.store.timezone) : ''} · {o.deliveredBy}</div>
                  )}
                </div>
              )}
            </Row>
          ))}
        </div>
      )}
    </Panel>
  )
}

// ---------------------------------------------------------------------------
// Products and the warehouse email (Admins)
// ---------------------------------------------------------------------------

interface Product {
  id: number
  name: string
  unit: string
  category: string | null
  costCents: number | null
  active: boolean
  sortOrder: number
}

export function ProductsPage() {
  const q = useApi<{ products: Product[]; settings: { email: string | null; storeIdsOff: number[] }; stores: { id: number; name: string }[]; emailReady: boolean }>('/orders/products')
  const [editing, setEditing] = useState<Product | 'new' | null>(null)
  const [email, setEmail] = useState<string | null>(null)
  const saveEmail = useAction(() => api('/orders/settings', { method: 'PUT', body: { email } }))
  const saveOff = useAction((storeIdsOff: number[]) => api('/orders/settings', { method: 'PUT', body: { storeIdsOff } }))
  if (!q.data) return <Loading />
  const d = q.data
  const cats = [...new Set(d.products.map((p) => p.category ?? 'Other'))]
  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Products"
        subtitle="What store managers can order from the warehouse"
        actions={
          <Button variant="primary" icon="plus" onClick={() => setEditing('new')}>
            Add product
          </Button>
        }
      />
      <Panel title="Warehouse email" className="mb-4">
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[16rem] flex-1">
            <Field label="Orders are emailed to" hint={d.emailReady ? undefined : 'Email sending also needs RESEND_API_KEY and EMAIL_FROM set as Wrangler secrets. Until then orders are saved but not emailed.'}>
              <Input type="email" placeholder="orders@…" value={email ?? d.settings.email ?? ''} onChange={(e) => setEmail(e.target.value)} />
            </Field>
          </div>
          <Button loading={saveEmail.isPending} disabled={email == null || email === (d.settings.email ?? '')} onClick={() => saveEmail.mutate(undefined, { onSuccess: () => (setEmail(null), toast('Saved.')) })}>
            Save
          </Button>
        </div>
        <ErrorNote error={saveEmail.error} />
      </Panel>
      <Panel title="Shops that order from the warehouse" className="mb-4">
        <p className="mb-2 text-[12.5px] text-muted">Untick a shop (a franchise, for example) to hide Orders there and leave it off the order report.</p>
        <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
          {d.stores.map((st) => (
            <Checkbox
              key={st.id}
              checked={!d.settings.storeIdsOff.includes(st.id)}
              onChange={(on) => saveOff.mutate(on ? d.settings.storeIdsOff.filter((x) => x !== st.id) : [...d.settings.storeIdsOff, st.id])}
              label={st.name}
            />
          ))}
        </div>
        <ErrorNote error={saveOff.error} />
      </Panel>
      {!d.products.length ? (
        <Empty title="No products yet" icon="file">
          Add what shops can order: name, the unit it comes in, and a category.
        </Empty>
      ) : (
        <div className="flex flex-col gap-4">
          {cats.map((cat) => (
            <Panel key={cat} title={cat}>
              <div className="flex flex-col gap-2">
                {d.products
                  .filter((p) => (p.category ?? 'Other') === cat)
                  .map((p) => (
                    <Row
                      key={p.id}
                      title={
                        <span className={cx('flex items-center gap-2', !p.active && 'text-faint')}>
                          {p.name}
                          {!p.active && <Pill status="inert">Retired</Pill>}
                        </span>
                      }
                      meta={`${p.unit}${p.costCents != null ? ` · ${fmtMoney(p.costCents)}` : ''}`}
                      actions={
                        <Button size="sm" variant="ghost" onClick={() => setEditing(p)}>
                          Edit
                        </Button>
                      }
                    />
                  ))}
              </div>
            </Panel>
          ))}
        </div>
      )}
      {editing && <ProductModal product={editing === 'new' ? null : editing} categories={cats.filter((c) => c !== 'Other')} onClose={() => setEditing(null)} />}
    </div>
  )
}

function ProductModal({ product, categories, onClose }: { product: Product | null; categories: string[]; onClose: () => void }) {
  const [f, setF] = useState({ name: product?.name ?? '', unit: product?.unit ?? '', category: product?.category ?? '', cost: product?.costCents != null ? (product.costCents / 100).toFixed(2) : '', active: product?.active ?? true })
  const save = useAction(() =>
    api(product ? `/orders/products/${product.id}` : '/orders/products', {
      method: product ? 'PUT' : 'POST',
      body: { name: f.name, unit: f.unit, category: f.category, costCents: f.cost.trim() ? Math.round(Number(f.cost) * 100) : null, active: f.active, sortOrder: product?.sortOrder ?? 0 },
    }),
  )
  return (
    <Modal
      open
      onClose={onClose}
      title={product ? `Edit ${product.name}` : 'Add product'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => (onClose(), toast('Saved.')) })}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Name">
          <Input value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Unit" hint="case, bag, sleeve, each…">
            <Input value={f.unit} maxLength={30} onChange={(e) => setF({ ...f, unit: e.target.value })} />
          </Field>
          <Field label="Category">
            <Input list="product-categories" value={f.category} maxLength={40} onChange={(e) => setF({ ...f, category: e.target.value })} />
            <datalist id="product-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
        </div>
        <Field label="Cost per unit (optional)" hint="Add costs whenever you're ready; orders will show totals later.">
          <Input inputMode="decimal" placeholder="0.00" value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value.replace(/[^\d.]/g, '') })} />
        </Field>
        {product && <Checkbox checked={f.active} onChange={(v) => setF({ ...f, active: v })} label="Shops can order it (untick to retire it; past orders keep it)" />}
        <ErrorNote error={save.error} />
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Order report (Regional Managers: their stores; Admins: all)
// ---------------------------------------------------------------------------

interface ReportRow {
  storeId: number
  store: string
  timezone: string
  deliveries: number
  onTime: number
  late: number
  none: number
  onTimeRate: number | null
  lastSentAt: number | null
  lateOrders: { id: number; deliveryDate: string; sentAt: number; deadlineAt: number }[]
}

export function OrderReportPage() {
  const [weeks, setWeeks] = useState(8)
  const q = useApi<{ weeks: number; from: string; rows: ReportRow[] }>(`/orders/report?weeks=${weeks}`)
  const [open, setOpen] = useState<number | null>(null)
  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Order report"
        subtitle="Who orders on time: Monday 12 PM for Tuesday, Thursday 12 PM for Friday"
        actions={
          <Select aria-label="Period" className="w-36" value={weeks} onChange={(e) => setWeeks(Number(e.target.value))}>
            {[4, 8, 13].map((w) => (
              <option key={w} value={w}>
                Last {w} weeks
              </option>
            ))}
          </Select>
        }
      />
      {!q.data ? (
        <Loading />
      ) : !q.data.rows.length ? (
        <Empty title="No stores" icon="store" />
      ) : (
        <Panel pad={false}>
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[11.5px] uppercase tracking-wide text-faint">
                <th className="px-3 py-2 font-medium">Store</th>
                <th className="px-2 py-2 text-right font-medium">On time</th>
                <th className="px-2 py-2 text-right font-medium">Late</th>
                <th className="px-2 py-2 text-right font-medium">No order</th>
                <th className="px-2 py-2 text-right font-medium">On-time rate</th>
                <th className="hidden px-3 py-2 font-medium sm:table-cell">Last order</th>
              </tr>
            </thead>
            <tbody>
              {q.data.rows.map((r) => (
                <Fragment key={r.storeId}>
                  <tr className={cx('border-b border-line last:border-b-0', r.lateOrders.length > 0 && 'cursor-pointer hover:bg-hover')} onClick={() => r.lateOrders.length && setOpen(open === r.storeId ? null : r.storeId)}>
                    <td className="px-3 py-2.5 font-medium">
                      <span className="inline-flex items-center gap-1">
                        {r.lateOrders.length > 0 && <Icon name={open === r.storeId ? 'chevronDown' : 'chevronRight'} className="h-3.5 w-3.5 text-faint" />}
                        {r.store}
                      </span>
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{r.onTime}</td>
                    <td className={cx('px-2 py-2.5 text-right tabular-nums', r.late > 0 && 'text-accent')}>{r.late}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums text-muted">{r.none}</td>
                    <td className="px-2 py-2.5 text-right">
                      {r.onTimeRate == null ? <span className="text-faint">No orders</span> : <Pill status={r.onTimeRate >= 0.9 ? 'success' : r.onTimeRate >= 0.75 ? 'pending' : 'accent'}>{Math.round(r.onTimeRate * 100)}%</Pill>}
                    </td>
                    <td className="hidden px-3 py-2.5 text-muted sm:table-cell">{r.lastSentAt ? when(r.lastSentAt, r.timezone) : '–'}</td>
                  </tr>
                  {open === r.storeId && (
                    <tr className="border-b border-line bg-sunken">
                      <td colSpan={6} className="px-3 py-2 text-[12.5px] text-muted">
                        {r.lateOrders.map((o) => (
                          <div key={o.id}>
                            Late for {fmtDate(o.deliveryDate, true)}: sent {when(o.sentAt, r.timezone)}, deadline {when(o.deadlineAt, r.timezone)}
                          </div>
                        ))}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
      <p className="mt-2 text-[12px] text-faint">Each delivery counts once, by the first order sent for it. "No order" means nothing was sent for that delivery; shops don't always need one. Late orders are still delivered.</p>
    </div>
  )
}

// ---------------------------------------------------------------------------

export function TransfersPage() {
  return (
    <div className="animate-fade-in">
      <PageHeader title="Transfer product" subtitle="Product you gave another shop" />
      <Empty title="Coming next" icon="store">
        Record product you sent to another shop; their manager confirms it arrived. This is the next thing being built (docs/orders.md).
      </Empty>
    </div>
  )
}
