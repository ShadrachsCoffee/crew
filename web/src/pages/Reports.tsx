// Reports (requested by Dustin, Dec 17, 2026): one menu item for regional managers and admins, with a tab per report.
// Each report keeps its own page and header; the tabs sit above it. Old links (/shop-report, /payroll-report…) send
// overseers here. Corey (the HQ accountant) keeps his own Payroll report link.
import { useEffect, useState } from 'react'
import { Link, Redirect } from 'wouter'
import { useApp } from '../App'
import { Button, Checkbox, CountBadge, cx } from '../ui/kit'
import { api } from '../lib/api'
import { fmtDateLong } from '../../../shared/dates'
import { localToday } from '../lib/util'
import { ManagerReportPage } from './ManagerReport'
import { OrderReportPage } from './Orders'
import { OwnerReportPage } from './OwnerReport'
import { PayrollReportPage } from './Payroll'
import { ShopReportPage } from './ShopReport'
import { LaborReportPage } from './LaborReport'
import { EventsReportPage } from './EventsReport'
import { RegionalReportPage } from './RegionalReport'
import { DatesButton, DatesPanel, useReportDates, type DatesChoice, type ReportDatesValue } from './ReportDates'

type Pick = { storeIds: number[]; setStoreIds: (f: (p: number[]) => number[]) => void; dates: ReportDatesValue; datesChoice: DatesChoice; setDatesChoice: (c: DatesChoice) => void }

export const REPORT_TABS = [
  { key: 'shops', label: 'Shops', page: ShopReportPage },
  { key: 'owner', label: 'Owner report', page: (p: Pick) => <OwnerReportPage embedded storeIds={p.storeIds} setStoreIds={p.setStoreIds} datesChoice={p.datesChoice} setDatesChoice={p.setDatesChoice} /> },
  { key: 'managers', label: 'Managers', page: ManagerReportPage },
  // Admins and the owner only (Dec 21, 2026): regionals don't see the report about themselves.
  { key: 'regionals', label: 'Regional managers', page: RegionalReportPage },
  { key: 'labor', label: 'Labor', page: LaborReportPage },
  { key: 'events', label: 'Promos & hours', page: EventsReportPage },
  { key: 'payroll', label: 'Payroll', page: PayrollReportPage },
  { key: 'orders', label: 'Orders', page: OrderReportPage },
] as const satisfies readonly { key: string; label: string; page: (p: Pick) => React.ReactNode }[]

// The shop selection is shared by every tab and kept while the browser tab is open (Dec 17, 2026).
const PICK_KEY = 'crew.reports.storeIds'
const savedPick = (): number[] => {
  try {
    return (JSON.parse(sessionStorage.getItem(PICK_KEY) ?? '[]') as unknown[]).filter((n): n is number => typeof n === 'number')
  } catch {
    return []
  }
}

/** Tabs as links (Reports, Approvals): the Segmented look, each tab its own address. */
export function TabLinks({ tabs, current, label }: { tabs: { href: string; label: string; count?: number }[]; current: string; label: string }) {
  return (
    <nav aria-label={label} className="mb-5 print:hidden">
      <div className="inline-flex max-w-full overflow-x-auto rounded-[10px] border border-line bg-sunken p-0.5 [scrollbar-width:none]">
        {tabs.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            aria-current={t.href === current ? 'page' : undefined}
            className={cx(
              'flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[13px] font-medium transition-[background-color,color] duration-150',
              t.href === current ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink',
            )}
          >
            {t.label}
            <CountBadge n={t.count ?? 0} />
          </Link>
        ))}
      </div>
    </nav>
  )
}

export function ReportsPage({ params }: { params: { tab?: string } }) {
  const { me } = useApp()
  const shops = me.managedStores
  const [picked, setPicked] = useState<number[]>(() => savedPick().filter((id) => shops.some((s) => s.id === id)))
  const [choosing, setChoosing] = useState<'shops' | 'dates' | null>(null)
  useEffect(() => sessionStorage.setItem(PICK_KEY, JSON.stringify(picked)), [picked])
  // The dates every tab runs on (Dec 17, 2026); Payroll stays by pay period.
  const dates = useReportDates()
  // The owner (docs/owner.md) doesn't see payroll or warehouse orders.
  const tabs = REPORT_TABS.filter((t) => (me.user.access !== 'owner' || (t.key !== 'payroll' && t.key !== 'orders')) && (t.key !== 'regionals' || me.user.access === 'admin' || me.user.access === 'owner'))
  const tab = tabs.find((t) => t.key === params.tab)
  if (!tab) return <Redirect to="/reports/shops" replace />
  const Page = tab.page as (p: Pick) => React.ReactNode
  // The Owner report has its own printable page and shop picker; every other tab prints the page as it is on screen.
  const printable = tab.key !== 'owner'
  const dated = tab.key !== 'payroll'
  const print = () => {
    api('/reports/printed', { method: 'POST', body: { report: tab.key, storeIds: picked, ...(dated ? { range: dates.value.range, compare: dates.value.compare } : {}) } }).catch(() => undefined)
    window.print()
  }
  const setStoreIds = (f: (p: number[]) => number[]) => setPicked(f)
  const toggle = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  const names = shops.filter((s) => picked.includes(s.id)).map((s) => s.name)
  const label = !picked.length ? `All ${me.user.access === 'owner' ? '' : 'my '}shops (${shops.length})` : names.length === 1 ? names[0] : `${names.length} shops`
  return (
    <div className={printable ? 'print-report' : undefined}>
      <div className="flex flex-wrap items-start justify-between gap-3 print:hidden">
        <TabLinks label="Reports" current={`/reports/${tab.key}`} tabs={tabs.map((t) => ({ href: `/reports/${t.key}`, label: t.label, count: t.key === 'orders' ? me.transferIssues : 0 }))} />
        {printable && (
          <div className="flex flex-wrap gap-2">
            {dated && <DatesButton choice={dates.choice} open={choosing === 'dates'} onToggle={() => setChoosing(choosing === 'dates' ? null : 'dates')} />}
            {shops.length > 1 && (
              <Button icon="store" aria-expanded={choosing === 'shops'} onClick={() => setChoosing(choosing === 'shops' ? null : 'shops')}>
                {label} ▾
              </Button>
            )}
            <Button icon="print" onClick={print}>
              Print
            </Button>
          </div>
        )}
      </div>
      {printable && dated && choosing === 'dates' && <DatesPanel choice={dates.choice} onChange={dates.setChoice} note={tab.key === 'shops' ? 'The Shops checklist is always as of today; Shop grades below follow these dates.' : undefined} />}
      {printable && choosing === 'shops' && (
        <div className="mb-5 rounded-xl border border-line bg-surface p-3 print:hidden">
          <div className="mb-2 flex flex-wrap items-center gap-3 text-[12.5px]">
            <b>Shops in this report</b>
            <button type="button" className="text-accent underline" onClick={() => setPicked([])}>
              All my shops
            </button>
            <span className="text-muted">Kept for every tab. Grades and averages still compare with all your shops.</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4">
            {shops.map((s) => (
              <Checkbox key={s.id} checked={picked.includes(s.id)} onChange={() => toggle(s.id)} label={s.name} />
            ))}
          </div>
        </div>
      )}
      {printable && (
        <header className="mb-4 hidden items-center gap-3 border-b-2 border-black pb-2 print:flex">
          <img src="/CircleS-LightMode.svg" alt="" className="h-8 w-8" />
          <div className="flex-1">
            <div className="text-[13px] font-semibold">Shadrach's Coffee</div>
            <div className="text-[11px]">
              {picked.length ? names.join(', ') : 'All shops'}
              {dated ? ` · ${dates.value.names.now} compared with ${dates.value.names.before}` : ''}
            </div>
          </div>
          <div className="text-[11px]">{fmtDateLong(localToday())}</div>
        </header>
      )}
      <Page storeIds={picked} setStoreIds={setStoreIds} dates={dates.value} datesChoice={dates.choice} setDatesChoice={dates.setChoice} />
      {printable && (
        <footer className="mt-4 hidden justify-between border-t border-neutral-300 pt-2 text-[10px] print:flex">
          <span>
            Printed by {me.user.firstName} {me.user.lastName} on {fmtDateLong(localToday())}
          </span>
          <span className="font-semibold">Confidential · Shadrach's Coffee</span>
        </footer>
      )}
    </div>
  )
}
