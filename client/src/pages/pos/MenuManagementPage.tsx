import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { posthog } from '@/lib/posthog'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { Plus, Pencil, Trash2, Upload, LayoutGrid, List, Search, CookingPot } from 'lucide-react'
import { ChefHatIcon } from '@hugeicons/core-free-icons'
import { Header } from '@/components/layout'
import { Button, Input, Label, Textarea, Card, CardContent, Badge, ConfirmDialog, EmptyState, SearchableSelect } from '@/components/ui'
import { Modal } from '@/components/shared/Modal'
import { CsvImportModal, type CsvColumn } from '@/components/shared/CsvImportModal'
import { menuCategoriesApi, menuItemsApi, printersApi } from '@/api'
import { UnprintedItemsNotice } from '@/components/pos/UnprintedItemsNotice'
import { unprintedMenuItems } from '@/lib/printRouting'
import { formatCurrency, cn } from '@/lib/utils'
import { formatItemPrice, parseMenuPrice } from '@/lib/usd'
import type { MenuItem } from '@/types'
import { InventoryIcon } from '@/components/ui/CustomIcons'
import { useAuthStore } from '@/stores/auth'
import { plateMargin, FOOD_COST_BADGE } from '@/lib/plateCost'
import { can } from '@/lib/permissions'

const itemSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  description: z.string().optional(),
  price: z.number({ error: 'Enter a price' }).min(0, 'Price must be 0 or greater'),
  currency: z.enum(['NGN', 'USD']),
  categoryIds: z.array(z.string()),
  durationMinutes: z.number().min(0, 'Duration must be 0 or greater').optional(),
  // Empty = no pack; otherwise the id of the pack menu item
  packChoice: z.string().optional(),
}).refine((d) => d.currency === 'NGN' || d.price > 0, { path: ['price'], message: 'Enter the price in US dollars' })

type ItemFormData = z.infer<typeof itemSchema>

// A dollar item has no naira price, so its dollars never land in a naira total
const priceFields = (price: number, currency: 'NGN' | 'USD') =>
  currency === 'USD' ? { price: 0, usdPrice: price } : { price, usdPrice: null }

const packFields = (choice: string | undefined) => ({ takeoutPackId: choice || null })

const CSV_COLUMNS: CsvColumn[] = [
  { key: 'name', label: 'Name', required: true },
  { key: 'description', label: 'Description' },
  { key: 'price', label: 'Price', required: true },
  { key: 'categories', label: 'Categories', aliases: ['Product Category', 'Category'] },
]
const CSV_SAMPLE_ROWS = [
  ['Name', 'Description', 'Price', 'Categories'],
  ['Jollof Rice', 'Smoky party jollof with fried plantain', '2500', 'Mains'],
  ['Chapman', '', '1500', 'Drinks'],
  ['Suya Wrap', 'Grilled beef skewer, wrapped', '1800', 'Starters;Mains'],
]

export function MenuManagementPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const user = useAuthStore((s) => s.user)
  // Cashiers can add menu items but not edit/delete existing ones — those actions are
  // Manager+ on the backend too, so hide them here rather than let the request 403.
  const canManage = can(user, 'MENU_MANAGE')
  const canCreate = can(user, 'MENU_CREATE')

  const [itemModalOpen, setItemModalOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false)
  const [bulkPackOpen, setBulkPackOpen] = useState(false)
  const [bulkPackChoice, setBulkPackChoice] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid')
  const [search, setSearch] = useState('')

  const { data: categories, isLoading: categoriesLoading } = useQuery({
    queryKey: ['menu-categories'],
    queryFn: () => menuCategoriesApi.list(),
  })

  // Items stay linked to deleted categories, and the category list has only live ones: a tag for a
  // deleted one reads as if it still counts.
  const liveCategoryIds = new Set(categories?.map((c) => c.id))
  const liveTags = (item: { categories: { id: string; name: string }[] }) => item.categories.filter((c) => liveCategoryIds.has(c.id))

  // Name (lowercased) -> id, used during CSV import to resolve/auto-create categories without
  // waiting on a query refetch between rows.
  const categoryCacheRef = useRef(new Map<string, string>())
  useEffect(() => {
    for (const cat of categories ?? []) {
      categoryCacheRef.current.set(cat.name.toLowerCase(), cat.id)
    }
  }, [categories])

  const { data: items, isLoading: itemsLoading } = useQuery({
    queryKey: ['menu-items'],
    queryFn: () => menuItemsApi.list(),
  })

  // Items no kitchen or bar printer will print: a new category nobody linked to a printer.
  const { data: printers } = useQuery({
    queryKey: ['printers'],
    queryFn: () => printersApi.list(),
    enabled: canManage,
  })
  const unprinted = canManage && printers && items ? unprintedMenuItems(printers, items) : []

  const query = search.trim().toLowerCase()
  const searched = query
    ? items?.filter(
        (i) => i.name.toLowerCase().includes(query) || i.description?.toLowerCase().includes(query),
      )
    : items
  // Lets staff tick a whole category (all the rice dishes) and give them a pack in one go.
  const filteredItems = categoryFilter ? searched?.filter((i) => i.categories.some((c) => c.id === categoryFilter)) : searched

  const itemForm = useForm<ItemFormData>({ resolver: zodResolver(itemSchema) })
  const selectedCategoryIds = itemForm.watch('categoryIds') ?? []

  const saveItem = useMutation({
    mutationFn: ({ packChoice, price, currency, ...data }: ItemFormData) => {
      const body = { ...data, ...priceFields(price, currency), ...packFields(packChoice) }
      return editingItem ? menuItemsApi.update(editingItem.id, body) : menuItemsApi.create(body)
    },
    onSuccess: (_saved, data) => {
      posthog.capture(editingItem ? 'pos_menu_item_updated' : 'pos_menu_item_created', { zero_price: Number(data.price) === 0, currency: data.currency })
      queryClient.invalidateQueries({ queryKey: ['menu-items'] })
      toast.success(editingItem ? 'Item updated' : 'Item created')
      setItemModalOpen(false)
      setEditingItem(null)
      itemForm.reset()
    },
    onError: (err: unknown) => {
      // Show the server's reason (e.g. "Price must not be less than 0") rather than a bare failure
      const message = (err as { response?: { data?: { message?: string | string[] } } })?.response?.data?.message
      toast.error('Failed to save item', { description: Array.isArray(message) ? message[0] : message })
    },
  })

  // One update per item: there is no bulk endpoint, and a menu rarely needs more than a few dozen.
  const bulkSetPack = useMutation({
    mutationFn: (ids: string[]) => Promise.all(ids.map((id) => menuItemsApi.update(id, packFields(bulkPackChoice)))),
    onSuccess: (_r, ids) => {
      queryClient.invalidateQueries({ queryKey: ['menu-items'] })
      toast.success(`Takeout pack set on ${ids.length} item${ids.length === 1 ? '' : 's'}`)
      setBulkPackOpen(false)
      setSelectedIds(new Set())
    },
    onError: () => toast.error('Could not set the takeout pack on every item'),
  })

  const toggleAvailability = useMutation({
    mutationFn: ({ id, isAvailable }: { id: string; isAvailable: boolean }) =>
      menuItemsApi.update(id, { isAvailable }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['menu-items'] }),
    onError: () => toast.error('Failed to update availability'),
  })

  const deleteItem = useMutation({
    mutationFn: (id: string) => menuItemsApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['menu-items'] })
      toast.success('Item deleted')
      setDeleteTarget(null)
    },
    onError: (err: unknown) => {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(message || 'Failed to delete item')
    },
  })

  const bulkDelete = useMutation({
    mutationFn: async (ids: string[]) => {
      const results = await Promise.allSettled(ids.map((id) => menuItemsApi.delete(id)))
      return ids.map((id, i) => ({ id, result: results[i] }))
    },
    onSuccess: (results) => {
      queryClient.invalidateQueries({ queryKey: ['menu-items'] })
      const failures = results.filter((r) => r.result.status === 'rejected')
      const succeeded = results.length - failures.length
      if (failures.length === 0) {
        toast.success(`${succeeded} item${succeeded === 1 ? '' : 's'} deleted`)
      } else {
        const firstMessage = (failures[0].result as PromiseRejectedResult).reason?.response?.data?.message
        toast.error(`${succeeded} deleted, ${failures.length} couldn't be deleted`, {
          description: failures.length === 1 ? firstMessage || 'Failed to delete item' : undefined,
        })
      }
      setSelectedIds(new Set())
      setBulkDeleteOpen(false)
    },
    onError: () => toast.error('Failed to delete items'),
  })

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const allSelected = !!filteredItems?.length && selectedIds.size === filteredItems.length
  const toggleAll = () => {
    setSelectedIds(allSelected ? new Set() : new Set(filteredItems?.map((i) => i.id)))
  }

  const packOptions = (excludeId?: string) => [
    { id: '', label: 'No pack (drinks, the packs themselves)' },
    ...(items ?? []).filter((i) => i.id !== excludeId).map((i) => ({ id: i.id, label: i.name })),
  ]

  const openNewItem = () => {
    setEditingItem(null)
    itemForm.reset({ name: '', description: '', price: undefined, currency: 'NGN', categoryIds: [], durationMinutes: undefined, packChoice: '' })
    setItemModalOpen(true)
  }

  const openEditItem = (item: MenuItem) => {
    setEditingItem(item)
    itemForm.reset({
      name: item.name,
      description: item.description ?? '',
      price: Number(item.usdPrice ?? item.price),
      currency: item.usdPrice != null ? 'USD' : 'NGN',
      categoryIds: item.categories.map((c) => c.id),
      durationMinutes: item.durationMinutes,
      packChoice: item.takeoutPackId ?? '',
    })
    setItemModalOpen(true)
  }

  const toggleCategory = (categoryId: string) => {
    const current = itemForm.getValues('categoryIds')
    itemForm.setValue(
      'categoryIds',
      current.includes(categoryId) ? current.filter((id) => id !== categoryId) : [...current, categoryId],
    )
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <Header
        title="Menu"
        description="Manage menu items for your restaurant"
        icon={InventoryIcon}
        action={
          <div className="flex gap-2">
            <div className="flex items-center rounded-lg border border-border p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                aria-label="Grid view"
                className={cn('rounded-md p-1.5', viewMode === 'grid' ? 'bg-muted text-foreground' : 'text-muted-foreground')}
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-label="List view"
                className={cn('rounded-md p-1.5', viewMode === 'list' ? 'bg-muted text-foreground' : 'text-muted-foreground')}
              >
                <List className="h-4 w-4" />
              </button>
            </div>
            {canCreate && (
              <>
                <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
                  <Upload className="mr-1.5 h-4 w-4" /> Import CSV
                </Button>
                <Button size="sm" onClick={openNewItem}>
                  <Plus className="mr-1.5 h-4 w-4" /> Menu Item
                </Button>
              </>
            )}
          </div>
        }
      />

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <UnprintedItemsNotice items={unprinted} showPrintersLink />
        {!!items?.length && (
          <div className="relative mb-4">
            <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search menu items..."
              className="pl-10"
            />
          </div>
        )}
        {canManage && !!categories?.length && (
          <div className="mb-3 flex flex-wrap gap-2">
            {[{ id: '', name: 'All' }, ...categories].map((cat) => (
              <button
                key={cat.id || 'all'}
                type="button"
                onClick={() => {
                  setCategoryFilter(cat.id)
                  setSelectedIds(new Set())
                }}
                className={cn(
                  'min-h-11 cursor-pointer rounded-full px-4 text-sm font-medium',
                  categoryFilter === cat.id ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                )}
              >
                {cat.name}
              </button>
            ))}
          </div>
        )}
        {canManage && !!filteredItems?.length && (
          <div className="mb-4 flex items-center justify-between rounded-xl border border-border bg-muted/50 px-4 py-2.5">
            <label className="flex items-center gap-2 text-sm font-medium text-foreground">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={toggleAll}
                className="h-4 w-4 rounded border-border accent-primary"
              />
              {selectedIds.size > 0 ? `${selectedIds.size} selected` : 'Select all'}
            </label>
            {selectedIds.size > 0 && (
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => setSelectedIds(new Set())}>
                  Cancel
                </Button>
                <Button variant="outline" size="sm" onClick={() => setBulkPackOpen(true)}>
                  Takeout Pack
                </Button>
                <Button variant="outline" size="sm" onClick={() => setBulkDeleteOpen(true)}>
                  <Trash2 className="mr-1.5 h-4 w-4 text-destructive" /> Delete Selected
                </Button>
              </div>
            )}
          </div>
        )}
        {!categoriesLoading && !itemsLoading && (!items || items.length === 0) ? (
          <EmptyState
            icon={ChefHatIcon}
            title="No menu items yet"
            description={canCreate ? 'Add your first menu item to start taking orders' : 'Ask a manager to add menu items'}
            actionLabel={canCreate ? 'Add Menu Item' : undefined}
            onAction={canCreate ? openNewItem : undefined}
          />
        ) : filteredItems?.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">No menu items match your search.</p>
        ) : viewMode === 'list' ? (
          <Card className="overflow-hidden p-0">
            <CardContent className="divide-y divide-border p-0">
              {filteredItems?.map((item) => (
                <div
                  key={item.id}
                  onClick={() => navigate(`/pos/menu/${item.id}`)}
                  className="flex cursor-pointer items-center gap-3 px-4 py-3 hover:bg-muted/50"
                >
                  {canManage && (
                    <input
                      type="checkbox"
                      checked={selectedIds.has(item.id)}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => toggleSelected(item.id)}
                      className="h-4 w-4 shrink-0 rounded border-border accent-primary"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="truncate font-semibold text-foreground">{item.name}</h3>
                      {liveTags(item).map((cat) => (
                        <Badge key={cat.id} variant="secondary">{cat.name}</Badge>
                      ))}
                    </div>
                    {item.description && (
                      <p className="mt-0.5 truncate text-sm text-muted-foreground">{item.description}</p>
                    )}
                  </div>
                  <span className="shrink-0 font-semibold text-foreground">{formatItemPrice(item.price, item.usdPrice)}</span>
                  <Badge variant={item.ingredients.length > 0 ? 'secondary' : 'warning'} className="shrink-0 gap-1">
                    <CookingPot className="h-3 w-3" />
                    {item.ingredients.length > 0
                      ? `${item.ingredients.length} ingredient${item.ingredients.length === 1 ? '' : 's'}`
                      : 'No recipe'}
                  </Badge>
                  {canManage && <FoodCostBadge item={item} className="shrink-0" />}
                  {canManage ? (
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        toggleAvailability.mutate({ id: item.id, isAvailable: !item.isAvailable })
                      }}
                      className="shrink-0"
                    >
                      <Badge variant={item.isAvailable ? 'success' : 'secondary'}>
                        {item.isAvailable ? 'Available' : 'Unavailable'}
                      </Badge>
                    </button>
                  ) : (
                    <Badge variant={item.isAvailable ? 'success' : 'secondary'} className="shrink-0">
                      {item.isAvailable ? 'Available' : 'Unavailable'}
                    </Badge>
                  )}
                  {canManage && (
                    <div className="flex shrink-0 gap-1">
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          openEditItem(item)
                        }}
                        className="rounded-lg p-2 hover:bg-muted"
                      >
                        <Pencil className="h-4 w-4 text-muted-foreground" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          setDeleteTarget({ id: item.id, name: item.name })
                        }}
                        className="rounded-lg p-2 hover:bg-muted"
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredItems?.map((item) => (
              <Card
                key={item.id}
                onClick={() => navigate(`/pos/menu/${item.id}`)}
                className="flex h-full cursor-pointer flex-col p-4"
              >
                <CardContent className="flex h-full flex-col p-0">
                  <div className="flex items-start justify-between">
                    <div className="flex items-start gap-2">
                      {canManage && (
                        <input
                          type="checkbox"
                          checked={selectedIds.has(item.id)}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => toggleSelected(item.id)}
                          className="mt-1 h-4 w-4 shrink-0 rounded border-border accent-primary"
                        />
                      )}
                      <div>
                        <h3 className="font-semibold text-foreground">{item.name}</h3>
                        {liveTags(item).length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {liveTags(item).map((cat) => (
                              <Badge key={cat.id} variant="secondary">{cat.name}</Badge>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                    {canManage && (
                      <div className="flex gap-1">
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            openEditItem(item)
                          }}
                          className="rounded-lg p-2 hover:bg-muted"
                        >
                          <Pencil className="h-4 w-4 text-muted-foreground" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            setDeleteTarget({ id: item.id, name: item.name })
                          }}
                          className="rounded-lg p-2 hover:bg-muted"
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </button>
                      </div>
                    )}
                  </div>
                  {item.description && <p className="mt-2 text-sm text-muted-foreground">{item.description}</p>}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <Badge variant={item.ingredients.length > 0 ? 'secondary' : 'warning'} className="gap-1">
                      <CookingPot className="h-3 w-3" />
                      {item.ingredients.length > 0
                        ? `${item.ingredients.length} ingredient${item.ingredients.length === 1 ? '' : 's'}`
                        : 'No recipe'}
                    </Badge>
                    {canManage && <FoodCostBadge item={item} />}
                  </div>
                  <div className="mt-auto flex items-center justify-between pt-3">
                    <span className="text-lg font-bold text-foreground">{formatItemPrice(item.price, item.usdPrice)}</span>
                    {canManage ? (
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          toggleAvailability.mutate({ id: item.id, isAvailable: !item.isAvailable })
                        }}
                      >
                        <Badge variant={item.isAvailable ? 'success' : 'secondary'}>
                          {item.isAvailable ? 'Available' : 'Unavailable'}
                        </Badge>
                      </button>
                    ) : (
                      <Badge variant={item.isAvailable ? 'success' : 'secondary'}>
                        {item.isAvailable ? 'Available' : 'Unavailable'}
                      </Badge>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      <Modal
        isOpen={itemModalOpen}
        onClose={() => setItemModalOpen(false)}
        title={editingItem ? 'Edit Menu Item' : 'New Menu Item'}
      >
        <form onSubmit={itemForm.handleSubmit((data) => saveItem.mutate(data))} className="space-y-4">
          <div>
            <Label>Name</Label>
            <Input {...itemForm.register('name')} placeholder="e.g. Jollof Rice" />
          </div>
          <div>
            <Label>Description</Label>
            <Textarea {...itemForm.register('description')} placeholder="Optional" />
          </div>
          <div>
            <Label htmlFor="menu-item-price">Price</Label>
            <div className="flex gap-2">
              <select
                aria-label="Currency"
                className="h-11 shrink-0 rounded-md border border-border bg-card px-3 text-sm text-foreground"
                {...itemForm.register('currency')}
              >
                <option value="NGN">₦ Naira</option>
                <option value="USD">$ US dollars</option>
              </select>
              <div className="min-w-0 flex-1">
                <Input
                  id="menu-item-price"
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  error={itemForm.formState.errors.price?.message}
                  {...itemForm.register('price', { valueAsNumber: true })}
                />
              </div>
            </div>
            {itemForm.watch('currency') === 'USD' && (
              <p className="mt-1 text-xs text-muted-foreground">
                For items someone else pays you for later, like a lounge pass. Shown in dollars on bills and in the Sales
                Report, kept out of naira totals, and never sold online.
              </p>
            )}
          </div>
          <div>
            <Label>Prep time (minutes, optional)</Label>
            <Input
              type="number"
              step="1"
              placeholder="Drives the kitchen ticket countdown"
              error={itemForm.formState.errors.durationMinutes?.message}
              {...itemForm.register('durationMinutes', {
                // An empty field must become `undefined`, not NaN — valueAsNumber would otherwise
                // fail validation instead of just leaving prep time unset.
                setValueAs: (v) => (v === '' ? undefined : Number(v)),
              })}
            />
          </div>
          <div>
            <Label>Takeout pack (online orders)</Label>
            <SearchableSelect
              options={packOptions(editingItem?.id)}
              value={itemForm.watch('packChoice') ?? ''}
              onChange={(v) => itemForm.setValue('packChoice', v)}
              placeholder="Search your menu"
            />
            <p className="mt-1 text-xs text-muted-foreground">Added once per portion on pickup and delivery orders. Leave as "No pack" for drinks.</p>
          </div>
          <div>
            <Label>Categories</Label>
            {categories && categories.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {categories.map((cat) => {
                  const selected = selectedCategoryIds.includes(cat.id)
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => toggleCategory(cat.id)}
                      className={cn(
                        'rounded-full px-3 py-1.5 text-sm font-medium transition-colors',
                        selected ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                      )}
                    >
                      {cat.name}
                    </button>
                  )
                })}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No categories yet — add one from the Categories page.</p>
            )}
          </div>
          <Button type="submit" className="w-full" isLoading={saveItem.isPending}>
            {editingItem ? 'Save Changes' : 'Create Item'}
          </Button>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteItem.mutate(deleteTarget.id)}
        title={`Delete "${deleteTarget?.name}"?`}
        description="This cannot be undone, even if it has past orders."
        confirmText="Delete"
        isDangerous
        isLoading={deleteItem.isPending}
      />

      <Modal isOpen={bulkPackOpen} onClose={() => setBulkPackOpen(false)} title="Takeout Pack">
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Choose the pack added to online orders for each of the {selectedIds.size} selected item{selectedIds.size === 1 ? '' : 's'}.
          </p>
          <SearchableSelect options={packOptions()} value={bulkPackChoice} onChange={setBulkPackChoice} placeholder="Search your menu" />
          <Button className="w-full" isLoading={bulkSetPack.isPending} onClick={() => bulkSetPack.mutate(Array.from(selectedIds))}>
            Apply
          </Button>
        </div>
      </Modal>

      <ConfirmDialog
        isOpen={bulkDeleteOpen}
        onClose={() => setBulkDeleteOpen(false)}
        onConfirm={() => bulkDelete.mutate(Array.from(selectedIds))}
        title={`Delete ${selectedIds.size} item${selectedIds.size === 1 ? '' : 's'}?`}
        description="This cannot be undone, even for items with past orders."
        confirmText="Delete"
        isDangerous
        isLoading={bulkDelete.isPending}
      />

      <CsvImportModal
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import Menu Items"
        columns={CSV_COLUMNS}
        sampleFilename="menu-items-sample.csv"
        sampleRows={CSV_SAMPLE_ROWS}
        onImportRow={async (row) => {
          // Accepts "1,200.00", "₦1,200" and, for a dollar item, "$20"
          const price = parseMenuPrice(row.price)

          // Categories may be semicolon- or slash-separated (e.g. a flattened "Bar / Cold Drinks" path).
          const categoryNames = row.categories
            .split(/[;/]/)
            .map((n) => n.trim())
            .filter(Boolean)

          const categoryIds: string[] = []
          for (const wantedName of categoryNames) {
            const key = wantedName.toLowerCase()
            let id = categoryCacheRef.current.get(key)
            if (!id) {
              const created = await menuCategoriesApi.create({ name: wantedName })
              id = created.id
              categoryCacheRef.current.set(key, id)
            }
            categoryIds.push(id)
          }

          await menuItemsApi.create({
            name: row.name,
            description: row.description || undefined,
            ...price,
            categoryIds,
          })
        }}
        onImported={() => {
          queryClient.invalidateQueries({ queryKey: ['menu-items'] })
          queryClient.invalidateQueries({ queryKey: ['menu-categories'] })
        }}
      />
    </div>
  )
}

function FoodCostBadge({ item, className }: { item: MenuItem; className?: string }) {
  const margin = plateMargin(item.price, item.plateCost)
  if (!margin || margin.foodCostPct == null) return null
  return (
    <Badge variant={FOOD_COST_BADGE[margin.level]} className={className} title={`Plate cost ${formatCurrency(margin.plateCost)}`}>
      {margin.foodCostPct.toFixed(0)}% food cost
    </Badge>
  )
}
