import { useState } from 'react'
import { Outlet, Link, useLocation } from 'react-router-dom'
import {
  MoreHorizontal,
  X,
  ChefHat,
  Clock,
  Tag,
  UserRound,
  ShoppingCart,
  Receipt,
  Timer,
  UserCog,
  LayoutGrid,
  ListOrdered,
  CreditCard,
  Martini,
  Landmark,
  Scale,
  LayoutDashboard,
  KeyRound,
  Package,
  Trophy,
  Gift,
} from 'lucide-react'
import {
  DashboardIcon,
  ClientsIcon,
  InvoicesIcon,
  PaymentsIcon,
  VendorsIcon,
  ExpensesIcon,
  ServicesIcon,
  ReportsIcon,
  AiChatIcon,
  TaxIcon,
  SettingsIcon,
  SupportIcon,
  LogoutIcon,
  ShieldIcon,
  LockIcon,
} from '@/components/ui/CustomIcons'
import { Sidebar } from './Sidebar'
import { OrgSwitcher } from './OrgSwitcher'
import { MyPinModal } from './MyPinModal'
import { TrialBanner } from '../shared/TrialBanner'
import { ImpersonationBanner } from '../shared/ImpersonationBanner'
import { SupportAgentChat } from '../admin/SupportAgentChat'
import { SupportChat } from '@/components/support/SupportChat'
import { SetupAccessBanner } from '../shared/SetupAccessBanner'
import { useOrgSettingsSync } from '@/hooks/useOrgSettingsSync'
import { useAnalyticsContext } from '@/hooks/useAnalyticsContext'
import { SubscriptionExpiredBanner } from '../shared/SubscriptionExpiredBanner'
import { OfflineQueueBanner } from '../pos/OfflineQueueBanner'
import { TodayTakingsStrip } from '../pos/TodayTakingsStrip'
import { OnlineOrdersStrip } from '../pos/OnlineOrdersStrip'
import { useAuthStore } from '@/stores/auth'
import { useLogout, useSwitchUser, useIdleLogout } from '@/hooks'
import { useSubscription } from '@/hooks/useSubscription'
import { useOrgModules, usePosMode } from '@/hooks/useOrgModules'
import { useLoyaltyOn } from '@/hooks/useLoyaltyOn'
import { cn } from '@/lib/utils'
import { isPinEligible } from '@/lib/pin'
import { can, canHoldPin } from '@/lib/permissions'
import { dockHrefs, getRestrictedHrefsUnion, type AllowedHref } from '@/lib/posRoleNav'
import { isRetailHidden, retailNavLabel, retailPageTitle } from '@/lib/retailNav'
import { RESTAURANT_GROUP_HREFS, RESTAURANT_NAV_LABELS } from '@/lib/restaurantNav'
import { navPageTitle } from '@/lib/navTitle'
import type { PlanTier } from '@/types'

export function AppLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const location = useLocation()
  const user = useAuthStore((state) => state.user)
  useOrgSettingsSync()
  useAnalyticsContext()
  const logout = useLogout()
  const switchUser = useSwitchUser()
  const userIsPinEligible = !!user && isPinEligible(user.roles)
  // Same rule as the sidebar's "My PIN" — this sheet is the phone equivalent of the sidebar footer
  const canSetOwnPin = !!user && !userIsPinEligible && canHoldPin(user.roles)
  const [myPinOpen, setMyPinOpen] = useState(false)
  const { hasRequiredPlan } = useSubscription()
  const { hasPos, hasInvoicing } = useOrgModules()
  const { isRetail } = usePosMode()
  const loyaltyOn = useLoyaltyOn()
  const isRestaurantWithInvoicing = !isRetail && hasPos && hasInvoicing
  // With both modules the till comes first: it takes the dock, and invoicing moves into More
  const posFirst = hasInvoicing && (isRetail || hasPos)
  // A retail sale is created and paid in one step at checkout, so the /pos/orders list is really a
  // sales history there — mirrors the same relabel in Sidebar.tsx.
  const ordersLabel = isRetail ? 'Sales' : 'Orders'
  // In retail /inventory is the product catalog (the page titles itself "Catalog") — mirrors Sidebar.tsx.
  const inventoryLabel = isRetail ? 'Catalog' : 'Inventory'

  useIdleLogout(userIsPinEligible, switchUser)



  const getPageTitle = () => {
    const path = location.pathname
    const moduleTitle = isRetail
      ? retailPageTitle(path)
      : isRestaurantWithInvoicing
        ? navPageTitle(RESTAURANT_NAV_LABELS, path)
        : undefined
    if (moduleTitle) return moduleTitle
    if (path.startsWith('/businesses')) return 'All businesses'
    if (path.startsWith('/dashboard')) return 'Overview'
    if (path.startsWith('/pos/dashboard')) return 'Dashboard'
    if (path.startsWith('/clients')) return 'Clients'
    if (path.startsWith('/invoices')) return 'Invoices'
    if (path.startsWith('/payments')) return 'Payments'
    if (path.startsWith('/vendors')) return 'Vendors'
    if (path.startsWith('/expenses')) return 'Expenses'
    if (path.startsWith('/inventory')) return inventoryLabel
    if (path.startsWith('/pos/orders')) return ordersLabel
    if (path.startsWith('/pos/customers')) return 'Customers'
    if (path.startsWith('/pos/menu')) return 'Menu'
    if (path.startsWith('/pos/categories')) return 'Categories'
    if (path.startsWith('/pos/order-types')) return 'Order Types'
    if (path.startsWith('/pos/payment-types')) return 'Payment Types'
    if (path.startsWith('/pos/kitchen')) return 'Kitchen'
    if (path.startsWith('/pos/drinks')) return 'Drinks'
    if (path.startsWith('/pos/reports')) return 'POS Reports'
    if (path.startsWith('/pos/leaderboard')) return 'Leaderboard'
    if (path.startsWith('/pos/loyalty')) return 'Loyalty'
    if (path.startsWith('/pos/waiters')) return 'Waiters'
    if (path.startsWith('/pos/shift')) return 'Shift'
    if (path.startsWith('/pos/order')) return 'Order'
    if (path.startsWith('/reports')) return 'Reports'
    if (path.startsWith('/tax')) return 'Tax'
    if (path.startsWith('/settings')) return 'Settings'
    return ''
  }

  const userRoles = user?.roles ?? []

  // Role → allowed-hrefs lists live in posRoleNav.ts, shared with Sidebar.tsx, so the two can't
  // drift apart the way they already have twice (see that file's header comment for the incident
  // history). The icon/name lookup below is typed as `Record<AllowedHref, ...>` — every href any
  // role list can produce MUST have an entry here, or it's a compile error, not a silent
  // `undefined` icon crash in production.
  const restrictedHrefsUnion = getRestrictedHrefsUnion(userRoles)

  const RESTRICTED_NAV_ITEMS_BY_HREF: Record<AllowedHref, { name: string; icon: typeof ShoppingCart }> = {
    '/pos/order/new': { name: 'Sell', icon: ShoppingCart },
    '/pos/orders': { name: ordersLabel, icon: Receipt },
    '/pos/tables': { name: 'Tables', icon: LayoutGrid },
    '/pos/customers': { name: 'Customers', icon: UserRound },
    '/pos/kitchen': { name: 'Kitchen', icon: Timer },
    '/pos/drinks': { name: 'Drinks', icon: Martini },
    '/pos/shift': { name: 'Shift', icon: Clock },
    '/pos/reports': { name: 'POS Reports', icon: Receipt },
    '/pos/leaderboard': { name: 'Leaderboard', icon: Trophy },
    '/pos/payments': { name: 'Payments', icon: CreditCard },
    '/pos/unreconciled-transfers': { name: 'Transfers', icon: Landmark },
    '/pos/menu': { name: 'Menu', icon: ChefHat },
    '/pos/categories': { name: 'Categories', icon: Tag },
    '/pos/dashboard': { name: 'Dashboard', icon: LayoutDashboard },
    '/inventory': { name: 'Inventory', icon: Package },
  }

  const navItems = restrictedHrefsUnion
    ? // Only the top few go in the dock; the More drawer lists the rest (see DOCK_MAX)
      dockHrefs(
        // Same retail filtering/naming the desktop sidebar applies — without it a retail cashier's
        // dock linked to Menu/Categories/Tables, which just bounce back to Sell
        restrictedHrefsUnion.filter((href) => !(isRetail && isRetailHidden(href))),
      )
        .map((href) => {
          const item = RESTRICTED_NAV_ITEMS_BY_HREF[href]
          return { href, ...item, name: isRetail ? retailNavLabel(href, item.name) : item.name }
        })
    : posFirst
    ? [
        // A shop's or restaurant's main job is the till, so it stays in the dock even with
        // invoicing on — the invoicing pages move to the "Invoicing" group in More instead
        { name: 'Dashboard', href: '/pos/dashboard', icon: DashboardIcon },
        { name: 'Sell', href: '/pos/order/new', icon: ShoppingCart },
        { name: ordersLabel, href: '/pos/orders', icon: Receipt },
        { name: 'Invoices', href: '/invoices', icon: InvoicesIcon },
      ]
    : hasInvoicing
    ? [
        { name: 'Overview', href: '/dashboard', icon: DashboardIcon },
        { name: 'Clients', href: '/clients', icon: ClientsIcon },
        { name: 'Invoices', href: '/invoices', icon: InvoicesIcon },
        { name: 'Payments', href: '/payments', icon: PaymentsIcon },
      ]
    : [
        { name: 'Dashboard', href: '/pos/dashboard', icon: DashboardIcon },
        { name: 'Sell', href: '/pos/order/new', icon: ShoppingCart },
        { name: ordersLabel, href: '/pos/orders', icon: Receipt },
      ]

  const isAdmin = userRoles.includes('SUPER_ADMIN') || userRoles.includes('ADMIN')
  const canViewReports = isAdmin || userRoles.includes('ACCOUNTANT')

  type MoreItem = { name: string; href: string; icon: React.ComponentType<{ className?: string }>; requiresPlan?: PlanTier; visible?: boolean }

  const defaultMoreGroups: Array<{ label: string; items: MoreItem[] }> = [
    {
      // Only for POS + invoicing: these sit in the dock for an invoicing-only org, but otherwise
      // the dock holds the till instead (see navItems above)
      label: 'Invoicing',
      items: [
        { name: 'Overview', href: '/dashboard', icon: DashboardIcon, requiresPlan: 'PRO' as PlanTier, visible: posFirst },
        { name: 'Clients', href: '/clients', icon: ClientsIcon, visible: posFirst },
        { name: 'Payments', href: '/payments', icon: PaymentsIcon, visible: posFirst },
      ] as MoreItem[],
    },
    {
      label: 'Money',
      items: [
        { name: 'Expenses', href: '/expenses', icon: ExpensesIcon, requiresPlan: 'PRO' as PlanTier, visible: hasInvoicing && !userRoles.every((r) => r === 'STAFF') },
        { name: 'Vendors', href: '/vendors', icon: VendorsIcon, requiresPlan: 'PRO' as PlanTier, visible: hasInvoicing && !userRoles.every((r) => r === 'STAFF') },
        { name: 'Tax', href: '/tax', icon: TaxIcon, requiresPlan: 'PRO' as PlanTier, visible: hasInvoicing && !userRoles.every((r) => r === 'STAFF') },
      ] as MoreItem[],
    },
    {
      label: 'Catalog',
      items: [
        { name: 'Services', href: '/settings/services', icon: ServicesIcon, visible: hasInvoicing },
      ] as MoreItem[],
    },
    {
      // Split from one flat 13-item "Restaurant POS" list into focused sub-groups, mirroring
      // Sidebar.tsx's desktop grouping — kept in lockstep since this is the parallel mobile nav.
      label: 'Floor Operations',
      items: [
        // Sell/Orders/Dashboard only live in the bottom dock for POS-only orgs (see `navItems`
        // above) — a BOTH-module org's dock shows the invoicing shortcuts instead, so these three
        // need a home here too or they're unreachable on mobile.
        { name: 'Dashboard', href: '/pos/dashboard', icon: DashboardIcon, visible: hasPos },
        { name: 'Sell', href: '/pos/order/new', icon: ShoppingCart, visible: hasPos },
        { name: ordersLabel, href: '/pos/orders', icon: Receipt, visible: hasPos },
        // No tables/kitchen-ticket concepts in a retail (scan-and-sell) org — mirrors
        // RESTAURANT_ONLY_HREFS in Sidebar.tsx.
        { name: 'Tables', href: '/pos/tables', icon: LayoutGrid, visible: hasPos && !isRetail },
        { name: 'Shift', href: '/pos/shift', icon: Clock, visible: hasPos },
        { name: 'Kitchen', href: '/pos/kitchen', icon: Timer, visible: hasPos && !isRetail },
        { name: 'Drinks', href: '/pos/drinks', icon: Martini, visible: hasPos && !isRetail },
      ] as MoreItem[],
    },
    {
      label: 'Catalog & Setup',
      items: [
        { name: 'Menu', href: '/pos/menu', icon: ChefHat, visible: hasPos && !isRetail },
        { name: 'Categories', href: '/pos/categories', icon: Tag, visible: hasPos && !isRetail },
        { name: 'Order Types', href: '/pos/order-types', icon: ListOrdered, visible: hasPos && !isRetail },
        // Was missing here entirely, so a retail org on a phone could only reach its products via
        // the Checkout page's "View Catalog" button. Same visibility as the desktop sidebar.
        { name: inventoryLabel, href: '/inventory', icon: Package, requiresPlan: 'PRO' as PlanTier, visible: hasPos },
        { name: 'Payment Types', href: '/pos/payment-types', icon: CreditCard, visible: hasPos },
      ] as MoreItem[],
    },
    {
      // Waiter management now lives entirely on the Users page — see the matching comment in
      // Sidebar.tsx.
      label: 'People',
      items: [
        { name: 'Customers', href: '/pos/customers', icon: UserRound, visible: hasPos },
      ] as MoreItem[],
    },
    {
      label: 'Insights',
      items: [
        { name: 'Reports', href: '/reports', icon: ReportsIcon, requiresPlan: 'PRO' as PlanTier, visible: canViewReports && hasInvoicing },
        { name: 'POS Reports', href: '/pos/reports', icon: ReportsIcon, visible: hasPos },
        { name: 'Leaderboard', href: '/pos/leaderboard', icon: Trophy, visible: hasPos && !isRetail && can(user, 'LEADERBOARD_VIEW') },
        { name: 'Loyalty', href: '/pos/loyalty', icon: Gift, visible: hasPos && can(user, 'LOYALTY_REPORT') && loyaltyOn },
        { name: 'AI Chat', href: '/ai-chat', icon: AiChatIcon, requiresPlan: 'PRO' as PlanTier, visible: canViewReports && hasInvoicing },
        { name: 'AI Chat', href: '/pos/ai-chat', icon: AiChatIcon, requiresPlan: 'PRO' as PlanTier, visible: hasPos && isAdmin },
        { name: 'Payments', href: '/pos/payments', icon: CreditCard, visible: hasPos && can(user, 'POS_PAYMENTS_VIEW') },
        { name: 'Daily Reconciliation', href: '/pos/reconciliation', icon: Scale, visible: hasPos && can(user, 'RECONCILIATION_VIEW') },
        {
          name: 'Unreconciled Transfers',
          href: '/pos/unreconciled-transfers',
          icon: Landmark,
          visible: hasPos && can(user, 'UNRECONCILED_TRANSFERS'),
        },
      ] as MoreItem[],
    },
    {
      label: 'Account',
      items: [
        { name: 'Users', href: '/settings/users', icon: UserCog, visible: can(user, 'STAFF_MANAGE') },
        { name: 'Settings', href: '/settings', icon: SettingsIcon, visible: isAdmin },
        { name: 'Billing & Plans', href: '/settings/billing', icon: PaymentsIcon, visible: isAdmin },
      ] as MoreItem[],
    },
  ]

  const moreItemsByHref = new Map(defaultMoreGroups.flatMap((group) => group.items.map((item) => [item.href, item])))
  const regroupedForRestaurant = RESTAURANT_GROUP_HREFS.map(({ title, hrefs }) => ({
    label: title,
    // Setup also takes the admin items, as in Sidebar.tsx
    items: (title === 'Setup' ? [...hrefs, '/settings/users', '/settings', '/settings/billing'] : hrefs).flatMap(
      (href) => moreItemsByHref.get(href) ?? [],
    ),
  }))

  const moreGroups = (isRestaurantWithInvoicing ? regroupedForRestaurant : defaultMoreGroups)
    .map((group) => ({
      ...group,
      label: isRetail && group.label === 'Floor Operations' ? 'Shop' : group.label,
      items: group.items
        .filter((item) => !(isRetail && isRetailHidden(item.href)))
        .filter((item) =>
          restrictedHrefsUnion ? (restrictedHrefsUnion as string[]).includes(item.href) : item.visible !== false,
        )
        .map((item) => {
          if (isRetail) return { ...item, name: retailNavLabel(item.href, item.name) }
          if (isRestaurantWithInvoicing) return { ...item, name: RESTAURANT_NAV_LABELS[item.href] ?? item.name }
          return item
        }),
    }))
    .filter((group) => group.items.length > 0)

  // `/pos/order/new` (the Sell screen) is a core POS action, not a standalone "new record" form
  // like `/expenses/new` — it must keep the bottom dock, or a user landing there with no tableId
  // (so no header back button either) has no way to reach any other screen.
  const isHideMobileNav = (location.pathname.includes('/new') && !location.pathname.startsWith('/pos/')) ||
    (location.pathname.startsWith('/invoices/') && location.pathname !== '/invoices') ||
    (location.pathname.startsWith('/clients/') && location.pathname !== '/clients') ||
    (location.pathname.startsWith('/vendors/') && location.pathname !== '/vendors')

  return (
    <div className="flex h-dvh overflow-hidden bg-background">
      <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      <main className="flex flex-1 flex-col overflow-hidden relative">
        <ImpersonationBanner />
        <SetupAccessBanner />
        <SubscriptionExpiredBanner />
        {/* Mobile header with brand mark (with top notch safe-area support) */}
        <div className="flex h-[calc(3.5rem+env(safe-area-inset-top,0px))] pt-[env(safe-area-inset-top,0px)] items-center justify-between bg-background/80 backdrop-blur-md px-6 lg:hidden border-b border-[#eef4ff]/50 z-30 print:hidden">
          <div className="flex items-center gap-2">
            <img src="/favicon.svg" alt="Tari1 Logo" className="w-7 h-7 object-contain" />
            <span className="text-base font-bold tracking-tight text-slate-900">
              {getPageTitle() ? getPageTitle() : 'Tari1'}
            </span>
          </div>
        </div>

        <TrialBanner />
        <OfflineQueueBanner />
        {hasPos && !isRetail && location.pathname !== '/pos/online-orders' && <OnlineOrdersStrip />}
        {/* Floor pages only — the dashboard already shows these figures, and the kitchen boards aren't about money */}
        {location.pathname.startsWith('/pos/') &&
          !['/pos/dashboard', '/pos/kitchen', '/pos/drinks'].some((p) => location.pathname.startsWith(p)) && <TodayTakingsStrip />}

        <div className={cn("flex-1 overflow-hidden flex flex-col", isHideMobileNav ? "pb-0" : "pb-[calc(7rem+env(safe-area-inset-bottom))] lg:pb-0")}>
          <Outlet />
        </div>

        {/* Floating Mobile Bottom Navigation Dock */}
        {!isHideMobileNav && (
          <div className="fixed bottom-[calc(1.5rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-40 w-[92%] max-w-md lg:hidden print:hidden">
            <div className="bg-card/95 backdrop-blur-lg border border-border rounded-full px-2 py-1.5 shadow-[0_16px_40px_rgba(0,55,176,0.12)] flex justify-between items-center">
              {navItems.map((item) => {
                const isActive = location.pathname.startsWith(item.href)
                return (
                  <Link
                  key={item.href}
                  to={item.href}
                  onClick={() => setMoreOpen(false)}
                  className={cn(
                    "flex flex-col items-center gap-1 flex-1 py-2 px-1.5 rounded-full transition-all duration-200 select-none",
                    isActive 
                      ? "bg-[#0037b0]/10 text-[#0037b0] font-extrabold shadow-[0px_4px_12px_rgba(0,55,176,0.02)]" 
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <item.icon className="h-4.5 w-4.5 shrink-0" />
                  <span className="text-[9px] tracking-tight font-semibold">{item.name}</span>
                </Link>
              )
            })}

            {/* More Button */}
            <button
              onClick={() => setMoreOpen(!moreOpen)}
              className={cn(
                "flex flex-col items-center gap-1 flex-1 py-2 px-1.5 rounded-full transition-all duration-200 select-none cursor-pointer",
                moreOpen 
                  ? "bg-[#0037b0]/10 text-[#0037b0] font-extrabold shadow-[0px_4px_12px_rgba(0,55,176,0.02)]" 
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <MoreHorizontal className="h-4.5 w-4.5" strokeWidth={moreOpen ? 2 : 1.5} />
              <span className="text-[9px] tracking-tight font-semibold">More</span>
            </button>
          </div>
        </div>
      )}

        {/* Platform admin practice chat: renders only during a "View as" session */}
        <SupportAgentChat />
        {/* The business's own support chat: renders only for its admins, when switched on */}
        <SupportChat />

        {/* More Options Drawer Overlay */}
        {moreOpen && (
          <>
            <div 
              className="fixed inset-0 z-45 bg-slate-900/40 backdrop-blur-sm lg:hidden transition-opacity"
              onClick={() => setMoreOpen(false)}
            />
            <div className="fixed bottom-0 left-0 right-0 z-50 bg-card/95 backdrop-blur-md rounded-t-[32px] shadow-[0_-12px_40px_rgba(0,55,176,0.06)] px-6 pt-6 pb-[calc(2rem+env(safe-area-inset-bottom))] lg:hidden max-h-[85vh] overflow-y-auto border-t border-border animate-in slide-in-from-bottom duration-300">
              <div className="flex items-center justify-between mb-6">
                <span className="text-sm font-bold uppercase tracking-wider text-slate-400">All Operations</span>
                <button 
                  onClick={() => setMoreOpen(false)} 
                  className="rounded-full bg-muted p-2 text-muted-foreground hover:bg-accent transition-colors"
                >
                  <X className="h-4 w-4" strokeWidth={1.5} />
                </button>
              </div>

              {/* Grouped operations */}
              <div className="space-y-6 mb-8">
                {moreGroups.map((group) => (
                  <div key={group.label}>
                    <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400 block mb-3">
                      {group.label}
                    </span>
                    <div className="grid grid-cols-3 gap-4">
                      {group.items.map((item) => {
                        const isActive = location.pathname.startsWith(item.href)
                        const isLocked = item.requiresPlan && !hasRequiredPlan(item.requiresPlan)
                        return (
                          <Link
                            key={item.href}
                            to={item.href}
                            onClick={() => setMoreOpen(false)}
                            className={cn(
                              "flex flex-col items-center justify-center p-3 rounded-2xl transition-all duration-200 gap-2 border border-border/40",
                              isActive
                                ? "bg-[#0037b0]/5 text-[#0037b0] font-bold border-[#0037b0]/10 shadow-[0_4px_12px_rgba(0,55,176,0.02)]"
                                : "bg-muted hover:bg-accent text-foreground"
                            )}
                          >
                            <div className="relative">
                              <item.icon className="h-6 w-6 shrink-0" />
                              {isLocked && (
                                <div className="absolute -top-1 -right-1 bg-amber-500 text-white rounded-full p-0.5 shadow-sm">
                                  <LockIcon className="h-2 w-2" />
                                </div>
                              )}
                            </div>
                            <span className="text-xs font-semibold text-center truncate w-full">{item.name}</span>
                          </Link>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>

              {/* Account, Support & Logout section */}
              <div className="border-t border-border pt-6 pb-4 space-y-3">
                <div className="flex items-center gap-3 px-2 mb-4">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#0037b0] to-[#1d4ed8] text-xs font-bold text-white shadow-md shadow-[#0037b0]/25">
                    {user?.firstName?.charAt(0)}{user?.lastName?.charAt(0)}
                  </div>
                  <div className="flex-1 overflow-hidden">
                    <p className="truncate text-sm font-bold text-foreground">
                      {user?.firstName} {user?.lastName}
                    </p>
                    <OrgSwitcher onNavigate={() => setMoreOpen(false)} />
                  </div>
                </div>

                {(user?.isPlatformManager || user?.isPlatformAdmin) && (
                  <Link
                    to="/setups"
                    onClick={() => setMoreOpen(false)}
                    className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium text-[#0037b0] bg-[#0037b0]/5 hover:bg-[#0037b0]/10 transition-colors border border-[#0037b0]/10"
                  >
                    <ShieldIcon className="h-5 w-5" />
                    Business setups
                  </Link>
                )}

                {user?.isPlatformAdmin && (
                  <Link
                    to="/admin"
                    onClick={() => setMoreOpen(false)}
                    className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium text-[#0037b0] bg-[#0037b0]/5 hover:bg-[#0037b0]/10 transition-colors border border-[#0037b0]/10"
                  >
                    <ShieldIcon className="h-5 w-5" />
                    Platform Admin
                  </Link>
                )}

                <a
                  href="mailto:abubakar.sambo@tarione.com"
                  onClick={() => setMoreOpen(false)}
                  className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium text-foreground bg-muted hover:bg-accent transition-colors"
                >
                  <SupportIcon className="h-5 w-5" />
                  Contact Support
                </a>
                {canSetOwnPin && hasPos && (
                  <button
                    onClick={() => {
                      setMoreOpen(false)
                      setMyPinOpen(true)
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium text-foreground bg-muted hover:bg-accent transition-colors cursor-pointer"
                  >
                    <KeyRound className="h-5 w-5" />
                    My PIN
                  </button>
                )}
                {!userIsPinEligible && hasPos && (
                  <button
                    onClick={() => {
                      setMoreOpen(false)
                      switchUser()
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium text-foreground bg-muted hover:bg-accent transition-colors cursor-pointer"
                  >
                    <LogoutIcon className="h-5 w-5" />
                    Switch User
                  </button>
                )}
                <button
                  onClick={() => {
                    setMoreOpen(false)
                    if (userIsPinEligible) {
                      switchUser()
                    } else {
                      logout()
                    }
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium text-rose-600 bg-rose-500/10 hover:bg-rose-500/20 transition-colors cursor-pointer"
                >
                  <LogoutIcon className="h-5 w-5" />
                  {userIsPinEligible ? 'Switch User' : 'Logout'}
                </button>
              </div>
            </div>
          </>
        )}
        {myPinOpen && <MyPinModal isOpen onClose={() => setMyPinOpen(false)} />}
      </main>
    </div>
  )
}
