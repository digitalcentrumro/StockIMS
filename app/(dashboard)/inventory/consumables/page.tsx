'use client'

import { useCallback, useDeferredValue, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { keepPreviousPageDataForSameContext } from '@/lib/pagination-query'
import { MagnifyingGlass, Minus, Package, PencilSimple, Plus, Trash, WarningCircle } from '@phosphor-icons/react'
import { FolderPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Pagination as SharedPagination } from '@/components/ui/page-patterns'
import { DetailSidePanel } from '@/components/history/detail-side-panel'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { FilterDropdown } from '@/components/ui/filter-dropdown'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { DetailPill } from '@/components/ui/detail-pill'
import { CategoryIcon } from '@/components/categories/category-icon'
import { InventoryCategoryManager, type InventoryCategory } from '@/components/categories/inventory-category-manager'
import { useToast } from '@/components/providers/toast-context'
import { DEFAULT_PAGE_SIZE } from '@/lib/ui-constants'
import { useCostSettings } from '@/lib/hooks/use-cost-settings'
import { CopyButton } from '@/components/ui/copy-button'
import { AssetTagField } from '@/components/inventory/asset-tag-field'
import { formatConsumableQuantity, formatConsumableUnit } from '@/lib/consumable-units'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { searchPlaceholder } from '@/lib/search-contracts'

const PAGE_SIZE = DEFAULT_PAGE_SIZE

interface Office {
  id: string
  name: string
}

interface Consumable {
  id: string
  name: string
  category: string | null
  categoryId: string | null
  assetTag: string | null
  consumableCategory?: InventoryCategory | null
  quantity: number
  minimumStock: number
  unit: string | null
  office: Office
  unitCost: number | null
  currency: string | null
}

const EMPTY_CONSUMABLES: Consumable[] = []
const EMPTY_CATEGORIES: InventoryCategory[] = []
const CONSUMABLE_UNIT_OPTIONS = [
  { value: 'piece', label: 'Pieces' },
  { value: 'box', label: 'Boxes' },
  { value: 'pack', label: 'Packs' },
  { value: 'cartridge', label: 'Cartridges' },
  { value: 'bottle', label: 'Bottles' },
  { value: 'roll', label: 'Rolls' },
  { value: '__custom__', label: 'Custom unit…' },
]
const COMMON_CONSUMABLE_UNITS = new Set(CONSUMABLE_UNIT_OPTIONS.slice(0, -1).map((option) => option.value))
type ConsumableTransactionAction = 'ADD' | 'CONSUME'
type QuantityPopoverState = {
  consumableId: string
  action: ConsumableTransactionAction
  quantity: string
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', ...init })
  if (!response.ok) throw new Error(`Request failed: ${response.status}`)
  return response.json()
}

function consumableCategoryName(item: Pick<Consumable, 'category' | 'consumableCategory'>) {
  return item.consumableCategory?.name || item.category || 'Uncategorized'
}

interface ConsumablesPageData {
  items: Consumable[]
  pageInfo: { page: number; pageSize: number; totalItems: number; totalPages: number }
  summary: { total: number; stocked: number; lowStock: number }
}

function StockSummary({ item }: { item: Consumable }) {
  const difference = item.quantity - item.minimumStock
  return (
    <div className="min-w-[210px] space-y-1">
      <div className="text-sm font-semibold tabular-nums">{item.quantity} {formatConsumableUnit(item.unit, item.quantity)} available</div>
      <div className="text-xs text-muted-foreground">Minimum stock: {item.minimumStock} {formatConsumableUnit(item.unit, item.minimumStock)}</div>
      <div className={`text-xs font-medium ${difference < 0 ? 'text-destructive' : 'text-emerald-600 dark:text-emerald-400'}`}>
        {difference < 0
          ? `${Math.abs(difference)} ${formatConsumableUnit(item.unit, Math.abs(difference))} below minimum`
          : difference === 0
            ? 'At minimum stock level'
            : `${difference} ${formatConsumableUnit(item.unit, difference)} above minimum`}
      </div>
    </div>
  )
}

// react-doctor-disable-next-line react-doctor/no-giant-component -- ConsumablesPage is an existing dense inventory workflow; component extraction belongs in a dedicated refactor.
export default function ConsumablesPage() {
  const toast = useToast()
  const queryClient = useQueryClient()
  const costSettings = useCostSettings()
  const [form, setForm] = useState({ name: '', categoryId: '', category: '', assetTag: '', officeId: '', quantity: '0', minimumStock: '0', unit: 'piece', unitCost: '', currency: 'EUR' })
  const [editingId, setEditingId] = useState<string | null>(null)
  const [assetTagTouched, setAssetTagTouched] = useState(false)
  const [addPanelOpen, setAddPanelOpen] = useState(false)
  const [categoryPanelOpen, setCategoryPanelOpen] = useState(false)
  const [search, setSearch] = useState('')
  useEffect(() => {
    const requestedSearch = new URLSearchParams(window.location.search).get('search')
    if (requestedSearch) setSearch(requestedSearch)
  }, [])
  const [categoryFilter, setCategoryFilter] = useState('')
  const [officeFilter, setOfficeFilter] = useState('')
  const [stockFilter, setStockFilter] = useState('')
  const [currentPage, setCurrentPage] = useState(1)
  const [quantityPopover, setQuantityPopover] = useState<QuantityPopoverState | null>(null)
  const deferredSearch = useDeferredValue(search)

  const { data: offices = [] } = useQuery({ queryKey: ['offices'], queryFn: () => fetchJson<Office[]>('/api/offices') })
  const { data: consumableCategories = EMPTY_CATEGORIES } = useQuery({ queryKey: ['consumable-categories'], queryFn: () => fetchJson<InventoryCategory[]>('/api/consumable-categories') })
  const consumablesQueryKey = ['consumables', 'page', currentPage, deferredSearch, categoryFilter, officeFilter, stockFilter] as const
  const { data, isFetching, isPlaceholderData } = useQuery({
    queryKey: consumablesQueryKey,
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ paged: 'true', page: String(currentPage), pageSize: String(PAGE_SIZE) })
      if (deferredSearch.trim()) params.set('search', deferredSearch.trim())
      if (categoryFilter) params.set('category', categoryFilter)
      if (officeFilter) params.set('officeId', officeFilter)
      if (stockFilter) params.set('stock', stockFilter)
      return fetchJson<ConsumablesPageData>(`/api/consumables?${params}`, { signal })
    },
    placeholderData: (previous, previousQuery) => keepPreviousPageDataForSameContext(
      previous,
      previousQuery,
      consumablesQueryKey,
      2,
    ),
  })
  const consumables = data?.items || EMPTY_CONSUMABLES
  const categoryById = useMemo(() => new Map(consumableCategories.map((category) => [category.id, category])), [consumableCategories])
  const categoryOptions = useMemo(() => [{ value: '', label: 'Select category' }, ...consumableCategories.map((category) => ({ value: category.id, label: category.name }))], [consumableCategories])

  const saveMutation = useMutation({
    mutationFn: async () => {
      const selectedCategory = categoryById.get(form.categoryId)
      const response = await fetch(editingId ? `/api/consumables/${editingId}` : '/api/consumables', {
        method: editingId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          category: selectedCategory?.name || form.category || null,
          quantity: Number(form.quantity || 0),
          minimumStock: Number(form.minimumStock || 0),
          unitCost: form.unitCost ? Number(form.unitCost) : null,
        }),
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error || 'Failed to save consumable')
      return payload
    },
    onSuccess: async () => {
      setForm({ name: '', categoryId: '', category: '', assetTag: '', officeId: '', quantity: '0', minimumStock: '0', unit: 'piece', unitCost: '', currency: 'EUR' })
      setEditingId(null)
      setAssetTagTouched(false)
      setAddPanelOpen(false)
      await queryClient.invalidateQueries({ queryKey: ['consumables'] })
      toast.showSuccess('Consumable saved')
    },
    onError: (error: Error) => toast.showError(error.message),
  })

  const editConsumable = (item: Consumable) => {
    setEditingId(item.id)
    setForm({ name: item.name, categoryId: item.categoryId || '', category: item.category || '', assetTag: item.assetTag || '', officeId: item.office.id, quantity: String(item.quantity), minimumStock: String(item.minimumStock), unit: item.unit || '', unitCost: item.unitCost == null ? '' : String(item.unitCost), currency: item.currency || 'EUR' })
    setAssetTagTouched(true)
    setAddPanelOpen(true)
  }
  const deleteConsumable = (item: Consumable) => {
    toast.showConfirm(`Delete ${item.name}? This cannot be undone.`, async () => {
      const response = await fetch(`/api/consumables/${item.id}`, { method: 'DELETE' })
      if (!response.ok) { const payload = await response.json(); toast.showError(payload.error || 'Failed to delete consumable'); return }
      await queryClient.invalidateQueries({ queryKey: ['consumables'] })
      toast.showSuccess('Consumable deleted')
    })
  }

  const generateConsumableAssetTag = useCallback(async () => {
    if (!form.officeId || !form.name) return
    const selectedCategory = categoryById.get(form.categoryId)
    const response = await fetch('/api/inventory/asset-tags/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        entity: 'consumable',
        officeId: form.officeId,
        categoryId: form.categoryId || null,
        categoryName: selectedCategory?.name || form.category || null,
        name: form.name,
      }),
    })
    const payload = await response.json()
    if (!response.ok) throw new Error(payload.error || 'Failed to generate asset tag')
    setForm((value) => ({ ...value, assetTag: payload.assetTag }))
    setAssetTagTouched(true)
  }, [categoryById, form])

  useEffect(() => {
    if (editingId || assetTagTouched || !form.name.trim() || !form.categoryId || !form.officeId) return
    const timeout = window.setTimeout(() => {
      generateConsumableAssetTag().catch(() => {})
    }, 350)
    return () => window.clearTimeout(timeout)
  }, [assetTagTouched, editingId, form.name, form.categoryId, form.officeId, generateConsumableAssetTag])

  const transactionMutation = useMutation({
    mutationFn: async ({ consumableId, action, quantity }: { consumableId: string; action: 'ADD' | 'CONSUME'; quantity: number }) => {
      const response = await fetch('/api/consumables/transaction', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ consumableId, action, quantity }),
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error || 'Failed to update stock')
      return payload
    },
    onMutate: async ({ consumableId, action, quantity }) => {
      await queryClient.cancelQueries({ queryKey: ['consumables'] })
      const snapshots = queryClient.getQueriesData<ConsumablesPageData>({ queryKey: ['consumables'] })
      queryClient.setQueriesData<ConsumablesPageData>({ queryKey: ['consumables'] }, (current) => {
        if (!current) return current
        const existing = current.items.find((item) => item.id === consumableId)
        if (!existing) return current
        const nextQuantity = action === 'ADD' ? existing.quantity + quantity : existing.quantity - quantity
        const wasStocked = existing.quantity > 0
        const isStocked = nextQuantity > 0
        const wasLowStock = existing.quantity <= existing.minimumStock
        const isLowStock = nextQuantity <= existing.minimumStock
        return {
          ...current,
          items: current.items.map((item) => item.id === consumableId ? { ...item, quantity: nextQuantity } : item),
          summary: {
            ...current.summary,
            stocked: current.summary.stocked + Number(isStocked) - Number(wasStocked),
            lowStock: current.summary.lowStock + Number(isLowStock) - Number(wasLowStock),
          },
        }
      })
      setQuantityPopover(null)
      return { snapshots }
    },
    onSuccess: (updated: Consumable) => {
      queryClient.setQueriesData<ConsumablesPageData>({ queryKey: ['consumables'] }, (current) => current ? {
        ...current,
        items: current.items.map((item) => item.id === updated.id ? { ...item, ...updated } : item),
      } : current)
      setQuantityPopover(null)
      toast.showSuccess('Stock updated')
    },
    onError: (error: Error, _variables, context) => {
      context?.snapshots.forEach(([queryKey, snapshot]) => queryClient.setQueryData(queryKey, snapshot))
      toast.showError(error.message)
    },
  })

  const categoryNames = useMemo(() => consumableCategories.map((category) => category.name).sort((a, b) => a.localeCompare(b)), [consumableCategories])

  const filteredConsumables = consumables

  const totalPages = data?.pageInfo.totalPages ?? 1
  const page = data?.pageInfo.page ?? currentPage
  const paginatedConsumables = filteredConsumables
  const lowStockCount = data?.summary.lowStock ?? 0
  const stockedProducts = data?.summary.stocked ?? 0

  const commitTransaction = (item: Consumable, action: ConsumableTransactionAction, quantity: number) => {
    if (!Number.isInteger(quantity) || quantity <= 0) {
      toast.showError('Quantity must be a positive whole number')
      return
    }

    transactionMutation.mutate({ consumableId: item.id, action, quantity })
  }

  const runTransaction = (item: Consumable, value: string) => {
    if (!value) return
    const [action, mode] = value.split(':') as [ConsumableTransactionAction, 'ONE' | 'MULTIPLE']
    if (mode === 'MULTIPLE') {
      setQuantityPopover({ consumableId: item.id, action, quantity: '1' })
      return
    }

    commitTransaction(item, action, 1)
  }

  return (
    <div className="space-y-5">
      <div className="border-b border-border/70 pb-4">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md border border-primary/20 bg-primary/10 text-primary">
              <Package className="h-5 w-5" weight="duotone" />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight md:text-2xl">Consumables</h1>
              <p className="mt-1 text-sm text-muted-foreground">Track office-level consumable stock and minimum thresholds.</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setCategoryPanelOpen(true)}>
              <FolderPlus className="h-4 w-4" />
              Catalog Settings
            </Button>
            <Button onClick={() => setAddPanelOpen(true)}>
              <Plus className="h-4 w-4" />
              Add Consumable
            </Button>
          </div>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <StatCard icon={Package} label="Consumables" value={data?.summary.total ?? 0} />
        <StatCard icon={Package} label="Products in Stock" value={stockedProducts} />
        <StatCard icon={WarningCircle} label="Low Stock" value={lowStockCount} />
      </div>

      <section className="space-y-3">
        <div className="grid gap-2 border-y border-border/70 bg-background py-3 md:grid-cols-4">
          <div className="space-y-2">
            <Label>Search</Label>
            <div className="relative">
              <MagnifyingGlass className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value)
                  setCurrentPage(1)
                }}
                className="pl-9"
                placeholder={searchPlaceholder('consumables')}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label>Category</Label>
            <FilterDropdown
              ariaLabel="Filter consumables by category"
              value={categoryFilter}
              onChange={(value) => { setCategoryFilter(value); setCurrentPage(1) }}
              options={[{ value: '', label: 'All categories' }, ...categoryNames.map((category) => ({ value: category, label: category }))]}
            />
          </div>
          <div className="space-y-2">
            <Label>Office</Label>
            <FilterDropdown ariaLabel="Filter consumables by office" value={officeFilter} onChange={(value) => { setOfficeFilter(value); setCurrentPage(1) }} options={[{ value: '', label: 'All offices' }, ...offices.map((office) => ({ value: office.id, label: office.name }))]} />
          </div>
          <div className="space-y-2">
            <Label>Stock state</Label>
            <FilterDropdown
              ariaLabel="Filter consumables by stock state"
              value={stockFilter}
              onChange={(value) => { setStockFilter(value); setCurrentPage(1) }}
              options={[
                { value: '', label: 'All stock states' },
                { value: 'OK', label: 'OK' },
                { value: 'LOW', label: 'Low stock' },
              ]}
            />
          </div>
        </div>

        <div className="space-y-2 md:hidden">
          {paginatedConsumables.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border/80 px-3 py-8 text-center text-sm text-muted-foreground">No consumables found.</div>
          ) : null}
          {paginatedConsumables.map((item) => {
            const lowStock = item.quantity <= item.minimumStock
            return (
              <article key={item.id} className="rounded-lg border border-border/80 bg-card p-3 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <CategoryIcon icon={item.consumableCategory || { iconType: 'POOL', iconKey: undefined }} fallbackName={consumableCategoryName(item)} className="h-9 w-9" />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">{item.name}</div>
                      <div className="mt-0.5 truncate text-xs text-muted-foreground">{consumableCategoryName(item)} / {item.office.name}</div>
                    </div>
                  </div>
                  <DetailPill variant={lowStock ? 'warning' : 'success'}>{lowStock ? 'Low stock' : 'Healthy'}</DetailPill>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border/70 pt-3 text-xs">
                  <div className="col-span-2">
                    <div className="text-muted-foreground">Stock</div>
                    <StockSummary item={item} />
                  </div>
                  <div>
                    <div className="text-muted-foreground">Office</div>
                    <div className="truncate font-medium">{item.office.name}</div>
                  </div>
                  <div className="col-span-3">
                    <div className="text-muted-foreground">Asset Tag</div>
                    <div className="truncate font-medium">{item.assetTag || '-'}</div>
                  </div>
                </div>
                <div className="mt-3 overflow-x-auto pb-1">
                  <ConsumableActions
                    item={item}
                    quantityPopover={quantityPopover}
                    renderPopover={false}
                    disabled={transactionMutation.isPending}
                    onActionSelect={(value) => runTransaction(item, value)}
                    onQuantityChange={(quantity) => quantityPopover && setQuantityPopover({ ...quantityPopover, quantity })}
                    onClose={() => setQuantityPopover(null)}
                    onCommit={(action, quantity) => commitTransaction(item, action, quantity)}
                    onEdit={() => editConsumable(item)}
                    onDelete={() => void deleteConsumable(item)}
                  />
                </div>
              </article>
            )
          })}
        </div>

        <div className="hidden rounded-lg border border-border/80 bg-card md:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Asset Tag</TableHead>
                <TableHead>Office</TableHead>
                <TableHead className="min-w-[260px]">Stock</TableHead>
                <TableHead>Status</TableHead>
                {costSettings.enabled && <TableHead>Cost</TableHead>}
                <TableHead className="w-[180px]">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedConsumables.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">No consumables found.</TableCell>
                </TableRow>
              ) : null}
              {paginatedConsumables.map((item) => {
                const lowStock = item.quantity <= item.minimumStock
                return (
                  <TableRow key={item.id}>
                    <TableCell className="font-medium">
                      <div className="flex min-w-0 items-center gap-3">
                        <CategoryIcon icon={item.consumableCategory || { iconType: 'POOL', iconKey: undefined }} fallbackName={consumableCategoryName(item)} className="h-9 w-9" />
                        <span className="truncate">{item.name}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex min-w-0 items-center gap-2">
                        <CategoryIcon icon={item.consumableCategory || { iconType: 'POOL', iconKey: undefined }} fallbackName={consumableCategoryName(item)} className="h-7 w-7" />
                        <span className="truncate">{consumableCategoryName(item)}</span>
                      </div>
                    </TableCell>
                    <TableCell><div className="flex items-center gap-1">{item.assetTag || '-'}{item.assetTag ? <CopyButton text={item.assetTag} size="icon" variant="ghost" className="h-6 w-6" /> : null}</div></TableCell>
                    <TableCell>{item.office.name}</TableCell>
                    <TableCell><StockSummary item={item} /></TableCell>
                    <TableCell>
                      <DetailPill variant={lowStock ? 'warning' : 'success'}>{lowStock ? 'Low stock' : 'Healthy'}</DetailPill>
                    </TableCell>
                    {costSettings.enabled && <TableCell>{item.unitCost == null ? '-' : `${item.unitCost.toLocaleString()} ${costSettings.currency}`}</TableCell>}
                    <TableCell>
                      <ConsumableActions
                        item={item}
                        quantityPopover={quantityPopover}
                        disabled={transactionMutation.isPending}
                        onActionSelect={(value) => runTransaction(item, value)}
                        onQuantityChange={(quantity) => quantityPopover && setQuantityPopover({ ...quantityPopover, quantity })}
                        onClose={() => setQuantityPopover(null)}
                        onCommit={(action, quantity) => commitTransaction(item, action, quantity)}
                        onEdit={() => editConsumable(item)}
                        onDelete={() => void deleteConsumable(item)}
                      />
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>

        <Pagination page={page} totalPages={totalPages} total={data?.pageInfo.totalItems ?? 0} onPageChange={setCurrentPage} disabled={isFetching && isPlaceholderData} />
      </section>

      <InventoryCategoryManager
        open={categoryPanelOpen}
        onOpenChange={setCategoryPanelOpen}
        endpoint="/api/consumable-categories"
        queryKey={['consumable-categories']}
        title="Manage Consumable Categories"
        description="Create reusable consumable categories and assign icons."
      />

      <DetailSidePanel
        open={addPanelOpen}
        onOpenChange={(open) => setAddPanelOpen(open)}
        title={editingId ? 'Edit Consumable' : 'Add Consumable'}
        description="Create or update office-level consumable stock."
        size="standard"
      >
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Name"><Input value={form.name} onChange={(event) => {
              if (!editingId) setAssetTagTouched(false)
              setForm({ ...form, name: event.target.value, ...(!editingId ? { assetTag: '' } : {}) })
            }} /></Field>
            <Field label="Category">
              <FilterDropdown
                ariaLabel="Select consumable category"
                value={form.categoryId}
                onChange={(value) => {
                  const category = categoryById.get(value)
                  setForm({ ...form, categoryId: value, category: category?.name || '' })
                  setAssetTagTouched(false)
                }}
                options={categoryOptions}
              />
            </Field>
            <Field label="Office">
              <Select value={form.officeId} onChange={(event) => setForm({ ...form, officeId: event.target.value })}>
                <option value="">Select office</option>
                {offices.map((office) => <option key={office.id} value={office.id}>{office.name}</option>)}
              </Select>
            </Field>
            <Field label="Unit of measure">
              <div className="space-y-2">
                <FilterDropdown
                  ariaLabel="Select consumable unit of measure"
                  value={COMMON_CONSUMABLE_UNITS.has(form.unit) ? form.unit : '__custom__'}
                  onChange={(value) => setForm({ ...form, unit: value === '__custom__' ? '' : value })}
                  options={CONSUMABLE_UNIT_OPTIONS}
                />
                {!COMMON_CONSUMABLE_UNITS.has(form.unit) ? (
                  <Input value={form.unit} onChange={(event) => setForm({ ...form, unit: event.target.value })} placeholder="Enter a custom unit" />
                ) : null}
              </div>
            </Field>
            <AssetTagField value={form.assetTag} editable={Boolean(editingId)} onChange={(assetTag) => setForm({ ...form, assetTag })} />
            <Field label="Current stock"><Input type="number" min="0" value={form.quantity} onChange={(event) => setForm({ ...form, quantity: event.target.value })} /></Field>
            <Field label="Low-stock threshold"><Input type="number" min="0" value={form.minimumStock} onChange={(event) => setForm({ ...form, minimumStock: event.target.value })} /></Field>
            {costSettings.enabled && <Field label={`Cost per unit (${costSettings.currency}, optional)`}><Input type="number" min="0" step="0.01" value={form.unitCost} onChange={(event) => setForm({ ...form, unitCost: event.target.value })} /></Field>}
          </div>
          <div className="flex justify-end border-t border-border/70 pt-4">
            <Button onClick={() => saveMutation.mutate()} disabled={!form.name || !form.categoryId || !form.officeId || !form.unit.trim() || saveMutation.isPending}>
              <Plus className="h-4 w-4" />
              {editingId ? 'Save Changes' : 'Save Consumable'}
            </Button>
          </div>
        </div>
      </DetailSidePanel>
    </div>
  )
}

function ConsumableActions({
  item,
  quantityPopover,
  renderPopover = true,
  disabled,
  onActionSelect,
  onQuantityChange,
  onClose,
  onCommit,
  onEdit,
  onDelete,
}: {
  item: Consumable
  quantityPopover: QuantityPopoverState | null
  renderPopover?: boolean
  disabled: boolean
  onActionSelect: (value: string) => void
  onQuantityChange: (quantity: string) => void
  onClose: () => void
  onCommit: (action: ConsumableTransactionAction, quantity: number) => void
  onEdit: () => void
  onDelete: () => void
}) {
  const activePopover = quantityPopover?.consumableId === item.id ? quantityPopover : null

  return (
    <div className="relative">
      <div className="flex flex-nowrap items-center gap-1 overflow-visible">
        <Button size="icon" variant="ghost" className="h-8 w-8" title="Edit" aria-label="Edit consumable" onClick={onEdit}><PencilSimple className="h-4 w-4" /></Button>
        <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" title="Delete" aria-label="Delete consumable" onClick={onDelete}><Trash className="h-4 w-4" /></Button>
        <Button size="icon" variant="ghost" className="h-8 w-8" title={`Add ${formatConsumableUnit(item.unit, 2)}`} aria-label={`Add ${formatConsumableUnit(item.unit, 2)}`} disabled={disabled} onClick={() => onActionSelect('ADD:MULTIPLE')}><Plus className="h-4 w-4" /></Button>
        <Button size="icon" variant="ghost" className="h-8 w-8" title={`Use ${formatConsumableUnit(item.unit, 2)}`} aria-label={`Use ${formatConsumableUnit(item.unit, 2)}`} disabled={disabled} onClick={() => onActionSelect('CONSUME:MULTIPLE')}><Minus className="h-4 w-4" /></Button>
      </div>
      {renderPopover && activePopover ? (
        <Dialog open onOpenChange={(nextOpen) => { if (!nextOpen) onClose() }}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>
                {activePopover.action === 'ADD' ? `Add ${formatConsumableUnit(item.unit, 2)}` : `Use ${formatConsumableUnit(item.unit, 2)}`}
              </DialogTitle>
              <DialogDescription className="truncate">{item.name}</DialogDescription>
            </DialogHeader>
          <Label className="text-xs">Number of {formatConsumableUnit(item.unit, 2)}</Label>
          <div className="mt-1.5 flex items-center gap-2">
            <Button type="button" variant="outline" size="icon" aria-label="Decrease quantity" onClick={() => onQuantityChange(String(Math.max(1, Number(activePopover.quantity) - 1)))}><Minus className="h-4 w-4" /></Button>
            <Input id={`consumable-qty-${item.id}`} type="number" min="1" step="1" autoFocus className="text-center" value={activePopover.quantity} onChange={(event) => onQuantityChange(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') onCommit(activePopover.action, Number(activePopover.quantity)) }} />
            <Button type="button" variant="outline" size="icon" aria-label="Increase quantity" onClick={() => onQuantityChange(String(Math.max(1, Number(activePopover.quantity) + 1)))}><Plus className="h-4 w-4" /></Button>
          </div>
          <div className="mt-4 flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="button" disabled={disabled || Number(activePopover.quantity) < 1} onClick={() => onCommit(activePopover.action, Number(activePopover.quantity))}>
              {activePopover.action === 'ADD'
                ? `Add ${formatConsumableQuantity(Number(activePopover.quantity), item.unit)}`
                : `Use ${formatConsumableQuantity(Number(activePopover.quantity), item.unit)}`}
            </Button></div>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  )
}

function StatCard({ icon: Icon, label, value }: { icon: typeof Package; label: string; value: number }) {
  return (
    <div className="flex items-center gap-3 rounded-md border border-border/70 bg-muted/25 px-3 py-2.5 shadow-sm">
      <Icon className="h-4 w-4 text-muted-foreground" />
      <div>
        <div className="metric-number text-xl font-semibold">{value}</div>
        <div className="text-xs text-muted-foreground">{label}</div>
      </div>
    </div>
  )
}

function Pagination({ page, totalPages, total, onPageChange, disabled = false }: { page: number; totalPages: number; total: number; onPageChange: (page: number) => void; disabled?: boolean }) {
  return <SharedPagination page={page} pageCount={totalPages} totalItems={total} pageSize={PAGE_SIZE} itemLabel="items" onPageChange={onPageChange} disabled={disabled} />
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      {children}
    </div>
  )
}
