'use client'

import { AssetTagField } from '@/components/inventory/asset-tag-field'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export interface InventoryUnitDraft {
  assetTag: string
  serialNumber: string
}

export function InventoryUnitDraftEditor({
  units,
  noun,
  onChange,
}: {
  units: InventoryUnitDraft[]
  noun: string
  onChange: (units: InventoryUnitDraft[]) => void
}) {
  if (units.length === 0) return null

  const updateUnit = (index: number, patch: Partial<InventoryUnitDraft>) => {
    onChange(units.map((unit, unitIndex) => unitIndex === index ? { ...unit, ...patch } : unit))
  }

  return (
    <section className="space-y-3 rounded-lg border border-border/80 bg-muted/15 p-3">
      <div>
        <h3 className="text-sm font-semibold">Prepared units</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Review each {noun} identity. Asset tags are generated automatically; only the final sequence may be changed.
        </p>
      </div>
      <div className="max-h-[360px] space-y-3 overflow-y-auto pr-1">
        {units.map((unit, index) => (
          <div key={unit.assetTag} className="grid gap-3 rounded-md border border-border/70 bg-background p-3 md:grid-cols-[64px_minmax(220px,1fr)_minmax(190px,1fr)] md:items-end">
            <div className="text-sm font-medium text-muted-foreground">Unit {index + 1}</div>
            <AssetTagField value={unit.assetTag} editable onChange={(assetTag) => updateUnit(index, { assetTag })} />
            <div className="space-y-2">
              <Label>Serial Number</Label>
              <Input
                value={unit.serialNumber}
                onChange={(event) => updateUnit(index, { serialNumber: event.target.value })}
                placeholder="Optional"
              />
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
