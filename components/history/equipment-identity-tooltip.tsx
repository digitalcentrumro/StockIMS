'use client'

import { cloneElement, useId, useState, type MouseEvent, type ReactElement, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { maskLicenseKey, type EquipmentIdentifierValues } from '@/lib/equipment-identity-tooltip-data'

interface IdentityTooltipField {
  label: string
  value?: string | null
  displayValue?: string | null
  copyValue?: string | null
}

interface IdentityTriggerProps {
  onClick?: (event: MouseEvent<HTMLElement>) => void
  'aria-expanded'?: boolean
  'aria-haspopup'?: 'dialog'
}

function IdentityDetailsFields({ fields }: { fields: IdentityTooltipField[] }) {
  return (
    <div className="space-y-2">
      {fields.map(({ label, value, displayValue, copyValue }) => value ? (
        <div
          key={label}
          className="grid grid-cols-[max-content_minmax(0,1fr)] items-center gap-3 border-t border-border/60 pt-2 text-sm first:border-0 first:pt-0"
        >
          <span className="text-muted-foreground">{label}</span>
          <span className="flex min-w-0 items-center justify-end gap-1">
            <span className="min-w-0 truncate whitespace-nowrap font-mono font-medium text-foreground" title={displayValue || value}>
              {displayValue || value}
            </span>
            {copyValue !== null ? (
              <CopyButton
                text={copyValue ?? value}
                ariaLabel={`Copy ${label}`}
                variant="ghost"
                size="icon"
                className="h-7 w-7 shrink-0"
              />
            ) : null}
          </span>
        </div>
      ) : null)}
    </div>
  )
}

export function IdentityDetailsTooltip({
  title,
  fields,
  children,
  ariaLabel,
}: {
  title: string
  fields: IdentityTooltipField[]
  children: ReactElement<IdentityTriggerProps>
  ariaLabel: string
}) {
  const [tooltipOpen, setTooltipOpen] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const contentId = useId()
  const visibleFields = fields.filter((field) => Boolean(field.value))

  if (visibleFields.length === 0) return <>{children}</>

  const originalOnClick = children.props.onClick
  const trigger = cloneElement(children, {
    'aria-expanded': dialogOpen,
    'aria-haspopup': 'dialog',
    onClick: (event: MouseEvent<HTMLElement>) => {
      originalOnClick?.(event)
      if (event.defaultPrevented) return
      setTooltipOpen(false)
      setDialogOpen(true)
    },
  })

  return (
    <>
      <TooltipProvider delayDuration={0}>
        <Tooltip open={tooltipOpen && !dialogOpen} onOpenChange={setTooltipOpen}>
          <TooltipTrigger asChild>{trigger}</TooltipTrigger>
          <TooltipContent
            id={contentId}
            aria-label={ariaLabel}
            side="top"
            align="start"
            sideOffset={8}
            collisionPadding={16}
            className="z-[10050] w-max max-w-[calc(100vw-2rem)] rounded-lg p-3 sm:max-w-lg"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-2 text-xs font-semibold">{title}</div>
            <IdentityDetailsFields fields={visibleFields} />
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen} closeOnOutsideClick>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{ariaLabel}</DialogDescription>
          </DialogHeader>
          <IdentityDetailsFields fields={visibleFields} />
        </DialogContent>
      </Dialog>
    </>
  )
}

function equipmentFields(identifiers?: EquipmentIdentifierValues): IdentityTooltipField[] {
  return [
    { label: 'Asset Tag', value: identifiers?.assetTag },
    { label: 'Serial', value: identifiers?.serialNumber },
    { label: 'IMEI', value: identifiers?.imei },
  ]
}

export function EquipmentIdentityTooltip({
  name,
  identifiers,
}: {
  name: string
  identifiers?: EquipmentIdentifierValues
}): ReactNode {
  return (
    <IdentityDetailsTooltip
      title="Asset identifiers"
      fields={equipmentFields(identifiers)}
      ariaLabel={`Identifiers for ${name}`}
    >
      <button
        type="button"
        className="inline-flex cursor-help appearance-none border-0 bg-transparent p-0 text-left font-medium text-foreground underline decoration-dotted underline-offset-2 focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
        onClick={(event) => event.stopPropagation()}
      >
        {name}
      </button>
    </IdentityDetailsTooltip>
  )
}

export function AssetIdentifiersViewButton({
  name,
  identifiers,
}: {
  name: string
  identifiers?: EquipmentIdentifierValues
}) {
  return (
    <IdentityDetailsTooltip
      title="Asset identifiers"
      fields={equipmentFields(identifiers)}
      ariaLabel={`Identifiers for ${name}`}
    >
      <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={(event) => event.stopPropagation()}>
        View
        <span className="sr-only"> identifiers for {name}</span>
      </Button>
    </IdentityDetailsTooltip>
  )
}

export function LicenseIdentityTooltip({ name, licenseKey }: { name: string; licenseKey?: string | null }) {
  return (
    <IdentityDetailsTooltip
      title="License details"
      fields={[{ label: 'License key', value: licenseKey, displayValue: licenseKey ? maskLicenseKey(licenseKey) : null }]}
      ariaLabel={`License key for ${name}`}
    >
      <button
        type="button"
        className="inline-flex cursor-help appearance-none border-0 bg-transparent p-0 text-left font-medium text-foreground underline decoration-dotted underline-offset-2 focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
        onClick={(event) => event.stopPropagation()}
      >
        {name}
      </button>
    </IdentityDetailsTooltip>
  )
}

export function LicenseKeyViewButton({ value, emptyLabel = 'Seat license' }: { value?: string | null; emptyLabel?: string }) {
  if (!value) return <span className="text-muted-foreground">{emptyLabel}</span>
  return (
    <IdentityDetailsTooltip
      title="License details"
      fields={[{ label: 'License key', value, displayValue: value }]}
      ariaLabel="License key details"
    >
      <Button type="button" variant="outline" size="sm" className="h-7 px-2 font-mono text-xs" onClick={(event) => event.stopPropagation()}>
        View
        <span className="sr-only"> license key</span>
      </Button>
    </IdentityDetailsTooltip>
  )
}
