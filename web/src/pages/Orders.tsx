import { Fragment, useEffect, useMemo, useState } from 'react'
import { fmtDate, fmtMoney, fmtTimeIn, utcToZoned } from '../../../shared/dates'
import { describeChange, fmtDeadline, fmtLateBy, MAX_ORDER_QTY, orderChanges, splitEmails, type DeliveryOption } from '../../../shared/orders'
import { useApp } from '../App'
import { api, useAction, useApi } from '../lib/api'
import { Button, Checkbox, cx, Empty, ErrorNote, Field, Icon, Input, Loading, Modal, PageHeader, Panel, Pill, Row, Select, Stat, Textarea, toast } from '../ui/kit'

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
  changedAt: number | null
  changedBy: string | null
  changeable: boolean // sent, and its deadline hasn't passed
  warehouseChangedAt: number | null
  warehouseChangedBy: string | null
  warehouseChanges: { name: string; unit: string; from: number; to: number }[]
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
  const [editId, setEditIdRaw] = useState<number | null>(null)
  const setEditId = (id: number | null) => (setEditIdRaw(id), window.scrollTo({ top: 0 }))
  // The email that would have gone (email not set up yet); kept here so it survives leaving change mode.
  const [sentEmail, setSentEmail] = useState<{ subject: string; body: string } | null>(null)
  if (!q.data) return <Loading />
  const editing = q.data.recent.find((o) => o.id === editId && o.changeable)
  return (
    <>
      {editing ? (
        <OrderBuilder key={`edit:${editing.id}`} d={q.data} editing={editing} onEdit={setEditId} onEmail={setSentEmail} />
      ) : (
        <OrderBuilder key={`${storeId}:${q.data.draft?.id ?? 'new'}`} d={q.data} onEdit={setEditId} onEmail={setSentEmail} />
      )}
      {sentEmail && (
        <Modal open onClose={() => setSentEmail(null)} title="Email not sent" footer={<Button onClick={() => setSentEmail(null)}>Close</Button>}>
          <p className="mb-2 text-[13px] text-muted">The order is saved, but email isn't set up yet. This is what the warehouse will get once it is:</p>
          <div className="text-[13px] font-medium">{sentEmail.subject}</div>
          <pre className="mt-1 whitespace-pre-wrap border border-line bg-sunken p-2 font-sans text-[12.5px]">{sentEmail.body}</pre>
        </Modal>
      )}
    </>
  )
}

/** Build a new order (a draft that saves itself), or change a sent one until its deadline (`editing`). */
function OrderBuilder({ d, editing, onEdit, onEmail }: { d: OrderPage; editing?: OrderOut; onEdit: (id: number | null) => void; onEmail: (m: { subject: string; body: string }) => void }) {
  const tz = d.store.timezone
  const base = editing ?? d.draft
  const [delivery, setDelivery] = useState(editing ? editing.deliveryDate : d.draft?.deliveryDate && d.deliveries.some((x) => x.date === d.draft!.deliveryDate) ? d.draft.deliveryDate : (d.deliveries.find((x) => !x.late) ?? d.deliveries[0])?.date ?? '')
  const [qty, setQty] = useState<Record<number, number>>(() => Object.fromEntries((base?.items ?? []).map((i) => [i.productId, i.quantity])))
  const [note, setNote] = useState(base?.note ?? '')
  const [filter, setFilter] = useState('')
  const [confirm, setConfirm] = useState(false)
  const chosen = editing ? { date: editing.deliveryDate, deadlineAt: editing.deadlineAt!, late: false } : d.deliveries.find((x) => x.date === delivery)
  const items = Object.entries(qty).filter(([, n]) => n > 0).map(([id, n]) => ({ productId: Number(id), quantity: n }))
  const save = useAction(() => api<{ draft: OrderOut | null }>('/orders/draft', { method: 'PUT', body: { storeId: d.store.id, deliveryDate: delivery, note, items } }))
  const send = useAction(async () => {
    const r = await api<{ draft: OrderOut | null }>('/orders/draft', { method: 'PUT', body: { storeId: d.store.id, deliveryDate: delivery, note, items } })
    return api<{ late: boolean; emailStatus: string; email: { subject: string; body: string } | null }>(`/orders/${r.draft!.id}/send`, { method: 'POST' })
  })
  const change = useAction(() => api<{ emailStatus: string; email: { subject: string; body: string } | null }>(`/orders/${editing!.id}`, { method: 'PUT', body: { note, items } }))
  const lineOf = (i: { productId: number; quantity: number }) => {
    const p = d.products.find((x) => x.id === i.productId) ?? editing?.items.find((x) => x.productId === i.productId)
    return { productId: i.productId, quantity: i.quantity, name: p?.name ?? '?', unit: p?.unit ?? '', category: p?.category ?? null }
  }
  const changes = editing ? orderChanges(editing.items, items.map(lineOf)) : []
  const noteChanged = !!editing && note.trim() !== (editing.note ?? '')
  const last = d.recent[0]
  // A sent order for the delivery picked here that can still be changed: change it rather than sending a second one.
  const sentForDay = !editing && d.recent.find((o) => o.deliveryDate === delivery && o.changeable)
  const dirty = JSON.stringify(items) !== JSON.stringify((d.draft?.items ?? []).map((i) => ({ productId: i.productId, quantity: i.quantity }))) || note !== (d.draft?.note ?? '') || (d.draft ? delivery !== d.draft.deliveryDate : false)
  // Save the draft a moment after each change, so nothing is lost if they leave the page.
  useEffect(() => {
    if (editing || !dirty || !delivery) return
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
      <PageHeader
        title={editing ? `Change order for ${fmtDate(editing.deliveryDate, true)}` : 'Place order'}
        subtitle={editing ? `${d.store.name} · you can change it until ${fmtDeadline(editing.deadlineAt!, tz)}` : `${d.store.name} · to the warehouse`}
        actions={
          editing ? (
            <Button onClick={() => onEdit(null)}>Cancel</Button>
          ) : last && !items.length ? (
            <Button icon="copy" onClick={() => setQty(Object.fromEntries(last.items.filter((i) => d.products.some((p) => p.id === i.productId)).map((i) => [i.productId, i.quantity])))}>
              Repeat last order
            </Button>
          ) : undefined
        }
      />
      {!d.emailReady && (
        <div className="mb-3 border border-line bg-surface px-3 py-2 text-[13px] text-muted">
          The warehouse email isn't set up yet, so orders are saved and marked sent but no email goes out. An admin sets it under Orders → Products.
        </div>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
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
              {editing ? (
                <div className="text-[13px]">
                  Deliver on <span className="font-medium">{fmtDate(editing.deliveryDate, true)}</span>
                  <div className="text-[12.5px] text-muted">Changes go to the warehouse as an updated order. You can change it as often as you need until {fmtDeadline(editing.deadlineAt!, tz)}.</div>
                </div>
              ) : (
                <Field label="Deliver on">
                  <Select value={delivery} onChange={(e) => setDelivery(e.target.value)}>
                    {d.deliveries.map((x) => (
                      <option key={x.date} value={x.date}>
                        {fmtDate(x.date, true)} {x.late ? '(late)' : `· order by ${fmtDeadline(x.deadlineAt, tz)}`}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              {sentForDay && (
                <div className="text-[12.5px] text-muted">
                  You already sent an order for {fmtDate(sentForDay.deliveryDate, true)}.{' '}
                  <button type="button" className="cursor-pointer font-medium text-accent hover:underline" onClick={() => onEdit(sentForDay.id)}>
                    Change that order
                  </button>{' '}
                  instead of sending another.
                </div>
              )}
              {!editing && chosen?.late && <div className="text-[12.5px] text-accent">The deadline was {fmtDeadline(chosen.deadlineAt, tz)}. You can still send it; it's marked late on the order report.</div>}
              <Field label="Note for the warehouse (optional)">
                <Textarea rows={3} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
              </Field>
              <div className="text-[13px] text-muted">
                {items.length ? `${items.length} item${items.length === 1 ? '' : 's'} · ${count} total` : 'Nothing added yet.'}
                {editing ? (changes.length || noteChanged ? ` · ${changes.length} change${changes.length === 1 ? '' : 's'}${noteChanged ? ' + note' : ''}` : ' · no changes yet') : save.isPending ? ' · saving…' : d.draft || items.length ? ' · draft saved' : ''}
              </div>
              <ErrorNote error={save.error ?? send.error} />
              <Button variant="primary" icon="send" disabled={!items.length || !delivery || (!!editing && !changes.length && !noteChanged)} onClick={() => setConfirm(true)}>
                {editing ? 'Send changes' : 'Send to warehouse'}
              </Button>
            </div>
          </Panel>
          {!editing && <RecentOrders d={d} onEdit={onEdit} />}
        </div>
      </div>
      {/* Narrow screens: the Delivery panel sits below the whole list, so keep the count and Send in reach. */}
      <div className="sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-20 -mx-4 mt-3 flex items-center gap-3 border-t border-line bg-surface/95 px-4 py-2 backdrop-blur md:bottom-0 md:-mx-8 md:px-8 lg:hidden">
        <div className="min-w-0 flex-1 text-[13px]">
          <div className="font-medium">{items.length ? `${items.length} item${items.length === 1 ? '' : 's'} · ${count} total` : 'Nothing added yet'}</div>
          {chosen && <div className={cx('truncate text-[12px]', chosen.late ? 'text-accent' : 'text-muted')}>For {fmtDate(chosen.date, true)}{chosen.late ? ' (late)' : ''}</div>}
        </div>
        <Button variant="primary" icon="send" disabled={!items.length || !delivery || (!!editing && !changes.length && !noteChanged)} onClick={() => setConfirm(true)}>
          {editing ? 'Send changes' : 'Send'}
        </Button>
      </div>
      {confirm && editing && (
        <Modal
          open
          onClose={() => setConfirm(false)}
          title={`Send changes for ${fmtDate(editing.deliveryDate, true)}?`}
          footer={
            <>
              <Button onClick={() => setConfirm(false)}>Keep editing</Button>
              <Button
                variant="primary"
                icon="send"
                loading={change.isPending}
                onClick={() =>
                  change.mutate(undefined, {
                    onSuccess: (r) => {
                      setConfirm(false)
                      toast(r.emailStatus === 'sent' ? 'Updated order sent to the warehouse.' : 'Order updated.')
                      if (r.email) onEmail(r.email)
                      onEdit(null)
                    },
                  })
                }
              >
                Send changes
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-2 text-[13.5px]">
            <ul className="flex flex-col gap-0.5">
              {changes.map((c) => (
                <li key={c.name + c.unit}>{describeChange(c)}</li>
              ))}
              {noteChanged && <li>Note: {note.trim() || '(removed)'}</li>}
            </ul>
            <p className="text-[12.5px] text-muted">The warehouse gets the whole order again with these changes at the top.</p>
            <ErrorNote error={change.error} />
          </div>
        </Modal>
      )}
      {confirm && !editing && chosen && (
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
                      if (r.email) onEmail(r.email)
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
            <p className="text-[12.5px] text-muted">{chosen.late ? "A late order can't be changed once it's sent." : `You can change it until ${fmtDeadline(chosen.deadlineAt, tz)}.`}</p>
            <ErrorNote error={send.error} />
          </div>
        </Modal>
      )}
    </div>
  )
}

function RecentOrders({ d, onEdit }: { d: OrderPage; onEdit: (id: number) => void }) {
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
                  {o.warehouseChanges.length > 0 && <Pill status="pending">Changed by warehouse</Pill>}
                </span>
              }
              meta={`${o.items.length} item${o.items.length === 1 ? '' : 's'} · ${o.sentBy} · ${when(o.sentAt!, d.store.timezone)}${o.changedAt ? ` · changed ${when(o.changedAt, d.store.timezone)}` : ''}`}
              actions={
                o.changeable ? (
                  <Button size="sm" variant="ghost" onClick={(e) => (e.stopPropagation(), onEdit(o.id))}>
                    Change
                  </Button>
                ) : undefined
              }
              onClick={() => setOpen(open === o.id ? null : o.id)}
            >
              {open === o.id && (
                <div className="mt-1 flex flex-col gap-1 text-[12.5px]">
                  {o.items.map((i) => (
                    <div key={i.productId}>
                      {i.quantity} × {i.name} <span className="text-faint">({i.unit})</span>
                    </div>
                  ))}
                  {o.warehouseChanges.length > 0 && <div className="text-accent">The warehouse changed: {o.warehouseChanges.map(describeChange).join('; ')}</div>}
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
  const q = useApi<{ products: Product[]; settings: { emails: string[]; storeIdsOff: number[] }; stores: { id: number; name: string }[]; emailReady: boolean }>('/orders/products')
  const [editing, setEditing] = useState<Product | 'new' | null>(null)
  const [email, setEmail] = useState<string | null>(null)
  const saveEmail = useAction(() => api('/orders/settings', { method: 'PUT', body: { emails: splitEmails(email ?? '') } }))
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
            <Field label="Orders are emailed to" hint={`Separate addresses with commas (up to 5).${d.emailReady ? '' : ' Email sending also needs RESEND_API_KEY and EMAIL_FROM set as Wrangler secrets. Until then orders are saved but not emailed.'}`}>
              <Input placeholder="order@…, you@…" value={email ?? d.settings.emails.join(', ')} onChange={(e) => setEmail(e.target.value)} />
            </Field>
          </div>
          <Button loading={saveEmail.isPending} disabled={email == null || email === d.settings.emails.join(', ')} onClick={() => saveEmail.mutate(undefined, { onSuccess: () => (setEmail(null), toast('Saved.')) })}>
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
  avgMinutesLate: number | null
  lastSentAt: number | null
  orders: number
  changedByShop: number
  changedByWarehouse: number
  recent: { id: number; deliveryDate: string; status: string; sentAt: number; sentBy: string; deadlineAt: number; late: boolean; items: number; changedAt: number | null; warehouseChanges: { name: string; unit: string; from: number; to: number }[] }[]
}

export function OrderReportPage() {
  const [weeks, setWeeks] = useState(8)
  const q = useApi<{ weeks: number; from: string; rows: ReportRow[] }>(`/orders/report?weeks=${weeks}`)
  const [open, setOpen] = useState<number | null>(null)
  const rows = q.data?.rows ?? []
  const total = rows.reduce((a, r) => ({ onTime: a.onTime + r.onTime, late: a.late + r.late, none: a.none + r.none }), { onTime: 0, late: 0, none: 0 })
  const worst = rows.filter((r) => r.late > 0).slice(0, 3)
  const lateRows = rows.filter((r) => r.avgMinutesLate != null)
  const avgLate = lateRows.length ? lateRows.reduce((a, r) => a + r.avgMinutesLate! * r.late, 0) / lateRows.reduce((a, r) => a + r.late, 0) : null
  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Order report"
        subtitle="Warehouse orders: Monday 12 PM for Tuesday, Thursday 12 PM for Friday"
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
      ) : !rows.length ? (
        <Empty title="No stores" icon="store" />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="On time" value={total.onTime + total.late ? `${Math.round((total.onTime / (total.onTime + total.late)) * 100)}%` : '–'} />
            <Stat label="Late orders" value={String(total.late)} />
            <Stat label="Deliveries with no order" value={String(total.none)} />
            <Stat label="Late by, on average" value={avgLate != null ? fmtLateBy(avgLate) : '–'} sub={worst.length ? `Most late: ${worst.map((r) => r.store).join(', ')}` : undefined} />
          </div>
          <Panel pad={false}>
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-line text-left text-[11.5px] uppercase tracking-wide text-faint">
                    <th className="px-3 py-2 font-medium">Store</th>
                    <th className="px-2 py-2 text-right font-medium">On time</th>
                    <th className="px-2 py-2 text-right font-medium">Late</th>
                    <th className="whitespace-nowrap px-2 py-2 text-right font-medium">Late by</th>
                    <th className="px-2 py-2 text-right font-medium">No order</th>
                    <th className="px-2 py-2 text-right font-medium">On-time rate</th>
                    <th className="hidden px-2 py-2 text-right font-medium xl:table-cell">Changed by shop</th>
                    <th className="hidden px-2 py-2 text-right font-medium xl:table-cell">Changed by warehouse</th>
                    <th className="hidden px-3 py-2 font-medium xl:table-cell">Last order</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <Fragment key={r.storeId}>
                      <tr className={cx('border-b border-line last:border-b-0', r.recent.length > 0 && 'cursor-pointer hover:bg-hover')} onClick={() => r.recent.length && setOpen(open === r.storeId ? null : r.storeId)}>
                        <td className="px-3 py-2.5 font-medium">
                          <span className="inline-flex items-center gap-1">
                            {r.recent.length > 0 && <Icon name={open === r.storeId ? 'chevronDown' : 'chevronRight'} className="h-3.5 w-3.5 text-faint" />}
                            {r.store}
                          </span>
                        </td>
                        <td className="px-2 py-2.5 text-right tabular-nums">{r.onTime}</td>
                        <td className={cx('px-2 py-2.5 text-right tabular-nums', r.late > 0 && 'text-accent')}>{r.late}</td>
                        <td className="whitespace-nowrap px-2 py-2.5 text-right text-muted">{r.avgMinutesLate != null ? fmtLateBy(r.avgMinutesLate) : '–'}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-muted">{r.none}</td>
                        <td className="px-2 py-2.5 text-right">
                          {r.onTimeRate == null ? <span className="text-faint">No orders</span> : <Pill status={r.onTimeRate >= 0.9 ? 'success' : r.onTimeRate >= 0.75 ? 'pending' : 'accent'}>{Math.round(r.onTimeRate * 100)}%</Pill>}
                        </td>
                        <td className="hidden px-2 py-2.5 text-right tabular-nums text-muted xl:table-cell">{r.changedByShop}</td>
                        <td className="hidden px-2 py-2.5 text-right tabular-nums text-muted xl:table-cell">{r.changedByWarehouse}</td>
                        <td className="hidden whitespace-nowrap px-3 py-2.5 text-muted xl:table-cell">{r.lastSentAt ? when(r.lastSentAt, r.timezone) : '–'}</td>
                      </tr>
                      {open === r.storeId && (
                        <tr className="border-b border-line bg-sunken">
                          <td colSpan={9} className="px-3 py-2">
                            <div className="mb-1 text-[11.5px] uppercase tracking-wide text-faint">Recent orders</div>
                            <div className="flex flex-col gap-1 text-[12.5px]">
                              {r.recent.map((o) => (
                                <div key={o.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                  <span className="w-24 font-medium">{fmtDate(o.deliveryDate, true)}</span>
                                  {o.late ? <Pill status="accent">Late by {fmtLateBy((o.sentAt - o.deadlineAt) / 60_000)}</Pill> : <Pill status="success">On time</Pill>}
                                  <span className="text-muted">
                                    sent {when(o.sentAt, r.timezone)} by {o.sentBy} · {o.items} item{o.items === 1 ? '' : 's'}
                                    {o.changedAt ? ' · changed by shop' : ''}
                                  </span>
                                  {o.warehouseChanges.length > 0 && <span className="text-muted">· warehouse: {o.warehouseChanges.map(describeChange).join('; ')}</span>}
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
      <p className="mt-2 text-[12px] text-faint">Each delivery counts once, by the first order sent for it. "No order" means nothing was sent for that delivery; shops don't always need one. Late orders are still delivered. Click a store for its recent orders.</p>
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

// ---------------------------------------------------------------------------
// Warehouse (Admins): every shop's order for one delivery, the pick list, and changing items on an order
// ---------------------------------------------------------------------------

interface WarehouseOrder extends OrderOut {
  storeId: number
  store: string
}

export function WarehousePage() {
  const [date, setDate] = useState<string | null>(null)
  const q = useApi<{ date: string; dates: string[]; deadlineAt: number; orders: WarehouseOrder[]; pickList: (Line & { stores: number })[]; noOrder: string[]; products: OrderPage['products'] }>(`/orders/warehouse${date ? `?date=${date}` : ''}`)
  const tz = 'America/Chicago'
  if (!q.data) return <Loading />
  const d = q.data
  const cats = [...new Set(d.pickList.map((p) => p.category ?? 'Other'))]
  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Warehouse"
        subtitle={`Orders for ${fmtDate(d.date, true)} · due ${fmtDeadline(d.deadlineAt, tz)}`}
        actions={
          <Select aria-label="Delivery" className="w-44" value={d.date} onChange={(e) => setDate(e.target.value)}>
            {d.dates.map((x) => (
              <option key={x} value={x}>
                {fmtDate(x, true)}
              </option>
            ))}
          </Select>
        }
      />
      <div className="mb-3 text-[13px] text-muted">
        {d.orders.length} order{d.orders.length === 1 ? '' : 's'}
        {d.noOrder.length > 0 && ` · no order from ${d.noOrder.join(', ')}`}
        {Date.now() < d.deadlineAt && ' · shops can still change their orders until the deadline'}
      </div>
      {!d.orders.length ? (
        <Empty title="No orders for this delivery" icon="package" />
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
          <Panel title="Pick list">
            <div className="flex flex-col gap-3">
              {cats.map((cat) => (
                <section key={cat}>
                  <div className="mb-1 text-[12px] font-medium uppercase tracking-wide text-faint">{cat}</div>
                  {d.pickList
                    .filter((p) => (p.category ?? 'Other') === cat)
                    .map((p) => (
                      <div key={p.productId} className="flex items-baseline gap-2 border-b border-line py-1 text-[13px] last:border-b-0">
                        <span className="w-8 text-right font-medium tabular-nums">{p.quantity}</span>
                        <span className="min-w-0 flex-1">
                          {p.name} <span className="text-faint">· {p.unit}</span>
                        </span>
                        <span className="text-[12px] text-faint">{p.stores} shop{p.stores === 1 ? '' : 's'}</span>
                      </div>
                    ))}
                </section>
              ))}
            </div>
          </Panel>
          <div className="flex flex-col gap-3">
            {d.orders.map((o) => (
              <WarehouseOrderPanel key={o.id} o={o} tz={tz} products={d.products} />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function WarehouseOrderPanel({ o, tz, products }: { o: WarehouseOrder; tz: string; products: OrderPage['products'] }) {
  const [editing, setEditing] = useState(false)
  const [qty, setQty] = useState<Record<number, number>>({})
  const [adding, setAdding] = useState('')
  const save = useAction(() => api(`/orders/${o.id}/warehouse`, { method: 'PUT', body: { items: Object.entries(qty).map(([id, n]) => ({ productId: Number(id), quantity: n })) } }))
  const delivered = useAction(() => api(`/orders/${o.id}/delivered`, { method: 'POST' }))
  const start = () => (setQty(Object.fromEntries(o.items.map((i) => [i.productId, i.quantity]))), setEditing(true))
  const lineOf = (id: number) => o.items.find((i) => i.productId === id) ?? products.find((p) => p.id === id)
  const ids = Object.keys(qty).map(Number)
  return (
    <Panel
      title={
        <span className="flex flex-wrap items-center gap-1.5">
          {o.store}
          {o.late && <Pill status="accent">Late</Pill>}
          {o.changedAt && <Pill status="info">Changed by shop</Pill>}
          {o.warehouseChangedAt && <Pill status="pending">Changed by warehouse</Pill>}
          {o.status === 'delivered' && <Pill status="success">Delivered</Pill>}
        </span>
      }
      actions={
        editing ? undefined : (
          <div className="flex gap-1.5">
            <Button size="sm" variant="ghost" onClick={start}>
              Change items
            </Button>
            {o.status === 'sent' && (
              <Button size="sm" loading={delivered.isPending} onClick={() => delivered.mutate(undefined, { onSuccess: () => toast(`${o.store} marked delivered.`) })}>
                Mark delivered
              </Button>
            )}
          </div>
        )
      }
    >
      <div className="mb-2 text-[12.5px] text-muted">
        Sent by {o.sentBy} · {when(o.sentAt!, tz)}
        {o.changedAt && ` · changed by ${o.changedBy} · ${when(o.changedAt, tz)}`}
        {o.warehouseChangedAt && ` · warehouse change by ${o.warehouseChangedBy} · ${when(o.warehouseChangedAt, tz)}`}
      </div>
      {!editing ? (
        <div className="flex flex-col">
          {o.items.map((i) => (
            <div key={i.productId} className="flex items-baseline gap-2 border-b border-line py-1 text-[13px] last:border-b-0">
              <span className="w-8 text-right font-medium tabular-nums">{i.quantity}</span>
              <span className="min-w-0 flex-1">
                {i.name} <span className="text-faint">· {i.unit}</span>
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {ids.map((id) => {
            const l = lineOf(id)
            return (
              <div key={id} className="flex items-center gap-2 text-[13px]">
                <Input aria-label={`${l?.name} quantity`} inputMode="numeric" className="h-7 w-16 text-right tabular-nums" value={String(qty[id] ?? 0)} onChange={(e) => setQty({ ...qty, [id]: Math.min(MAX_ORDER_QTY, Number(e.target.value.replace(/\D/g, '')) || 0) })} />
                <span className={cx('min-w-0 flex-1', !qty[id] && 'text-faint line-through')}>
                  {l?.name} <span className="text-faint">· {l?.unit}</span>
                </span>
              </div>
            )
          })}
          <div className="flex items-center gap-2">
            <Select aria-label="Add a product" className="h-8 flex-1" value={adding} onChange={(e) => setAdding(e.target.value)}>
              <option value="">Add a product…</option>
              {products
                .filter((p) => !ids.includes(p.id))
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.unit})
                  </option>
                ))}
            </Select>
            <Button size="sm" disabled={!adding} onClick={() => (setQty({ ...qty, [Number(adding)]: 1 }), setAdding(''))}>
              Add
            </Button>
          </div>
          <p className="text-[11.5px] text-faint">Set a quantity to 0 to take it off. The shop sees what you changed on its order; no email goes out.</p>
          <div className="flex justify-end gap-2">
            <Button size="sm" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" loading={save.isPending} disabled={!Object.values(qty).some((n) => n > 0)} onClick={() => save.mutate(undefined, { onSuccess: () => (setEditing(false), toast(`${o.store}'s order changed.`)) })}>
              Save changes
            </Button>
          </div>
        </div>
      )}
      {o.warehouseChanges.length > 0 && !editing && (
        <div className="mt-2 text-[12.5px] text-muted">Warehouse changes: {o.warehouseChanges.map(describeChange).join('; ')}</div>
      )}
      {o.note && <div className="mt-2 text-[12.5px] text-muted">Note: {o.note}</div>}
      <ErrorNote error={save.error ?? delivered.error} />
    </Panel>
  )
}
