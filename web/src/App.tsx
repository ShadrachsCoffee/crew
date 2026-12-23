import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { PersonPrintPage, StoreDataPrintPage } from './pages/Print'
import { EvaluationPrintPage } from './pages/EvaluationPrint'
import { BonusPage, BonusShopPage } from './pages/Bonus'
import { EvaluationFormPage, EvaluationPage, EvaluationsPage } from './pages/Evaluations'
import { PersonPage } from './pages/Person'
import { MyProfilePage } from './pages/Profile'
import { Avatar } from './ui/Avatar'
import { Link, Redirect, Route, Switch, useLocation } from 'wouter'
import { ACCESS_LABEL } from '../../shared/constants'
import { fmtDate } from '../../shared/dates'
import { api, ApiError, queryClient, useApi, type Me, type Store } from './lib/api'
import { CountBadge, cx, Icon, IconButton, Loading, Logo, Select, Toaster, useTheme } from './ui/kit'
import { LoginPage } from './pages/Login'
import { KioskPage } from './pages/Kiosk'
import { DashboardPage } from './pages/Dashboard'
import { SchedulePage } from './pages/Schedule'
import { TimeOffPage } from './pages/TimeOff'
import { TimesheetsPage } from './pages/Timesheets'
import { TeamPage } from './pages/Team'
import { ApprovalsPage, RegionalPage } from './pages/Regional'
import { SettingsPage } from './pages/Settings'
import { OwnerReportPage } from './pages/OwnerReport'
import { ReportsPage } from './pages/Reports'
import { OwnerLeadersPage, OwnerLetterPage, OwnerOverviewPage, OwnerShopPage, OwnerShopsPage, OwnerVersePage } from './pages/Owner'
import { MyHoursPage, MySchedulePage, MyTimeOffPage } from './pages/My'
import { HqTimeOffPage, HqTimesheetsPage, HqWeekPage } from './pages/Hq'
import { PayrollReportPage } from './pages/Payroll'
import { PlaceOrderPage, ProductsPage, WarehousePage } from './pages/Orders'
import { TransferPricingPage, TransfersPage } from './pages/Transfers'
import { AttendancePage } from './pages/Attendance'
import { AdminTimePage } from './pages/AdminTime'
import { MyAvailabilityPage } from './pages/Availability'
import { StoreDataPage } from './pages/StoreData'
import { StoreCalendarPage } from './pages/Calendar'

// ---------------------------------------------------------------------------
// Session + selected store
// ---------------------------------------------------------------------------

interface AppCtx {
  me: Me
  store: Store | null // the store being managed
  setStoreId: (id: number) => void
  isManager: boolean
  covering: boolean // an Assistant Manager covering for the store manager today (docs/covering.md)
  canWork: boolean // the store's day-to-day work: managers and above, or covering
  isOverseer: boolean // regional or admin
  isOwner: boolean // the owner (docs/owner.md): his own read-only pages
}
const Ctx = createContext<AppCtx | null>(null)
export function useApp() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useApp outside provider')
  return v
}

const STORE_KEY = 'crew-store'

export function App() {
  const [location] = useLocation()
  if (location.startsWith('/kiosk')) return <KioskPage />
  return (
    <>
      <Authed />
      <Toaster />
    </>
  )
}

function Authed() {
  const meQ = useApi<Me>('/me', { retry: false, staleTime: 60_000 })
  const [location] = useLocation()
  const [storeId, setStoreIdState] = useState<number | null>(() => {
    try {
      return Number(localStorage.getItem(STORE_KEY)) || null
    } catch {
      return null
    }
  })
  const me = meQ.data
  const ctx = useMemo<AppCtx | null>(() => {
    if (!me) return null
    const managed = me.managedStores
    const store = managed.find((s) => s.id === storeId) ?? managed.find((s) => s.id === me.user.storeId) ?? managed[0] ?? me.covering?.store ?? null
    const covering = managed.length === 0 && !!me.covering
    return {
      me,
      store,
      setStoreId: (id) => {
        setStoreIdState(id)
        try {
          localStorage.setItem(STORE_KEY, String(id))
        } catch {
          /* ignore */
        }
      },
      isManager: managed.length > 0 && me.user.access !== 'owner',
      covering,
      canWork: (managed.length > 0 && me.user.access !== 'owner') || covering,
      isOverseer: me.user.access === 'admin' || me.user.access === 'regional',
      isOwner: me.user.access === 'owner',
    }
  }, [me, storeId])

  if (meQ.isLoading) return <Loading />
  if (meQ.error instanceof ApiError && meQ.error.status === 401) {
    if (location !== '/login') return <Redirect to="/login" />
    return <LoginPage />
  }
  if (!ctx) return <div className="p-8 text-muted">Couldn’t load Crew. Refresh to try again.</div>
  if (location === '/login') return <Redirect to="/" />
  // Printouts open without the menu; the API checks who may see them.
  if (location.startsWith('/print/'))
    return (
      <Ctx.Provider value={ctx}>
        <Switch>
          <Route path="/print/person/:id" component={PersonPrintPage} />
          {ctx.isManager || ctx.isOverseer || ctx.isOwner ? <Route path="/print/store-data" component={StoreDataPrintPage} /> : null}
          {ctx.isOverseer || ctx.isOwner || ctx.me.user.access === 'manager' ? <Route path="/print/evaluation/:id" component={EvaluationPrintPage} /> : null}
          {ctx.isOverseer || ctx.isOwner ? <Route path="/print/evaluation" component={EvaluationPrintPage} /> : null}
          {ctx.isOverseer || ctx.isOwner ? <Route path="/print/owner-report">{() => <OwnerReportPage />}</Route> : null}
          <Route>
            <Redirect to="/" />
          </Route>
        </Switch>
      </Ctx.Provider>
    )
  return (
    <Ctx.Provider value={ctx}>
      <Shell>
        <Switch>
          <Route path="/">{ctx.isOwner ? <Redirect to="/owner" /> : ctx.isOverseer ? <Redirect to="/regional" /> : ctx.canWork ? <Redirect to="/dashboard" /> : ctx.me.hq.member ? <Redirect to="/hq" /> : <Redirect to="/my" />}</Route>
          {!ctx.me.hq.member && ctx.me.user.storeId != null && <Route path="/my/availability" component={MyAvailabilityPage} />}
          <Route path="/my/profile" component={MyProfilePage} />
          {ctx.me.hq.member && <Route path="/hq" component={HqWeekPage} />}
          {ctx.me.hq.member && <Route path="/hq/time-off" component={HqTimeOffPage} />}
          {ctx.me.hq.canSeeTimesheets && <Route path="/hq/timesheets" component={HqTimesheetsPage} />}
          {/* Reports (one menu item with tabs) for regionals and admins; the old links land on the right tab. */}
          {ctx.isOwner && (
            <>
              <Route path="/owner" component={OwnerOverviewPage} />
              <Route path="/owner/shops" component={OwnerShopsPage} />
              <Route path="/owner/shops/:id" component={OwnerShopPage} />
              <Route path="/owner/leaders" component={OwnerLeadersPage} />
              <Route path="/owner/verse" component={OwnerVersePage} />
              <Route path="/owner/letter" component={OwnerLetterPage} />
              <Route path="/team/:id" component={PersonPage} />
              <Route path="/store-data" component={StoreDataPage} />
            </>
          )}
          {(ctx.isOverseer || ctx.isOwner) && <Route path="/reports/:tab?" component={ReportsPage} />}
          {(ctx.isOverseer || ctx.isOwner) && <Route path="/evaluations/new" component={EvaluationFormPage} />}
          {(ctx.isOverseer || ctx.isOwner) && <Route path="/evaluations/:id/edit" component={EvaluationFormPage} />}
          {(ctx.isOverseer || ctx.isOwner || ctx.me.user.access === 'manager') && <Route path="/evaluations/:id" component={EvaluationPage} />}
          {(ctx.isOverseer || ctx.isOwner || ctx.me.user.access === 'manager') && <Route path="/evaluations" component={EvaluationsPage} />}
          {(ctx.isOverseer || ctx.isOwner || ctx.me.user.access === 'manager') && <Route path="/bonus/:storeId" component={BonusShopPage} />}
          {(ctx.isOverseer || ctx.isOwner || ctx.me.user.access === 'manager') && <Route path="/bonus" component={BonusPage} />}
          {ctx.isOverseer && <Route path="/payroll-report">{() => <Redirect to="/reports/payroll" replace />}</Route>}
          {ctx.isOverseer && <Route path="/manager-report">{() => <Redirect to="/reports/managers" replace />}</Route>}
          {ctx.isOverseer && <Route path="/shop-report">{() => <Redirect to="/reports/shops" replace />}</Route>}
          {ctx.isOverseer && <Route path="/orders/report">{() => <Redirect to="/reports/orders" replace />}</Route>}
          {ctx.me.hq.approver && <Route path="/payroll-report" component={() => <PayrollReportPage />} />}
          {ctx.me.user.access === 'admin' && <Route path="/orders/products" component={ProductsPage} />}
          {ctx.me.warehouse && <Route path="/orders/warehouse" component={WarehousePage} />}
          {ctx.me.user.access === 'admin' && <Route path="/transfers/pricing" component={TransferPricingPage} />}
          {ctx.me.orderStoreIds.length > 0 && <Route path="/orders" component={PlaceOrderPage} />}
          {ctx.me.orderStoreIds.length > 0 && <Route path="/transfers" component={TransfersPage} />}
          {ctx.me.adminTime && <Route path="/admin-time" component={AdminTimePage} />}
          <Route path="/my" component={MySchedulePage} />
          <Route path="/my/time-off" component={MyTimeOffPage} />
          <Route path="/my/hours" component={MyHoursPage} />
          {ctx.canWork && (
            <>
              <Route path="/dashboard" component={DashboardPage} />
              <Route path="/attendance" component={AttendancePage} />
              <Route path="/schedule" component={SchedulePage} />
              <Route path="/time-off" component={TimeOffPage} />
              <Route path="/timesheets" component={TimesheetsPage} />
            </>
          )}
          {ctx.isManager && (
            <>
              <Route path="/calendar" component={StoreCalendarPage} />
              <Route path="/touchpoint">{() => <Redirect to="/store-data" replace />}</Route>
              <Route path="/store-data" component={StoreDataPage} />
              <Route path="/workload">{() => <Redirect to="/store-data" />}</Route>
              <Route path="/team" component={TeamPage} />
              <Route path="/team/:id" component={PersonPage} />
              <Route path="/settings" component={SettingsPage} />
            </>
          )}
          {ctx.isOverseer && (
            <>
              <Route path="/regional" component={RegionalPage} />
              <Route path="/approvals/:tab?" component={ApprovalsPage} />
            </>
          )}
          <Route>
            <div className="py-16 text-center text-muted">
              Page not found. <Link href="/" className="text-accent">Go home</Link>
            </div>
          </Route>
        </Switch>
      </Shell>
    </Ctx.Provider>
  )
}

// ---------------------------------------------------------------------------
// Shell: sidebar on desktop, tab bar on mobile (design system §11 Navigation)
// ---------------------------------------------------------------------------

interface NavItem {
  href: string
  label: string
  icon: string
  count?: number
  mobile?: boolean
  children?: NavItem[] // a drop-down group (Orders); href is only its key
  external?: boolean // another Shadrach's app: a plain link, same window
}

function useNav(): { sections: { title?: string; picker?: boolean; items: NavItem[] }[] } {
  const { me, isManager, isOverseer, isOwner, store, covering, canWork } = useApp()
  const raises = useApi<{ status: string; canDecide?: boolean }[]>(isOverseer ? '/raises?status=' : null)
  const adminTime = useApi<{ toApprove: number }>(isOverseer ? '/admin-time/review' : null)
  const dash = useApi<{ timeOff: unknown[]; missed: unknown[]; attendanceOpen?: number }>(canWork && store ? `/dashboard?storeId=${store.id}` : null)
  const sections: { title?: string; picker?: boolean; items: NavItem[] }[] = []
  // The owner (docs/owner.md): his own short menu. Shop bonus moved here from the regional's menu (Dec 21, 2026).
  if (isOwner) {
    sections.push({
      title: 'Shadrach’s Coffee',
      items: [
        { href: '/owner', label: 'Overview', icon: 'home', mobile: true },
        { href: '/owner/shops', label: 'Shops', icon: 'store', mobile: true },
        { href: '/owner/leaders', label: 'Leaders', icon: 'users', mobile: true },
        { href: '/owner/letter', label: 'Monthly letter', icon: 'file' },
        { href: '/bonus', label: 'Shop bonus', icon: 'flame', mobile: true },
        { href: '/evaluations', label: 'Shop evaluations', icon: 'check' },
        { href: '/reports', label: 'Reports', icon: 'file' },
        { href: '/owner/verse', label: 'Weekly verse', icon: 'calendar' },
      ],
    })
  }
  if (isOverseer) {
    sections.push({
      title: me.user.access === 'admin' ? 'All stores' : 'My stores',
      items: [
        { href: '/regional', label: 'Overview', icon: 'chart', mobile: true },
        { href: '/approvals', label: 'Approvals', icon: 'check', count: (raises.data?.filter((r) => r.canDecide).length ?? 0) + (adminTime.data?.toApprove ?? 0) },
        { href: '/reports', label: 'Reports', icon: 'file', count: me.transferIssues },
        // Monthly shop evaluations (docs/shop-evaluations.md): the count is shops not evaluated yet this month.
        { href: '/evaluations', label: 'Shop evaluations', icon: 'store', count: me.evalsDue },
        // Holidays, special hours and promos are set for many stores at once, so they sit with the regional's pages.
        { href: '/calendar', label: 'Hours & events', icon: 'calendar' },
      ],
    })
  }
  if (isManager) {
    sections.push({
      title: isOverseer ? store?.name : 'Store',
      picker: me.managedStores.length > 1,
      items: [
        { href: '/dashboard', label: 'Dashboard', icon: 'home', mobile: !isOverseer },
        { href: '/schedule', label: 'Schedule', icon: 'calendar', mobile: true, count: me.swapsWaiting },
        { href: '/time-off', label: 'Time off', icon: 'plane', count: dash.data?.timeOff.length, mobile: true },
        { href: '/timesheets', label: 'Timesheets', icon: 'clock', count: dash.data?.missed.length, mobile: true },
        { href: '/attendance', label: 'Attendance', icon: 'alert', count: dash.data?.attendanceOpen },
        { href: '/team', label: 'Team', icon: 'users', mobile: true },
        ...(isOverseer ? [] : [{ href: '/calendar', label: 'Store calendar', icon: 'calendar' }]),
        { href: '/store-data', label: 'Store data', icon: 'trending' },
        ...(!isOverseer && me.user.access === 'manager' ? [{ href: '/evaluations', label: 'Evaluations', icon: 'store' }, { href: '/bonus', label: 'Shop bonus', icon: 'flame', count: me.openComplaints }] : []),
      ],
    })
  }
  // Covering for the store manager (docs/covering.md): the day-to-day pages only, while it lasts.
  if (covering && me.covering) {
    sections.push({
      title: `Covering until ${fmtDate(me.covering.toDate)}`,
      items: [
        { href: '/dashboard', label: 'Dashboard', icon: 'home' },
        { href: '/schedule', label: 'Schedule', icon: 'calendar', mobile: true, count: me.swapsWaiting },
        { href: '/time-off', label: 'Time off', icon: 'plane', count: dash.data?.timeOff.length, mobile: true },
        { href: '/timesheets', label: 'Timesheets', icon: 'clock', count: dash.data?.missed.length, mobile: true },
        { href: '/attendance', label: 'Attendance', icon: 'alert', count: dash.data?.attendanceOpen },
      ],
    })
  }
  if (me.hq.member || me.hq.canSeeTimesheets) {
    sections.push({
      title: 'Headquarters',
      items: [
        ...(me.hq.member ? [{ href: '/hq', label: 'My week', icon: 'clock', mobile: true }, { href: '/hq/time-off', label: 'Time off', icon: 'plane', mobile: true }, { href: '/my/profile', label: 'My profile', icon: 'user' }] : []),
        ...(me.warehouse && me.user.access !== 'admin' ? [{ href: '/orders/warehouse', label: 'Warehouse orders', icon: 'package', mobile: !isOverseer }] : []),
        ...(me.hq.canSeeTimesheets ? [{ href: '/hq/timesheets', label: 'HQ timesheets', icon: 'file' }] : []),
        ...(me.hq.approver && !isOverseer ? [{ href: '/payroll-report', label: 'Payroll report', icon: 'download' }] : []),
      ],
    })
  }
  // Warehouse orders (docs/orders.md): Store Managers, Assistant Managers, Regional Managers and Admins.
  if (me.orderStoreIds.length || me.user.access === 'admin') {
    sections.push({
      items: [
        {
          href: 'group:orders',
          label: 'Orders',
          icon: 'package',
          children: [
            ...(me.orderStoreIds.length ? [{ href: '/orders', label: 'Place order', icon: 'send' }, { href: '/transfers', label: 'Transfer product', icon: 'transfer', count: me.transfersWaiting }] : []),
            ...(me.user.access === 'admin' ? [{ href: '/orders/warehouse', label: 'Warehouse', icon: 'package' }, { href: '/transfers/pricing', label: 'Transfer pricing', icon: 'transfer', count: me.transfersToPrice }, { href: '/orders/products', label: 'Products', icon: 'file' }] : []),
          ],
        },
      ],
    })
  }
  if (me.user.storeId != null && !me.hq.member && !isOwner) {
    sections.push({
      title: canWork ? 'Me' : undefined,
      items: [
        { href: '/my', label: 'My schedule', icon: 'calendar', mobile: !canWork },
        { href: '/my/time-off', label: 'My time off', icon: 'plane', mobile: !canWork },
        ...(me.adminTime ? [{ href: '/admin-time', label: 'Admin time', icon: 'clock' }] : []),
        { href: '/my/availability', label: 'Availability', icon: 'clock' },
        { href: '/my/hours', label: 'My hours', icon: 'clock', mobile: !canWork },
        { href: '/my/profile', label: 'My profile', icon: 'user' },
      ],
    })
  }
  if (isManager) sections.push({ items: [{ href: '/settings', label: me.user.access === 'admin' ? 'Settings' : 'Store settings', icon: 'settings' }] })
  // The Furnace, Shadrach's other app: admins only (Robby, Dec 17, 2026).
  if (me.user.access === 'admin') sections.push({ items: [{ href: 'https://furnace.shadrachscoffee.com', label: 'The Furnace', icon: 'flame', external: true }] })
  return { sections }
}

function Shell({ children }: { children: ReactNode }) {
  const { me, store, setStoreId, isManager, covering } = useApp()
  const { sections } = useNav()
  const [location] = useLocation()
  const { theme, toggle } = useTheme()
  const [menuOpen, setMenuOpen] = useState(false)
  useEffect(() => setMenuOpen(false), [location])
  const logout = async () => {
    await api('/auth/logout', { method: 'POST' })
    queryClient.clear()
    window.location.href = '/login'
  }
  const mobileItems = sections.flatMap((s) => s.items).filter((i) => i.mobile).slice(0, 4)
  const active = (href: string) => (href === '/my' || href === '/hq' || href === '/orders' || href === '/owner' ? location === href : location === href || location.startsWith(href + '/'))
  // Drop-down groups: open when one of their pages is open, or when left open on this device.
  const [groupsOpen, setGroupsOpen] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem('crew.nav.groups') ?? '{}')
    } catch {
      return {}
    }
  })
  const toggleGroup = (key: string, open: boolean) => {
    const next = { ...groupsOpen, [key]: open }
    setGroupsOpen(next)
    localStorage.setItem('crew.nav.groups', JSON.stringify(next))
  }
  const navLink = (it: NavItem, indent = false) =>
    it.external ? (
      <a key={it.href} href={it.href} className={cx('flex h-9 items-center gap-2.5 rounded-lg px-3 text-[13.5px] text-muted transition-[background-color,color] duration-150 hover:bg-hover hover:text-ink', indent && 'pl-9')}>
        <Icon name={it.icon} className="h-[18px] w-[18px]" />
        {it.label}
        <Icon name="external" className="ml-auto h-3.5 w-3.5 text-faint" />
      </a>
    ) : (
    <Link
      key={it.href}
      href={it.href}
      className={cx(
        'relative flex h-9 items-center gap-2.5 rounded-lg px-3 text-[13.5px] transition-[background-color,color] duration-150',
        indent && 'pl-9',
        active(it.href) ? 'bg-hover font-medium text-ink' : 'text-muted hover:bg-hover hover:text-ink',
      )}
    >
      {active(it.href) && <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-accent" />}
      <span className={active(it.href) ? 'text-accent' : ''}>
        <Icon name={it.icon} className="h-[18px] w-[18px]" />
      </span>
      {it.label}
      <CountBadge n={it.count ?? 0} />
    </Link>
    )
  // The schedule builder needs the whole screen: full width, and the side menu starts collapsed there.
  const wide = location === '/schedule'
  // Anyone can collapse or expand the side menu. Remembered on this device, separately for the
  // Schedule page (collapsed unless expanded) and every other page (expanded unless collapsed).
  const navKey = wide ? 'crew.nav.schedule' : 'crew.nav'
  const [navPrefs, setNavPrefs] = useState<Record<string, string | null>>(() => ({
    'crew.nav': localStorage.getItem('crew.nav'),
    'crew.nav.schedule': localStorage.getItem('crew.nav.schedule'),
  }))
  const collapsed = (navPrefs[navKey] ?? (wide ? 'collapsed' : 'expanded')) === 'collapsed'
  const setCollapsed = (c: boolean) => {
    const v = c ? 'collapsed' : 'expanded'
    localStorage.setItem(navKey, v)
    setNavPrefs((p) => ({ ...p, [navKey]: v }))
  }

  const sidebar = (
    <nav className="flex h-full flex-col gap-4 overflow-y-auto px-3 py-4">
      <div className="flex items-center gap-2.5 px-2">
        <Logo className="h-8 w-8" />
        <div className="min-w-0 flex-1">
          <div className="text-[17px] font-semibold leading-tight tracking-[-0.03em]">Crew</div>
          <div className="text-[11px] text-faint">Shadrach's Coffee</div>
        </div>
        {!menuOpen && <IconButton icon="chevronLeft" label="Collapse menu" onClick={() => setCollapsed(true)} />}
      </div>
      {sections.map((sec, i) => (
        <div key={i} className="flex flex-col gap-0.5">
          {/* The store picker heads the store section: it changes only the pages under it, and keeps you on the same page. */}
          {sec.picker ? (
            <div className="px-1 pb-1">
              <Select aria-label="Store" value={store?.id ?? ''} onChange={(e) => setStoreId(Number(e.target.value))} className="h-8 text-[13px] font-medium">
                {me.managedStores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </div>
          ) : (
            sec.title && <div className="px-3 pb-1 text-[11px] font-medium uppercase tracking-wide text-faint">{sec.title}</div>
          )}
          {sec.items.map((it) => {
            if (!it.children) return navLink(it)
            const inside = it.children.some((ch) => active(ch.href))
            const open = inside || !!groupsOpen[it.href]
            return (
              <div key={it.href} className="flex flex-col gap-0.5">
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => toggleGroup(it.href, !open)}
                  className={cx('flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 text-left text-[13.5px] transition-[background-color,color] duration-150 hover:bg-hover hover:text-ink', inside ? 'text-ink' : 'text-muted')}
                >
                  <span className={inside ? 'text-accent' : ''}>
                    <Icon name={it.icon} className="h-[18px] w-[18px]" />
                  </span>
                  <span className="flex-1">{it.label}</span>
                  {!open && <CountBadge n={it.children.reduce((a, ch) => a + (ch.count ?? 0), 0)} />}
                  <Icon name={open ? 'chevronDown' : 'chevronRight'} className="h-3.5 w-3.5 text-faint" />
                </button>
                {open && it.children.map((ch) => navLink(ch, true))}
              </div>
            )
          })}
        </div>
      ))}
      <div className="mt-auto flex items-center gap-2 border-t border-line px-2 pt-3">
        <Link href="/my/profile" title="My profile" className="flex min-w-0 flex-1 items-center gap-2 rounded-lg py-0.5 hover:text-ink">
          <Avatar id={me.user.id} name={`${me.user.firstName} ${me.user.lastName}`} size="sm" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-medium">
              {me.user.firstName} {me.user.lastName}
            </div>
            <div className="truncate text-[12px] text-faint">{ACCESS_LABEL[me.user.access]}</div>
          </div>
        </Link>
        <IconButton icon={theme === 'dark' ? 'sun' : 'moon'} label="Switch theme" onClick={toggle} />
        <IconButton icon="logout" label="Sign out" onClick={logout} />
      </div>
    </nav>
  )

  const rail = (
    <nav className="flex h-full flex-col items-center gap-1 overflow-y-auto py-3">
      <button type="button" onClick={() => setCollapsed(false)} aria-label="Expand menu" title="Expand menu" className="mb-1 flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg transition-[background-color] duration-150 hover:bg-hover">
        <Logo className="h-7 w-7" />
      </button>
      {sections.map((sec, i) => (
        <div key={i} className="flex flex-col items-center gap-0.5 border-t border-line pt-1.5">
          {sec.items.flatMap((it) => it.children ?? [it]).map((it) =>
            it.external ? (
              <a key={it.href} href={it.href} title={it.label} aria-label={it.label} className="flex h-9 w-10 items-center justify-center rounded-lg text-muted transition-[background-color,color] duration-150 hover:bg-hover hover:text-ink">
                <Icon name={it.icon} className="h-[18px] w-[18px]" />
              </a>
            ) : (
            <Link
              key={it.href}
              href={it.href}
              title={it.label}
              aria-label={it.count ? `${it.label} (${it.count})` : it.label}
              className={cx(
                'relative flex h-9 w-10 items-center justify-center rounded-lg transition-[background-color,color] duration-150',
                active(it.href) ? 'bg-hover text-accent' : 'text-muted hover:bg-hover hover:text-ink',
              )}
            >
              {active(it.href) && <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-accent" />}
              <Icon name={it.icon} className="h-[18px] w-[18px]" />
              {!!it.count && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-accent" />}
            </Link>
            ),
          )}
        </div>
      ))}
      <div className="mt-auto border-t border-line pt-2">
        <IconButton icon="chevronRight" label="Expand menu" onClick={() => setCollapsed(false)} />
      </div>
    </nav>
  )

  return (
    <div className={cx('min-h-dvh print:!pl-0', collapsed ? 'md:pl-16' : 'md:pl-[17rem]')}>
      <aside className={cx('fixed inset-y-0 left-0 z-30 hidden border-r border-line bg-surface md:block print:hidden', collapsed ? 'w-16' : 'w-[17rem]')}>{collapsed ? rail : sidebar}</aside>
      {/* Mobile header */}
      <header className="sticky top-0 z-30 flex h-12 items-center gap-2 border-b border-line bg-surface/95 px-4 backdrop-blur md:hidden print:hidden">
        <Logo className="h-6 w-6" />
        <span className="text-[15px] font-semibold tracking-[-0.02em]">Crew</span>
        {(isManager || covering) && store && <span className="truncate text-[12.5px] text-muted">· {store.name}</span>}
        <IconButton icon="menu" label="Menu" className="ml-auto" onClick={() => setMenuOpen(true)} />
      </header>
      {menuOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] md:hidden" onClick={() => setMenuOpen(false)}>
          <div className="animate-scale-in absolute inset-y-0 left-0 w-[17rem] border-r border-line bg-surface shadow-lg" onClick={(e) => e.stopPropagation()}>
            {sidebar}
          </div>
        </div>
      )}
      <main className={cx('mx-auto px-4 pb-24 pt-5 md:pb-10 print:!max-w-none print:!p-0', wide ? 'md:px-5 md:pt-5' : 'max-w-[1400px] md:px-8 md:pt-8')}>{children}</main>
      {/* Mobile tab bar */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden print:hidden">
        {mobileItems.map((it) => (
          <Link key={it.href} href={it.href} className={cx('relative flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px]', active(it.href) ? 'font-medium text-accent' : 'text-muted')}>
            <Icon name={it.icon} className="h-[18px] w-[18px]" />
            {it.label.replace('My ', '')}
            {!!it.count && <span className="absolute right-[calc(50%-18px)] top-1 h-2 w-2 rounded-full bg-accent" />}
          </Link>
        ))}
      </nav>
    </div>
  )
}
