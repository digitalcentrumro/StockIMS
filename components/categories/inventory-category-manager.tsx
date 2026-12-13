'use client'

import { useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { DetailSidePanel } from '@/components/history/detail-side-panel'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CategoryIcon } from '@/components/categories/category-icon'
import { CategoryIconPicker, type CategoryIconPickerValue } from '@/components/categories/category-icon-picker'
import { useToast } from '@/components/providers/toast-context'
import { defaultCategoryIconKey, type CategoryIconType } from '@/lib/category-icons'

export type InventoryCategory = {
  id: string
  name: string
  iconType: CategoryIconType | string
  iconKey: string | null
  iconSvg: string | null
  _count?: Record<string, number>
}

const emptyIcon = (name = ''): CategoryIconPickerValue => ({
  iconType: 'POOL',
  iconKey: defaultCategoryIconKey(name),
  iconSvg: '',
})

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: 'no-store' })
  if (!response.ok) throw new Error(`Request failed: ${response.status}`)
  return response.json()
}

async function sendJson<T>(url: string, method: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(payload.error || 'Failed to save category')
  return payload
}

export function InventoryCategoryManager({
  open,
  onOpenChange,
  endpoint,
  queryKey,
  title,
  description,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  endpoint: string
  queryKey: readonly unknown[]
  title: string
  description: string
}) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [form, setForm] = useState<{ id: string | null; name: string; icon: CategoryIconPickerValue }>({
    id: null,
    name: '',
    icon: emptyIcon(),
  })
  const { data: categories = [] } = useQuery({
    queryKey,
    queryFn: () => fetchJson<InventoryCategory[]>(endpoint),
  })

  const saveMutation = useMutation({
    mutationFn: () => {
      const body = {
        name: form.name.trim(),
        iconType: form.icon.iconType,
        iconKey: form.icon.iconKey,
        iconSvg: form.icon.iconSvg,
      }
      return form.id
        ? sendJson<InventoryCategory>(`${endpoint}/${form.id}`, 'PUT', body)
        : sendJson<InventoryCategory>(endpoint, 'POST', body)
    },
    onSuccess: async () => {
      setForm({ id: null, name: '', icon: emptyIcon() })
      await queryClient.invalidateQueries({ queryKey })
      toast.showSuccess('Category saved')
    },
    onError: (error: Error) => toast.showError(error.message),
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await fetch(`${endpoint}/${id}`, { method: 'DELETE' })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || 'Failed to delete category')
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey })
      toast.showSuccess('Category deleted')
    },
    onError: (error: Error) => toast.showError(error.message),
  })

  const startEdit = (category: InventoryCategory) => {
    setForm({
      id: category.id,
      name: category.name,
      icon: {
        iconType: category.iconType === 'CUSTOM_SVG' ? 'CUSTOM_SVG' : 'POOL',
        iconKey: category.iconKey || defaultCategoryIconKey(category.name),
        iconSvg: category.iconSvg || '',
      },
    })
  }

  return (
    <DetailSidePanel
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      className="md:w-[min(100vw,760px)]"
    >
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">{form.id ? 'Edit category' : 'New category'}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-2">
              <Label>Name</Label>
              <Input
                value={form.name}
                onChange={(event) => {
                  const name = event.target.value
                  setForm((current) => ({
                    ...current,
                    name,
                    icon: current.icon.iconType === 'POOL' && !current.id
                      ? { ...current.icon, iconKey: defaultCategoryIconKey(name) }
                      : current.icon,
                  }))
                }}
                placeholder="Category name"
              />
            </div>
            <CategoryIconPicker value={form.icon} onChange={(icon) => setForm((current) => ({ ...current, icon }))} />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setForm({ id: null, name: '', icon: emptyIcon() })}>Reset</Button>
              <Button onClick={() => saveMutation.mutate()} disabled={!form.name.trim() || saveMutation.isPending}>
                <Plus className="h-4 w-4" />
                {form.id ? 'Save' : 'Create'}
              </Button>
            </div>
          </CardContent>
        </Card>

        <div className="space-y-2">
          {categories.map((category) => (
            <div key={category.id} className="flex items-center justify-between gap-3 rounded-lg border border-border/80 bg-card px-3 py-2.5">
              <div className="flex min-w-0 items-center gap-3">
                <CategoryIcon icon={category} className="h-9 w-9" />
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-foreground">{category.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {Object.values(category._count || {}).reduce((sum, value) => sum + Number(value || 0), 0)} linked records
                  </div>
                </div>
              </div>
              <div className="flex gap-1">
                <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => startEdit(category)}>
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive hover:text-destructive" onClick={() => deleteMutation.mutate(category.id)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </DetailSidePanel>
  )
}
