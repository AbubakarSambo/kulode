import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { Minus, Plus, ArrowLeft, UserPlus, X, Search, ChevronDown } from 'lucide-react'
import { Header } from '@/components/layout'
import { Button, Card, CardContent, Label, Input, Textarea, SearchableSelect } from '@/components/ui'
import { CustomerPhoneCapture } from '@/components/pos/CustomerPhoneCapture'
import { MemberPanel } from '@/components/pos/MemberPanel'
import { customerSaveError } from '@/lib/phoneErrors'
import { Modal } from '@/components/shared/Modal'
import { BottomSheet } from '@/components/shared/BottomSheet'
import { menuCategoriesApi, menuItemsApi, ordersApi, customersApi, tablesApi, organizationsApi, orderTypesApi } from '@/api'
import type { ReceiptData } from '@/api/orders'
import { deliveryAreasApi } from '@/api/deliveryAreas'
import { DeliveryTiles } from '@/components/pos/DeliveryTiles'
import { formatCurrency, cn } from '@/lib/utils'
import { formatItemPrice, formatUsd, usdTotal } from '@/lib/usd'
import { printBillPreview } from '@/lib/sendBill'
import { posthog } from '@/lib/posthog'
import { useAuthStore } from '@/stores/auth'
import type { MenuItem, OrderSource } from '@/types'

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100
}

const customerSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  phone: z.string().optional(),
  email: z.string().email('Invalid email').optional().or(z.literal('')),
  notes: z.string().optional(),
})
type CustomerFormData = z.infer<typeof customerSchema>

const tableSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  section: z.string().optional(),
  capacity: z.string().optional(),
})
type TableFormData = z.infer<typeof tableSchema>

interface CartLine {
  menuItemId: string
  name: string
  price: number
  usdUnitPrice?: number
  quantity: number
  notes?: string
}

export function OrderTakingPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const tableId = searchParams.get('tableId') || undefined
  const initialSource = (searchParams.get('source') as OrderSource) || undefined

  const queryClient = useQueryClient()
  // Fresh, not the auth store's login-time snapshot — an admin can flip these settings mid-shift
  // and a waiter already logged in should see it reflected without having to re-authenticate.
  const { data: organization } = useQuery({
    queryKey: ['organization'],
    queryFn: () => organizationsApi.getCurrent(),
    staleTime: 0,
    refetchOnMount: 'always',
  })
  const vatEnabled = !!organization?.vatEnabled
  // Rates come back from the API as numeric-looking strings (Prisma Decimal serializes to string
  // over JSON) — coerced here so downstream .toFixed() calls (e.g. in the print receipt) don't
  // throw "toFixed is not a function" on what's actually still a string.
  const vatRate = Number(organization?.taxRate ?? 0)
  const entertainmentTaxEnabled = !!organization?.entertainmentTaxEnabled
  const entertainmentTaxRate = Number(organization?.entertainmentTaxRate ?? 0)
  const serviceChargeEnabled = !!organization?.serviceChargeEnabled
  const serviceChargeRate = Number(organization?.serviceChargeRate ?? 0)

  // Draft persistence — lets a cashier navigate away mid-order (e.g. to check Tables) and come
  // back to find the cart exactly as they left it. Scoped per org+table (or "new" when this page
  // wasn't opened for a specific table) so drafts for different tables don't clobber each other.
  // The whole app blocks rendering until auth hydration completes (see App.tsx's `_hasHydrated`
  // check), so `authUser` — and therefore this key — is already available on the very first
  // render, which is what makes restoring via lazy useState initializers below safe.
  const authUser = useAuthStore((s) => s.user)
  const draftKey = authUser ? `pos-draft:${authUser.organizationId}:${tableId ?? 'new'}` : null
  const initialDraft = useMemo(() => {
    if (!draftKey) return null
    try {
      const raw = localStorage.getItem(draftKey)
      if (!raw) return null
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed?.cart) && parsed.cart.length > 0 ? parsed : null
    } catch {
      return null // corrupt or inaccessible storage (e.g. private browsing) — just start fresh
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only ever needs to be read once, at mount, for whatever key this instance opened with
  }, [])

  const [applyVat, setApplyVat] = useState(() => (typeof initialDraft?.applyVat === 'boolean' ? initialDraft.applyVat : true))
  const [applyEntertainmentTax, setApplyEntertainmentTax] = useState(() =>
    typeof initialDraft?.applyEntertainmentTax === 'boolean' ? initialDraft.applyEntertainmentTax : true,
  )
  const [applyServiceCharge, setApplyServiceCharge] = useState(() =>
    typeof initialDraft?.applyServiceCharge === 'boolean' ? initialDraft.applyServiceCharge : true,
  )
  // Empty until resolved below — no hardcoded "Dine In" fallback, since an org can rename
  // whichever order type actually requires a table.
  const [source, setSource] = useState<OrderSource>(() =>
    typeof initialDraft?.source === 'string' ? initialDraft.source : (initialSource ?? ''),
  )
  const [activeCategory, setActiveCategory] = useState<string | 'all'>('all')
  const [search, setSearch] = useState('')
  const [cart, setCart] = useState<CartLine[]>(() => initialDraft?.cart ?? [])
  const [customerId, setCustomerId] = useState(() => (typeof initialDraft?.customerId === 'string' ? initialDraft.customerId : ''))
  const [newCustomerOpen, setNewCustomerOpen] = useState(false)
  const [selectedTableId, setSelectedTableId] = useState(() =>
    typeof initialDraft?.selectedTableId === 'string' ? initialDraft.selectedTableId : '',
  )
  const [deliveryAreaId, setDeliveryAreaId] = useState(() => (typeof initialDraft?.deliveryAreaId === 'string' ? initialDraft.deliveryAreaId : ''))
  const [orderNotes, setOrderNotes] = useState(() => (typeof initialDraft?.orderNotes === 'string' ? initialDraft.orderNotes : ''))
  const [assignmentsOpen, setAssignmentsOpen] = useState(false)
  const [newTableOpen, setNewTableOpen] = useState(false)

  // Side effect only (a toast, not state) — fine inside an effect. Empty deps: announce once, for
  // whatever `initialDraft` this instance mounted with.
  useEffect(() => {
    if (initialDraft) toast.message('Restored your unsent order')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!draftKey) return
    try {
      if (cart.length === 0) {
        localStorage.removeItem(draftKey)
      } else {
        localStorage.setItem(
          draftKey,
          JSON.stringify({
            cart,
            customerId,
            orderNotes,
            selectedTableId,
            source,
            applyVat,
            applyEntertainmentTax,
            applyServiceCharge,
            deliveryAreaId,
          }),
        )
      }
    } catch {
      // Storage unavailable (private browsing, quota) — draft just won't persist this time.
    }
  }, [draftKey, cart, customerId, orderNotes, selectedTableId, source, applyVat, applyEntertainmentTax, applyServiceCharge, deliveryAreaId])

  const { data: tables } = useQuery({
    queryKey: ['restaurant-tables'],
    queryFn: () => tablesApi.list(),
  })
  const availableTables = useMemo(() => (tables ?? []).filter((t) => t.status === 'AVAILABLE'), [tables])
  const tappedTable = useMemo(() => (tables ?? []).find((t) => t.id === tableId), [tables, tableId])
  // Set on the Tables page (see TablesFloorPage's "Order Type" field / bulk "set order type for
  // this section") — an explicit, unambiguous answer to "what order type is this table", so
  // tapping it can skip the guess-and-maybe-ask-again flow below entirely.
  const tableOrderTypeName = tappedTable?.orderType?.name
  // Only meaningful once we know the answer: with a tableId, that means the tables list has
  // loaded (so tappedTable/tableOrderTypeName reflect the real table, not "not found yet").
  const tableLookupReady = !tableId || !!tables

  const { data: orderTypes } = useQuery({ queryKey: ['order-types'], queryFn: () => orderTypesApi.list() })
  const sortedOrderTypes = useMemo(() => (orderTypes ?? []).slice().sort((a, b) => a.sortOrder - b.sortOrder), [orderTypes])
  // No explicit source came from a query param or a restored draft — prefer the tapped table's own
  // order type mapping when it has one; otherwise resolve this org's actual table-requiring type
  // once it loads (matches the backend's own fallback in orders.service.ts), rather than assuming
  // it's still literally named "Dine In".
  useEffect(() => {
    if (source || sortedOrderTypes.length === 0 || !tableLookupReady) return
    if (tableOrderTypeName) {
      setSource(tableOrderTypeName)
      return
    }
    const tableType = sortedOrderTypes.find((t) => t.requiresTable)
    setSource((tableType ?? sortedOrderTypes[0]).name)
  }, [sortedOrderTypes, source, tableOrderTypeName, tableLookupReady])
  const sourceRequiresTable = sortedOrderTypes.find((t) => t.name === source)?.requiresTable ?? false
  const effectiveTableId = tableId ?? (sourceRequiresTable ? selectedTableId || undefined : undefined)
  const tableRequiringTypes = useMemo(() => sortedOrderTypes.filter((t) => t.requiresTable), [sortedOrderTypes])
  // Tapping a table only implies a single, unambiguous type when exactly one active type requires
  // a table (the common case). An org with several table-requiring types (e.g. Dine In, Takeaway,
  // and Delivery all marked "requires a table") can't be defaulted correctly by sort order alone —
  // show the picker so staff can correct it, scoped to just the table-requiring types since a type
  // that doesn't require a table would be misleading here (the table stays attached regardless).
  // A table with its own explicit order type mapping skips this ambiguity altogether — it's locked
  // in, no picker needed.
  const orderTypePickerOptions = tableId ? tableRequiringTypes : sortedOrderTypes
  const showOrderTypePicker = !tableId ? true : !tableOrderTypeName && tableRequiringTypes.length > 1

  const { data: categories } = useQuery({ queryKey: ['menu-categories'], queryFn: () => menuCategoriesApi.list() })
  const { data: items } = useQuery({ queryKey: ['menu-items'], queryFn: () => menuItemsApi.list() })
  const [customerSearch, setCustomerSearch] = useState('')
  const [debouncedCustomerSearch, setDebouncedCustomerSearch] = useState('')
  useEffect(() => {
    const handler = setTimeout(() => setDebouncedCustomerSearch(customerSearch), 300)
    return () => clearTimeout(handler)
  }, [customerSearch])
  // Only the 100 most-recently-created customers load by default — once a search is typed, this
  // hits the server instead so it's not limited to searching within that initial batch (e.g. an
  // org with thousands of customers imported at once would otherwise never find older ones here).
  const { data: customersPage } = useQuery({
    queryKey: ['customers', { limit: 100, search: debouncedCustomerSearch || undefined }],
    queryFn: () => customersApi.list({ limit: 100, search: debouncedCustomerSearch || undefined }),
  })
  const customerOptions = useMemo(
    () => (customersPage?.data ?? []).map((c) => ({ id: c.id, label: c.phone ? `${c.name} (${c.phone})` : c.name })),
    [customersPage],
  )
  // Pins the selected customer so it survives the search-scoped `customerOptions`/`customersPage`
  // list changing underneath it (e.g. the debounced search resets to the default "recent 100"
  // page right after selection, which can drop a customer that was only found by searching).
  const [pinnedCustomer, setPinnedCustomer] = useState<{ id: string; name: string; phone?: string | null; isMember?: boolean } | null>(null)
  const handleSelectCustomer = (id: string) => {
    setCustomerId(id)
    const found = customersPage?.data.find((c) => c.id === id)
    setPinnedCustomer(found ? { id: found.id, name: found.name, phone: found.phone, isMember: found.isMember } : null)
  }
  const customerOptionsWithSelected = useMemo(() => {
    if (!pinnedCustomer || customerOptions.some((c) => c.id === pinnedCustomer.id)) return customerOptions
    return [
      { id: pinnedCustomer.id, label: pinnedCustomer.phone ? `${pinnedCustomer.name} (${pinnedCustomer.phone})` : pinnedCustomer.name },
      ...customerOptions,
    ]
  }, [customerOptions, pinnedCustomer])
  const selectedCustomerLabel = useMemo(
    () => customerOptionsWithSelected.find((c) => c.id === customerId)?.label,
    [customerOptionsWithSelected, customerId],
  )
  const tableOptions = useMemo(
    () => availableTables.map((t) => ({ id: t.id, label: t.name + (t.section ? ` — ${t.section}` : '') })),
    [availableTables],
  )
  const selectedTableLabel = useMemo(
    () => tableOptions.find((t) => t.id === selectedTableId)?.label,
    [tableOptions, selectedTableId],
  )
  const showTablePicker = !tableId && sourceRequiresTable

  const customerForm = useForm<CustomerFormData>({ resolver: zodResolver(customerSchema) })
  const createCustomer = useMutation({
    mutationFn: (data: CustomerFormData) =>
      customersApi.create({ ...data, phone: data.phone || undefined, email: data.email || undefined }),
    onSuccess: (customer) => {
      queryClient.invalidateQueries({ queryKey: ['customers'] })
      setCustomerId(customer.id)
      setNewCustomerOpen(false)
      customerForm.reset()
      toast.success('Customer added')
    },
    onError: (err: unknown) => {
      const { message, code, existingCustomerId, existingCustomerName } = customerSaveError(err, 'Failed to add customer')
      if (code === 'PHONE_EXISTS' && existingCustomerId) {
        // Mid-order, so don't navigate away: offer to put that customer on this order instead.
        toast.error('Customer already exists', {
          description: 'That number is already saved.',
          action: {
            label: `Use ${existingCustomerName ?? 'them'}`,
            onClick: () => {
              setCustomerId(existingCustomerId)
              setPinnedCustomer({ id: existingCustomerId, name: existingCustomerName ?? 'Customer', phone: null })
              setNewCustomerOpen(false)
            },
          },
        })
      } else {
        toast.error(message)
      }
    },
  })

  const tableForm = useForm<TableFormData>({ resolver: zodResolver(tableSchema) })
  const createTable = useMutation({
    mutationFn: (data: TableFormData) =>
      tablesApi.create({
        name: data.name,
        section: data.section || undefined,
        capacity: data.capacity ? Number(data.capacity) : undefined,
      }),
    onSuccess: (table) => {
      queryClient.invalidateQueries({ queryKey: ['restaurant-tables'] })
      setSelectedTableId(table.id)
      setNewTableOpen(false)
      tableForm.reset()
      toast.success('Table added')
    },
    onError: (err: unknown) => {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(message || 'Failed to add table')
    },
  })

  const visibleItems = useMemo(() => {
    if (!items) return []
    const available = items.filter((i) => i.isAvailable)
    const byCategory =
      activeCategory === 'all' ? available : available.filter((i) => i.categories.some((c) => c.id === activeCategory))
    const query = search.trim().toLowerCase()
    return query ? byCategory.filter((i) => i.name.toLowerCase().includes(query)) : byCategory
  }, [items, activeCategory, search])

  const subtotal = cart.reduce((sum, line) => sum + line.price * line.quantity, 0)
  const usd = usdTotal(cart)
  const vatAmount = vatEnabled && applyVat ? roundCurrency(subtotal * (vatRate / 100)) : 0
  const entertainmentTaxAmount =
    entertainmentTaxEnabled && applyEntertainmentTax ? roundCurrency(subtotal * (entertainmentTaxRate / 100)) : 0
  const serviceChargeAmount =
    serviceChargeEnabled && applyServiceCharge ? roundCurrency(subtotal * (serviceChargeRate / 100)) : 0
  const { data: deliveryAreas } = useQuery({ queryKey: ['delivery-areas'], queryFn: deliveryAreasApi.list })
  const deliveryArea = deliveryAreas?.find((a) => a.id === deliveryAreaId)
  const areaTiles =
    activeCategory === 'all' || activeCategory === 'delivery'
      ? (deliveryAreas ?? []).filter((a) => `${a.name} delivery`.toLowerCase().includes(search.trim().toLowerCase()))
      : []
  // A "Delivery" menu category left empty by the move to areas would sit beside the Delivery tab.
  const shownCategories = categories?.filter(
    (c) => !(deliveryAreas?.length && /^deliver/i.test(c.name) && !items?.some((i) => i.isAvailable && i.categories.some((x) => x.id === c.id))),
  )
  const deliveryFee = deliveryArea?.price ?? 0
  const total = subtotal + vatAmount + entertainmentTaxAmount + serviceChargeAmount + deliveryFee

  const effectiveTableName = useMemo(
    () => tables?.find((t) => t.id === effectiveTableId)?.name ?? null,
    [tables, effectiveTableId],
  )
  const selectedCustomer =
    customersPage?.data.find((c) => c.id === customerId) ?? (pinnedCustomer?.id === customerId ? pinnedCustomer : undefined)

  const handlePrintPreview = () => {
    if (!organization) return
    const receipt: ReceiptData = {
      receiptNumber: 'PREVIEW',
      createdAt: new Date().toISOString(),
      closedAt: null,
      source,
      table: effectiveTableName ? { name: effectiveTableName } : null,
      customer: selectedCustomer ? { name: selectedCustomer.name, phone: selectedCustomer.phone ?? null } : null,
      waiter: authUser ? { firstName: authUser.firstName, lastName: authUser.lastName } : null,
      items: cart.map((l) => ({ name: l.name, quantity: l.quantity, unitPrice: l.price, amount: l.price * l.quantity, usdUnitPrice: l.usdUnitPrice, notes: l.notes })),
      subtotal,
      taxAmount: vatAmount + entertainmentTaxAmount + serviceChargeAmount,
      total,
      amountPaid: 0,
      discountType: 'FIXED',
      discountPercent: 0,
      discountAmount: 0,
      vatApplied: vatEnabled && applyVat,
      vatRate,
      vatAmount,
      entertainmentTaxApplied: entertainmentTaxEnabled && applyEntertainmentTax,
      entertainmentTaxRate,
      entertainmentTaxAmount,
      serviceChargeApplied: serviceChargeEnabled && applyServiceCharge,
      serviceChargeRate,
      serviceChargeAmount,
      deliveryFee,
      deliveryAreaName: deliveryArea?.name,
      payments: [],
      organization: {
        name: organization.name,
        email: organization.email,
        phone: organization.phone,
        address: organization.address,
        currency: organization.currency,
        receiptBankName: organization.receiptBankName,
        receiptBankAccountNumber: organization.receiptBankAccountNumber,
        receiptBankAccountName: organization.receiptBankAccountName,
        receiptFooterMessage: organization.receiptFooterMessage,
      },
    }
    void printBillPreview(receipt)
  }

  const addToCart = ({ id: menuItemId, name, price, usdPrice }: MenuItem) => {
    setCart((prev) => {
      const existing = prev.find((l) => l.menuItemId === menuItemId)
      if (existing) {
        return prev.map((l) => (l.menuItemId === menuItemId ? { ...l, quantity: l.quantity + 1 } : l))
      }
      return [{ menuItemId, name, price, ...(usdPrice != null && { usdUnitPrice: Number(usdPrice) }), quantity: 1 }, ...prev]
    })
  }

  const updateQuantity = (menuItemId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((l) => (l.menuItemId === menuItemId ? { ...l, quantity: l.quantity + delta } : l))
        .filter((l) => l.quantity > 0),
    )
  }

  const updateLineNotes = (menuItemId: string, notes: string) => {
    setCart((prev) => prev.map((l) => (l.menuItemId === menuItemId ? { ...l, notes } : l)))
  }

  const createOrder = useMutation({
    mutationFn: () =>
      ordersApi.create({
        tableId: effectiveTableId,
        customerId: customerId || undefined,
        source,
        items: cart.map((l) => ({ menuItemId: l.menuItemId, quantity: l.quantity, notes: l.notes || undefined })),
        notes: orderNotes || undefined,
        applyVat,
        applyEntertainmentTax,
        applyServiceCharge,
        deliveryAreaId: deliveryArea?.id,
      }),
    onSuccess: (result) => {
      if (draftKey) {
        try {
          localStorage.removeItem(draftKey)
        } catch {
          // ignore
        }
      }
      posthog.capture('pos_order_created', {
        source,
        item_count: cart.reduce((n, l) => n + l.quantity, 0),
        line_count: cart.length,
        has_table: !!effectiveTableId,
        has_customer: !!customerId,
        has_delivery: !!deliveryArea,
        offline: '__offlinePending' in result,
      })
      if ('__offlinePending' in result) {
        toast.success('No connection — order saved and will sync automatically', { duration: 4000 })
        navigate(`/pos/orders/${result.localOrderId}`)
        return
      }
      toast.success('Order sent')
      if (customerId) queryClient.invalidateQueries({ queryKey: ['customers'] })
      queryClient.invalidateQueries({ queryKey: ['orders'] })
      navigate(`/pos/orders/${result.id}`)
    },
    onError: (err: unknown) => {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      posthog.capture('pos_order_create_failed', {
        source,
        status: (err as { response?: { status?: number } })?.response?.status,
      })
      toast.error(message || 'Failed to create order')
    },
  })

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <Header
        title={tableId || !source ? 'New Order' : `New ${source} Order`}
        description={tableId ? undefined : 'Select order type and add items'}
        action={
          tableId ? (
            <Button variant="ghost" size="sm" onClick={() => navigate(-1)}>
              <ArrowLeft className="mr-1.5 h-4 w-4" /> Back
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-1 flex-col overflow-hidden lg:flex-row">
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {showOrderTypePicker && (
            <div className="mb-4">
              <Label>Order Type</Label>
              <div className="mt-1 flex gap-2 overflow-x-auto pb-1">
                {orderTypePickerOptions.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => {
                      setSource(t.name)
                      setSelectedTableId('')
                    }}
                    className={cn(
                      'shrink-0 cursor-pointer rounded-full px-4 py-2 text-sm font-medium',
                      source === t.name ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                    )}
                  >
                    {t.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="relative mb-4">
            <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search menu items..."
              className="pl-11"
            />
          </div>

          <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
            <button
              onClick={() => setActiveCategory('all')}
              className={cn(
                'shrink-0 cursor-pointer rounded-full px-4 py-2 text-sm font-medium',
                activeCategory === 'all' ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
              )}
            >
              All
            </button>
            {shownCategories?.map((cat) => (
              <button
                key={cat.id}
                onClick={() => setActiveCategory(cat.id)}
                className={cn(
                  'shrink-0 cursor-pointer rounded-full px-4 py-2 text-sm font-medium',
                  activeCategory === cat.id ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                )}
              >
                {cat.name}
              </button>
            ))}
            {!!deliveryAreas?.length && (
              <button
                onClick={() => setActiveCategory('delivery')}
                className={cn(
                  'shrink-0 cursor-pointer rounded-full px-4 py-2 text-sm font-medium',
                  activeCategory === 'delivery' ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                )}
              >
                Delivery
              </button>
            )}
          </div>

          {visibleItems.length === 0 && areaTiles.length === 0 && (
            <p className="py-8 text-center text-sm text-muted-foreground">No menu items match your search.</p>
          )}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {visibleItems.map((item) => (
              <button
                key={item.id}
                onClick={() => addToCart(item)}
                className="cursor-pointer rounded-2xl border border-border bg-card p-4 text-left shadow-[0px_12px_32px_rgba(0,55,176,0.08)] transition-all active:scale-95"
              >
                <div className="font-semibold text-foreground">{item.name}</div>
                <div className="mt-1 text-sm font-bold text-primary">{formatItemPrice(item.price, item.usdPrice)}</div>
              </button>
            ))}
            <DeliveryTiles
              areas={areaTiles}
              selectedId={deliveryArea?.id}
              onToggle={(a) => setDeliveryAreaId(a.id === deliveryAreaId ? '' : a.id)}
              className="rounded-2xl p-4"
            />
          </div>
        </div>

        <div className="flex max-h-[55vh] w-full flex-col overflow-hidden border-t border-border bg-card lg:max-h-none lg:w-96 lg:border-l lg:border-t-0">
          {/* Only this part scrolls: the Print / Send Order row below stays pinned, so on a small
              tablet the buttons are never pushed off the bottom of the summary. */}
          <div className="min-h-0 flex-1 overflow-y-auto p-4 pb-2 sm:p-6 sm:pb-2">
          <h2 className="mb-3 text-sm font-semibold text-muted-foreground">Order Summary</h2>
          <div className="space-y-3">
            {cart.length === 0 && <p className="text-sm text-muted-foreground">No items added yet</p>}
            {cart.map((line) => (
              <div key={line.menuItemId} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-foreground">{line.name}</div>
                    <div className="text-xs text-muted-foreground">{formatItemPrice(line.price, line.usdUnitPrice)}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => updateQuantity(line.menuItemId, -1)}
                      className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="w-5 text-center text-sm font-semibold">{line.quantity}</span>
                    <button
                      onClick={() => updateQuantity(line.menuItemId, 1)}
                      className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <Input
                  value={line.notes ?? ''}
                  onChange={(e) => updateLineNotes(line.menuItemId, e.target.value)}
                  placeholder="Add a note (e.g. no onions)"
                  className="h-8 text-xs"
                />
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setAssignmentsOpen(true)}
            className="mt-2 flex w-full items-center justify-between gap-2 rounded-xl border border-border bg-muted/50 px-3 py-2.5 text-left"
          >
            <div className="min-w-0">
              <div className="text-xs font-medium text-muted-foreground">
                {showTablePicker ? 'Table, Customer & Notes' : 'Customer & Notes'}
              </div>
              <div
                className={cn(
                  'truncate text-sm font-semibold',
                  !selectedTableLabel && !selectedCustomerLabel && !orderNotes && showTablePicker
                    ? 'text-amber-600'
                    : 'text-foreground',
                )}
              >
                {selectedTableLabel || selectedCustomerLabel || orderNotes
                  ? [selectedTableLabel, selectedCustomerLabel, orderNotes]
                      .filter(Boolean)
                      .join(' · ')
                  // A table-requiring order type genuinely can't be sent without one — don't call
                  // it "optional" right next to the thing silently blocking Send Order below.
                  : showTablePicker
                    ? 'Table required'
                    : 'Not set (optional)'}
              </div>
            </div>
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
          </button>

          <Card className="mt-4 p-4">
            <CardContent className="space-y-2 p-0">
              {(vatEnabled || entertainmentTaxEnabled || serviceChargeEnabled) && (
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span className="font-medium text-foreground">{formatCurrency(subtotal)}</span>
                </div>
              )}
              {vatEnabled && (
                <label className="flex items-center justify-between gap-2 text-sm">
                  <span className="flex items-center gap-2 text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={applyVat}
                      onChange={(e) => setApplyVat(e.target.checked)}
                      className="h-4 w-4 rounded border-gray-300"
                    />
                    VAT ({vatRate}%)
                  </span>
                  <span className="font-medium text-foreground">{formatCurrency(vatAmount)}</span>
                </label>
              )}
              {entertainmentTaxEnabled && (
                <label className="flex items-center justify-between gap-2 text-sm">
                  <span className="flex items-center gap-2 text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={applyEntertainmentTax}
                      onChange={(e) => setApplyEntertainmentTax(e.target.checked)}
                      className="h-4 w-4 rounded border-gray-300"
                    />
                    Entertainment Tax ({entertainmentTaxRate}%)
                  </span>
                  <span className="font-medium text-foreground">{formatCurrency(entertainmentTaxAmount)}</span>
                </label>
              )}
              {serviceChargeEnabled && (
                <label className="flex items-center justify-between gap-2 text-sm">
                  <span className="flex items-center gap-2 text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={applyServiceCharge}
                      onChange={(e) => setApplyServiceCharge(e.target.checked)}
                      className="h-4 w-4 rounded border-gray-300"
                    />
                    Service Charge ({serviceChargeRate}%)
                  </span>
                  <span className="font-medium text-foreground">{formatCurrency(serviceChargeAmount)}</span>
                </label>
              )}
              {deliveryArea && (
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="flex items-center gap-2 text-muted-foreground">
                    Delivery – {deliveryArea.name}
                    <button type="button" aria-label="Remove delivery" onClick={() => setDeliveryAreaId('')} className="rounded bg-muted p-1">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </span>
                  <span className="font-medium text-foreground">{formatCurrency(deliveryFee)}</span>
                </div>
              )}
              <div
                className={cn(
                  'flex items-center justify-between',
                  (vatEnabled || entertainmentTaxEnabled || serviceChargeEnabled) && 'border-t border-border pt-2',
                )}
              >
                <span className="font-semibold text-muted-foreground">Total</span>
                <span className="text-xl font-bold text-foreground">{formatCurrency(total)}</span>
              </div>
              {usd > 0 && (
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-muted-foreground">US dollar total</span>
                  <span className="text-xl font-bold text-foreground">{formatUsd(usd)}</span>
                </div>
              )}
            </CardContent>
          </Card>

          </div>

          <div className="shrink-0 border-t border-border p-4 pt-3 sm:px-6">
          <div className="flex gap-2">
            <Button
              variant="outline"
              className="h-14 shrink-0 px-4 text-base"
              disabled={cart.length === 0}
              onClick={handlePrintPreview}
            >
              Print
            </Button>
            <Button
              className="h-14 flex-1 text-base"
              disabled={cart.length === 0 || (sourceRequiresTable && !effectiveTableId)}
              isLoading={createOrder.isPending}
              onClick={() => createOrder.mutate()}
            >
              Send Order
            </Button>
          </div>
          {cart.length > 0 && sourceRequiresTable && !effectiveTableId && (
            <p className="mt-2 text-xs font-medium text-amber-600">Select a table above to send this order</p>
          )}
          </div>
        </div>
      </div>

      <BottomSheet
        isOpen={assignmentsOpen}
        onClose={() => setAssignmentsOpen(false)}
        title={showTablePicker ? 'Table, Customer & Notes' : 'Customer & Notes'}
        mobileOnly={false}
        panelClassName="sm:max-w-md sm:mx-auto sm:rounded-b-[32px]"
      >
        <div className="space-y-4 overflow-y-auto">
          {showTablePicker && (
            <div>
              <div className="flex items-center justify-between">
                <Label>Table</Label>
                <button
                  type="button"
                  onClick={() => setNewTableOpen(true)}
                  className="flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  <Plus className="h-3.5 w-3.5" /> New
                </button>
              </div>
              <div className="mt-1 flex items-center gap-1.5">
                <div className="flex-1">
                  <SearchableSelect
                    options={tableOptions}
                    value={selectedTableId}
                    onChange={setSelectedTableId}
                    placeholder="Attach a table"
                  />
                </div>
                {selectedTableId && (
                  <button
                    type="button"
                    onClick={() => setSelectedTableId('')}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-muted"
                    aria-label="Clear table"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
              {tableOptions.length === 0 && (
                <p className="mt-1 text-xs text-muted-foreground">No available tables right now.</p>
              )}
            </div>
          )}

          <div>
            <div className="flex items-center justify-between">
              <Label>Customer (optional)</Label>
              <button
                type="button"
                onClick={() => setNewCustomerOpen(true)}
                className="flex items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                <UserPlus className="h-3.5 w-3.5" /> New
              </button>
            </div>
            <div className="mt-1 flex items-center gap-1.5">
              <div className="flex-1">
                <SearchableSelect
                  options={customerOptionsWithSelected}
                  value={customerId}
                  onChange={handleSelectCustomer}
                  onSearchChange={setCustomerSearch}
                  placeholder="Attach a customer"
                />
              </div>
              {customerId && (
                <button
                  type="button"
                  onClick={() => {
                    setCustomerId('')
                    setPinnedCustomer(null)
                  }}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-muted"
                  aria-label="Clear customer"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            {customerId && <MemberPanel customerId={customerId} />}
            <CustomerPhoneCapture
              customer={selectedCustomer ?? null}
              source="ORDER"
              onResolved={(c) => {
                setCustomerId(c.id)
                setPinnedCustomer({ id: c.id, name: c.name, phone: c.phone, isMember: c.isMember })
              }}
            />
          </div>

          <div>
            <Label>Notes (optional)</Label>
            <Textarea
              value={orderNotes}
              onChange={(e) => setOrderNotes(e.target.value)}
              placeholder="Add a note for this order (e.g. birthday, allergy, special request)"
              className="mt-1 text-sm"
              rows={3}
            />
          </div>

          <Button className="w-full" onClick={() => setAssignmentsOpen(false)}>
            Done
          </Button>
        </div>
      </BottomSheet>

      <Modal isOpen={newCustomerOpen} onClose={() => setNewCustomerOpen(false)} title="New Customer">
        <form onSubmit={customerForm.handleSubmit((data) => createCustomer.mutate(data))} className="space-y-4">
          <div>
            <Label>Name</Label>
            <Input {...customerForm.register('name')} placeholder="e.g. Tunde Bakare" />
          </div>
          <div>
            <Label>Phone</Label>
            <Input {...customerForm.register('phone')} placeholder="+234 123 456 7890" />
          </div>
          <div>
            <Label>Email (optional)</Label>
            <Input type="email" {...customerForm.register('email')} placeholder="tunde@example.com" />
          </div>
          <Button type="submit" className="w-full" isLoading={createCustomer.isPending}>
            Add Customer
          </Button>
        </form>
      </Modal>

      <Modal isOpen={newTableOpen} onClose={() => setNewTableOpen(false)} title="New Table">
        <form onSubmit={tableForm.handleSubmit((data) => createTable.mutate(data))} className="space-y-4">
          <div>
            <Label>Name</Label>
            <Input {...tableForm.register('name')} placeholder="e.g. Table 12" />
          </div>
          <div>
            <Label>Section (optional)</Label>
            <Input {...tableForm.register('section')} placeholder="e.g. Patio" />
          </div>
          <div>
            <Label>Capacity (optional)</Label>
            <Input type="number" {...tableForm.register('capacity')} placeholder="e.g. 4" />
          </div>
          <Button type="submit" className="w-full" isLoading={createTable.isPending}>
            Add Table
          </Button>
        </form>
      </Modal>
    </div>
  )
}
