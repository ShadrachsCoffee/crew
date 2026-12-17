// Reports (requested by Dustin, Dec 17, 2026): one menu item for regional managers and admins, with a tab per report.
// Each report keeps its own page and header; the tabs sit above it. Old links (/shop-report, /payroll-report…) send
// overseers here. Corey (the HQ accountant) keeps his own Payroll report link.
import { Link, Redirect } from 'wouter'
import { useApp } from '../App'
import { CountBadge, cx } from '../ui/kit'
import { ManagerReportPage } from './ManagerReport'
import { OrderReportPage } from './Orders'
import { OwnerReportPage } from './OwnerReport'
import { PayrollReportPage } from './Payroll'
import { ShopReportPage } from './ShopReport'

export const REPORT_TABS = [
  { key: 'shops', label: 'Shops', page: ShopReportPage },
  { key: 'owner', label: 'Owner report', page: () => <OwnerReportPage embedded /> },
  { key: 'managers', label: 'Managers', page: ManagerReportPage },
  { key: 'payroll', label: 'Payroll', page: PayrollReportPage },
  { key: 'orders', label: 'Orders', page: OrderReportPage },
] as const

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
  const tab = REPORT_TABS.find((t) => t.key === params.tab)
  if (!tab) return <Redirect to="/reports/shops" replace />
  const Page = tab.page
  return (
    <>
      <TabLinks label="Reports" current={`/reports/${tab.key}`} tabs={REPORT_TABS.map((t) => ({ href: `/reports/${t.key}`, label: t.label, count: t.key === 'orders' ? me.transferIssues : 0 }))} />
      <Page />
    </>
  )
}
