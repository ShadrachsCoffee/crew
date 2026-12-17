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

export function ReportsPage({ params }: { params: { tab?: string } }) {
  const { me } = useApp()
  const tab = REPORT_TABS.find((t) => t.key === params.tab)
  if (!tab) return <Redirect to="/reports/shops" replace />
  const Page = tab.page
  const count = (key: string) => (key === 'orders' ? me.transferIssues : 0)
  return (
    <>
      <nav aria-label="Reports" className="mb-5 print:hidden">
        <div className="inline-flex max-w-full overflow-x-auto rounded-[10px] border border-line bg-sunken p-0.5 [scrollbar-width:none]">
          {REPORT_TABS.map((t) => (
            <Link
              key={t.key}
              href={`/reports/${t.key}`}
              aria-current={t.key === tab.key ? 'page' : undefined}
              className={cx(
                'flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[13px] font-medium transition-[background-color,color] duration-150',
                t.key === tab.key ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink',
              )}
            >
              {t.label}
              <CountBadge n={count(t.key)} />
            </Link>
          ))}
        </div>
      </nav>
      <Page />
    </>
  )
}
