'use client'

import { useMemo, useState } from 'react'
import { Code2, Grid3X3, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { CategoryIcon } from '@/components/categories/category-icon'
import { CATEGORY_ICON_OPTIONS, DEFAULT_CATEGORY_ICON_KEY, type CategoryIconType } from '@/lib/category-icons'
import { cn } from '@/lib/utils'

export type CategoryIconPickerValue = {
  iconType: CategoryIconType
  iconKey: string
  iconSvg: string
}

export function CategoryIconPicker({
  value,
  onChange,
}: {
  value: CategoryIconPickerValue
  onChange: (value: CategoryIconPickerValue) => void
}) {
  const [search, setSearch] = useState('')
  const filteredOptions = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return CATEGORY_ICON_OPTIONS
    return CATEGORY_ICON_OPTIONS.filter((option) => option.label.toLowerCase().includes(query) || option.key.includes(query))
  }, [search])

  const setIconType = (iconType: CategoryIconType) => {
    onChange({
      iconType,
      iconKey: value.iconKey || DEFAULT_CATEGORY_ICON_KEY,
      iconSvg: value.iconSvg,
    })
  }

  return (
    <div className="space-y-3 rounded-lg border border-border/80 bg-muted/15 p-3">
      <div className="flex items-center gap-2">
        <Button type="button" size="sm" variant={value.iconType === 'POOL' ? 'default' : 'outline'} onClick={() => setIconType('POOL')}>
          <Grid3X3 className="h-4 w-4" />
          Icon pool
        </Button>
        <Button type="button" size="sm" variant={value.iconType === 'CUSTOM_SVG' ? 'default' : 'outline'} onClick={() => setIconType('CUSTOM_SVG')}>
          <Code2 className="h-4 w-4" />
          Custom SVG
        </Button>
      </div>

      {value.iconType === 'POOL' ? (
        <div className="space-y-2">
          <Label>Icon</Label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(event) => setSearch(event.target.value)} className="pl-9" placeholder="Search icons..." />
          </div>
          <div className="grid max-h-52 grid-cols-4 gap-2 overflow-y-auto sm:grid-cols-6">
            {filteredOptions.map((option) => {
              const active = value.iconKey === option.key
              return (
                <button
                  key={option.key}
                  type="button"
                  title={option.label}
                  aria-label={`Select ${option.label} icon`}
                  onClick={() => onChange({ ...value, iconType: 'POOL', iconKey: option.key })}
                  className={cn(
                    'flex h-12 items-center justify-center rounded-md border border-border/70 bg-background transition-colors hover:border-primary/40 hover:bg-accent',
                    active && 'border-primary bg-primary/10 text-primary',
                  )}
                >
                  <CategoryIcon icon={{ iconType: 'POOL', iconKey: option.key }} className="h-8 w-8 border-0 bg-transparent" />
                </button>
              )
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <Label>SVG markup</Label>
          <Textarea
            value={value.iconSvg}
            onChange={(event) => onChange({ ...value, iconType: 'CUSTOM_SVG', iconSvg: event.target.value })}
            placeholder="<svg viewBox=&quot;0 0 24 24&quot;>...</svg>"
            className="min-h-32 font-mono text-xs"
          />
          <p className="text-xs text-muted-foreground">
            SVG is sanitized on save. Scripts, event handlers, styles, external references, and unsafe URLs are removed.
          </p>
        </div>
      )}
    </div>
  )
}
