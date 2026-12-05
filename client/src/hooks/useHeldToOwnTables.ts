import { useAuthStore } from '@/stores/auth'
import { can } from '@/lib/permissions'
import { useCurrentOrgSettings } from './useOrgSettingsSync'

// True when the business has "Waiters keep to their own tables" on and the signed-in user is held
// to it (a waiter-only account; cashier and up have ORDER_ANY_TABLE). The API enforces the same
// rule (OrdersService.assertWaiterOwnsOrder); this only shapes the screens to match.
export function useHeldToOwnTables() {
  const user = useAuthStore((s) => s.user)
  const { data: org } = useCurrentOrgSettings()
  return !!org?.waitersOwnTablesOnly && !can(user, 'ORDER_ANY_TABLE')
}

// An order belongs to its waiter, or to whoever placed it when no waiter is set (same as the API).
export function orderOwnerId(order: { waiterId?: string | null; waiter?: { id: string } | null; createdById?: string; createdBy?: { id: string } | null }) {
  return order.waiterId ?? order.waiter?.id ?? order.createdById ?? order.createdBy?.id
}
