'use client'

import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useToast } from '@/components/providers/toast-context'
import {
  ASSET_TAG_ENTITIES,
  AssetTagEntity,
  AssetTagSettings,
  DEFAULT_ASSET_TAG_SETTINGS,
  normalizeAssetTagPrefix,
} from '@/lib/asset-tag-format'

const ENTITY_LABELS: Record<AssetTagEntity, string> = {
  EQUIPMENT: 'Equipment',
  ACCESSORY: 'Accessories',
  CONSUMABLE: 'Consumables',
  COMPONENT: 'Components',
  NETWORKING: 'Networking',
}
export function AssetTagSettingsConfig({ onClose }: { onClose: () => void }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<AssetTagSettings>(DEFAULT_ASSET_TAG_SETTINGS)
  const [saving, setSaving] = useState(false)
  const { data } = useQuery<{ settings: AssetTagSettings }>({
    queryKey: ['settings', 'asset-tags'],
    queryFn: async () => {
      const response = await fetch('/api/settings/asset-tags', { cache: 'no-store' })
      if (!response.ok) throw new Error('Failed to load asset-tag settings')
      return response.json()
    },
  })

  useEffect(() => {
    if (data?.settings) setDraft(data.settings)
  }, [data])

  const save = async () => {
    setSaving(true)
    try {
      const response = await fetch('/api/settings/asset-tags', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.error || 'Failed to save asset-tag settings')
      await queryClient.invalidateQueries({ queryKey: ['settings', 'asset-tags'] })
      toast.showSuccess('Asset-tag prefixes saved for newly generated tags.')
      onClose()
    } catch (error) {
      toast.showError(error instanceof Error ? error.message : 'Failed to save asset-tag settings')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border/80 bg-muted/20 p-3 text-sm">
        <div className="font-medium">PREFIX-TYPE-CATEGORY-SEQUENCE</div>
        <p className="mt-1 text-xs text-muted-foreground">
          Codes are permanent and expand automatically from 01-01-01. Prefix changes apply only to new tags; existing tags never change.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {ASSET_TAG_ENTITIES.map((entity) => (
          <div key={entity} className="space-y-2 rounded-lg border border-border/80 p-3">
            <Label htmlFor={`asset-tag-prefix-${entity}`}>{ENTITY_LABELS[entity]} prefix</Label>
            <Input
              id={`asset-tag-prefix-${entity}`}
              value={draft.prefixes[entity]}
              maxLength={5}
              onChange={(event) => setDraft((current) => ({
                prefixes: {
                  ...current.prefixes,
                  [entity]: normalizeAssetTagPrefix(event.target.value, ''),
                },
              }))}
              className="font-mono uppercase"
            />
            <div className="text-xs text-muted-foreground">
              Preview: <span className="font-mono font-medium text-foreground">{draft.prefixes[entity] || '—'}-01-01-01</span>
            </div>
          </div>
        ))}
      </div>
      <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
        <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save Prefixes'}</Button>
      </div>
    </div>
  )
}
