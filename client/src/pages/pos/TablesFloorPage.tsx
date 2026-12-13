import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { Lock, Pencil, Plus, UtensilsCrossed } from 'lucide-react'
import { DiningTableIcon } from '@hugeicons/core-free-icons'
import { Header } from '@/components/layout'
import { Button, Input, Label, Select, EmptyState } from '@/components/ui'
import { Modal } from '@/components/shared/Modal'
import { tablesApi, ordersApi, orderTypesApi } from '@/api'
import { cn, formatCurrency } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth'
import type { RestaurantTable, TableStatus } from '@/types'
import type { OrderSummary } from '@/api/orders'
import { can } from '@/lib/permissions'
import { useHeldToOwnTables, orderOwnerId } from '@/hooks/useHeldToOwnTables'

// Statuses where a table still has a running, unpaid tab worth showing on its card.
const ACTIVE_ORDER_STATUSES = ['OPEN', 'IN_KITCHEN', 'READY', 'CLOSED_UNPAID'] as const
const tableSchema = z.object({
  name: z.string().min(1, 'Table name is required'),
  section: z.string().optional(),
  capacity: z.number().min(1).optional(),
  sortOrder: z.number().optional(),
  // '' means "no specific order type" (the picker still shows when this table is tapped) —
  // normalized to undefined/null before hitting the API, which uses those to mean "unset"/"clear".
  orderTypeId: z.string().optional(),
})
type TableFormData = z.infer<typeof tableSchema>

// Solid, saturated fills rather than washed-out tints — with this many same-size cards on
// screen at once, a pale 10%-opacity background reads as "barely tinted white" and every status
// blurs together at a glance. A bold fill is scannable from across the room.
const STATUS_STYLES: Record<TableStatus, string> = {
  AVAILABLE: 'bg-success text-success-foreground border-success',
  OCCUPIED: 'bg-primary text-primary-foreground border-primary',
  RESERVED: 'bg-warning text-warning-foreground border-warning',
  NEEDS_CLEANING: 'bg-destructive text-destructive-foreground border-destructive',
}

const STATUS_LABELS: Record<TableStatus, string> = {
  AVAILABLE: 'Available',
  OCCUPIED: 'Occupied',
  RESERVED: 'Reserved',
  NEEDS_CLEANING: 'Needs Cleaning',
}

export function TablesFloorPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const currentUser = useAuthStore((s) => s.user)
  const canManageTables = can(currentUser, 'TABLE_MANAGE')
  const heldToOwnTables = useHeldToOwnTables()
  const [createOpen, setCreateOpen] = useState(false)
  const [navigatingTableId, setNavigatingTableId] = useState<string | null>(null)
  const [stuckTable, setStuckTable] = useState<RestaurantTable | null>(null)
  // A table can carry several open bills once a check is split — tapping it then asks which one.
  const [billPicker, setBillPicker] = useState<{ table: RestaurantTable; orders: OrderSummary[] } | null>(null)
  // '' means the "All" pill — every section shown, grouped with headings. Picking a specific
  // section's pill narrows to just that section's flat grid (no heading needed, the pill itself
  // shows what's selected).
  const [sectionFilter, setSectionFilter] = useState('')

  const { data: tables, isLoading } = useQuery({
    queryKey: ['restaurant-tables'],
    queryFn: () => tablesApi.list(),
    refetchInterval: 15_000,
  })

  const { data: orderTypes } = useQuery({ queryKey: ['order-types'], queryFn: () => orderTypesApi.list() })
  // Only types that actually occupy a table make sense to assign here — a table pointed at
  // "Takeaway" (requiresTable: false) would never make OrderTakingPage's auto-select kick in.
  const tableOrderTypes = useMemo(
    () => (orderTypes ?? []).filter((t) => t.isActive && t.requiresTable).slice().sort((a, b) => a.sortOrder - b.sortOrder),
    [orderTypes],
  )

  const { data: activeOrdersPage } = useQuery({
    queryKey: ['orders-summary', { statuses: ACTIVE_ORDER_STATUSES }],
    // Table cards only ever show total + waiter name, so this pulls the lightweight projection
    // instead of `list`'s full items/menuItem/payments/customer graph — that graph was being
    // fetched for up to 100 orders and thrown away on every 15s poll.
    queryFn: () => ordersApi.listSummary({ statuses: [...ACTIVE_ORDER_STATUSES], limit: 100 }),
    refetchInterval: 15_000,
  })
  // Usually one running order per table, but splitting a check leaves two or more open bills on
  // the same table — the card shows their combined total and how many bills there are.
  const billsByTableId = useMemo(() => {
    const map = new Map<string, OrderSummary[]>()
    for (const o of activeOrdersPage?.data ?? []) {
      if (o.tableId) map.set(o.tableId, [...(map.get(o.tableId) ?? []), o])
    }
    for (const list of map.values()) list.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    return map
  }, [activeOrdersPage])
  const totalByTableId = new Map(
    Array.from(billsByTableId, ([tableId, list]) => [tableId, list.reduce((sum, o) => sum + Number(o.total), 0)]),
  )
  // Falls back to whoever placed the order when no waiter was explicitly assigned — same
  // convention as the receipt/docket, so the card isn't left blank for a self-served waiter order.
  const waiterByTableId = new Map(
    (activeOrdersPage?.data ?? [])
      .filter((o) => o.tableId && (o.waiter || o.createdBy))
      .map((o) => {
        const person = o.waiter ?? o.createdBy!
        return [o.tableId!, `${person.firstName} ${person.lastName}`]
      }),
  )

  // "Waiters keep to their own tables": another waiter's table shows as taken, with its waiter's
  // name, and can't be opened. Keyed to who owns the order, same rule as the API.
  const lockedOwnerByTableId = new Map(
    heldToOwnTables
      ? (activeOrdersPage?.data ?? [])
          .filter((o) => o.tableId && orderOwnerId(o) && orderOwnerId(o) !== currentUser?.id)
          .map((o) => [o.tableId!, (o.waiter ?? o.createdBy)?.firstName ?? 'another waiter'])
      : [],
  )

  // Groups tables by section, normalizing case/whitespace so "Patio", "patio", and " Patio " land
  // in the same bucket (each group keeps the first-seen casing as its display label). Tables with
  // no section fall into "Unassigned", always shown last.
  const sectionGroups = useMemo(() => {
    const groups = new Map<string, { label: string; tables: RestaurantTable[] }>()
    for (const table of tables ?? []) {
      const trimmed = table.section?.trim()
      const key = trimmed ? trimmed.toLowerCase() : ''
      const existing = groups.get(key)
      if (existing) {
        existing.tables.push(table)
      } else {
        groups.set(key, { label: trimmed || 'Unassigned', tables: [table] })
      }
    }
    return Array.from(groups.values()).sort((a, b) => {
      if (a.label === 'Unassigned') return 1
      if (b.label === 'Unassigned') return -1
      return a.label.localeCompare(b.label)
    })
  }, [tables])

  const visibleGroups = sectionFilter ? sectionGroups.filter((g) => g.label === sectionFilter) : sectionGroups

  // A table's section can change (or its last table can be removed) out from under a selected
  // pill — fall back to "All" rather than silently showing an empty grid.
  useEffect(() => {
    if (sectionFilter && !sectionGroups.some((g) => g.label === sectionFilter)) {
      setSectionFilter('')
    }
  }, [sectionFilter, sectionGroups])

  // Distinct sections already in use, for quick-pick chips instead of retyping one that exists —
  // sections aren't a separate managed entity, just free text on each table.
  const existingSections = useMemo(() => {
    const seen = new Map<string, string>()
    for (const table of tables ?? []) {
      const trimmed = table.section?.trim()
      if (trimmed && !seen.has(trimmed.toLowerCase())) seen.set(trimmed.toLowerCase(), trimmed)
    }
    return Array.from(seen.values()).sort((a, b) => a.localeCompare(b))
  }, [tables])

  const form = useForm<TableFormData>({ resolver: zodResolver(tableSchema) })

  const openCreate = () => {
    // Defaults a new table to the end of the current arrangement rather than 0, so it doesn't
    // jump to the front of an already-arranged floor plan.
    form.reset({ name: '', section: '', capacity: undefined, sortOrder: tables?.length ?? 0, orderTypeId: '' })
    setCreateOpen(true)
  }

  const createTable = useMutation({
    mutationFn: (data: TableFormData) => tablesApi.create({ ...data, orderTypeId: data.orderTypeId || undefined }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['restaurant-tables'] })
      toast.success('Table added')
      setCreateOpen(false)
      form.reset()
    },
    onError: (err: unknown) => {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(message || 'Failed to add table')
    },
  })

  const [editingTable, setEditingTable] = useState<RestaurantTable | null>(null)
  const editForm = useForm<TableFormData>({ resolver: zodResolver(tableSchema) })

  const updateTable = useMutation({
    mutationFn: (data: TableFormData) => tablesApi.update(editingTable!.id, { ...data, orderTypeId: data.orderTypeId || null }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['restaurant-tables'] })
      toast.success('Table updated')
      setEditingTable(null)
    },
    onError: (err: unknown) => {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(message || 'Failed to update table')
    },
  })

  const openEdit = (table: RestaurantTable) => {
    editForm.reset({
      name: table.name,
      section: table.section ?? '',
      capacity: table.capacity ?? undefined,
      sortOrder: table.sortOrder,
      orderTypeId: table.orderTypeId ?? '',
    })
    setEditingTable(table)
  }

  // Bulk "set order type for this whole section" — lets an admin fix a section like Outdoor or
  // Event Space (which won't have a same-named order type) in one action instead of editing every
  // table in it individually.
  const [bulkAssignGroup, setBulkAssignGroup] = useState<{ label: string; tables: RestaurantTable[] } | null>(null)
  const [bulkOrderTypeId, setBulkOrderTypeId] = useState('')

  const bulkAssignOrderType = useMutation({
    mutationFn: (vars: { tableIds: string[]; orderTypeId: string | null }) =>
      tablesApi.bulkAssignOrderType(vars.tableIds, vars.orderTypeId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['restaurant-tables'] })
      toast.success('Order type updated')
      setBulkAssignGroup(null)
    },
    onError: (err: unknown) => {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(message || 'Failed to update order type')
    },
  })

  // What a section's tables currently agree on, for display in the bulk-assign control — 'mixed'
  // when tables in the group disagree, so an admin can tell "already consistent" from "needs a look".
  function groupOrderTypeSummary(tables: RestaurantTable[]): string {
    const ids = new Set(tables.map((t) => t.orderTypeId ?? null))
    if (ids.size > 1) return 'Mixed'
    const id = tables[0]?.orderTypeId
    if (!id) return 'Not set'
    return tableOrderTypes.find((t) => t.id === id)?.name ?? 'Not set'
  }

  const markCleaned = useMutation({
    mutationFn: (id: string) => tablesApi.updateStatus(id, 'AVAILABLE'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['restaurant-tables'] }),
  })

  const releaseTable = useMutation({
    mutationFn: (id: string) => tablesApi.updateStatus(id, 'AVAILABLE'),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['restaurant-tables'] })
      toast.success('Table released')
      setStuckTable(null)
    },
  })

  const handleTableClick = async (table: RestaurantTable) => {
    const lockedOwner = lockedOwnerByTableId.get(table.id)
    if (lockedOwner) {
      toast.error(`This is ${lockedOwner}'s table. Ask ${lockedOwner} or a supervisor.`)
      return
    }
    if (table.status === 'NEEDS_CLEANING') {
      markCleaned.mutate(table.id)
      return
    }
    setNavigatingTableId(table.id)
    try {
      // Scoped to active statuses server-side — without this, the query has to sort/load that
      // table's entire order history (every closed/cancelled order it's ever had) just to answer
      // "is there an active order right now", which gets slow for a table with a long history
      // (e.g. a reused Delivery slot).
      const { data: orders } = await queryClient.fetchQuery({
        queryKey: ['orders-for-table', table.id],
        // Only status/id are read below to decide where to navigate — no need for the full order.
        queryFn: () => ordersApi.listSummary({ tableId: table.id, statuses: [...ACTIVE_ORDER_STATUSES] }),
        // Always ask the server: with the app-wide 5-minute cache a table whose check was just
        // split would still look like it has one bill.
        staleTime: 0,
      })
      const activeOrders = orders
        .filter((o) => (ACTIVE_ORDER_STATUSES as readonly string[]).includes(o.status))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      const openOrder = activeOrders[0]
      if (activeOrders.length > 1) {
        setBillPicker({ table, orders: activeOrders })
      } else if (openOrder) {
        navigate(`/pos/orders/${openOrder.id}`)
      } else if (table.status === 'OCCUPIED') {
        // Table is marked occupied but no active order points back to it (e.g. its order
        // was merged into a bill on a different table). Don't silently start a new order.
        setStuckTable(table)
      } else {
        navigate(`/pos/order/new?tableId=${table.id}`)
      }
    } finally {
      setNavigatingTableId(null)
    }
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <Header
        title="Tables"
        description="Tap a table to start or resume an order"
        icon={UtensilsCrossed}
        action={
          canManageTables ? (
            <Button size="sm" onClick={openCreate}>
              <Plus className="mr-1.5 h-4 w-4" /> Add Table
            </Button>
          ) : undefined
        }
      />

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        {!isLoading && (!tables || tables.length === 0) ? (
          <EmptyState
            icon={DiningTableIcon}
            title="No tables yet"
            description="Add your restaurant's tables to start taking dine-in orders"
            actionLabel={canManageTables ? 'Add Table' : undefined}
            onAction={canManageTables ? openCreate : undefined}
          />
        ) : (
          <div className="space-y-6">
            {sectionGroups.length > 1 && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setSectionFilter('')}
                  className={cn(
                    'shrink-0 rounded-full px-4 py-2 text-sm font-medium transition-colors',
                    sectionFilter === '' ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-muted/70',
                  )}
                >
                  All
                </button>
                {sectionGroups.map((group) => (
                  <button
                    key={group.label}
                    type="button"
                    onClick={() => setSectionFilter(group.label)}
                    className={cn(
                      'shrink-0 rounded-full px-4 py-2 text-sm font-medium transition-colors',
                      sectionFilter === group.label
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted text-muted-foreground hover:bg-muted/70',
                    )}
                  >
                    {group.label}
                  </button>
                ))}
              </div>
            )}
            {visibleGroups.map((group) => (
              <div key={group.label}>
                <div className="mb-3 flex items-center justify-between gap-3">
                  {sectionFilter === '' && sectionGroups.length > 1 ? (
                    <h2 className="text-lg font-bold text-foreground">{group.label}</h2>
                  ) : (
                    <span />
                  )}
                  {canManageTables && tableOrderTypes.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setBulkOrderTypeId(group.tables[0]?.orderTypeId ?? '')
                        setBulkAssignGroup(group)
                      }}
                      className="shrink-0 text-xs font-medium text-primary hover:underline"
                    >
                      Order type: {groupOrderTypeSummary(group.tables)} · Change
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                  {group.tables.map((table) => (
                    <div
                      key={table.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => handleTableClick(table)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          handleTableClick(table)
                        }
                      }}
                      aria-disabled={navigatingTableId === table.id}
                      className={cn(
                        'relative flex flex-col items-center justify-center gap-2 rounded-2xl border p-6 text-center transition-all active:scale-95',
                        navigatingTableId === table.id ? 'pointer-events-none opacity-60' : 'cursor-pointer',
                        STATUS_STYLES[table.status],
                        lockedOwnerByTableId.has(table.id) && 'cursor-not-allowed opacity-40 grayscale',
                      )}
                    >
                      {lockedOwnerByTableId.has(table.id) && (
                        <Lock className="absolute left-2 top-2 h-4 w-4" aria-label="Another waiter's table" />
                      )}
                      {canManageTables && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            openEdit(table)
                          }}
                          aria-label={`Edit ${table.name}`}
                          className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-background/70 text-foreground/70 hover:bg-background"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                      )}
                      <span className="text-2xl font-extrabold">{table.name}</span>
                      <span className="text-sm font-bold uppercase tracking-wide">{STATUS_LABELS[table.status]}</span>
                      {(billsByTableId.get(table.id)?.length ?? 0) > 1 && !lockedOwnerByTableId.has(table.id) && (
                        <span className="rounded-full bg-background/20 px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide">
                          {billsByTableId.get(table.id)!.length} bills
                        </span>
                      )}
                      {totalByTableId.has(table.id) && !lockedOwnerByTableId.has(table.id) && (
                        <span className="text-base font-bold">{formatCurrency(totalByTableId.get(table.id)!)}</span>
                      )}
                      {waiterByTableId.has(table.id) && (
                        <span className="text-2xl font-extrabold">{waiterByTableId.get(table.id)}</span>
                      )}
                      <span className="text-base font-bold opacity-90">{table.capacity} seats</span>
                      {table.orderType && (
                        <span className="text-xs font-semibold uppercase tracking-wide opacity-75">{table.orderType.name}</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <Modal isOpen={createOpen} onClose={() => setCreateOpen(false)} title="Add Table">
        <form onSubmit={form.handleSubmit((data) => createTable.mutate(data))} className="space-y-4">
          <div>
            <Label>Name</Label>
            <Input {...form.register('name')} placeholder="e.g. Table 5" />
          </div>
          <div>
            <Label>Section (optional)</Label>
            {existingSections.length > 0 && (
              <div className="mb-1.5 flex flex-wrap gap-1.5">
                {existingSections.map((section) => (
                  <button
                    key={section}
                    type="button"
                    onClick={() => form.setValue('section', section, { shouldDirty: true })}
                    className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-muted/70"
                  >
                    {section}
                  </button>
                ))}
              </div>
            )}
            <Input {...form.register('section')} placeholder="e.g. Patio" />
          </div>
          <div>
            <Label>Capacity (optional)</Label>
            <Input
              type="number"
              {...form.register('capacity', { setValueAs: (v) => (v === '' ? undefined : Number(v)) })}
              placeholder="2"
            />
          </div>
          <div>
            <Label>Sort Order</Label>
            <Input
              type="number"
              {...form.register('sortOrder', { setValueAs: (v) => (v === '' ? undefined : Number(v)) })}
            />
            <p className="mt-1 text-xs text-muted-foreground">Lower numbers show first on the Tables floor grid.</p>
          </div>
          <div>
            <Label>Order Type (optional)</Label>
            <Select {...form.register('orderTypeId')}>
              <option value="">No specific order type (show picker)</option>
              {tableOrderTypes.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </Select>
            <p className="mt-1 text-xs text-muted-foreground">Tapping this table jumps straight to this order type instead of asking.</p>
          </div>
          <Button type="submit" className="w-full" isLoading={createTable.isPending}>
            Add Table
          </Button>
        </form>
      </Modal>

      <Modal isOpen={!!editingTable} onClose={() => setEditingTable(null)} title="Edit Table">
        <form onSubmit={editForm.handleSubmit((data) => updateTable.mutate(data))} className="space-y-4">
          <div>
            <Label>Name</Label>
            <Input {...editForm.register('name')} placeholder="e.g. Table 5" />
          </div>
          <div>
            <Label>Section (optional)</Label>
            {existingSections.length > 0 && (
              <div className="mb-1.5 flex flex-wrap gap-1.5">
                {existingSections.map((section) => (
                  <button
                    key={section}
                    type="button"
                    onClick={() => editForm.setValue('section', section, { shouldDirty: true })}
                    className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-muted/70"
                  >
                    {section}
                  </button>
                ))}
              </div>
            )}
            <Input {...editForm.register('section')} placeholder="e.g. Patio" />
          </div>
          <div>
            <Label>Capacity (optional)</Label>
            <Input
              type="number"
              {...editForm.register('capacity', { setValueAs: (v) => (v === '' ? undefined : Number(v)) })}
              placeholder="2"
            />
          </div>
          <div>
            <Label>Sort Order</Label>
            <Input
              type="number"
              {...editForm.register('sortOrder', { setValueAs: (v) => (v === '' ? undefined : Number(v)) })}
            />
            <p className="mt-1 text-xs text-muted-foreground">Lower numbers show first on the Tables floor grid.</p>
          </div>
          <div>
            <Label>Order Type (optional)</Label>
            <Select {...editForm.register('orderTypeId')}>
              <option value="">No specific order type (show picker)</option>
              {tableOrderTypes.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </Select>
            <p className="mt-1 text-xs text-muted-foreground">Tapping this table jumps straight to this order type instead of asking.</p>
          </div>
          <Button type="submit" className="w-full" isLoading={updateTable.isPending}>
            Save Changes
          </Button>
        </form>
      </Modal>

      <Modal
        isOpen={!!billPicker}
        onClose={() => setBillPicker(null)}
        title={`${billPicker?.table.name ?? ''} — ${billPicker?.orders.length ?? 0} bills`}
      >
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">This table's check was split. Pick the bill to open.</p>
          {billPicker?.orders.map((o, index) => (
            <button
              key={o.id}
              type="button"
              onClick={() => {
                navigate(`/pos/orders/${o.id}`)
                setBillPicker(null)
              }}
              className="flex min-h-11 w-full items-center justify-between rounded-xl bg-muted/50 p-3 text-left hover:bg-muted"
            >
              <div>
                <div className="font-semibold text-foreground">Bill {index + 1}</div>
                <div className="text-xs text-muted-foreground">
                  {o._count.items} item{o._count.items === 1 ? '' : 's'} · {o.status.replace('_', ' ').toLowerCase()}
                </div>
              </div>
              <span className="font-semibold text-foreground">{formatCurrency(o.total)}</span>
            </button>
          ))}
        </div>
      </Modal>

      <Modal isOpen={!!stuckTable} onClose={() => setStuckTable(null)} title="No active order found">
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            {stuckTable?.name} is marked occupied, but it has no active order — it may have been merged into a bill
            on another table. Release it if the guests have left, or start a new order for this table.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              variant="outline"
              className="flex-1"
              isLoading={releaseTable.isPending}
              onClick={() => stuckTable && releaseTable.mutate(stuckTable.id)}
            >
              Release Table
            </Button>
            <Button
              className="flex-1"
              onClick={() => {
                if (stuckTable) navigate(`/pos/order/new?tableId=${stuckTable.id}`)
                setStuckTable(null)
              }}
            >
              Start New Order
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={!!bulkAssignGroup}
        onClose={() => setBulkAssignGroup(null)}
        title={`Set Order Type — ${bulkAssignGroup?.label ?? ''}`}
      >
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Applies to all {bulkAssignGroup?.tables.length} table{bulkAssignGroup?.tables.length === 1 ? '' : 's'} in
            this section.
          </p>
          <div>
            <Label>Order Type</Label>
            <Select value={bulkOrderTypeId} onChange={(e) => setBulkOrderTypeId(e.target.value)}>
              <option value="">No specific order type (show picker)</option>
              {tableOrderTypes.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </Select>
          </div>
          <Button
            className="w-full"
            isLoading={bulkAssignOrderType.isPending}
            onClick={() =>
              bulkAssignGroup &&
              bulkAssignOrderType.mutate({
                tableIds: bulkAssignGroup.tables.map((t) => t.id),
                orderTypeId: bulkOrderTypeId || null,
              })
            }
          >
            Apply
          </Button>
        </div>
      </Modal>
    </div>
  )
}
