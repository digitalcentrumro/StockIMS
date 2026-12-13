'use client'

import { Input } from '@/components/ui/input'
import { parseStandardAssetTag, replaceAssetTagSequence } from '@/lib/asset-tag-format'

export function AssetTagSequenceField({
  value,
  onChange,
  editable,
}: {
  value: string
  onChange: (value: string) => void
  editable: boolean
}) {
  const parsed = value ? parseStandardAssetTag(value) : null
  if (!editable) {
    return (
      <Input value={value} readOnly placeholder="Generated automatically" className="font-mono" />
    )
  }
  if (!parsed) {
    return (
      <div className="space-y-1.5">
        <Input value={value} readOnly className="font-mono" />
        <p className="text-xs text-muted-foreground">This legacy tag is preserved but does not use the editable four-part format.</p>
      </div>
    )
  }
  const base = value.slice(0, value.lastIndexOf('-') + 1)
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_120px] gap-2">
        <Input value={base} disabled className="font-mono" aria-label="Locked asset-tag prefix and codes" />
        <Input
          type="number"
          min="1"
          max="999999"
          value={parsed.sequence}
          onChange={(event) => {
            const sequence = Number(event.target.value)
            if (Number.isSafeInteger(sequence) && sequence >= 1 && sequence <= 999999) {
              onChange(replaceAssetTagSequence(value, sequence))
            }
          }}
          className="font-mono"
          aria-label="Editable asset-tag sequence"
        />
    </div>
  )
}
