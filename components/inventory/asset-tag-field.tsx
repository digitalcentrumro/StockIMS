'use client'

import { useCallback, useState } from 'react'
import { Info } from '@phosphor-icons/react'
import { AssetTagSequenceField } from '@/components/inventory/asset-tag-sequence-field'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

const ASSET_TAG_HELP = 'Generated automatically from the inventory type, product, and category. Only the final sequence can be changed, and every tag must remain globally unique.'

export function AssetTagLabel({ className }: { className?: string }) {
  const [portalContainer, setPortalContainer] = useState<HTMLElement | null>(null)
  const setTriggerRef = useCallback((node: HTMLButtonElement | null) => {
    if (!node) return
    setPortalContainer(node.closest<HTMLElement>('dialog') ?? document.body)
  }, [])

  return (
    <span className={cn('inline-flex items-center gap-1.5 text-sm font-medium', className)}>
      <span>Asset Tag</span>
      <TooltipProvider delayDuration={200}>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              ref={setTriggerRef}
              type="button"
              aria-label={`Asset Tag information: ${ASSET_TAG_HELP}`}
              className="inline-flex h-4 w-4 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
            >
              <Info className="h-3.5 w-3.5" weight="bold" />
            </button>
          </TooltipTrigger>
          <TooltipContent
            portalContainer={portalContainer}
            side="top"
            sideOffset={8}
            className="max-w-72 px-3 py-2 text-left text-xs font-normal leading-relaxed"
          >
            {ASSET_TAG_HELP}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </span>
  )
}

export function AssetTagField({
  value,
  onChange,
  editable,
}: {
  value: string
  onChange: (value: string) => void
  editable: boolean
}) {
  return (
    <div className="space-y-2">
      <AssetTagLabel />
      <AssetTagSequenceField value={value} onChange={onChange} editable={editable} />
    </div>
  )
}
