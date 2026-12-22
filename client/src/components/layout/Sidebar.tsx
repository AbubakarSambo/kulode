import { useEffect, useState } from 'react'
import { NavLink } from 'react-router-dom'
import { ChevronLeft, ChevronRight, X, CreditCard, ChefHat, Clock, Receipt, Users, ShoppingCart, Tag, Timer, UserCog, RefreshCw, KeyRound, LayoutGrid, ListOrdered, Martini, Package, Landmark, Scale, Trophy, Gift, Store } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth'
import { useLogout, useSwitchUser } from '@/hooks'
import { isPinEligible } from '@/lib/pin'
import { Logo } from '@/components/shared'
import { OrgSwitcher } from './OrgSwitcher'
import { MyPinModal } from './MyPinModal'
import { useSubscription } from '@/hooks/useSubscription'
import { useOrgModules, usePosMode } from '@/hooks/useOrgModules'
import { getRestrictedHrefsUnion } from '@/lib/posRoleNav'
import { isRetailHidden, retailNavLabel } from '@/lib/retailNav'
import { RESTAURANT_GROUP_HREFS, RESTAURANT_NAV_LABELS } from '@/lib/restaurantNav'
import { can, canHoldPin } from '@/lib/permissions'
import { useLoyaltyOn } from '@/hooks/useLoyaltyOn'
import type { PlanTier } from '@/types'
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

const navigationGroups = [
  {
    title: 'Core Platform',
    items: [
      { name: 'Dashboard', href: '/dashboard', icon: DashboardIcon, requiresPlan: 'PRO' as PlanTier },
      { name: 'Clients', href: '/clients', icon: ClientsIcon },
    ]
  },
  {
    title: 'Finance & Sales',
    items: [
      { name: 'Invoices', href: '/invoices', icon: InvoicesIcon },
      { name: 'Payments', href: '/payments', icon: PaymentsIcon },
      { name: 'Expenses', href: '/expenses', icon: ExpensesIcon, requiresPlan: 'PRO' as PlanTier },
    ]
  },
  {
    title: 'Business Ops',
    items: [
      { name: 'Vendors', href: '/vendors', icon: VendorsIcon, requiresPlan: 'PRO' as PlanTier },
      { name: 'Services', href: '/settings/services', icon: ServicesIcon },
    ]
  },
  // The old single "Restaurant POS" group held all 15 items in one flat, un-scannable list —
  // split into the same kind of focused sub-groups the invoicing side already uses above. Every
  // POS_NAV_GROUP_TITLES entry is filtered on `hasPos` together (see filteredNavGroups below),
  // and any that end up empty for a restricted role are already dropped by the existing
  // `group.items.length > 0` filter, so no extra per-role bookkeeping is needed here.
  {
    title: 'Floor Operations',
    items: [
      { name: 'Dashboard', href: '/pos/dashboard', icon: DashboardIcon, requiresPlan: undefined as PlanTier | undefined },
      { name: 'Sell', href: '/pos/order/new', icon: ShoppingCart, requiresPlan: undefined as PlanTier | undefined },
      { name: 'Tables', href: '/pos/tables', icon: LayoutGrid, requiresPlan: undefined as PlanTier | undefined },
      { name: 'Orders', href: '/pos/orders', icon: Receipt, requiresPlan: undefined as PlanTier | undefined },
      { name: 'Shift', href: '/pos/shift', icon: Clock, requiresPlan: undefined as PlanTier | undefined },
      { name: 'Kitchen', href: '/pos/kitchen', icon: Timer, requiresPlan: undefined as PlanTier | undefined },
      { name: 'Drinks', href: '/pos/drinks', icon: Martini, requiresPlan: undefined as PlanTier | undefined },
    ]
  },
  {
    title: 'Catalog & Setup',
    items: [
      { name: 'Menu', href: '/pos/menu', icon: ChefHat, requiresPlan: undefined as PlanTier | undefined },
      { name: 'Categories', href: '/pos/categories', icon: Tag, requiresPlan: undefined as PlanTier | undefined },
      { name: 'Inventory', href: '/inventory', icon: Package, requiresPlan: 'PRO' as PlanTier | undefined },
      { name: 'Order Types', href: '/pos/order-types', icon: ListOrdered, requiresPlan: undefined as PlanTier | undefined },
      { name: 'Payment Types', href: '/pos/payment-types', icon: CreditCard, requiresPlan: undefined as PlanTier | undefined },
    ]
  },
  {
    // Waiter management now lives entirely on the Users page (Settings → Users) — this used to
    // also list a "Waiters" roster item, but a waiter is just a User with role WAITER, so it was
    // a near-duplicate of the Users page with a narrower edit form.
    title: 'People',
    items: [
      { name: 'Customers', href: '/pos/customers', icon: Users, requiresPlan: undefined as PlanTier | undefined },
    ]
  },
  {
    title: 'POS Insights',
    items: [
      { name: 'Reports', href: '/pos/reports', icon: ReportsIcon, requiresPlan: undefined as PlanTier | undefined },
      { name: 'Leaderboard', href: '/pos/leaderboard', icon: Trophy, requiresPlan: undefined as PlanTier | undefined },
      { name: 'Loyalty', href: '/pos/loyalty', icon: Gift, requiresPlan: undefined as PlanTier | undefined },
      { name: 'Payments', href: '/pos/payments', icon: CreditCard, requiresPlan: undefined as PlanTier | undefined },
      { name: 'Unreconciled Transfers', href: '/pos/unreconciled-transfers', icon: Landmark, requiresPlan: undefined as PlanTier | undefined },
      { name: 'Daily Reconciliation', href: '/pos/reconciliation', icon: Scale, requiresPlan: undefined as PlanTier | undefined },
      { name: 'AI Chat', href: '/pos/ai-chat', icon: AiChatIcon, requiresPlan: 'PRO' as PlanTier | undefined },
    ]
  },
  {
    title: 'Analytics & Reporting',
    items: [
      { name: 'Reports', href: '/reports', icon: ReportsIcon, requiresPlan: 'PRO' as PlanTier },
      { name: 'AI Chat', href: '/ai-chat', icon: AiChatIcon, requiresPlan: 'PRO' as PlanTier },
    ]
  },
  {
    title: 'Compliance & Tax',
    items: [
      { name: 'Tax', href: '/tax', icon: TaxIcon, requiresPlan: 'PRO' as PlanTier },
    ]
  }
]

const POS_NAV_GROUP_TITLES = ['Floor Operations', 'Catalog & Setup', 'People', 'POS Insights']

// A retail org runs the shop first and invoices second, so its menu is regrouped around that
// rather than the restaurant/invoicing split above — same items (looked up by href, so plan locks
// and icons stay in one place), just arranged so nothing appears twice under the same name.
// Items still go through the normal module/role/plan filters; empty groups drop out.
const RETAIL_GROUP_HREFS: { title: string; hrefs: string[] }[] = [
  { title: 'Shop', hrefs: ['/pos/dashboard', '/pos/order/new', '/pos/orders', '/pos/shift', '/inventory', '/pos/customers'] },
  { title: 'Invoicing', hrefs: ['/clients', '/invoices', '/payments', '/settings/services'] },
  { title: 'Money', hrefs: ['/pos/payments', '/pos/unreconciled-transfers', '/pos/reconciliation', '/expenses', '/vendors', '/tax'] },
  { title: 'Insights', hrefs: ['/dashboard', '/pos/reports', '/reports', '/pos/loyalty', '/pos/ai-chat', '/ai-chat'] },
  { title: 'Setup', hrefs: ['/pos/payment-types'] },
]

const NAV_ITEMS_BY_HREF = new Map(navigationGroups.flatMap((group) => group.items.map((item) => [item.href, item])))

function regroup(groups: { title: string; hrefs: string[] }[]) {
  return groups.map(({ title, hrefs }) => ({ title, items: hrefs.map((href) => NAV_ITEMS_BY_HREF.get(href)!) }))
}

const retailNavigationGroups = regroup(RETAIL_GROUP_HREFS)
// Used when a restaurant org also has invoicing — see restaurantNav.ts
const restaurantNavigationGroups = regroup(RESTAURANT_GROUP_HREFS)

const adminNavigation = [
  { name: 'Users', href: '/settings/users', icon: UserCog },
  { name: 'Settings', href: '/settings', icon: SettingsIcon },
  { name: 'Billing & Plans', href: '/settings/billing', icon: CreditCard },
]

interface SidebarProps {
  isOpen?: boolean
  onClose?: () => void
}

export function Sidebar({ isOpen = true, onClose }: SidebarProps) {
  const user = useAuthStore((state) => state.user)
  const logout = useLogout()
  const switchUser = useSwitchUser()
  const userIsPinEligible = !!user && isPinEligible(user.roles)
  // Approver roles who sign in with a password set their own approval PIN; floor staff who sign in
  // with a PIN get theirs from a manager on the Users page.
  const canSetOwnPin = !!user && !userIsPinEligible && canHoldPin(user.roles)
  const [myPinOpen, setMyPinOpen] = useState(false)
  const { hasRequiredPlan } = useSubscription()
  const { hasPos, hasInvoicing } = useOrgModules()
  const loyaltyOn = useLoyaltyOn()
  const { isRetail } = usePosMode()

  const [collapsedPref, setCollapsedPref] = useState(() => {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem('sidebar-collapsed')
      return stored === null ? true : stored === 'true'
    }
    return true
  })
  const [isHovering, setIsHovering] = useState(false)
  const effectiveCollapsed = collapsedPref && !isHovering

  const toggleCollapse = () => {
    const newState = !collapsedPref
    setCollapsedPref(newState)
    localStorage.setItem('sidebar-collapsed', String(newState))
  }

  // Lock body scroll when sidebar is open on mobile
  useEffect(() => {
    if (isOpen && window.innerWidth < 1024) {
      document.body.style.overflow = 'hidden'
    } else {
      document.body.style.overflow = ''
    }
    return () => {
      document.body.style.overflow = ''
    }
  }, [isOpen])

  const userRoles = user?.roles ?? []
  const isAdmin = userRoles.includes('SUPER_ADMIN') || userRoles.includes('ADMIN')
  const canViewReports = isAdmin || userRoles.includes('ACCOUNTANT')

  // Which invoicing-only nav items to hide from POS-only orgs. Product Inventory isn't in this
  // list — it backs POS menu-item recipes (stock deduction on order-item SERVED) as well as
  // invoicing, so it stays visible for POS-only orgs too.
  const INVOICING_ONLY_HREFS = ['/clients', '/invoices', '/tax', '/reports', '/ai-chat', '/payments', '/dashboard', '/settings/services', '/vendors', '/expenses']

  // Role → allowed-hrefs lists live in posRoleNav.ts, shared with AppLayout.tsx (mobile bottom
  // dock), so the two can't silently drift apart the way they already have twice — see that
  // file's header comment for the incident history.
  const restrictedHrefsUnion = getRestrictedHrefsUnion(userRoles)

  const isRestaurantWithInvoicing = !isRetail && hasPos && hasInvoicing
  const baseGroups = isRetail
    ? retailNavigationGroups
    : isRestaurantWithInvoicing
      ? restaurantNavigationGroups
      : navigationGroups

  // Filter groups and items
  const permittedNavGroups = baseGroups
    .filter((group) => !POS_NAV_GROUP_TITLES.includes(group.title) || hasPos)
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        // No tables/kitchen/menu in a retail org — see RETAIL_HIDDEN_HREFS
        if (isRetail && isRetailHidden(item.href)) return false
        // The retail grouping mixes POS items into every group, so POS_NAV_GROUP_TITLES can't
        // drop them for an org without the POS module — check per item instead
        if (isRetail && !hasPos && (item.href.startsWith('/pos/') || item.href === '/inventory')) return false
        if (restrictedHrefsUnion) return (restrictedHrefsUnion as string[]).includes(item.href)
        if (INVOICING_ONLY_HREFS.includes(item.href) && !hasInvoicing) return false
        if ((item.href === '/reports' || item.href === '/ai-chat') && !canViewReports) return false
        if (item.href === '/pos/ai-chat' && !isAdmin) return false
        if (item.href === '/pos/leaderboard' && !can(user, 'LEADERBOARD_VIEW')) return false
        if (item.href === '/pos/loyalty' && (!can(user, 'LOYALTY_REPORT') || !loyaltyOn)) return false
        if (item.href === '/pos/payments' && !can(user, 'POS_PAYMENTS_VIEW')) return false
        if (item.href === '/pos/reconciliation' && !can(user, 'RECONCILIATION_VIEW')) return false
        if (item.href === '/pos/unreconciled-transfers' && !can(user, 'UNRECONCILED_TRANSFERS')) return false
        if (
          (item.href === '/payments' ||
            item.href === '/expenses' ||
            item.href === '/vendors' ||
            item.href === '/tax') &&
          userRoles.every((r) => r === 'STAFF')
        )
          return false
        return true
      })
        // Retail names: Sales for the orders list (a retail sale is created and paid in one step),
        // Catalog for inventory, and a distinct name for each of the POS/invoicing look-alikes
        .map((item) => {
          if (isRetail) return { ...item, name: retailNavLabel(item.href, item.name) }
          if (isRestaurantWithInvoicing) return { ...item, name: RESTAURANT_NAV_LABELS[item.href] ?? item.name }
          return item
        }),
    }))

  // Managers get the Users page (floor staff only) without the rest of the admin configuration.
  // Billing is also open to supervisors and managers, who can start an upgrade (not cancel).
  const canOpenBilling = isAdmin || userRoles.includes('MANAGER') || userRoles.includes('SUPERVISOR')
  const visibleAdminNavigation = adminNavigation.filter((item) =>
    item.href === '/settings/users'
      ? can(user, 'STAFF_MANAGE')
      : item.href === '/settings/billing'
        ? canOpenBilling
        : isAdmin,
  )

  // A restaurant with invoicing lists the admin items under "Setup" instead of a separate
  // "Configuration" block
  if (isRestaurantWithInvoicing) {
    permittedNavGroups.find((group) => group.title === 'Setup')!.items.push(
      ...visibleAdminNavigation.map((item) => ({ ...item, requiresPlan: undefined })),
    )
  }
  const filteredNavGroups = permittedNavGroups.filter((group) => group.items.length > 0)

  const handleNavClick = () => {
    if (onClose) onClose()
  }

  return (
    <>
      {/* Mobile overlay */}
      {isOpen && (
        <div 
          className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm lg:hidden"
          onClick={onClose}
        />
      )}
      
      {/* Sidebar Container */}
      <div
        onMouseEnter={() => collapsedPref && setIsHovering(true)}
        onMouseLeave={() => setIsHovering(false)}
        className={cn(
        'fixed inset-y-0 left-0 z-50 flex h-dvh flex-col bg-[#fcfdff] transition-all duration-300 ease-in-out lg:static lg:h-screen lg:translate-x-0 shadow-[4px_0_24px_rgba(0,55,176,0.02)] lg:relative lg:overflow-visible overflow-x-hidden print:hidden',
        effectiveCollapsed ? 'lg:w-20 w-64' : 'lg:w-64 w-64',
        isOpen ? 'translate-x-0' : '-translate-x-full'
      )}>
        {/* Collapse toggle button - desktop only */}
        <button
          onClick={toggleCollapse}
          className="hidden lg:flex absolute top-10 -right-3.5 z-55 h-7 w-7 items-center justify-center rounded-full border border-slate-200/60 bg-white text-slate-500 shadow-md hover:text-slate-800 transition-all hover:scale-105 active:scale-95 cursor-pointer"
        >
          {collapsedPref ? <ChevronRight className="h-4 w-4" strokeWidth={1.5} /> : <ChevronLeft className="h-4 w-4" strokeWidth={1.5} />}
        </button>

        {/* Logo Section */}
        <div className={cn(
          "flex h-20 items-center justify-between px-6 transition-all duration-200 shrink-0",
          effectiveCollapsed && "lg:px-0 lg:justify-center"
        )}>
          <div className="flex items-center gap-3">
            {effectiveCollapsed ? (
              <img src="/favicon.svg" alt="Tari1 Logo" className="w-8 h-8 object-contain shrink-0" />
            ) : (
              <Logo className="h-10 w-auto object-contain shrink-0" />
            )}
          </div>
          {/* Close button - mobile only */}
          <button 
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden"
          >
            <X className="h-5 w-5" strokeWidth={1.5} />
          </button>
        </div>

        {/* Grouped Navigation */}
        <nav className="flex-1 space-y-4 overflow-y-auto overflow-x-hidden px-4 py-2 select-none scrollbar-none">
          {filteredNavGroups.map((group) => (
            <div key={group.title} className="space-y-1">
              <div className={cn(
                "grid transition-all duration-200 ease-in-out",
                effectiveCollapsed ? "lg:grid-rows-[0fr] lg:opacity-0" : "grid-rows-[1fr] opacity-100"
              )}>
                <div className="overflow-hidden">
                  <div className="px-3 pt-3 pb-1 text-[11px] font-bold uppercase tracking-widest text-slate-400 select-none">
                    {group.title}
                  </div>
                </div>
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const isLocked = item.requiresPlan && !hasRequiredPlan(item.requiresPlan)
                  return (
                    <NavLink
                      key={item.href}
                      to={item.href}
                      // Otherwise "Settings" stays highlighted on every /settings/* page
                      end={item.href === '/settings'}
                      onClick={handleNavClick}
                      className={({ isActive }) =>
                        cn(
                          'flex items-center gap-3 px-3.5 py-2.5 min-h-[40px] text-sm font-medium transition-all duration-200 relative group rounded-xl',
                          isActive
                            ? 'bg-[#0037b0]/[0.08] text-[#0037b0] font-bold'
                            : 'text-slate-500 hover:bg-slate-100/80 hover:text-slate-800'
                        )
                      }
                    >
                      {/* Active left dot indicator */}
                      <span className={cn(
                        'absolute left-0 top-1/2 -translate-y-1/2 w-1 h-5 rounded-full bg-[#0037b0] transition-all duration-200',
                        'opacity-0 group-[.active]:opacity-100'
                      )} aria-hidden="true" />
                      <item.icon className="h-5 w-5 shrink-0" />
                      <span className={cn(
                        "flex-1 truncate transition-all duration-200",
                        effectiveCollapsed && "lg:opacity-0 lg:max-w-0 lg:pointer-events-none lg:overflow-hidden"
                      )}>{item.name}</span>
                      {isLocked && !effectiveCollapsed && <LockIcon className="h-3.5 w-3.5 opacity-40 ml-2" />}

                      {/* Tooltip for collapsed state */}
                      {effectiveCollapsed && (
                        <div className="hidden lg:group-hover:block absolute left-20 bg-slate-900/90 backdrop-blur-md text-white text-xs font-semibold px-3 py-1.5 rounded-lg shadow-md whitespace-nowrap z-55 pointer-events-none">
                          {item.name}
                          {isLocked && ' (Pro)'}
                        </div>
                      )}
                    </NavLink>
                  )
                })}
              </div>
            </div>
          ))}

          {/* Admin Group */}
          {visibleAdminNavigation.length > 0 && !isRestaurantWithInvoicing && (
            <div className="space-y-1">
              <div className={cn(
                "grid transition-all duration-200 ease-in-out",
                effectiveCollapsed ? "lg:grid-rows-[0fr] lg:opacity-0" : "grid-rows-[1fr] opacity-100"
              )}>
                <div className="overflow-hidden">
                  <div className="px-3 pt-3 pb-1 text-[11px] font-bold uppercase tracking-widest text-slate-400 select-none">
                    Configuration
                  </div>
                </div>
              </div>
              <div className="space-y-0.5">
                {visibleAdminNavigation.map((item) => (
                  <NavLink
                    key={item.name}
                    to={item.href}
                    end
                    onClick={handleNavClick}
                    className={({ isActive }) =>
                      cn(
                        'flex items-center gap-3 px-3.5 py-2.5 min-h-[40px] text-sm font-medium transition-all duration-200 relative group rounded-xl',
                        isActive
                          ? 'bg-[#0037b0]/[0.08] text-[#0037b0] font-bold'
                          : 'text-slate-500 hover:bg-slate-100/80 hover:text-slate-800'
                      )
                    }
                  >
                    <item.icon className="h-5 w-5 shrink-0" />
                    <span className={cn(
                      "flex-1 truncate transition-all duration-200",
                      effectiveCollapsed && "lg:opacity-0 lg:max-w-0 lg:pointer-events-none lg:overflow-hidden"
                    )}>{item.name}</span>

                    {/* Tooltip for collapsed state */}
                    {effectiveCollapsed && (
                      <div className="hidden lg:group-hover:block absolute left-20 bg-slate-900/90 backdrop-blur-md text-white text-xs font-semibold px-3 py-1.5 rounded-lg shadow-md whitespace-nowrap z-55 pointer-events-none">
                        {item.name}
                      </div>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          )}

          {/* Platform Group */}
          {(user?.isPlatformAdmin || user?.isPlatformManager) && (
            <div className="space-y-1">
              <div className={cn(
                "grid transition-all duration-200 ease-in-out",
                effectiveCollapsed ? "lg:grid-rows-[0fr] lg:opacity-0" : "grid-rows-[1fr] opacity-100"
              )}>
                <div className="overflow-hidden">
                  <div className="px-3 pt-3 pb-1 text-[10px] font-bold uppercase tracking-widest text-slate-400/80 select-none">
                    Platform
                  </div>
                </div>
              </div>
              <div className="space-y-0.5">
                {user?.isPlatformAdmin && (
                  <NavLink
                    to="/admin"
                    onClick={handleNavClick}
                    className={({ isActive }) =>
                      cn(
                        'flex items-center gap-3 px-3.5 py-2.5 min-h-[40px] text-sm font-medium transition-all duration-200 relative group rounded-xl',
                        isActive
                          ? 'bg-[#0037b0]/[0.08] text-[#0037b0] font-bold'
                          : 'text-slate-500 hover:bg-slate-100/80 hover:text-slate-800'
                      )
                    }
                  >
                    <ShieldIcon className="h-5 w-5 shrink-0" />
                    <span className={cn(
                      "flex-1 truncate transition-all duration-200",
                      effectiveCollapsed && "lg:opacity-0 lg:max-w-0 lg:pointer-events-none lg:overflow-hidden"
                    )}>Platform Admin</span>

                    {/* Tooltip for collapsed state */}
                    {effectiveCollapsed && (
                      <div className="hidden lg:group-hover:block absolute left-20 bg-slate-900/90 backdrop-blur-md text-white text-xs font-semibold px-3 py-1.5 rounded-lg shadow-md whitespace-nowrap z-55 pointer-events-none">
                        Platform Admin
                      </div>
                    )}
                  </NavLink>
                )}
                <NavLink
                  to="/setups"
                  onClick={handleNavClick}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-3 px-3.5 py-2.5 min-h-[40px] text-sm font-medium transition-all duration-200 relative group rounded-xl',
                      isActive
                        ? 'bg-[#0037b0]/[0.08] text-[#0037b0] font-bold'
                        : 'text-slate-500 hover:bg-slate-100/80 hover:text-slate-800'
                    )
                  }
                >
                  <Store className="h-5 w-5 shrink-0" />
                  <span className={cn(
                    "flex-1 truncate transition-all duration-200",
                    effectiveCollapsed && "lg:opacity-0 lg:max-w-0 lg:pointer-events-none lg:overflow-hidden"
                  )}>Business setups</span>

                  {/* Tooltip for collapsed state */}
                  {effectiveCollapsed && (
                    <div className="hidden lg:group-hover:block absolute left-20 bg-slate-900/90 backdrop-blur-md text-white text-xs font-semibold px-3 py-1.5 rounded-lg shadow-md whitespace-nowrap z-55 pointer-events-none">
                      Business setups
                    </div>
                  )}
                </NavLink>
              </div>
            </div>
          )}
        </nav>

        {/* User profile / support section at bottom */}
        <div className="p-4 mt-auto space-y-2 shrink-0 border-t border-slate-100/50 pt-4">

          <div className={cn(
            "rounded-2xl border border-[#0037b0]/8 bg-[#0037b0]/[0.02] p-3 transition-all duration-200 hover:bg-[#0037b0]/[0.05]",
            effectiveCollapsed && "lg:p-1.5"
          )}>
            <div className={cn(
              "flex items-center gap-3 transition-all duration-200 relative group",
              effectiveCollapsed && "lg:justify-center"
            )}>
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#0037b0] to-[#1d4ed8] text-xs font-bold text-white shadow-md shadow-[#0037b0]/25 shrink-0 select-none">
                {user?.firstName?.charAt(0)}{user?.lastName?.charAt(0)}
              </div>
              <div className={cn(
                "flex-1 overflow-hidden transition-all duration-200",
                effectiveCollapsed && "lg:opacity-0 lg:max-w-0 lg:pointer-events-none lg:overflow-hidden"
              )}>
                <p className="truncate text-sm font-bold text-slate-800">
                  {user?.firstName} {user?.lastName}
                </p>
                <OrgSwitcher />
              </div>

              {/* Tooltip for user profile when collapsed */}
              {effectiveCollapsed && (
                <div className="hidden lg:group-hover:block absolute left-16 bg-slate-900/90 backdrop-blur-md text-white text-xs font-semibold px-3 py-1.5 rounded-lg shadow-md whitespace-nowrap z-55 pointer-events-none">
                  {user?.firstName} {user?.lastName} ({user?.organizationName})
                </div>
              )}
            </div>
          </div>
          
          <div className="space-y-0.5">
            <a
              href="mailto:abubakar.sambo@tarione.com"
              className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-xs font-medium text-slate-500 hover:bg-[#eef4ff]/60 hover:text-slate-950 transition-colors relative group"
            >
              <SupportIcon className="h-4.5 w-4.5 shrink-0" />
              <span className={cn(
                "transition-all duration-200",
                effectiveCollapsed && "lg:opacity-0 lg:max-w-0 lg:pointer-events-none lg:overflow-hidden"
              )}>Contact Support</span>
              {effectiveCollapsed && (
                <div className="hidden lg:group-hover:block absolute left-16 bg-slate-900/90 backdrop-blur-md text-white text-xs font-semibold px-3 py-1.5 rounded-lg shadow-md whitespace-nowrap z-55 pointer-events-none">
                  Contact Support
                </div>
              )}
            </a>
            
            {canSetOwnPin && hasPos && (
              <button
                onClick={() => setMyPinOpen(true)}
                className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-xs font-medium text-slate-500 hover:bg-[#eef4ff]/60 hover:text-slate-950 transition-colors relative group cursor-pointer"
              >
                <KeyRound className="h-4.5 w-4.5 shrink-0" />
                <span className={cn(
                  "transition-all duration-200",
                  effectiveCollapsed && "lg:opacity-0 lg:max-w-0 lg:pointer-events-none lg:overflow-hidden"
                )}>My PIN</span>
                {effectiveCollapsed && (
                  <div className="hidden lg:group-hover:block absolute left-16 bg-slate-900/90 backdrop-blur-md text-white text-xs font-semibold px-3 py-1.5 rounded-lg shadow-md whitespace-nowrap z-55 pointer-events-none">
                    My PIN
                  </div>
                )}
              </button>
            )}

            {/* Non-PIN roles (admin/manager/etc) still need a way to hand the terminal to a PIN
                user without a full logout, so "Switch User" shows alongside "Logout" for them —
                PIN-eligible roles only ever need the one (they're already PIN-only accounts). */}
            {!userIsPinEligible && hasPos && (
              <button
                onClick={() => {
                  switchUser()
                  if (onClose) onClose()
                }}
                className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-xs font-medium text-slate-500 hover:bg-[#eef4ff]/60 hover:text-slate-950 transition-colors relative group cursor-pointer"
              >
                <RefreshCw className="h-4.5 w-4.5 shrink-0" />
                <span className={cn(
                  "transition-all duration-200",
                  effectiveCollapsed && "lg:opacity-0 lg:max-w-0 lg:pointer-events-none lg:overflow-hidden"
                )}>Switch User</span>
                {effectiveCollapsed && (
                  <div className="hidden lg:group-hover:block absolute left-16 bg-slate-900/90 backdrop-blur-md text-white text-xs font-semibold px-3 py-1.5 rounded-lg shadow-md whitespace-nowrap z-55 pointer-events-none">
                    Switch User
                  </div>
                )}
              </button>
            )}

            <button
              onClick={() => {
                if (userIsPinEligible) {
                  switchUser()
                } else {
                  logout()
                }
                if (onClose) onClose()
              }}
              className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-xs font-medium text-slate-500 hover:bg-[#eef4ff]/60 hover:text-slate-950 transition-colors relative group cursor-pointer"
            >
              {userIsPinEligible ? <RefreshCw className="h-4.5 w-4.5 shrink-0" /> : <LogoutIcon className="h-4.5 w-4.5 shrink-0" />}
              <span className={cn(
                "transition-all duration-200",
                effectiveCollapsed && "lg:opacity-0 lg:max-w-0 lg:pointer-events-none lg:overflow-hidden"
              )}>{userIsPinEligible ? 'Switch User' : 'Logout'}</span>
              {effectiveCollapsed && (
                <div className="hidden lg:group-hover:block absolute left-16 bg-slate-900/90 backdrop-blur-md text-white text-xs font-semibold px-3 py-1.5 rounded-lg shadow-md whitespace-nowrap z-55 pointer-events-none">
                  {userIsPinEligible ? 'Switch User' : 'Logout'}
                </div>
              )}
            </button>
          </div>

          {/* Subtle version code label */}
          <div className={cn(
            "pt-2 px-2.5 flex items-center justify-between border-t border-slate-200/20 select-none mt-2",
            effectiveCollapsed && "lg:justify-center lg:px-0 lg:border-0 lg:pt-1"
          )}>
            <span className="text-[9px] font-bold text-slate-400">
              {effectiveCollapsed ? `v${__APP_VERSION__}` : `Tari v${__APP_VERSION__}`}
            </span>
          </div>
        </div>
      </div>
      {/* Mounted only while open, so the sidebar itself never needs a query client */}
      {myPinOpen && <MyPinModal isOpen onClose={() => setMyPinOpen(false)} />}
    </>
  )
}
