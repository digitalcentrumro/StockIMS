'use client'

import { useEffect, useId, useRef, type HTMLAttributes, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface DetailSidePanelProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: ReactNode
  children: ReactNode
  actions?: ReactNode
  className?: string
  contentClassName?: string
  adaptiveWidth?: boolean
  size?: 'compact' | 'standard' | 'wide' | 'workspace'
}

export function DetailSidePanelSections({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-detail-side-panel-sections="true"
      className={cn(
        'divide-y divide-border/60 [&>*]:py-2.5 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0',
        className,
      )}
      {...props}
    />
  )
}

export function DetailSidePanel({
  open,
  onOpenChange,
  title,
  description,
  children,
  actions,
  className,
  contentClassName,
  adaptiveWidth = false,
  size = 'standard',
}: DetailSidePanelProps) {
  const resolvedSize = adaptiveWidth ? 'wide' : size
  const sizeClass = {
    compact: 'sm:w-[min(calc(100vw-2rem),540px)] lg:w-[min(34vw,560px)]',
    standard: 'sm:w-[min(calc(100vw-2rem),760px)] lg:w-[min(48vw,820px)] 2xl:w-[min(44vw,880px)]',
    wide: 'sm:w-[min(calc(100vw-2rem),960px)] lg:w-[min(64vw,1080px)] 2xl:w-[min(60vw,1180px)]',
    workspace: 'sm:w-[min(calc(100vw-2rem),1180px)] lg:w-[min(78vw,1280px)] 2xl:w-[min(72vw,1360px)]',
  }[resolvedSize]
  const denseContent = resolvedSize === 'wide' || resolvedSize === 'workspace'
  const titleId = useId()
  const descriptionId = useId()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const onOpenChangeRef = useRef(onOpenChange)

  useEffect(() => {
    onOpenChangeRef.current = onOpenChange
  }, [onOpenChange])

  useEffect(() => {
    if (!open) return

    const previousOverflow = document.body.style.overflow
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const dialog = dialogRef.current
    const inertedSiblings = Array.from(document.body.children)
      .filter((element): element is HTMLElement => (
        element instanceof HTMLElement
        && element !== dialog
        && !element.hasAttribute('data-stockims-modal-layer')
      ))
      .map((element) => ({ element, inert: element.inert }))

    inertedSiblings.forEach(({ element }) => { element.inert = true })

    const handleKeyDown = (event: KeyboardEvent) => {
      // A dialog opened from this panel owns focus and Escape until it closes.
      if (document.querySelector('[data-stockims-modal-layer="true"]')) return

      if (event.key === 'Escape') {
        event.preventDefault()
        onOpenChangeRef.current(false)
        return
      }

      if (event.key === 'Tab' && dialog) {
        const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )).filter((element) => (
          !element.hidden
          && element.getAttribute('aria-hidden') !== 'true'
          && element.getClientRects().length > 0
        ))
        if (focusable.length === 0) {
          event.preventDefault()
          dialog.focus()
          return
        }

        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }

    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', handleKeyDown)
    closeButtonRef.current?.focus()

    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
      inertedSiblings.forEach(({ element, inert }) => { element.inert = inert })
      previouslyFocused?.focus()
    }
  }, [open])

  if (!open || typeof document === 'undefined') return null

  const panel = (
    <dialog
      ref={dialogRef}
      open
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      aria-modal="true"
      className="fixed inset-0 z-[9999] m-0 h-dvh max-h-none w-screen max-w-none border-0 bg-transparent p-0 text-inherit focus:outline-none"
      tabIndex={-1}
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-black/40 backdrop-blur-[2px] animate-in fade-in duration-200 motion-reduce:animate-none motion-reduce:transition-none"
        onClick={() => onOpenChange(false)}
      />

      <aside
        className={cn(
          'fixed inset-0 flex w-screen flex-col overflow-hidden border border-border/80 bg-background text-foreground shadow-[0_22px_70px_hsl(var(--shadow-color)/0.35)] ring-1 ring-black/5 animate-in slide-in-from-right duration-200 motion-reduce:animate-none motion-reduce:transition-none sm:inset-y-4 sm:left-auto sm:right-4 sm:rounded-xl',
          sizeClass,
          className
        )}
      >
        <header className="sticky top-0 z-20 border-b border-border/80 bg-background/95 px-4 py-3 backdrop-blur">
          <div className="flex flex-wrap items-start justify-between gap-3 sm:flex-nowrap sm:gap-4">
            <div className="min-w-0">
              <h2 id={titleId} className="truncate text-sm font-semibold text-foreground">
                {title}
              </h2>
              {description ? (
                <div id={descriptionId} className="mt-1 text-xs text-muted-foreground">
                  {description}
                </div>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {actions}
              <Button
                ref={closeButtonRef}
                aria-label="Close details"
                className="h-8 w-8"
                onClick={() => onOpenChange(false)}
                size="icon"
                variant="ghost"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </header>

        <div className={cn(
          'min-h-0 flex-1 overflow-x-auto overflow-y-auto overscroll-contain px-4 py-4 max-sm:[&_.grid-cols-2]:grid-cols-1 max-sm:[&_table]:min-w-[40rem] [&_table]:table-auto [&_table]:w-full [&_th]:w-auto [&_th]:whitespace-nowrap',
          denseContent && 'overflow-x-auto [&_table]:min-w-[44rem] [&_td]:whitespace-normal',
          contentClassName,
        )}>
          {children}
        </div>
      </aside>
    </dialog>
  )

  return createPortal(panel, document.body)
}
