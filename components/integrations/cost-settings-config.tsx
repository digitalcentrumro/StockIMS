'use client'

import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useToast } from '@/components/providers/toast-context'
import { DEFAULT_COST_SETTINGS, type CostSettings } from '@/lib/cost-settings'

export function CostSettingsConfig({ onClose }: { onClose: () => void }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<CostSettings>({ ...DEFAULT_COST_SETTINGS })
  const [search, setSearch] = useState('')
  const [saving, setSaving] = useState(false)
  const { data } = useQuery<CostSettings>({ queryKey: ['cost-settings'], queryFn: async () => { const response = await fetch('/api/settings/costs'); return response.ok ? response.json() : { ...DEFAULT_COST_SETTINGS } } })
  useEffect(() => { if (data) setDraft(data) }, [data])
  const currencies = useMemo(() => {
    const names = new Intl.DisplayNames(['en'], { type: 'currency' })
    const codes = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('currency') : ['EUR', 'USD', 'GBP', 'RON']
    const normalizedSearch = search.toLowerCase()
    return codes.flatMap((code) => {
      const item = { code, label: `${names.of(code) || code} - ${code}` }
      return !normalizedSearch || item.label.toLowerCase().includes(normalizedSearch) ? [item] : []
    })
  }, [search])
  const current = draft
  const save = async () => {
    setSaving(true)
    try {
      const response = await fetch('/api/settings/costs', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(current) })
      if (!response.ok) throw new Error((await response.json()).error || 'Failed to save cost settings')
      await queryClient.invalidateQueries({ queryKey: ['cost-settings'] })
      toast.showSuccess('Cost and currency settings saved.')
      onClose()
    } catch (error) { toast.showError(error instanceof Error ? error.message : 'Failed to save settings') } finally { setSaving(false) }
  }
  return <div className="space-y-4">
    <div className="flex items-start justify-between gap-4 rounded-lg border p-3"><div><Label htmlFor="costs-enabled">Enable costs</Label><p className="mt-1 text-xs text-muted-foreground">Hide cost fields and analytics without deleting existing values.</p></div><Switch id="costs-enabled" checked={current.enabled} onCheckedChange={(enabled) => setDraft({ ...current, enabled })} /></div>
    <div className="space-y-2"><Label>Default currency</Label><Input placeholder="Search by name or code" value={search} onChange={(event) => setSearch(event.target.value)} /><div className="max-h-64 overflow-y-auto rounded-lg border">{currencies.map((currency) => <button key={currency.code} type="button" className={`block w-full px-3 py-2 text-left text-sm hover:bg-muted ${current.currency === currency.code ? 'bg-muted font-semibold' : ''}`} onClick={() => { setDraft({ ...current, currency: currency.code }); setSearch('') }}>{currency.label}</button>)}</div></div>
    <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button></div>
  </div>
}
