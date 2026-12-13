'use client'

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/lib/utils'

export interface StockSegment {
  label: string
  value: number
  color: string
}

interface StockDistributionProps {
  label: string
  total: number
  segments: StockSegment[]
  detail?: string
  scaleTotal?: number
  className?: string
}

export function StockDistribution({ label, total, segments, detail, scaleTotal, className }: StockDistributionProps) {
  const triggerRef = useRef<HTMLDivElement>(null)
  const tooltipRef = useRef<HTMLDivElement>(null)
  const tooltipId = useId()
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)
  const visible = segments.filter((segment) => segment.value > 0)
  const denominator = Math.max(1, scaleTotal ?? visible.reduce((sum, segment) => sum + segment.value, 0), total)
  const description = segments.map((segment) => `${segment.label}: ${segment.value}`).join(', ')

  useLayoutEffect(() => {
    if (!open) return

    const updatePosition = () => {
      const trigger = triggerRef.current
      const tooltip = tooltipRef.current
      if (!trigger || !tooltip) return

      const triggerRect = trigger.getBoundingClientRect()
      const tooltipRect = tooltip.getBoundingClientRect()
      const viewportPadding = 8
      const gap = 8
      const spaceBelow = window.innerHeight - triggerRect.bottom
      const spaceAbove = triggerRect.top
      const renderBelow = spaceBelow >= tooltipRect.height + gap || spaceBelow >= spaceAbove
      const preferredTop = renderBelow
        ? triggerRect.bottom + gap
        : triggerRect.top - tooltipRect.height - gap
      const preferredLeft = triggerRect.left

      setPosition({
        left: Math.min(
          Math.max(viewportPadding, preferredLeft),
          Math.max(viewportPadding, window.innerWidth - tooltipRect.width - viewportPadding),
        ),
        top: Math.min(
          Math.max(viewportPadding, preferredTop),
          Math.max(viewportPadding, window.innerHeight - tooltipRect.height - viewportPadding),
        ),
      })
    }

    updatePosition()
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const closeOnOutsideInteraction = (event: PointerEvent) => {
      if (!triggerRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', closeOnOutsideInteraction)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideInteraction)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [open])

  return (
    <div
      ref={triggerRef}
      className={cn('relative min-w-[270px] py-0.5', className)}
      role="button"
      tabIndex={0}
      aria-expanded={open}
      aria-label={`${label}: ${total}. ${description}`}
      aria-describedby={open ? tooltipId : undefined}
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') setOpen(true)
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse') setOpen(false)
      }}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      onClick={() => {
        if (window.matchMedia('(hover: none)').matches) {
          setOpen(true)
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          setOpen(true)
        }
      }}
    >
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-semibold tabular-nums">{total.toLocaleString()} {label}</span>
        {detail ? <span className="truncate text-[11px] text-muted-foreground">{detail}</span> : null}
      </div>
      <div className="mt-1.5 flex h-2 overflow-hidden rounded-full bg-muted/80 ring-1 ring-border/40">
        {visible.map((segment) => (
          <span
            key={segment.label}
            className={cn('h-full origin-left animate-[stock-segment-in_500ms_cubic-bezier(0.22,1,0.36,1)_both]', segment.color)}
            style={{ width: `${(segment.value / denominator) * 100}%`, minWidth: '2px' }}
          />
        ))}
      </div>
      {open && typeof document !== 'undefined' ? createPortal(
        <div
          ref={tooltipRef}
          id={tooltipId}
          role="tooltip"
          className="pointer-events-none fixed z-[100] min-w-[240px] rounded-lg border border-border bg-popover p-3 text-popover-foreground shadow-xl"
          style={{
            left: position?.left ?? 0,
            top: position?.top ?? 0,
            visibility: position ? 'visible' : 'hidden',
          }}
        >
          <div className="mb-2 text-xs font-semibold">{label} breakdown</div>
          <div className="space-y-1.5">
            {segments.map((segment) => (
              <div key={segment.label} className="flex items-center justify-between gap-6 text-xs">
                <span className="flex items-center gap-2"><span className={cn('h-2 w-2 rounded-full', segment.color)} />{segment.label}</span>
                <strong className="tabular-nums">{segment.value.toLocaleString()}</strong>
              </div>
            ))}
          </div>
          {detail ? <div className="mt-2 border-t border-border pt-2 text-[11px] text-muted-foreground">{detail}</div> : null}
        </div>,
        document.body,
      ) : null}
    </div>
  )
}
