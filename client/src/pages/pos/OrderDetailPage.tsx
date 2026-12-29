import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { posthog } from '@/lib/posthog'
import { toast } from 'sonner'
import { ArrowLeft, ArrowRightLeft, Download, Plus, X, UserPlus, Pencil, Search } from 'lucide-react'
import { Header } from '@/components/layout'
import { DeliveryRow } from '@/components/pos/DeliveryRow'
import { DeliveryTiles } from '@/components/pos/DeliveryTiles'
import { deliveryAreasApi, type DeliveryArea } from '@/api/deliveryAreas'
import { Button, Card, CardContent, Badge, Input, Label, SearchableSelect, Textarea } from '@/components/ui'
import { Modal } from '@/components/shared/Modal'
import { CustomerPhoneCapture } from '@/components/pos/CustomerPhoneCapture'
import { useLoyaltyOn } from '@/hooks/useLoyaltyOn'
import { MemberPanel } from '@/components/pos/MemberPanel'
import { OrderReturns } from '@/components/pos/OrderReturns'
import { MoveItemsToCustomerModal } from '@/components/pos/MoveItemsToCustomerModal'
import { VoidDuplicateModal } from '@/components/pos/VoidDuplicateModal'
import { withinMoveWindow } from '@/lib/moveToCustomer'
import { moniepointApi } from '@/api/moniepoint'
import { ordersApi, menuCategoriesApi, menuItemsApi, customersApi, walletApi, usersApi, tablesApi, orderTypesApi, paymentTypesApi, organizationsApi } from '@/api'
import { AutoAddedBadge } from '@/components/pos/AutoAddedBadge'
import { ApproverPinField, APPROVER_PIN } from '@/components/pos/ApproverPinField'
import { getQueuedActionsForLocalOrder, discardFailedAction, LOCAL_ORDER_PREFIX } from '@/lib/offlineOrderQueue'
import { formatCurrency, formatPaymentMethod, normalizePhoneForWhatsApp, cn } from '@/lib/utils'
import { formatBillTotal, formatItemPrice, formatLineAmount, formatUsd, usdTotal } from '@/lib/usd'
import { moveLines } from '@/lib/moveLines'
import { printOrderBill } from '@/lib/sendBill'
import { previewDiscountToTotal } from '@/lib/discountToTotal'
import { useAuthStore } from '@/stores/auth'
import { can } from '@/lib/permissions'
import { useHeldToOwnTables, orderOwnerId } from '@/hooks/useHeldToOwnTables'
import type { OrderItemStatus, MenuItem, OrderSource, LoyaltyEarned } from '@/types'
import type { CreateOrderItemData } from '@/api/orders'

// Keep in step with AUTO_CLOSE_ATTACH_WINDOW_MS in api/src/modules/orders/orders.service.ts.
const AUTO_CLOSE_ATTACH_WINDOW_MS = 5 * 60 * 1000

const ITEM_STATUS_FLOW: OrderItemStatus[] = ['PENDING', 'ON_IT', 'PASS', 'SERVED']
const ITEM_STATUS_LABELS: Record<OrderItemStatus, string> = {
  PENDING: 'Pending',
  ON_IT: 'On It',
  PASS: 'Pass',
  SERVED: 'Served',
}

const PAYMENT_METHODS = [
  { value: 'CASH', label: 'Cash' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { value: 'CARD', label: 'Card' },
  { value: 'PAYSTACK', label: 'Paystack (checkout link)' },
  { value: 'WALLET', label: 'Customer Wallet' },
  { value: 'OTHER', label: 'Other' },
] as const

const OFFLINE_PAYMENT_METHODS = PAYMENT_METHODS.filter(
  (m) => m.value !== 'PAYSTACK' && m.value !== 'WALLET',
)

interface AddItemsModalProps {
  isOpen: boolean
  onClose: () => void
  onSubmit: (items: CreateOrderItemData[], area?: DeliveryArea) => void
  isSubmitting: boolean
  /** Offer delivery areas too: only for an order that has no delivery yet (changing it is done from the totals) */
  offerDelivery?: boolean
}

function AddItemsModal({ isOpen, onClose, onSubmit, isSubmitting, offerDelivery }: AddItemsModalProps) {
  const [cart, setCart] = useState<Record<string, { menuItem: MenuItem; quantity: number; notes?: string }>>({})
  const { data: categories } = useQuery({ queryKey: ['menu-categories'], queryFn: () => menuCategoriesApi.list(), enabled: isOpen })
  const { data: items } = useQuery({ queryKey: ['menu-items'], queryFn: () => menuItemsApi.list(), enabled: isOpen })
  const [activeCategory, setActiveCategory] = useState<string | 'all'>('all')
  const [search, setSearch] = useState('')
  const { data: allAreas } = useQuery({ queryKey: ['delivery-areas'], queryFn: deliveryAreasApi.list, enabled: isOpen && !!offerDelivery })
  const areas = offerDelivery ? (allAreas ?? []) : []
  const [area, setArea] = useState<DeliveryArea | undefined>()
  const areaTiles =
    activeCategory === 'all' || activeCategory === 'delivery'
      ? areas.filter((a) => `${a.name} delivery`.toLowerCase().includes(search.trim().toLowerCase()))
      : []

  const visibleItems = useMemo(() => {
    if (!items) return []
    const available = items.filter((i) => i.isAvailable)
    const byCategory =
      activeCategory === 'all' ? available : available.filter((i) => i.categories.some((c) => c.id === activeCategory))
    const query = search.trim().toLowerCase()
    return query ? byCategory.filter((i) => i.name.toLowerCase().includes(query)) : byCategory
  }, [items, activeCategory, search])

  const lines = Object.values(cart)
  const total = lines.reduce((sum, l) => sum + l.menuItem.price * l.quantity, 0)
  const usd = usdTotal(lines.map((l) => ({ quantity: l.quantity, usdUnitPrice: l.menuItem.usdPrice })))

  const addToCart = (menuItem: MenuItem) => {
    setCart((prev) => ({
      ...prev,
      [menuItem.id]: { menuItem, quantity: (prev[menuItem.id]?.quantity ?? 0) + 1 },
    }))
  }

  const updateQuantity = (menuItemId: string, delta: number) => {
    setCart((prev) => {
      const existing = prev[menuItemId]
      if (!existing) return prev
      const quantity = existing.quantity + delta
      if (quantity <= 0) {
        const rest = { ...prev }
        delete rest[menuItemId]
        return rest
      }
      return { ...prev, [menuItemId]: { ...existing, quantity } }
    })
  }

  const updateNotes = (menuItemId: string, notes: string) => {
    setCart((prev) => {
      const existing = prev[menuItemId]
      if (!existing) return prev
      return { ...prev, [menuItemId]: { ...existing, notes } }
    })
  }

  const handleSubmit = () => {
    onSubmit(lines.map((l) => ({ menuItemId: l.menuItem.id, quantity: l.quantity, notes: l.notes || undefined })), area)
    setArea(undefined)
    setCart({})
    setSearch('')
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Add Items">
      <div className="max-h-[70vh] space-y-4 overflow-y-auto">
        <div className="relative">
          <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search menu items..."
            className="pl-11"
          />
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1">
          <button
            onClick={() => setActiveCategory('all')}
            className={cn(
              'shrink-0 rounded-full px-3 py-1.5 text-xs font-medium',
              activeCategory === 'all' ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
            )}
          >
            All
          </button>
          {categories?.map((cat) => (
            <button
              key={cat.id}
              onClick={() => setActiveCategory(cat.id)}
              className={cn(
                'shrink-0 rounded-full px-3 py-1.5 text-xs font-medium',
                activeCategory === cat.id ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
              )}
            >
              {cat.name}
            </button>
          ))}
          {areas.length > 0 && (
            <button
              onClick={() => setActiveCategory('delivery')}
              className={cn(
                'shrink-0 rounded-full px-3 py-1.5 text-xs font-medium',
                activeCategory === 'delivery' ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
              )}
            >
              Delivery
            </button>
          )}
        </div>

        {visibleItems.length === 0 && areaTiles.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">No menu items match your search.</p>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {visibleItems.map((item) => {
              const inCart = cart[item.id]
              return (
                <button
                  key={item.id}
                  onClick={() => addToCart(item)}
                  className="rounded-xl border border-border bg-card p-3 text-left"
                >
                  <div className="truncate text-sm font-semibold text-foreground">{item.name}</div>
                  <div className="mt-0.5 flex items-center justify-between text-xs">
                    <span className="font-bold text-primary">{formatItemPrice(item.price, item.usdPrice)}</span>
                    {inCart && <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold text-primary-foreground">{inCart.quantity}</span>}
                  </div>
                </button>
              )
            })}
            <DeliveryTiles areas={areaTiles} selectedId={area?.id} onToggle={(a) => setArea(a.id === area?.id ? undefined : a)} className="rounded-xl p-3" />
          </div>
        )}

        {lines.length > 0 && (
          <div className="space-y-2 rounded-xl bg-muted p-3">
            {lines.map((l) => (
              <div key={l.menuItem.id} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">{l.menuItem.name}</span>
                  <div className="flex items-center gap-2">
                    <button onClick={() => updateQuantity(l.menuItem.id, -1)} className="flex h-6 w-6 items-center justify-center rounded bg-background">-</button>
                    <span className="w-4 text-center font-semibold">{l.quantity}</span>
                    <button onClick={() => updateQuantity(l.menuItem.id, 1)} className="flex h-6 w-6 items-center justify-center rounded bg-background">+</button>
                  </div>
                </div>
                <Input
                  value={l.notes ?? ''}
                  onChange={(e) => updateNotes(l.menuItem.id, e.target.value)}
                  placeholder="Add a note (e.g. no onions)"
                  className="h-7 bg-background text-xs"
                />
              </div>
            ))}
            <div className="flex justify-between border-t border-border pt-2 text-sm font-bold text-foreground">
              <span>Total</span>
              <span>{formatBillTotal(total, usd)}</span>
            </div>
          </div>
        )}

        {area && (
          <p className="text-sm text-muted-foreground">
            Delivery – {area.name}: {formatCurrency(area.price)}
          </p>
        )}
        <Button className="w-full" disabled={lines.length === 0 && !area} isLoading={isSubmitting} onClick={handleSubmit}>
          {lines.length > 0 ? `Add ${lines.reduce((n, l) => n + l.quantity, 0)} item(s) to order` : area ? 'Add delivery to order' : 'Add items to order'}
        </Button>
      </div>
    </Modal>
  )
}

/** A locally-queued order that hasn't reached the server yet — reconstructed from the offline queue. */
function PendingOrderView({ localOrderId }: { localOrderId: string }) {
  const navigate = useNavigate()
  const [addItemsOpen, setAddItemsOpen] = useState(false)
  const [closeModalOpen, setCloseModalOpen] = useState(false)
  const [paymentMethod, setPaymentMethod] = useState<(typeof OFFLINE_PAYMENT_METHODS)[number]['value'] | ''>('')
  const [otherPaymentNote, setOtherPaymentNote] = useState('')

  const { data: queuedActions, refetch } = useQuery({
    queryKey: ['offline-queue', localOrderId],
    queryFn: () => getQueuedActionsForLocalOrder(localOrderId),
    refetchInterval: 3_000,
  })
  const { data: menuItems } = useQuery({ queryKey: ['menu-items'], queryFn: () => menuItemsApi.list() })

  const createAction = queuedActions?.find((a) => a.type === 'CREATE_ORDER')
  const closeAction = queuedActions?.find((a) => a.type === 'CLOSE_ORDER')

  const menuItemById = useMemo(() => new Map((menuItems ?? []).map((m) => [m.id, m])), [menuItems])

  const allItems = useMemo(() => {
    if (!queuedActions) return []
    const fromCreate = queuedActions.find((a) => a.type === 'CREATE_ORDER')
    const fromAdds = queuedActions.filter((a) => a.type === 'ADD_ITEMS')
    return [
      ...(fromCreate?.type === 'CREATE_ORDER' ? fromCreate.payload.items : []),
      ...fromAdds.flatMap((a) => (a.type === 'ADD_ITEMS' ? a.payload.items : [])),
    ]
  }, [queuedActions])

  const { data: deliveryAreas } = useQuery({ queryKey: ['delivery-areas'], queryFn: deliveryAreasApi.list })
  const queuedArea = createAction?.type === 'CREATE_ORDER' ? deliveryAreas?.find((x) => x.id === createAction.payload.deliveryAreaId) : undefined
  const estimatedTotal =
    allItems.reduce((sum, i) => sum + (menuItemById.get(i.menuItemId ?? '')?.price ?? 0) * i.quantity, 0) + (queuedArea?.price ?? 0)

  const estimatedUsd = usdTotal(allItems.map((i) => ({ quantity: i.quantity, usdUnitPrice: menuItemById.get(i.menuItemId ?? '')?.usdPrice })))

  const addItems = useMutation({
    mutationFn: (items: CreateOrderItemData[]) => ordersApi.addItems(localOrderId, items),
    onSuccess: () => {
      toast.success('Queued — will be added once this order syncs')
      setAddItemsOpen(false)
      void refetch()
    },
  })

  const closeOrder = useMutation({
    mutationFn: () =>
      ordersApi.close(localOrderId, { paymentMethod, notes: paymentMethod === 'OTHER' ? otherPaymentNote : undefined }),
    onSuccess: () => {
      toast.success('Queued — order will close once it syncs')
      navigate('/pos/tables')
    },
  })

  const discardOrder = () => {
    if (createAction) void discardFailedAction(createAction.id)
    navigate('/pos/tables')
  }

  if (!createAction) {
    // Already synced (or was discarded) since this view mounted — nothing left to show here.
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-muted-foreground">This order has synced. Find it under Tables or Orders.</p>
        <Button onClick={() => navigate('/pos/tables')}>Back to Tables</Button>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <Header
        title="Pending Sync"
        description="This order hasn't reached the server yet — it will send automatically once you're back online"
        action={
          <Button variant="ghost" size="sm" onClick={() => navigate('/pos/tables')}>
            <ArrowLeft className="mr-1.5 h-4 w-4" /> Back
          </Button>
        }
      />

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <Badge variant="default">Waiting to sync</Badge>
        {closeAction && <Badge variant="success" className="ml-2">Close queued</Badge>}

        <div className="mt-4 space-y-3">
          {allItems.map((item, idx) => (
            <Card key={`${item.menuItemId}-${idx}`} className="p-4">
              <CardContent className="flex items-center justify-between p-0">
                <div className="font-semibold text-foreground">
                  {item.quantity}x {menuItemById.get(item.menuItemId ?? '')?.name ?? 'Item'}
                </div>
                <div className="font-semibold text-foreground">
                  {formatLineAmount({
                    amount: (menuItemById.get(item.menuItemId ?? '')?.price ?? 0) * item.quantity,
                    quantity: item.quantity,
                    usdUnitPrice: menuItemById.get(item.menuItemId ?? '')?.usdPrice,
                  })}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        <Card className="mt-6 p-4">
          <CardContent className="flex items-center justify-between p-0">
            <span className="font-semibold text-muted-foreground">Estimated Total</span>
            <span className="text-xl font-bold text-foreground">{formatBillTotal(estimatedTotal, estimatedUsd)}</span>
          </CardContent>
        </Card>
        <p className="mt-1 text-xs text-muted-foreground">Final total (with tax) is confirmed once this order syncs.</p>

        {!closeAction && (
          <div className="mt-4 space-y-3">
            <Button variant="outline" className="w-full" onClick={() => setAddItemsOpen(true)}>
              <Plus className="mr-1.5 h-4 w-4" /> Add More Items
            </Button>
            <div className="flex gap-3">
              <Button variant="outline" className="flex-1" onClick={discardOrder}>
                <X className="mr-1.5 h-4 w-4" /> Discard
              </Button>
              <Button className="flex-1" onClick={() => setCloseModalOpen(true)}>
                Close & Pay
              </Button>
            </div>
          </div>
        )}
      </div>

      <AddItemsModal
        isOpen={addItemsOpen}
        onClose={() => setAddItemsOpen(false)}
        onSubmit={(items) => addItems.mutate(items)}
        isSubmitting={addItems.isPending}
      />

      <Modal isOpen={closeModalOpen} onClose={() => setCloseModalOpen(false)} title="Close Order (Cash/Offline Only)">
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">
            Paystack checkout isn't available for an order that hasn't synced yet — choose an offline-friendly method.
          </p>
          <div>
            <Label>Payment Method</Label>
            <div className="mt-1 flex flex-wrap gap-2">
              {OFFLINE_PAYMENT_METHODS.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => setPaymentMethod(m.value)}
                  className={cn(
                    'shrink-0 cursor-pointer rounded-full px-4 py-2 text-sm font-medium',
                    paymentMethod === m.value ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                  )}
                >
                  {m.label}
                </button>
              ))}
            </div>
            {!paymentMethod && <p className="mt-1 text-xs text-muted-foreground">Choose how the customer paid.</p>}
          </div>
          {paymentMethod === 'OTHER' && (
            <div>
              <Label>Specify Payment Method</Label>
              <Input
                value={otherPaymentNote}
                onChange={(e) => setOtherPaymentNote(e.target.value)}
                placeholder="e.g. Cheque, Gift card"
              />
            </div>
          )}
          <div className="rounded-xl bg-muted p-4 text-center">
            <div className="text-sm text-muted-foreground">Estimated Amount Due</div>
            <div className="text-2xl font-bold text-foreground">{formatBillTotal(estimatedTotal, estimatedUsd)}</div>
          </div>
          <Button
            className="w-full"
            isLoading={closeOrder.isPending}
            disabled={!paymentMethod || (paymentMethod === 'OTHER' && !otherPaymentNote.trim())}
            onClick={() => closeOrder.mutate()}
          >
            Queue Close
          </Button>
        </div>
      </Modal>
    </div>
  )
}

function SyncedOrderView({ id }: { id: string }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const currentUser = useAuthStore((s) => s.user)
  const canAcceptPayment = can(currentUser, 'PAYMENT_TAKE')
  // "Waiters keep to their own tables": another waiter's order is view-only, and table moves and
  // waiter changes are for cashier and up (the API refuses them either way).
  const heldToOwnTables = useHeldToOwnTables()
  const canVoid = can(currentUser, 'ORDER_VOID_DISCOUNT')
  const canApplyDiscount = canVoid
  // A cashier can void/discount, but only with a supervisor's or manager's PIN typed in at the till.
  const needsApproval = !can(currentUser, 'ORDER_APPROVE')
  const [addItemsOpen, setAddItemsOpen] = useState(false)
  const [closeModalOpen, setCloseModalOpen] = useState(false)
  // Starts empty on purpose: a method that is already picked gets confirmed without a second look, and a
  // card or transfer then goes down as cash. The cashier has to choose how the customer paid.
  const [paymentMethod, setPaymentMethod] = useState<string>('')
  const [customerEmail, setCustomerEmail] = useState('')
  const [otherPaymentNote, setOtherPaymentNote] = useState('')
  // Bill splitting: no split state is persisted server-side — each split is just another partial
  // payment against the same order (see closeWithPayment). "Even" recomputes the per-share amount
  // from whatever's still remaining each time (so rounding remainders land on the last share);
  // "Custom" lets the cashier type an arbitrary tender amount.
  const [splitMode, setSplitMode] = useState<'full' | 'even' | 'custom'>('full')
  const [evenWays, setEvenWays] = useState(2)
  const [customAmount, setCustomAmount] = useState('')
  const [customerModalOpen, setCustomerModalOpen] = useState(false)
  const [selectedCustomerId, setSelectedCustomerId] = useState('')
  const [waiterModalOpen, setWaiterModalOpen] = useState(false)
  const [selectedWaiterId, setSelectedWaiterId] = useState('')
  const [notesModalOpen, setNotesModalOpen] = useState(false)
  const [selectedNotes, setSelectedNotes] = useState('')
  const [mergeModalOpen, setMergeModalOpen] = useState(false)
  const [mergeBackBill, setMergeBackBill] = useState<{ id: string; label: string; total: number } | null>(null)
  const [emailReceiptOpen, setEmailReceiptOpen] = useState(false)
  const [receiptEmail, setReceiptEmail] = useState('')
  const [sourceModalOpen, setSourceModalOpen] = useState(false)
  const [selectedSource, setSelectedSource] = useState<OrderSource>('Dine In')
  const [selectedSourceTableId, setSelectedSourceTableId] = useState('')
  const [selectedItemIds, setSelectedItemIds] = useState<Set<string>>(new Set())
  // How many units of each selected line to move — defaults to the full quantity on selection;
  // moving fewer than that splits the line, leaving the rest behind on this order.
  const [moveQuantities, setMoveQuantities] = useState<Record<string, number>>({})
  const [moveModalOpen, setMoveModalOpen] = useState(false)
  const [moveMode, setMoveMode] = useState<'new' | 'existing'>('new')
  const [moveTableId, setMoveTableId] = useState('')
  const [moveDestinationOrderId, setMoveDestinationOrderId] = useState('')
  const [discountModalOpen, setDiscountModalOpen] = useState(false)
  const [discountType, setDiscountType] = useState<'PERCENTAGE' | 'FIXED' | 'TARGET_TOTAL'>('PERCENTAGE')
  const [discountValue, setDiscountValue] = useState('')
  const [discountReason, setDiscountReason] = useState('')
  const [discountApproverPin, setDiscountApproverPin] = useState('')
  const [voidModalOpen, setVoidModalOpen] = useState(false)
  const [voidApproverPin, setVoidApproverPin] = useState('')
  const [voidReason, setVoidReason] = useState('')
  // An item reduction waiting on a reason (and, for roles that need approval, a supervisor's PIN).
  const [pendingReduction, setPendingReduction] = useState<{ itemId: string; itemName: string; quantity: number } | null>(null)
  const [reductionApproverPin, setReductionApproverPin] = useState('')
  const [reductionReason, setReductionReason] = useState('')
  const [reassignModalOpen, setReassignModalOpen] = useState(false)
  const [voidDuplicateOpen, setVoidDuplicateOpen] = useState(false)
  const [moveToCustomerOpen, setMoveToCustomerOpen] = useState(false)
  const [reassignCustomerId, setReassignCustomerId] = useState('')
  const [reassignReason, setReassignReason] = useState('')

  const { data: order, isLoading } = useQuery({
    queryKey: ['order', id],
    queryFn: () => ordersApi.get(id),
    refetchInterval: 10_000,
  })

  const discountToTotal =
    order && discountType === 'TARGET_TOTAL' ? previewDiscountToTotal(order, Number(discountValue)) : null

  // Other open bills on the same table (a split check), so the waiter can hop between them.
  const orderTableId = order?.tableId
  const { data: tableBillsPage } = useQuery({
    queryKey: ['orders-for-table', orderTableId],
    queryFn: () => ordersApi.listSummary({ tableId: orderTableId, statuses: ['OPEN', 'IN_KITCHEN', 'READY', 'CLOSED_UNPAID'] }),
    enabled: !!orderTableId && !!order && ['OPEN', 'IN_KITCHEN', 'READY', 'CLOSED_UNPAID'].includes(order.status),
    // The app-wide 5-minute cache would hide a bill that was just split off.
    staleTime: 0,
  })
  const tableBills = (tableBillsPage?.data ?? []).slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt))

  const { data: organization } = useQuery({
    queryKey: ['organization'],
    queryFn: () => organizationsApi.getCurrent(),
  })

  const { data: orderTypes } = useQuery({
    queryKey: ['order-types'],
    queryFn: () => orderTypesApi.list(),
    enabled: sourceModalOpen,
  })
  const sortedOrderTypes = useMemo(() => (orderTypes ?? []).slice().sort((a, b) => a.sortOrder - b.sortOrder), [orderTypes])
  const selectedSourceRequiresTable = sortedOrderTypes.find((t) => t.name === selectedSource)?.requiresTable ?? false

  const { data: walletBalance } = useQuery({
    queryKey: ['wallet-balance', order?.customer?.id],
    queryFn: () => walletApi.getBalance(order!.customer!.id),
    enabled: closeModalOpen && !!order?.customer,
  })

  const { data: reassignCustomerBalance } = useQuery({
    queryKey: ['wallet-balance', reassignCustomerId],
    queryFn: () => walletApi.getBalance(reassignCustomerId),
    enabled: reassignModalOpen && !!reassignCustomerId,
  })

  const { data: paymentTypes } = useQuery({
    queryKey: ['payment-types'],
    queryFn: () => paymentTypesApi.list(),
    enabled: closeModalOpen,
  })
  // Org-managed methods first, Paystack/Wallet always tacked on last — those are
  // hardcoded/protected, never part of the editable PaymentType list (Wallet only offered when a
  // customer is attached). Moniepoint card/transfer payments aren't closed from this modal at all —
  // they reconcile automatically via webhook once the customer pays on the terminal or transfers,
  // same as any other auto-matched payment.
  const paymentMethodOptions = useMemo(() => {
    const managed = (paymentTypes ?? [])
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((t) => ({ value: t.name, label: formatPaymentMethod(t.name) }))
    const fixed = [
      { value: 'PAYSTACK', label: 'Paystack (checkout link)' },
      ...(order?.customer ? [{ value: 'WALLET', label: 'Customer Wallet' }] : []),
    ]
    return [...managed, ...fixed]
  }, [paymentTypes, order?.customer])

  const [customerSearch, setCustomerSearch] = useState('')
  const [debouncedCustomerSearch, setDebouncedCustomerSearch] = useState('')
  useEffect(() => {
    const handler = setTimeout(() => setDebouncedCustomerSearch(customerSearch), 300)
    return () => clearTimeout(handler)
  }, [customerSearch])
  // Only the 100 most-recently-created customers load by default — once a search is typed, this
  // hits the server instead of just filtering that initial batch (see OrderTakingPage for the
  // same pattern — otherwise an org with thousands of customers could never find older ones here).
  const { data: customersPage } = useQuery({
    queryKey: ['customers', { limit: 100, search: debouncedCustomerSearch || undefined }],
    queryFn: () => customersApi.list({ limit: 100, search: debouncedCustomerSearch || undefined }),
    enabled: customerModalOpen || reassignModalOpen || moveToCustomerOpen,
  })
  const customerOptions = useMemo(
    () => (customersPage?.data ?? []).map((c) => ({ id: c.id, label: c.phone ? `${c.name} (${c.phone})` : c.name })),
    [customersPage],
  )

  // Changing who a PAID order belongs to moves loyalty spend, so the server wants a reason and a
  // supervisor's authority (their PIN, from anyone below supervisor).
  const loyaltyOn = useLoyaltyOn()
  // A POS or transfer closes the order the instant it lands, before the waiter can name the guest.
  // For a few minutes after that, we remind the waiter to name the guest, and with loyalty on that
  // needs no reason or PIN (the server enforces the same window, so a skewed clock here only means
  // the form shows). With loyalty off a paid order was never gated, but the reminder still helps.
  const [nowMs, setNowMs] = useState(() => Date.now())
  const closedAtMs = order?.closedAt ? new Date(order.closedAt).getTime() : null
  const autoCloseWindowLeftMs =
    order?.status === 'CLOSED_PAID' && (!order.customerId || (order.customer?.autoAddedAt && !order.customer.phone)) && closedAtMs && order.payments.some((p) => p.isAutoRecorded)
      ? closedAtMs + AUTO_CLOSE_ATTACH_WINDOW_MS - nowMs
      : 0
  const autoCloseWindowOpen = !!organization?.attachCustomerAfterAutoClose && autoCloseWindowLeftMs > 0
  useEffect(() => {
    if (!autoCloseWindowOpen) return
    const timer = setInterval(() => setNowMs(Date.now()), 15_000)
    return () => clearInterval(timer)
  }, [autoCloseWindowOpen])
  const paidGate = loyaltyOn && order?.status === 'CLOSED_PAID' && !autoCloseWindowOpen
  const [attachReason, setAttachReason] = useState('')
  const [attachPin, setAttachPin] = useState('')
  const attachReady = !paidGate || (attachReason.trim() !== '' && (!needsApproval || attachPin.trim() !== ''))

  // The customer picked in the Attach Customer dropdown, before it is saved: the phone field must
  // follow this (a customer who already has a number needs no number typed), not only the saved one.
  const pickedCustomer = selectedCustomerId ? customersPage?.data.find((c) => c.id === selectedCustomerId) : undefined

  const setCustomer = useMutation({
    mutationFn: (customerId: string | null) =>
      ordersApi.setCustomer(id, customerId, paidGate ? { reason: attachReason.trim(), ...(needsApproval && { approverPin: attachPin.trim() }) } : undefined),
    onSuccess: () => {
      toast.success('Customer updated')
      setAttachReason('')
      setAttachPin('')
      setCustomerModalOpen(false)
      queryClient.invalidateQueries({ queryKey: ['order', id] })
      queryClient.invalidateQueries({ queryKey: ['orders'] })
      queryClient.invalidateQueries({ queryKey: ['customers'] })
    },
    onError: (err: unknown) => {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(message || 'Failed to update customer')
    },
  })

  const [reassignPin, setReassignPin] = useState('')
  const reassignPayment = useMutation({
    mutationFn: (data: { toCustomerId: string; reason: string; approverPin?: string }) => ordersApi.reassignPayment(id, data),
    onSuccess: (updated) => {
      setReassignPin('')
      toast.success('Payment reassigned')
      setReassignModalOpen(false)
      setReassignCustomerId('')
      setReassignReason('')
      queryClient.invalidateQueries({ queryKey: ['order', id] })
      queryClient.invalidateQueries({ queryKey: ['orders'] })
      queryClient.invalidateQueries({ queryKey: ['customers'] })
      queryClient.invalidateQueries({ queryKey: ['wallet-balance', order?.customerId] })
      queryClient.invalidateQueries({ queryKey: ['wallet-transactions', order?.customerId] })
      queryClient.invalidateQueries({ queryKey: ['wallet-balance', updated.customerId] })
      queryClient.invalidateQueries({ queryKey: ['wallet-transactions', updated.customerId] })
    },
    onError: (err: unknown) => {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(message || 'Failed to reassign payment')
    },
  })

  const { data: waiters } = useQuery({
    queryKey: ['waiters-directory'],
    queryFn: () => usersApi.directory(['WAITER', 'CASHIER']),
    enabled: waiterModalOpen,
  })
  const waiterOptions = useMemo(
    () => (waiters ?? []).map((w) => ({ id: w.id, label: `${w.firstName} ${w.lastName}` })),
    [waiters],
  )

  const setWaiter = useMutation({
    mutationFn: (waiterId: string | null) => ordersApi.setWaiter(id, waiterId),
    onSuccess: () => {
      toast.success('Waiter updated')
      setWaiterModalOpen(false)
      queryClient.invalidateQueries({ queryKey: ['order', id] })
      queryClient.invalidateQueries({ queryKey: ['orders'] })
    },
    onError: (err: unknown) => {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(message || 'Failed to update waiter')
    },
  })

  const setNotes = useMutation({
    mutationFn: (notes: string) => ordersApi.setNotes(id, notes),
    onSuccess: () => {
      toast.success('Notes updated')
      setNotesModalOpen(false)
      queryClient.invalidateQueries({ queryKey: ['order', id] })
      queryClient.invalidateQueries({ queryKey: ['orders'] })
    },
    onError: (err: unknown) => {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(message || 'Failed to update notes')
    },
  })

  const { data: mergeableOrdersPage } = useQuery({
    queryKey: ['orders-summary', 'mergeable'],
    // Picker only shows table/source name, item count, and total — not the full item/menuItem
    // graph `list` would otherwise fetch for every candidate order.
    queryFn: () => ordersApi.listSummary({ statuses: ['OPEN', 'IN_KITCHEN', 'READY'], limit: 50 }),
    enabled: mergeModalOpen || (moveModalOpen && moveMode === 'existing'),
  })
  // Can't merge/move into this order itself, and an order with a payment already on it is
  // rejected server-side anyway — filtered here too so it's never even offered as an option.
  const mergeableOrders = (mergeableOrdersPage?.data ?? []).filter(
    (o) => o.id !== id && Number(o.amountPaid) === 0,
  )

  const mergeOrder = useMutation({
    mutationFn: (sourceOrderId: string) => ordersApi.merge(id, sourceOrderId),
    onSuccess: () => {
      posthog.capture('pos_orders_merged')
      toast.success('Orders merged')
      setMergeModalOpen(false)
      queryClient.invalidateQueries({ queryKey: ['order', id] })
      queryClient.invalidateQueries({ queryKey: ['orders'] })
    },
    onError: (err: unknown) => {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(message || 'Failed to merge orders')
    },
  })

  const { data: tables } = useQuery({
    queryKey: ['restaurant-tables'],
    queryFn: () => tablesApi.list(),
    enabled: sourceModalOpen || (moveModalOpen && moveMode === 'new'),
  })
  const availableTableOptions = (tables ?? [])
    .filter((t) => (heldToOwnTables ? t.id === order?.tableId : t.status === 'AVAILABLE' || t.id === order?.tableId))
    .map((t) => ({ id: t.id, label: t.name }))

  const linesToMove = moveLines(order?.items ?? [], selectedItemIds, moveQuantities)

  // A split is "move to a new order": with no table given the API keeps it on this order's own
  // table, so the second bill sits next to the first instead of tying up a spare table.
  const moveItems = useMutation({
    mutationFn: (target: { mode: 'new' | 'existing'; tableId?: string; destinationOrderId?: string }) =>
      ordersApi.moveItems(id, {
        items: linesToMove,
        destinationOrderId: target.mode === 'existing' ? target.destinationOrderId : undefined,
        tableId: target.mode === 'new' && target.tableId ? target.tableId : undefined,
      }),
    onSuccess: (destination, target) => {
      const sameTable = target.mode === 'new' && (!target.tableId || target.tableId === order?.tableId)
      posthog.capture('pos_items_moved', { to: target.mode, same_table: sameTable, line_count: linesToMove.length })
      toast.success(sameTable ? 'Bill split — opened the new bill' : 'Items moved')
      setMoveModalOpen(false)
      setSelectedItemIds(new Set())
      setMoveQuantities({})
      setMoveTableId('')
      setMoveDestinationOrderId('')
      queryClient.invalidateQueries({ queryKey: ['order', id] })
      queryClient.invalidateQueries({ queryKey: ['orders'] })
      queryClient.invalidateQueries({ queryKey: ['orders-summary'] })
      queryClient.invalidateQueries({ queryKey: ['orders-for-table'] })
      queryClient.invalidateQueries({ queryKey: ['restaurant-tables'] })
      if (destination.id !== id) navigate(`/pos/orders/${destination.id}`)
    },
    onError: (err: unknown) => {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(message || 'Failed to move items')
    },
  })

  // Undoes a split: everything on the other bill moves onto this one and the emptied bill is
  // cancelled by the API. Uses the same move the waiter already has, so no extra permission.
  const mergeBack = useMutation({
    mutationFn: async (otherId: string) => {
      const other = await ordersApi.get(otherId)
      return ordersApi.moveItems(otherId, {
        items: other.items.map((item) => ({ itemId: item.id })),
        destinationOrderId: id,
      })
    },
    onSuccess: () => {
      posthog.capture('pos_bills_merged_back')
      toast.success('Bills merged back into one')
      setMergeBackBill(null)
      queryClient.invalidateQueries({ queryKey: ['order', id] })
      queryClient.invalidateQueries({ queryKey: ['orders'] })
      queryClient.invalidateQueries({ queryKey: ['orders-summary'] })
      queryClient.invalidateQueries({ queryKey: ['orders-for-table'] })
      queryClient.invalidateQueries({ queryKey: ['restaurant-tables'] })
    },
    onError: (err: unknown) => {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(message || 'Could not merge the bills')
    },
  })

  const setSource = useMutation({
    mutationFn: () => ordersApi.setSource(id, selectedSource, selectedSourceRequiresTable ? selectedSourceTableId : undefined),
    onSuccess: () => {
      toast.success('Order type updated')
      setSourceModalOpen(false)
      queryClient.invalidateQueries({ queryKey: ['order', id] })
      queryClient.invalidateQueries({ queryKey: ['orders'] })
      queryClient.invalidateQueries({ queryKey: ['restaurant-tables'] })
    },
    onError: (err: unknown) => {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(message || 'Failed to update order type')
    },
  })

  const applyDiscount = useMutation({
    mutationFn: (data: { discountType: 'PERCENTAGE' | 'FIXED' | 'TARGET_TOTAL'; value: number; reason: string; approverPin?: string }) =>
      ordersApi.applyDiscount(id, data),
    onSuccess: (_result, variables) => {
      posthog.capture('pos_discount_applied', {
        discount_type: variables.discountType,
        value: variables.value,
        needed_approval: needsApproval,
      })
      toast.success('Discount updated')
      setDiscountModalOpen(false)
      setDiscountValue('')
      setDiscountReason('')
      setDiscountApproverPin('')
      queryClient.invalidateQueries({ queryKey: ['order', id] })
      queryClient.invalidateQueries({ queryKey: ['orders'] })
    },
    onError: (err: unknown) => {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(message || 'Failed to apply discount')
    },
  })

  const updateItemStatus = useMutation({
    mutationFn: ({ itemId, status }: { itemId: string; status: OrderItemStatus }) =>
      ordersApi.updateItemStatus(id, itemId, status),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['order', id] })
      queryClient.invalidateQueries({ queryKey: ['orders'] })
    },
    onError: () => toast.error('Failed to update item status'),
  })

  const canUndoItem = (item: { addedById?: string | null; createdAt?: string }) =>
    isInUndoWindow(item, currentUser?.id, organization?.itemUndoWindowSeconds)

  const updateItemQuantity = useMutation({
    mutationFn: ({ itemId, quantity, reason, approverPin }: { itemId: string; quantity: number; reason?: string; approverPin?: string; undo?: boolean }) =>
      ordersApi.updateItem(id, itemId, { quantity, ...(reason && { reason }), ...(approverPin && { approverPin }) }),
    onSuccess: () => {
      setPendingReduction(null)
      setReductionApproverPin('')
      setReductionReason('')
      queryClient.invalidateQueries({ queryKey: ['order', id] })
      queryClient.invalidateQueries({ queryKey: ['orders'] })
    },
    onError: (err: unknown, vars) => {
      const data = (err as { response?: { data?: { message?: string; code?: string } } })?.response?.data
      if (vars.undo && data?.code === 'APPROVAL_REQUIRED') {
        // The undo window had just closed: fall back to the normal reason + PIN prompt.
        const item = order?.items.find((i) => i.id === vars.itemId)
        setReductionReason('')
        setReductionApproverPin('')
        setPendingReduction({ itemId: vars.itemId, itemName: item?.itemName ?? 'this item', quantity: vars.quantity })
        return
      }
      toast.error(data?.message || 'Failed to update quantity')
    },
  })

  const [itemNotesModalOpen, setItemNotesModalOpen] = useState(false)
  const [editingItemId, setEditingItemId] = useState('')
  const [editingItemNotes, setEditingItemNotes] = useState('')
  const updateItemNotes = useMutation({
    mutationFn: ({ itemId, quantity, notes }: { itemId: string; quantity: number; notes: string }) =>
      ordersApi.updateItem(id, itemId, { quantity, notes }),
    onSuccess: () => {
      toast.success('Note updated')
      setItemNotesModalOpen(false)
      queryClient.invalidateQueries({ queryKey: ['order', id] })
      queryClient.invalidateQueries({ queryKey: ['orders'] })
    },
    onError: (err: unknown) => {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(message || 'Failed to update note')
    },
  })

  const addItems = useMutation({
    mutationFn: async ({ items, area }: { items: CreateOrderItemData[]; area?: DeliveryArea }) => {
      const result = items.length ? await ordersApi.addItems(id, items) : undefined
      if (area && !(result && '__offlinePending' in result)) await ordersApi.setDelivery(id, { areaId: area.id })
      return result
    },
    onSuccess: (result, { items, area }) => {
      posthog.capture('pos_items_added', {
        item_count: items.reduce((n, i) => n + i.quantity, 0),
        offline: !!result && '__offlinePending' in result,
      })
      if (result && '__offlinePending' in result) {
        toast.success('No connection — items queued and will sync automatically')
        if (area) toast.error('Add the delivery once you are back online')
      } else {
        toast.success(items.length ? 'Items added' : 'Delivery added')
      }
      setAddItemsOpen(false)
      queryClient.invalidateQueries({ queryKey: ['order', id] })
      queryClient.invalidateQueries({ queryKey: ['orders'] })
    },
    onError: (err: unknown) => {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      posthog.capture('pos_items_add_failed', { status: (err as { response?: { status?: number } })?.response?.status })
      toast.error(message || 'Failed to add items')
    },
  })

  // Ticks once a second so the "Undo Order" button disappears when the window closes.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  const undoOrder = useMutation({
    mutationFn: () => ordersApi.undo(id),
    onSuccess: () => {
      toast.success('Order undone')
      queryClient.invalidateQueries({ queryKey: ['orders'] })
      navigate('/pos/tables')
    },
    onError: (err: unknown) => {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(message || 'Failed to undo order')
      queryClient.invalidateQueries({ queryKey: ['order', id] })
    },
  })

  const cancelOrder = useMutation({
    mutationFn: ({ reason, approverPin }: { reason: string; approverPin?: string }) =>
      ordersApi.cancel(id, reason, approverPin),
    onSuccess: () => {
      posthog.capture('pos_order_voided', { needed_approval: needsApproval })
      toast.success('Order cancelled')
      setVoidModalOpen(false)
      setVoidApproverPin('')
      setVoidReason('')
      queryClient.invalidateQueries({ queryKey: ['orders'] })
      navigate('/pos/tables')
    },
    onError: (err: unknown) => {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(message || 'Failed to cancel order')
    },
  })

  const printBillMutation = useMutation({
    mutationFn: () => printOrderBill(id),
    onSuccess: () => posthog.capture('pos_bill_printed'),
    onError: () => {
      posthog.capture('pos_bill_print_failed')
      toast.error('Failed to print bill')
    },
  })

  const emailReceiptMutation = useMutation({
    mutationFn: (email: string) => ordersApi.emailReceipt(id, email),
    onSuccess: (_d, email) => {
      posthog.capture('pos_receipt_emailed')
      toast.success(`Receipt emailed to ${email}`)
      setEmailReceiptOpen(false)
    },
    onError: (err: unknown) => {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(message || 'Failed to email receipt')
    },
  })

  const sendBillViaWhatsApp = () => {
    if (!order) return
    if (!order.customer?.phone) {
      toast.error('No customer phone number on file', {
        description: 'Attach a customer with a phone number to send the bill via WhatsApp.',
      })
      return
    }

    const lines = [
      `Thanks for placing an order with ${organization?.name ?? 'us'}. Here's your bill`,
      ``,
      ...order.items.map((item) => `${item.quantity}x ${item.itemName} - ${formatLineAmount(item)}`),
      ``,
      `Subtotal: ${formatCurrency(order.subtotal)}`,
      ...(order.discountAmount > 0
        ? [`Discount${order.discountType === 'PERCENTAGE' ? ` (${order.discountPercent}%)` : ''}: -${formatCurrency(order.discountAmount)}`]
        : []),
      ...(order.vatAmount > 0 || order.entertainmentTaxAmount > 0
        ? [
            ...(order.vatAmount > 0 ? [`VAT: ${formatCurrency(order.vatAmount)}`] : []),
            ...(order.entertainmentTaxAmount > 0 ? [`Entertainment Tax: ${formatCurrency(order.entertainmentTaxAmount)}`] : []),
          ]
        : order.taxAmount > 0
          ? [`Tax: ${formatCurrency(order.taxAmount)}`]
          : []),
      ...(order.serviceChargeAmount > 0 ? [`Service Charge: ${formatCurrency(order.serviceChargeAmount)}`] : []),
      ...(Number(order.deliveryFee) > 0
        ? [`Delivery${order.deliveryAreaName ? ` (${order.deliveryAreaName})` : ''}: ${formatCurrency(Number(order.deliveryFee))}`]
        : []),
      ``,
      `Total Bill = ${formatBillTotal(order.total, usdTotal(order.items))}`,
      ...(organization?.receiptBankName
        ? [
            ``,
            `Here are our payment details`,
            ``,
            `Bank: ${organization.receiptBankName}`,
            `Acc. Number: ${organization.receiptBankAccountNumber}`,
            `Acc. Name: ${organization.receiptBankAccountName}`,
          ]
        : []),
      ``,
      `Please kindly notify us once payment is made. Thanks for choosing us today.`,
    ]
    const text = lines.join('\n')
    const phone = normalizePhoneForWhatsApp(order.customer.phone)
    posthog.capture('pos_bill_sent_whatsapp')
    window.open(`https://api.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(text)}`, '_blank')
  }

  const markAwaitingPayment = useMutation({
    mutationFn: () => ordersApi.markAwaitingPayment(id),
    onSuccess: () => {
      posthog.capture('pos_order_marked_ready')
      toast.success('Order marked ready — a cashier can now take payment')
      queryClient.invalidateQueries({ queryKey: ['order', id] })
      queryClient.invalidateQueries({ queryKey: ['orders'] })
      printBillMutation.mutate()
    },
    onError: (err: unknown) => {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(message || 'Failed to mark order ready for payment')
    },
  })

  // Recomputed from the order's current amountPaid, not cached — so after a partial payment the
  // *next* even share and the remaining balance are both derived from server truth.
  const orderTotal = order ? Number(order.total) : 0
  const amountPaidSoFar = order ? Number(order.amountPaid) : 0
  const remainingBalance = Math.max(0, Math.round((orderTotal - amountPaidSoFar) * 100) / 100)
  const evenShare = Math.round((remainingBalance / Math.max(1, evenWays)) * 100) / 100
  const paymentAmount =
    splitMode === 'even' ? evenShare : splitMode === 'custom' ? Number(customAmount) || 0 : remainingBalance
  // An order of only zero-priced items (e.g. a partner-covered meal) has nothing to collect, but
  // still has to be closed. The server ignores the payment method for these.
  const nothingToPay = !!order && orderTotal <= 0
  // An order the guest paid for online is still open while it's cooked: closing it takes nothing more.
  const alreadyPaid = !!order && orderTotal > 0 && amountPaidSoFar > 0 && remainingBalance <= 0
  const nothingToCollect = nothingToPay || alreadyPaid

  const [rewardEarned, setRewardEarned] = useState<LoyaltyEarned | null>(null)

  // Organisations can require a supervisor's PIN for a sale on credit; supervisors approve their own.
  const [creditPin, setCreditPin] = useState('')
  const onCredit = walletBalance ? Math.min(paymentAmount, walletBalance.creditLimit, Math.max(0, paymentAmount - walletBalance.balance)) : 0
  const needsCreditPin =
    !!organization?.creditSaleApproval &&
    needsApproval &&
    !nothingToCollect &&
    paymentMethod === 'WALLET' &&
    onCredit > 0 &&
    !!walletBalance &&
    walletBalance.balance - paymentAmount >= -walletBalance.creditLimit

  // A Moniepoint payment that arrived but wasn't matched to an order (no order owed that amount at
  // the time, or several did) sits in Unreconciled Transfers. Offer any that fit this payment
  // before staff record it again by hand under another type.
  const canApplyMoniepoint = can(currentUser, 'UNRECONCILED_TRANSFERS')
  const [suggestionAmount, setSuggestionAmount] = useState(0)
  useEffect(() => {
    const handler = setTimeout(() => setSuggestionAmount(paymentAmount), 400)
    return () => clearTimeout(handler)
  }, [paymentAmount])
  const { data: moniepointSuggestions } = useQuery({
    queryKey: ['moniepoint-suggestions', id, suggestionAmount],
    queryFn: () => moniepointApi.suggestUnreconciledTransfers(id, suggestionAmount),
    enabled:
      closeModalOpen && canApplyMoniepoint && !nothingToCollect && suggestionAmount > 0,
    staleTime: 0,
    refetchInterval: closeModalOpen ? 15_000 : false,
  })
  const applyMoniepointPayment = useMutation({
    mutationFn: async (transferId: string) => {
      await moniepointApi.assignUnreconciledTransfer(transferId, id)
      return ordersApi.get(id)
    },
    onSuccess: (updated) => {
      posthog.capture('pos_moniepoint_suggestion_applied', { closed: updated.status === 'CLOSED_PAID' })
      queryClient.invalidateQueries({ queryKey: ['order', id] })
      queryClient.invalidateQueries({ queryKey: ['orders'] })
      queryClient.invalidateQueries({ queryKey: ['moniepoint-suggestions'] })
      queryClient.invalidateQueries({ queryKey: ['moniepoint-unreconciled-transfers'] })
      if (updated.status === 'CLOSED_PAID') {
        toast.success('Moniepoint payment applied, order closed')
        setCloseModalOpen(false)
        setSplitMode('full')
        setEvenWays(2)
        setCustomAmount('')
      } else {
        const stillDue = Math.max(0, Math.round((Number(updated.total) - Number(updated.amountPaid)) * 100) / 100)
        toast.success(`Moniepoint payment applied, ${formatCurrency(stillDue)} still due`)
        setCustomAmount('')
      }
    },
    onError: (err: unknown) => {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      queryClient.invalidateQueries({ queryKey: ['moniepoint-suggestions'] })
      toast.error(message || 'Could not apply that payment')
    },
  })

  const closeOrder = useMutation({
    mutationFn: async () => {
      if (nothingToCollect) {
        return ordersApi.close(id, { paymentMethod: 'NO_CHARGE' })
      }
      if (paymentMethod === 'PAYSTACK') {
        return ordersApi.paystackCheckout(id, { paymentMethod, customerEmail })
      }
      return ordersApi.close(id, {
        paymentMethod,
        amount: paymentAmount,
        notes: paymentMethod === 'OTHER' ? otherPaymentNote : undefined,
        ...(needsCreditPin && { approverPin: creditPin }),
      })
    },
    onSuccess: (result) => {
      // Each credit sale is approved on its own, including each part of a split bill
      setCreditPin('')
      const closeProps = {
        payment_method: nothingToCollect ? 'NO_CHARGE' : paymentMethod,
        no_charge: nothingToPay,
        split_mode: splitMode,
        amount: nothingToCollect ? 0 : paymentAmount,
        order_total: orderTotal,
        has_customer: !!order?.customerId,
      }
      if ('paymentUrl' in result) {
        posthog.capture('pos_paystack_checkout_started', closeProps)
        window.open(result.paymentUrl, '_blank')
        toast.success('Checkout link opened — order closes once payment confirms')
        setCloseModalOpen(false)
        return
      }
      if ('__offlinePending' in result) {
        posthog.capture('pos_order_close_queued_offline', closeProps)
        toast.success('No connection — close queued and will sync automatically')
        setCloseModalOpen(false)
        navigate('/pos/tables')
        return
      }
      if (result.status !== 'CLOSED_PAID') {
        // Partial payment recorded — more splits still owed, keep the modal open for the next one.
        posthog.capture('pos_payment_recorded', closeProps)
        const stillDue = Math.max(0, Math.round((orderTotal - Number(result.amountPaid)) * 100) / 100)
        toast.success(`Payment recorded — ${formatCurrency(stillDue)} still due`)
        queryClient.invalidateQueries({ queryKey: ['order', id] })
        queryClient.invalidateQueries({ queryKey: ['orders'] })
        if (splitMode === 'even') setEvenWays((w) => Math.max(1, w - 1))
        setCustomAmount('')
        return
      }
      posthog.capture('pos_order_closed', closeProps)
      toast.success('Order closed')
      if (result.loyalty?.rewards.length) setRewardEarned(result.loyalty)
      if (order?.customerId) {
        queryClient.invalidateQueries({ queryKey: ['customers'] })
        queryClient.invalidateQueries({ queryKey: ['wallet-balance', order.customerId] })
        queryClient.invalidateQueries({ queryKey: ['wallet-transactions', order.customerId] })
      }
      setCloseModalOpen(false)
      setSplitMode('full')
      setEvenWays(2)
      setCustomAmount('')
      queryClient.invalidateQueries({ queryKey: ['order', id] })
      queryClient.invalidateQueries({ queryKey: ['orders'] })
    },
    onError: (err: unknown) => {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      posthog.capture('pos_order_close_failed', { payment_method: nothingToCollect ? 'NO_CHARGE' : paymentMethod })
      setCreditPin('')
      toast.error(message || (err as Error).message || 'Failed to close order')
    },
  })

  const downloadReceipt = async () => {
    const blob = await ordersApi.downloadReceipt(id)
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `receipt-${id.slice(0, 8)}.pdf`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (isLoading || !order) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    )
  }

  const lockedOwner =
    heldToOwnTables && orderOwnerId(order) !== currentUser?.id
      ? ((order.waiterId ? order.waiter : order.createdBy)?.firstName ?? 'another waiter')
      : null
  const isOpenStatus = !lockedOwner && ['OPEN', 'IN_KITCHEN', 'READY'].includes(order.status)
  // Adding items also pulls the order back out of "awaiting payment" (see addItems on the API
  // side), so it stays available on CLOSED_UNPAID too — e.g. a guest orders dessert while waiting
  // to settle up.
  const canAddItems = !lockedOwner && (isOpenStatus || order.status === 'CLOSED_UNPAID')
  const canEditCustomerOrWaiter = !lockedOwner && order.status !== 'CANCELLED' && order.status !== 'MERGED'
  // Once a WALLET payment has actually moved money, plain "Change customer" would silently
  // re-attribute the order without touching either wallet — the wrong customer stays charged
  // and the right one never gets billed. Route through reassign-payment instead in that case.
  const hasWalletPayment = order.payments.some((p) => p.paymentMethod === 'WALLET')
  const canReassignPayment = can(currentUser, 'PAYMENT_REASSIGN')
  const reassignCustomerOptions = customerOptions.filter((c) => c.id !== order.customerId)
  // "That drink was his": a manager moves some items of a paid wallet order to another customer.
  const canMoveToCustomer =
    can(currentUser, 'ORDER_MOVE_TO_CUSTOMER') &&
    order.status === 'CLOSED_PAID' &&
    !!order.customerId &&
    order.payments.length === 1 &&
    order.payments[0].paymentMethod === 'WALLET' &&
    withinMoveWindow(order) &&
    order.items.reduce((n, i) => n + Number(i.quantity), 0) > 1

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <Header
        title={order.table ? order.table.name : order.source.replace('_', ' ')}
        description={`Order #${order.id.slice(0, 8).toUpperCase()}`}
        action={
          <Button variant="ghost" size="sm" onClick={() => navigate('/pos/tables')}>
            <ArrowLeft className="mr-1.5 h-4 w-4" /> Back
          </Button>
        }
      />

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        {lockedOwner && (
          <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
            This is {lockedOwner}'s table. You can see it, but only {lockedOwner} or a supervisor can change it.
          </div>
        )}
        <div className="mb-4 flex items-center gap-2">
          <Badge variant={order.status === 'CLOSED_PAID' ? 'success' : order.status === 'CANCELLED' ? 'destructive' : 'default'}>
            {order.status.replace('_', ' ')}
          </Badge>
          {order.status === 'CLOSED_PAID' && (
            <Button variant="outline" size="sm" onClick={downloadReceipt}>
              <Download className="mr-1.5 h-4 w-4" /> Receipt
            </Button>
          )}
          {order.status === 'CLOSED_PAID' && can(currentUser, 'ORDER_VOID_DUPLICATE') && (
            <Button variant="ghost" size="sm" className="ml-auto text-destructive" onClick={() => setVoidDuplicateOpen(true)}>
              Void as duplicate
            </Button>
          )}
          {canAddItems && (
            <Button variant="outline" size="sm" className="ml-auto" onClick={() => setAddItemsOpen(true)}>
              <Plus className="mr-1.5 h-4 w-4" /> Add Items
            </Button>
          )}
        </div>

        {order.status === 'CANCELLED' && (order.cancelReason || order.cancelledBy) && (
          <div className="mb-4 rounded-xl border border-border p-3">
            <div className="text-sm font-medium text-foreground">
              Voided{order.cancelledBy ? ` by ${order.cancelledBy.firstName} ${order.cancelledBy.lastName}` : ''}
            </div>
            {order.cancelReason && <div className="text-xs text-muted-foreground">{order.cancelReason}</div>}
            {order.duplicateOfId && (
              <Link to={`/pos/orders/${order.duplicateOfId}`} className="text-xs font-medium text-primary hover:underline">
                Open the order that stands
              </Link>
            )}
          </div>
        )}

        {!!order.duplicates?.length && (
          <div className="mb-4 rounded-xl border border-border p-3">
            <div className="text-sm font-medium text-foreground">A duplicate of this order was voided</div>
            {order.duplicates.map((d) => (
              <Link key={d.id} to={`/pos/orders/${d.id}`} className="mr-3 text-xs font-medium text-primary hover:underline">
                #{d.id.slice(0, 8).toUpperCase()}
              </Link>
            ))}
          </div>
        )}

        {tableBills.length > 1 && (
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground">Bills on {order.table?.name ?? 'this table'}</span>
            {tableBills.map((b, index) => (
              <Link
                key={b.id}
                to={`/pos/orders/${b.id}`}
                aria-current={b.id === order.id ? 'page' : undefined}
                className={cn(
                  'flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-medium',
                  b.id === order.id ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-muted/70',
                )}
              >
                Bill {index + 1} · {formatCurrency(b.total)}
              </Link>
            ))}
            {isOpenStatus && can(currentUser, 'ORDER_MERGE_MOVE') && (
              <div className="flex w-full flex-wrap gap-2">
                {tableBills.map((b, index) =>
                  b.id === order.id ? null : (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setMergeBackBill({ id: b.id, label: `Bill ${index + 1}`, total: Number(b.total) })}
                      className="min-h-11 cursor-pointer rounded-full px-4 text-sm font-medium text-primary hover:bg-primary/5"
                    >
                      Merge Bill {index + 1} back in
                    </button>
                  ),
                )}
              </div>
            )}
          </div>
        )}

        {autoCloseWindowOpen && canEditCustomerOrWaiter && (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 p-3">
            <p className="text-sm text-foreground">
              Payment received. Add the customer within {Math.max(1, Math.ceil(autoCloseWindowLeftMs / 60_000))} min{loyaltyOn ? ' so they earn loyalty' : ''}.
            </p>
            <Button
              size="sm"
              onClick={() => {
                setSelectedCustomerId('')
                setCustomerModalOpen(true)
              }}
            >
              Add customer
            </Button>
          </div>
        )}

        <div className="mb-4 flex items-center justify-between rounded-xl border border-border p-3">
          <span className="text-sm font-medium text-foreground">
            {order.source}{order.table ? ` · ${order.table.name}` : ''}
          </span>
          {isOpenStatus && !heldToOwnTables && (
            <button
              type="button"
              onClick={() => {
                setSelectedSource(order.source)
                setSelectedSourceTableId(order.tableId ?? '')
                setSourceModalOpen(true)
              }}
              className="flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              <Pencil className="h-3.5 w-3.5" /> Change
            </button>
          )}
        </div>

        {order.customerId && (
          <MemberPanel
            customerId={order.customerId}
            orderId={id}
            canRedeem={isOpenStatus && Number(order.amountPaid) === 0}
            memberDiscountAmount={Number(order.memberDiscountAmount ?? 0)}
            onRedeemed={() => {
              queryClient.invalidateQueries({ queryKey: ['order', id] })
              queryClient.invalidateQueries({ queryKey: ['orders'] })
            }}
            onDiscountChanged={() => {
              queryClient.invalidateQueries({ queryKey: ['order', id] })
              queryClient.invalidateQueries({ queryKey: ['orders'] })
            }}
          />
        )}

        <div className="mb-4 flex items-center justify-between rounded-xl border border-border p-3">
          {order.customer ? (
            <div className="flex items-center gap-2">
              <Link to={`/pos/customers/${order.customer.id}`} className="text-sm font-medium text-foreground hover:underline">
                {order.customer.name}{order.customer.phone ? ` · ${order.customer.phone}` : ' · no number'}
              </Link>
              {order.customer.autoAddedAt && <AutoAddedBadge />}
            </div>
          ) : (
            <span className="text-sm text-muted-foreground">No customer attached</span>
          )}
          {hasWalletPayment
            ? (canReassignPayment || canMoveToCustomer) && (
                <div className="flex items-center gap-3">
                {canMoveToCustomer && (
                  <button
                    type="button"
                    onClick={() => setMoveToCustomerOpen(true)}
                    className="flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                  >
                    <ArrowRightLeft className="h-3.5 w-3.5" /> Move items
                  </button>
                )}
                {canReassignPayment && (
                <button
                  type="button"
                  onClick={() => {
                    setReassignCustomerId('')
                    setReassignReason('')
                    setReassignModalOpen(true)
                  }}
                  className="flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  <Pencil className="h-3.5 w-3.5" /> Reassign payment
                </button>
                )}
                </div>
              )
            : canEditCustomerOrWaiter && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCustomerId(order.customerId ?? '')
                    setCustomerModalOpen(true)
                  }}
                  className="flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  {order.customer ? <Pencil className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
                  {order.customer ? 'Change' : 'Attach'}
                </button>
              )}
        </div>

        {order.payments
          .flatMap((p) => p.walletTransactions ?? [])
          .map((t, index) =>
            t.approvedBy ? (
              <p key={index} className="mb-2 text-sm text-muted-foreground">
                Credit sale approved by <span className="font-medium text-foreground">{t.approvedBy.firstName} {t.approvedBy.lastName}</span>
              </p>
            ) : null,
          )}

        <div className="mb-4 flex items-center justify-between rounded-xl border border-border p-3">
          {order.waiter ? (
            <span className="text-sm font-medium text-foreground">{order.waiter.firstName} {order.waiter.lastName}</span>
          ) : (
            <span className="text-sm text-muted-foreground">
              No waiter assigned
              {order.createdBy && (
                <> · Placed by <span className="font-medium text-foreground">{order.createdBy.firstName} {order.createdBy.lastName}</span></>
              )}
            </span>
          )}
          {canEditCustomerOrWaiter && !heldToOwnTables && (
            <button
              type="button"
              onClick={() => {
                setSelectedWaiterId(order.waiterId ?? '')
                setWaiterModalOpen(true)
              }}
              className="flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              {order.waiter ? <Pencil className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
              {order.waiter ? 'Change' : 'Assign'}
            </button>
          )}
        </div>

        <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-border p-3">
          <div className="min-w-0">
            <span className="text-xs font-medium text-muted-foreground">Notes</span>
            {order.notes ? (
              <p className="mt-0.5 text-sm text-foreground">{order.notes}</p>
            ) : (
              <p className="mt-0.5 text-sm text-muted-foreground">No notes</p>
            )}
          </div>
          {canEditCustomerOrWaiter && (
            <button
              type="button"
              onClick={() => {
                setSelectedNotes(order.notes ?? '')
                setNotesModalOpen(true)
              }}
              className="flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              <Pencil className="h-3.5 w-3.5" /> {order.notes ? 'Edit' : 'Add'}
            </button>
          )}
        </div>

        {isOpenStatus && linesToMove.length > 0 && (
          <div className="sticky top-0 z-10 mb-3 flex items-center justify-between rounded-xl border border-border bg-muted px-4 py-2.5 shadow-[0px_12px_32px_rgba(0,55,176,0.08)]">
            <span className="text-sm font-medium text-foreground">{linesToMove.length} item{linesToMove.length === 1 ? '' : 's'} selected</span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSelectedItemIds(new Set())
                  setMoveQuantities({})
                }}
              >
                Cancel
              </Button>
              <Button variant="outline" size="sm" onClick={() => { setMoveMode('new'); setMoveTableId(order.tableId ?? ''); setMoveDestinationOrderId(''); setMoveModalOpen(true) }}>
                Move to Another Order
              </Button>
              <Button size="sm" isLoading={moveItems.isPending} onClick={() => moveItems.mutate({ mode: 'new' })}>
                Split to New Bill
              </Button>
            </div>
          </div>
        )}

        <div className="space-y-3">
          {order.items.map((item) => (
            <Card key={item.id} className="p-4">
              <CardContent className="p-0">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    {isOpenStatus && (
                      <input
                        type="checkbox"
                        checked={selectedItemIds.has(item.id)}
                        onChange={() => {
                          const wasSelected = selectedItemIds.has(item.id)
                          setSelectedItemIds((prev) => {
                            const next = new Set(prev)
                            if (wasSelected) next.delete(item.id)
                            else next.add(item.id)
                            return next
                          })
                          setMoveQuantities((prev) => {
                            const next = { ...prev }
                            if (wasSelected) delete next[item.id]
                            else next[item.id] = Number(item.quantity)
                            return next
                          })
                        }}
                        className="h-4 w-4 shrink-0 rounded border-border accent-primary"
                      />
                    )}
                    <div>
                      <div className="font-semibold text-foreground">
                        {isOpenStatus && item.status === 'PENDING' && !selectedItemIds.has(item.id) ? '' : `${item.quantity}x `}
                        {item.menuItem?.name ?? item.itemName}
                        {item.loyaltyRewardId && (
                          <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">Loyalty reward</span>
                        )}
                      </div>
                      {(item.notes || (isOpenStatus && item.status === 'PENDING')) && (
                        <div className="flex items-center gap-2">
                          {item.notes && <div className="text-xs text-muted-foreground">{item.notes}</div>}
                          {isOpenStatus && item.status === 'PENDING' && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingItemId(item.id)
                                setEditingItemNotes(item.notes ?? '')
                                setItemNotesModalOpen(true)
                              }}
                              className="text-xs font-medium text-primary hover:underline"
                            >
                              {item.notes ? 'Edit note' : 'Add note'}
                            </button>
                          )}
                        </div>
                      )}
                      {/* Hidden while the line is ticked: its − changes the order, and was taken for the "Move" − below. */}
                      {isOpenStatus && item.status === 'PENDING' && !selectedItemIds.has(item.id) && (
                        <div className="mt-1.5 flex items-center gap-3">
                          <button
                            type="button"
                            disabled={updateItemQuantity.isPending}
                            onClick={() => {
                              const quantity = Number(item.quantity) <= 1 ? 0 : Number(item.quantity) - 1
                              // The waiter's own wrong tap, inside the org's undo window: no questions asked.
                              // The server makes the same call, so a skewed clock just falls through to the modal.
                              if (canUndoItem(item)) {
                                updateItemQuantity.mutate({ itemId: item.id, quantity, undo: true })
                                return
                              }
                              // Already on a kitchen docket — a reduction is a partial void.
                              setReductionReason('')
                              setReductionApproverPin('')
                              setPendingReduction({ itemId: item.id, itemName: item.itemName, quantity })
                            }}
                            className="flex h-7 w-7 items-center justify-center rounded-full bg-muted font-bold text-foreground disabled:opacity-50"
                          >
                            −
                          </button>
                          <span className="w-5 text-center text-sm font-semibold text-foreground">{item.quantity}</span>
                          <button
                            type="button"
                            disabled={updateItemQuantity.isPending}
                            onClick={() => updateItemQuantity.mutate({ itemId: item.id, quantity: Number(item.quantity) + 1 })}
                            className="flex h-7 w-7 items-center justify-center rounded-full bg-muted font-bold text-foreground disabled:opacity-50"
                          >
                            +
                          </button>
                        </div>
                      )}
                      {selectedItemIds.has(item.id) && Number(item.quantity) > 1 && (
                        <div className="mt-1.5 flex items-center gap-2">
                          <span className="text-xs text-muted-foreground">Move</span>
                          <button
                            type="button"
                            onClick={() =>
                              setMoveQuantities((prev) => ({
                                ...prev,
                                [item.id]: Math.max(1, Math.min(prev[item.id] ?? Number(item.quantity), Number(item.quantity)) - 1),
                              }))
                            }
                            className="flex h-6 w-6 items-center justify-center rounded-full bg-muted text-xs font-bold text-foreground"
                          >
                            −
                          </button>
                          <span className="w-5 text-center text-xs font-semibold text-foreground">
                            {Math.min(moveQuantities[item.id] ?? Number(item.quantity), Number(item.quantity))}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setMoveQuantities((prev) => ({
                                ...prev,
                                [item.id]: Math.min(Number(item.quantity), (prev[item.id] ?? Number(item.quantity)) + 1),
                              }))
                            }
                            className="flex h-6 w-6 items-center justify-center rounded-full bg-muted text-xs font-bold text-foreground"
                          >
                            +
                          </button>
                          <span className="text-xs text-muted-foreground">of {item.quantity}</span>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="font-semibold text-foreground">{formatLineAmount(item)}</div>
                </div>
                {isOpenStatus && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {ITEM_STATUS_FLOW.map((s) => (
                      <button
                        key={s}
                        onClick={() => updateItemStatus.mutate({ itemId: item.id, status: s })}
                        // Served is final — the API rejects stepping back out of it.
                        disabled={item.status === 'SERVED'}
                        className={cn(
                          'min-h-11 rounded-full px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed',
                          item.status === s ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                          item.status === 'SERVED' && s !== 'SERVED' && 'opacity-40',
                        )}
                      >
                        {ITEM_STATUS_LABELS[s]}
                      </button>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>

        <Card className="mt-6 p-4">
          <CardContent className="space-y-2 p-0">
            <div className="flex justify-between text-sm text-muted-foreground">
              <span>Subtotal</span>
              <span>{formatCurrency(order.subtotal)}</span>
            </div>
            {order.discountAmount > 0 && (
              <div className="flex justify-between text-sm text-destructive">
                <span>Discount{order.discountType === 'PERCENTAGE' ? ` (${order.discountPercent}%)` : ''}</span>
                <span>−{formatCurrency(order.discountAmount)}</span>
              </div>
            )}
            {order.vatAmount > 0 || order.entertainmentTaxAmount > 0 ? (
              <>
                {order.vatAmount > 0 && (
                  <div className="flex justify-between text-sm text-muted-foreground">
                    <span>VAT</span>
                    <span>{formatCurrency(order.vatAmount)}</span>
                  </div>
                )}
                {order.entertainmentTaxAmount > 0 && (
                  <div className="flex justify-between text-sm text-muted-foreground">
                    <span>Entertainment Tax</span>
                    <span>{formatCurrency(order.entertainmentTaxAmount)}</span>
                  </div>
                )}
              </>
            ) : (
              order.taxAmount > 0 && (
                <div className="flex justify-between text-sm text-muted-foreground">
                  <span>Tax</span>
                  <span>{formatCurrency(order.taxAmount)}</span>
                </div>
              )
            )}
            {order.serviceChargeAmount > 0 && (
              <div className="flex justify-between text-sm text-muted-foreground">
                <span>Service Charge</span>
                <span>{formatCurrency(order.serviceChargeAmount)}</span>
              </div>
            )}
            <DeliveryRow
              orderId={order.id}
              fee={Number(order.deliveryFee ?? 0)}
              areaName={order.deliveryAreaName}
              editable={canAddItems && can(currentUser, 'ORDER_SELL') && Number(order.amountPaid) === 0}
              needsApproval={needsApproval}
            />
            <div className="flex justify-between text-lg font-bold text-foreground">
              <span>Total</span>
              <span>{formatCurrency(order.total)}</span>
            </div>
            {usdTotal(order.items) > 0 && (
              <div className="flex justify-between text-lg font-bold text-foreground">
                <span>US dollar total</span>
                <span>{formatUsd(usdTotal(order.items))}</span>
              </div>
            )}
          </CardContent>
        </Card>

        {isOpenStatus && (
          <div className="mt-4 flex gap-3">
            {canUndoWholeOrder(order, currentUser?.id, organization?.itemUndoWindowSeconds, now) && (
              <Button variant="outline" className="flex-1" isLoading={undoOrder.isPending} onClick={() => undoOrder.mutate()}>
                Undo Order
              </Button>
            )}
            {canVoid && (
              <Button variant="outline" className="flex-1" onClick={() => setVoidModalOpen(true)}>
                <X className="mr-1.5 h-4 w-4" /> Void Order
              </Button>
            )}
            {canAcceptPayment ? (
              <Button className="flex-1" onClick={() => setCloseModalOpen(true)}>
                Close & Pay
              </Button>
            ) : (
              <Button
                className="flex-1"
                onClick={() => markAwaitingPayment.mutate()}
                isLoading={markAwaitingPayment.isPending}
              >
                Mark Ready for Payment
              </Button>
            )}
          </div>
        )}

        {isOpenStatus && can(currentUser, 'ORDER_MERGE') && (
          <div className="mt-3">
            <Button variant="outline" className="w-full" onClick={() => setMergeModalOpen(true)}>
              Merge Another Order In
            </Button>
          </div>
        )}

        {(isOpenStatus || order.status === 'CLOSED_UNPAID' || order.status === 'CLOSED_PAID') && (
          <div className="mt-3">
            <Button
              variant="outline"
              className="w-full"
              onClick={() => printBillMutation.mutate()}
              isLoading={printBillMutation.isPending}
            >
              {order.status === 'CLOSED_PAID' ? 'Print Receipt' : 'Print Bill'}
            </Button>
          </div>
        )}

        {order.status === 'CLOSED_PAID' && (
          <div className="mt-3">
            <Button
              variant="outline"
              className="w-full"
              onClick={() => {
                setReceiptEmail(order.customer?.email ?? '')
                setEmailReceiptOpen(true)
              }}
            >
              Email Receipt
            </Button>
          </div>
        )}

        {order.status === 'CLOSED_PAID' && organization?.posMode === 'RETAIL' && can(currentUser, 'ORDER_RETURN') && (
          <OrderReturns order={order} needsApproval={needsApproval} />
        )}

        {(isOpenStatus || order.status === 'CLOSED_UNPAID') && (
          <div className="mt-3">
            <Button variant="outline" className="w-full" onClick={sendBillViaWhatsApp}>
              Send Bill via WhatsApp
            </Button>
          </div>
        )}

        {order.status === 'CLOSED_UNPAID' && (
          <div className="mt-4 flex gap-3">
            {canVoid && (
              <Button variant="outline" className="flex-1" onClick={() => setVoidModalOpen(true)}>
                <X className="mr-1.5 h-4 w-4" /> Void Order
              </Button>
            )}
            {canAcceptPayment && (
              <Button className="flex-1" onClick={() => setCloseModalOpen(true)}>
                Accept Payment
              </Button>
            )}
          </div>
        )}
      </div>

      <AddItemsModal
        isOpen={addItemsOpen}
        onClose={() => setAddItemsOpen(false)}
        onSubmit={(items, area) => addItems.mutate({ items, area })}
        offerDelivery={Number(order.deliveryFee ?? 0) === 0 && Number(order.amountPaid) === 0}
        isSubmitting={addItems.isPending}
      />

      <Modal isOpen={closeModalOpen} onClose={() => setCloseModalOpen(false)} title="Close Order">
        <div className="space-y-4">
          {canApplyDiscount && (
            <div className="flex items-center justify-between rounded-xl border border-border p-3">
              {order.discountAmount > 0 ? (
                <div>
                  <div className="text-sm font-medium text-foreground">
                    {order.discountType === 'PERCENTAGE' ? `${order.discountPercent}% off` : `${formatCurrency(order.discountAmount)} off`}
                  </div>
                  {order.discountReason && <div className="text-xs text-muted-foreground">{order.discountReason}</div>}
                </div>
              ) : (
                <span className="text-sm text-muted-foreground">No discount applied</span>
              )}
              <div className="flex gap-2">
                {order.discountAmount > 0 && (
                  <button
                    type="button"
                    onClick={() => applyDiscount.mutate({ discountType: order.discountType, value: 0, reason: 'Discount removed' })}
                    className="text-xs font-medium text-destructive hover:underline"
                  >
                    Remove
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setDiscountType(order.discountType)
                    setDiscountValue(order.discountAmount > 0 ? String(order.discountType === 'PERCENTAGE' ? order.discountPercent : order.discountAmount) : '')
                    setDiscountReason('')
                    setDiscountModalOpen(true)
                  }}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  {order.discountAmount > 0 ? 'Change' : 'Apply Discount'}
                </button>
              </div>
            </div>
          )}
          {!nothingToCollect && (moniepointSuggestions?.length ?? 0) > 0 && (
            <div className="rounded-xl bg-primary/5 p-3">
              <div className="text-sm font-semibold text-foreground">Moniepoint payment waiting</div>
              <p className="mt-1 text-xs text-muted-foreground">
                This came in on Moniepoint but wasn't matched to an order. If it's this guest's, use it here instead of
                recording the payment by hand.
              </p>
              <div className="mt-2 space-y-2">
                {moniepointSuggestions!.map((t) => {
                  const sender = t.senderMetadata?.customerName
                  return (
                    <div key={t.id} className="flex items-center justify-between gap-3 rounded-lg bg-background p-2">
                      <div className="min-w-0 text-sm">
                        <div className="font-semibold text-foreground">{formatCurrency(Number(t.amount))}</div>
                        <div className="truncate text-xs text-muted-foreground">
                          {t.source === 'CARD' ? 'Card' : 'Transfer'} at{' '}
                          {new Date(t.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          {sender ? ` from ${sender}` : ''}
                        </div>
                      </div>
                      <Button
                        className="shrink-0"
                        isLoading={applyMoniepointPayment.isPending && applyMoniepointPayment.variables === t.id}
                        disabled={applyMoniepointPayment.isPending || closeOrder.isPending}
                        onClick={() => applyMoniepointPayment.mutate(t.id)}
                      >
                        Use this payment
                      </Button>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
          {!alreadyPaid && (
            <>
          <div>
            <Label>Payment Method</Label>
            <div className="mt-1 flex flex-wrap gap-2">
              {paymentMethodOptions.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => setPaymentMethod(m.value)}
                  className={cn(
                    'shrink-0 cursor-pointer rounded-full px-4 py-2 text-sm font-medium',
                    paymentMethod === m.value ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                  )}
                >
                  {m.label}
                </button>
              ))}
            </div>
            {!paymentMethod && <p className="mt-1 text-xs text-muted-foreground">Choose how the customer paid.</p>}
          </div>
          {paymentMethod === 'PAYSTACK' && (
            <div>
              <Label>Customer Email</Label>
              <Input
                type="email"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder="customer@email.com"
              />
            </div>
          )}
          {paymentMethod === 'OTHER' && (
            <div>
              <Label>Specify Payment Method</Label>
              <Input
                value={otherPaymentNote}
                onChange={(e) => setOtherPaymentNote(e.target.value)}
                placeholder="e.g. Cheque, Gift card"
              />
            </div>
          )}
          {paymentMethod === 'WALLET' && (() => {
            const balanceAfter = walletBalance ? walletBalance.balance - paymentAmount : undefined
            const exceedsCredit = balanceAfter !== undefined && balanceAfter < -(walletBalance?.creditLimit ?? 0)
            return (
              <div className="rounded-xl border border-border p-3 text-sm">
                <div className="flex justify-between text-muted-foreground">
                  <span>Current balance</span>
                  <span className={cn('font-semibold', (walletBalance?.balance ?? 0) < 0 ? 'text-destructive' : 'text-foreground')}>
                    {walletBalance ? formatCurrency(walletBalance.balance) : '—'}
                  </span>
                </div>
                <div className="mt-1 flex justify-between text-muted-foreground">
                  <span>Balance after payment</span>
                  <span className={cn('font-semibold', balanceAfter !== undefined && balanceAfter < 0 ? 'text-destructive' : 'text-foreground')}>
                    {balanceAfter !== undefined ? formatCurrency(balanceAfter) : '—'}
                  </span>
                </div>
                {balanceAfter !== undefined && balanceAfter < 0 && (
                  <p className={cn('mt-2 text-xs', exceedsCredit ? 'text-destructive' : 'text-muted-foreground')}>
                    {exceedsCredit
                      ? `This exceeds the customer's approved credit limit of ${formatCurrency(walletBalance?.creditLimit ?? 0)}.`
                      : 'This will put the customer on account (approved credit).'}
                  </p>
                )}
                {needsCreditPin && (
                  <div className="mt-3">
                    <p className="mb-1 font-semibold text-foreground">{formatCurrency(onCredit)} on credit</p>
                    <ApproverPinField value={creditPin} onChange={setCreditPin} />
                  </div>
                )}
              </div>
            )
          })()}

          {paymentMethod !== 'PAYSTACK' && (
            <div>
              <Label>Bill Split</Label>
              <div className="mt-1 flex flex-wrap gap-2">
                {(
                  [
                    { value: 'full', label: 'Full Amount' },
                    { value: 'even', label: 'Split Evenly' },
                    { value: 'custom', label: 'Custom Amount' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => setSplitMode(m.value)}
                    className={cn(
                      'shrink-0 cursor-pointer rounded-full px-4 py-2 text-sm font-medium',
                      splitMode === m.value ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                    )}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              {splitMode === 'even' && (
                <div className="mt-2 flex items-center justify-between rounded-xl border border-border p-3">
                  <span className="text-sm text-muted-foreground">Number of ways</span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setEvenWays((w) => Math.max(2, w - 1))}
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-muted font-bold text-foreground"
                    >
                      −
                    </button>
                    <span className="w-6 text-center font-semibold text-foreground">{evenWays}</span>
                    <button
                      type="button"
                      onClick={() => setEvenWays((w) => w + 1)}
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-muted font-bold text-foreground"
                    >
                      +
                    </button>
                  </div>
                </div>
              )}
              {splitMode === 'custom' && (
                <Input
                  type="number"
                  step="0.01"
                  className="mt-2"
                  value={customAmount}
                  onChange={(e) => setCustomAmount(e.target.value)}
                  placeholder={`Up to ${formatCurrency(remainingBalance)}`}
                />
              )}
            </div>
          )}

            </>
          )}

          {nothingToPay && (
            <p className="text-sm text-muted-foreground">
              {usdTotal(order.items) > 0
                ? `There is no naira to pay on this order. Tarione takes no payment for the ${formatUsd(usdTotal(order.items))}; closing records it in your Sales Report.`
                : 'There is nothing to pay on this order. Closing it records the items as served; no payment is taken.'}
            </p>
          )}
          {alreadyPaid && (
            <p className="text-sm text-muted-foreground">
              This order is already paid. Close it once the guest has their food; no payment is taken.
            </p>
          )}
          <div className="rounded-xl bg-muted p-4 text-center">
            {amountPaidSoFar > 0 && (
              <div className="mb-2 flex justify-between border-b border-border pb-2 text-sm text-muted-foreground">
                <span>Already Paid</span>
                <span className="font-semibold text-foreground">{formatCurrency(amountPaidSoFar)}</span>
              </div>
            )}
            <div className="text-sm text-muted-foreground">
              {splitMode === 'full' ? 'Amount Due' : 'Amount Due Now'}
            </div>
            <div className="text-2xl font-bold text-foreground">
              {/* Dollars are owed on the whole bill, so a part payment shows naira only. */}
              {formatBillTotal(paymentAmount, splitMode === 'full' && !alreadyPaid ? usdTotal(order.items) : 0)}
            </div>
            {splitMode !== 'full' && paymentAmount < remainingBalance - 0.01 && (
              <div className="mt-1 text-xs text-muted-foreground">
                {formatCurrency(remainingBalance - paymentAmount)} will remain after this
              </div>
            )}
          </div>
          <Button
            className="w-full"
            isLoading={closeOrder.isPending}
            disabled={
              !nothingToCollect &&
              (!paymentMethod ||
              (paymentMethod === 'PAYSTACK' && !customerEmail) ||
              (paymentMethod === 'OTHER' && !otherPaymentNote.trim()) ||
              (needsCreditPin && !APPROVER_PIN.test(creditPin)) ||
              (paymentMethod === 'WALLET' &&
                !!walletBalance &&
                walletBalance.balance - paymentAmount < -walletBalance.creditLimit) ||
              (paymentMethod !== 'PAYSTACK' && (paymentAmount <= 0 || paymentAmount > remainingBalance + 0.01)))
            }
            onClick={() => closeOrder.mutate()}
          >
            {nothingToPay
              ? usdTotal(order.items) > 0
                ? 'Close Order'
                : 'Close Order (No Charge)'
              : alreadyPaid
              ? 'Close Order (Paid)'
              : paymentMethod === 'PAYSTACK'
              ? 'Generate Checkout Link'
              : paymentAmount >= remainingBalance - 0.01
                ? 'Confirm Payment & Close'
                : 'Record Payment'}
          </Button>
        </div>
      </Modal>

      <Modal isOpen={rewardEarned !== null} onClose={() => setRewardEarned(null)} title="Reward earned">
        <div className="space-y-4">
          <p className="text-sm">
            <span className="font-semibold">{order.customer?.name ?? 'The customer'}</span> has earned a reward. Let them know before they leave.
          </p>
          <ul className="space-y-1 text-sm font-medium">
            {rewardEarned?.rewards.map((r) => (
              <li key={r.ruleId}>
                {r.count} × {r.name}
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">Lifetime spend is now {formatCurrency(rewardEarned?.lifetimeSpend ?? 0)}.</p>
          <Button className="w-full" onClick={() => setRewardEarned(null)}>
            Done
          </Button>
        </div>
      </Modal>

      <Modal isOpen={customerModalOpen} onClose={() => setCustomerModalOpen(false)} title="Attach Customer">
        <div className="space-y-4">
          <div>
            <Label>Customer</Label>
            <SearchableSelect
              options={customerOptions}
              value={selectedCustomerId}
              onChange={setSelectedCustomerId}
              onSearchChange={setCustomerSearch}
              placeholder="Search customers"
            />
            <CustomerPhoneCapture
              customer={pickedCustomer ?? order.customer ?? null}
              source="PAY"
              orderId={id}
              onResolved={(c) => (attachReady ? setCustomer.mutate(c.id) : toast.error('Give a reason first'))}
            />
          </div>
          {paidGate && (
            <div className="space-y-3 rounded-xl border border-dashed border-border p-3">
              <p className="text-xs text-muted-foreground">
                This order is already paid. Changing the customer moves their loyalty spend, so it needs a reason
                {needsApproval ? " and a supervisor's PIN" : ''}, and can only be done on the day of the sale.
              </p>
              <div>
                <Label>Reason</Label>
                <Input value={attachReason} onChange={(e) => setAttachReason(e.target.value)} placeholder="e.g. Customer gave their number after paying" />
              </div>
              {needsApproval && (
                <div>
                  <Label>Supervisor PIN</Label>
                  <Input type="password" inputMode="numeric" value={attachPin} onChange={(e) => setAttachPin(e.target.value)} aria-label="Supervisor PIN" />
                </div>
              )}
            </div>
          )}
          <div className="flex gap-3">
            {order.customer && (
              <Button
                variant="outline"
                className="flex-1"
                disabled={!attachReady}
                isLoading={setCustomer.isPending}
                onClick={() => setCustomer.mutate(null)}
              >
                Clear
              </Button>
            )}
            <Button
              className="flex-1"
              disabled={!selectedCustomerId || !attachReady}
              isLoading={setCustomer.isPending}
              onClick={() => setCustomer.mutate(selectedCustomerId)}
            >
              Save
            </Button>
          </div>
        </div>
      </Modal>

      <VoidDuplicateModal
        order={order}
        isOpen={voidDuplicateOpen}
        onClose={() => setVoidDuplicateOpen(false)}
        onVoided={() => {
          setVoidDuplicateOpen(false)
          queryClient.invalidateQueries()
        }}
      />

      <Modal
        isOpen={reassignModalOpen}
        onClose={() => setReassignModalOpen(false)}
        title="Reassign Payment"
      >
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            This order was paid from <span className="font-medium text-foreground">{order.customer?.name}</span>'s
            wallet. Use this if the wrong customer was charged — they'll be refunded and the customer you pick below
            will be charged instead.
          </p>
          <div>
            <Label>Correct customer</Label>
            <SearchableSelect
              options={reassignCustomerOptions}
              value={reassignCustomerId}
              onChange={setReassignCustomerId}
              onSearchChange={setCustomerSearch}
              placeholder="Search customers"
            />
          </div>
          {reassignCustomerId && (
            <p className="text-sm">
              Wallet balance:{' '}
              <span className={cn('font-semibold', (reassignCustomerBalance?.balance ?? 0) < 0 ? 'text-destructive' : 'text-foreground')}>
                {reassignCustomerBalance ? formatCurrency(reassignCustomerBalance.balance) : '—'}
              </span>
            </p>
          )}
          <div>
            <Label>Reason (required)</Label>
            <Input
              value={reassignReason}
              onChange={(e) => setReassignReason(e.target.value)}
              placeholder="e.g. Wrong customer selected at checkout"
            />
          </div>
          {organization?.creditSaleApproval && needsApproval && (
            <div>
              <ApproverPinField value={reassignPin} onChange={setReassignPin} />
              <p className="text-xs text-muted-foreground">Only needed if this puts the customer into debt.</p>
            </div>
          )}
          <Button
            className="w-full"
            isLoading={reassignPayment.isPending}
            disabled={!reassignCustomerId || !reassignReason.trim()}
            onClick={() =>
              reassignPayment.mutate({
                toCustomerId: reassignCustomerId,
                reason: reassignReason.trim(),
                ...(reassignPin && { approverPin: reassignPin }),
              })
            }
          >
            Reassign Payment
          </Button>
        </div>
      </Modal>

      {canMoveToCustomer && (
        <MoveItemsToCustomerModal
          order={order}
          isOpen={moveToCustomerOpen}
          onClose={() => setMoveToCustomerOpen(false)}
          customerOptions={customerOptions}
          onCustomerSearch={setCustomerSearch}
          onMoved={(newOrder) => {
            setMoveToCustomerOpen(false)
            queryClient.invalidateQueries({ queryKey: ['order', id] })
            queryClient.invalidateQueries({ queryKey: ['orders'] })
            queryClient.invalidateQueries({ queryKey: ['customers'] })
            for (const customerId of [order.customerId, newOrder.customerId]) {
              queryClient.invalidateQueries({ queryKey: ['wallet-balance', customerId] })
              queryClient.invalidateQueries({ queryKey: ['wallet-transactions', customerId] })
            }
          }}
        />
      )}

      <Modal isOpen={waiterModalOpen} onClose={() => setWaiterModalOpen(false)} title="Assign Waiter">
        <div className="space-y-4">
          <div>
            <Label>Waiter</Label>
            <SearchableSelect
              options={waiterOptions}
              value={selectedWaiterId}
              onChange={setSelectedWaiterId}
              placeholder="Search waiters"
            />
          </div>
          <div className="flex gap-3">
            {order.waiter && (
              <Button
                variant="outline"
                className="flex-1"
                isLoading={setWaiter.isPending}
                onClick={() => setWaiter.mutate(null)}
              >
                Clear
              </Button>
            )}
            <Button
              className="flex-1"
              disabled={!selectedWaiterId}
              isLoading={setWaiter.isPending}
              onClick={() => setWaiter.mutate(selectedWaiterId)}
            >
              Save
            </Button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={notesModalOpen} onClose={() => setNotesModalOpen(false)} title="Order Notes">
        <div className="space-y-4">
          <div>
            <Label>Notes</Label>
            <Textarea
              value={selectedNotes}
              onChange={(e) => setSelectedNotes(e.target.value)}
              placeholder="Add a note for this order (e.g. birthday, allergy, special request)"
              className="mt-1 text-sm"
              rows={3}
            />
          </div>
          <div className="flex gap-3">
            {order.notes && (
              <Button
                variant="outline"
                className="flex-1"
                isLoading={setNotes.isPending}
                onClick={() => setNotes.mutate('')}
              >
                Clear
              </Button>
            )}
            <Button
              className="flex-1"
              isLoading={setNotes.isPending}
              onClick={() => setNotes.mutate(selectedNotes)}
            >
              Save
            </Button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={itemNotesModalOpen} onClose={() => setItemNotesModalOpen(false)} title="Item Note">
        <div className="space-y-4">
          <div>
            <Label>Note</Label>
            <Textarea
              value={editingItemNotes}
              onChange={(e) => setEditingItemNotes(e.target.value)}
              placeholder="e.g. boiled, no onions"
              className="mt-1 text-sm"
              rows={3}
            />
          </div>
          <div className="flex gap-3">
            {editingItemNotes && (
              <Button variant="outline" className="flex-1" onClick={() => setEditingItemNotes('')}>
                Clear
              </Button>
            )}
            <Button
              className="flex-1"
              isLoading={updateItemNotes.isPending}
              onClick={() => {
                const item = order.items.find((i) => i.id === editingItemId)
                if (!item) return
                updateItemNotes.mutate({ itemId: editingItemId, quantity: Number(item.quantity), notes: editingItemNotes })
              }}
            >
              Save
            </Button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={discountModalOpen} onClose={() => setDiscountModalOpen(false)} title="Apply Discount">
        <div className="space-y-4">
          <div>
            <Label>Discount Type</Label>
            <div className="mt-1 flex gap-2">
              {(
                [
                  { value: 'PERCENTAGE', label: 'Percentage' },
                  { value: 'FIXED', label: 'Fixed Amount' },
                  { value: 'TARGET_TOTAL', label: 'Final Total' },
                ] as const
              ).map((t) => (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => setDiscountType(t.value)}
                  className={cn(
                    'shrink-0 cursor-pointer rounded-full px-4 py-2 text-sm font-medium',
                    discountType === t.value ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <Label>
              {discountType === 'PERCENTAGE'
                ? 'Percentage (%)'
                : discountType === 'TARGET_TOTAL'
                  ? 'Final total the guest pays'
                  : `Amount off the subtotal (up to ${formatCurrency(order.subtotal)})`}
            </Label>
            <Input
              type="number"
              step="0.01"
              min="0"
              max={discountType === 'PERCENTAGE' ? 100 : discountType === 'FIXED' ? order.subtotal : undefined}
              value={discountValue}
              onChange={(e) => setDiscountValue(e.target.value)}
            />
            {discountType === 'TARGET_TOTAL' && (
              <div className="mt-2 rounded-xl bg-muted p-3 text-sm" aria-live="polite">
                {discountToTotal ? (
                  <div className="space-y-1">
                    <div className="flex justify-between text-muted-foreground">
                      <span>Subtotal</span>
                      <span>{formatCurrency(order.subtotal)}</span>
                    </div>
                    <div className="flex justify-between text-destructive">
                      <span>Discount</span>
                      <span>−{formatCurrency(discountToTotal.discount)}</span>
                    </div>
                    <div className="flex justify-between text-muted-foreground">
                      <span>VAT and service charge</span>
                      <span>{formatCurrency(discountToTotal.charges)}</span>
                    </div>
                    <div className="flex justify-between font-semibold text-foreground">
                      <span>Guest pays</span>
                      <span>{formatCurrency(discountToTotal.total)}</span>
                    </div>
                  </div>
                ) : (
                  <p className="text-muted-foreground">
                    Type the all-in amount the guest will pay, tax and service charge included. We work out the
                    discount so the bill comes to exactly that.
                  </p>
                )}
              </div>
            )}
          </div>
          <div>
            <Label>Reason (required)</Label>
            <Input
              value={discountReason}
              onChange={(e) => setDiscountReason(e.target.value)}
              placeholder="e.g. Loyalty customer, manager comp"
            />
          </div>
          {needsApproval && (
            <ApproverPinField value={discountApproverPin} onChange={setDiscountApproverPin} />
          )}
          <Button
            className="w-full"
            isLoading={applyDiscount.isPending}
            disabled={
              !discountValue ||
              Number(discountValue) < 0 ||
              (discountType === 'TARGET_TOTAL' && !discountToTotal) ||
              !discountReason.trim() ||
              (needsApproval && !PIN_PATTERN.test(discountApproverPin))
            }
            onClick={() =>
              applyDiscount.mutate({
                discountType,
                value: Number(discountValue),
                reason: discountReason.trim(),
                ...(needsApproval && { approverPin: discountApproverPin }),
              })
            }
          >
            Apply Discount
          </Button>
        </div>
      </Modal>

      <Modal
        isOpen={!!pendingReduction}
        onClose={() => setPendingReduction(null)}
        title={pendingReduction?.quantity === 0 ? 'Remove Item' : 'Reduce Item'}
      >
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            {pendingReduction?.quantity === 0
              ? `Remove ${pendingReduction?.itemName} from the order?`
              : `Reduce ${pendingReduction?.itemName} to ${pendingReduction?.quantity}?`}{' '}
            The kitchen has already been sent this item.
          </p>
          <div>
            <Label>Reason (required)</Label>
            <Input
              value={reductionReason}
              onChange={(e) => setReductionReason(e.target.value)}
              placeholder="e.g. Customer changed their mind, entered by mistake"
              maxLength={500}
            />
          </div>
          {needsApproval && <ApproverPinField value={reductionApproverPin} onChange={setReductionApproverPin} />}
          <Button
            variant="destructive"
            className="w-full"
            isLoading={updateItemQuantity.isPending}
            disabled={!reductionReason.trim() || (needsApproval && !PIN_PATTERN.test(reductionApproverPin))}
            onClick={() =>
              pendingReduction &&
              updateItemQuantity.mutate({
                ...pendingReduction,
                reason: reductionReason.trim(),
                ...(needsApproval && { approverPin: reductionApproverPin }),
              })
            }
          >
            {pendingReduction?.quantity === 0 ? 'Remove Item' : 'Reduce Item'}
          </Button>
        </div>
      </Modal>

      <Modal isOpen={voidModalOpen} onClose={() => setVoidModalOpen(false)} title="Void Order">
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Voiding cancels the whole order and frees its table. This can't be undone.
          </p>
          <div>
            <Label>Reason (required)</Label>
            <Input
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="e.g. Customer left, entered by mistake"
              maxLength={500}
            />
          </div>
          {needsApproval && <ApproverPinField value={voidApproverPin} onChange={setVoidApproverPin} />}
          <Button
            variant="destructive"
            className="w-full"
            isLoading={cancelOrder.isPending}
            disabled={!voidReason.trim() || (needsApproval && !PIN_PATTERN.test(voidApproverPin))}
            onClick={() =>
              cancelOrder.mutate({
                reason: voidReason.trim(),
                ...(needsApproval && { approverPin: voidApproverPin }),
              })
            }
          >
            Void Order
          </Button>
        </div>
      </Modal>

      <Modal isOpen={sourceModalOpen} onClose={() => setSourceModalOpen(false)} title="Change Order Type">
        <div className="space-y-4">
          <div>
            <Label>Order Type</Label>
            <div className="mt-1 flex flex-wrap gap-2">
              {sortedOrderTypes.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedSource(t.name)}
                  className={cn(
                    'shrink-0 cursor-pointer rounded-full px-4 py-2 text-sm font-medium',
                    selectedSource === t.name ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                  )}
                >
                  {t.name}
                </button>
              ))}
            </div>
          </div>
          {selectedSourceRequiresTable && (
            <div>
              <Label>Table</Label>
              <SearchableSelect
                options={availableTableOptions}
                value={selectedSourceTableId}
                onChange={setSelectedSourceTableId}
                placeholder="Search tables"
              />
            </div>
          )}
          <Button
            className="w-full"
            disabled={selectedSourceRequiresTable && !selectedSourceTableId}
            isLoading={setSource.isPending}
            onClick={() => setSource.mutate()}
          >
            Save
          </Button>
        </div>
      </Modal>

      <Modal isOpen={emailReceiptOpen} onClose={() => setEmailReceiptOpen(false)} title="Email Receipt">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            const email = receiptEmail.trim()
            if (email) emailReceiptMutation.mutate(email)
          }}
        >
          <p className="text-sm text-muted-foreground">
            Send the receipt for this order as a PDF. Check the address with the customer before sending.
          </p>
          <div>
            <Label htmlFor="receipt-email">Customer email</Label>
            <Input
              id="receipt-email"
              type="email"
              required
              autoFocus
              placeholder="name@example.com"
              value={receiptEmail}
              onChange={(e) => setReceiptEmail(e.target.value)}
            />
          </div>
          <div className="flex gap-3">
            <Button type="button" variant="outline" className="flex-1" onClick={() => setEmailReceiptOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" className="flex-1" isLoading={emailReceiptMutation.isPending} disabled={!receiptEmail.trim()}>
              Send
            </Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={!!mergeBackBill} onClose={() => setMergeBackBill(null)} title="Merge Bills Back Together">
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Everything on {mergeBackBill?.label} ({mergeBackBill ? formatCurrency(mergeBackBill.total) : ''}) moves onto this bill,
            and {mergeBackBill?.label} is closed. A bill with a payment, a discount or a delivery fee can't be merged
            until that is cleared.
          </p>
          <Button
            className="w-full"
            isLoading={mergeBack.isPending}
            onClick={() => mergeBackBill && mergeBack.mutate(mergeBackBill.id)}
          >
            Merge into this bill
          </Button>
        </div>
      </Modal>

      <Modal isOpen={mergeModalOpen} onClose={() => setMergeModalOpen(false)} title="Merge Another Order In">
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Pick another open, unpaid order to fold into this bill. Its items move here and it gets cancelled —
            table occupancy is unaffected either way.
          </p>
          {mergeableOrders.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No other open orders to merge.</p>
          ) : (
            <div className="max-h-80 space-y-2 overflow-y-auto">
              {mergeableOrders.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => mergeOrder.mutate(o.id)}
                  disabled={mergeOrder.isPending}
                  className="flex w-full items-center justify-between rounded-xl border border-border p-3 text-left hover:bg-muted/50 disabled:opacity-50"
                >
                  <div>
                    <div className="font-semibold text-foreground">{o.table?.name ?? o.source}</div>
                    <div className="text-xs text-muted-foreground">{o._count.items} item{o._count.items === 1 ? '' : 's'}</div>
                  </div>
                  <span className="font-semibold text-foreground">{formatCurrency(o.total)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </Modal>

      <Modal isOpen={moveModalOpen} onClose={() => setMoveModalOpen(false)} title="Move to Another Order">
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Moving {linesToMove.length} item{linesToMove.length === 1 ? '' : 's'} off this order
            {linesToMove.some((line) => line.quantity < Number(order.items.find((it) => it.id === line.itemId)?.quantity))
              ? ' (a partial quantity splits into the destination — the rest stays here)'
              : ''}
            . The rest of this order is untouched — if you move everything, this order is cancelled. To split this
            table's check into two bills, use "Split to New Bill" instead — it stays on this table.
          </p>
          <div className="flex flex-wrap gap-2">
            {(
              [
                { value: 'new', label: 'New Order' },
                { value: 'existing', label: 'Existing Order' },
              ] as const
            ).map((m) => (
              <button
                key={m.value}
                type="button"
                onClick={() => setMoveMode(m.value)}
                className={cn(
                  'shrink-0 cursor-pointer rounded-full px-4 py-2 text-sm font-medium',
                  moveMode === m.value ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                )}
              >
                {m.label}
              </button>
            ))}
          </div>

          {moveMode === 'new' ? (
            <div>
              <Label>Table (optional — defaults to this order's table)</Label>
              <SearchableSelect
                options={availableTableOptions}
                value={moveTableId}
                onChange={setMoveTableId}
                placeholder="Search tables"
              />
            </div>
          ) : mergeableOrders.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No other open orders to move items onto.</p>
          ) : (
            <div className="max-h-64 space-y-2 overflow-y-auto">
              {mergeableOrders.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => setMoveDestinationOrderId(o.id)}
                  className={cn(
                    'flex w-full items-center justify-between rounded-xl border p-3 text-left',
                    moveDestinationOrderId === o.id ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50',
                  )}
                >
                  <div>
                    <div className="font-semibold text-foreground">{o.table?.name ?? o.source}</div>
                    <div className="text-xs text-muted-foreground">{o._count.items} item{o._count.items === 1 ? '' : 's'}</div>
                  </div>
                  <span className="font-semibold text-foreground">{formatCurrency(o.total)}</span>
                </button>
              ))}
            </div>
          )}

          <Button
            className="w-full"
            isLoading={moveItems.isPending}
            disabled={moveMode === 'existing' && !moveDestinationOrderId}
            onClick={() => moveItems.mutate({ mode: moveMode, tableId: moveTableId, destinationOrderId: moveDestinationOrderId })}
          >
            Move Items
          </Button>
        </div>
      </Modal>
    </div>
  )
}


/** Is this line the user's own, and still inside the org's undo window? The server makes the same call. */
function canUndoWholeOrder(
  order: {
    createdById: string
    createdAt: string
    amountPaid: number | string
    status: string
    items: Array<{ addedById?: string | null; status: string }>
  },
  userId: string | undefined,
  windowSeconds: number | undefined,
  now: number,
) {
  const windowMs = (windowSeconds ?? 0) * 1000
  return (
    windowMs > 0 &&
    !!userId &&
    order.createdById === userId &&
    ['OPEN', 'IN_KITCHEN', 'READY'].includes(order.status) &&
    Number(order.amountPaid) === 0 &&
    order.items.length > 0 &&
    order.items.every((i) => i.status === 'PENDING' && i.addedById === userId) &&
    now - new Date(order.createdAt).getTime() < windowMs - 2000
  )
}

function isInUndoWindow(
  item: { addedById?: string | null; createdAt?: string },
  userId: string | undefined,
  windowSeconds: number | undefined,
) {
  const windowMs = (windowSeconds ?? 0) * 1000
  if (windowMs <= 0 || !userId || item.addedById !== userId || !item.createdAt) return false
  // A couple of seconds shy of the server's window, so we never promise an undo it then refuses.
  return Date.now() - new Date(item.createdAt).getTime() < windowMs - 2000
}

export function OrderDetailPage() {
  const { id } = useParams<{ id: string }>()
  if (!id) return null
  if (id.startsWith(LOCAL_ORDER_PREFIX)) {
    return <PendingOrderView localOrderId={id} />
  }
  return <SyncedOrderView id={id} />
}

const PIN_PATTERN = /^\d{4}$/

// The supervisor/manager types their own PIN on the cashier's screen to authorise a void/discount.
