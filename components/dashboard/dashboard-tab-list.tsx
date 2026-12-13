'use client'

import { useEffect, useRef, type ComponentType, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'

interface DashboardTab<T extends string> {
  id: T
  label: string
  icon: ComponentType<{ className?: string }>
}

interface DashboardTabListProps<T extends string> {
  activeTab: T
  idBase: string
  label: string
  onTabChange: (tab: T) => void
  tabs: ReadonlyArray<DashboardTab<T>>
}

export function DashboardTabList<T extends string>({
  activeTab,
  idBase,
  label,
  onTabChange,
  tabs,
}: DashboardTabListProps<T>) {
  const listRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ pointerId: number; startX: number; scrollLeft: number; moved: boolean } | null>(null)
  const suppressClickRef = useRef(false)

  useEffect(() => {
    const selectedTab = listRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    selectedTab?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest', inline: 'nearest' })
  }, [activeTab])

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | undefined

    if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length
    if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length
    if (event.key === 'Home') nextIndex = 0
    if (event.key === 'End') nextIndex = tabs.length - 1
    if (nextIndex === undefined) return

    event.preventDefault()
    const nextTab = tabs[nextIndex]
    onTabChange(nextTab.id)
    const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
    buttons?.[nextIndex]?.focus()
  }

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      scrollLeft: event.currentTarget.scrollLeft,
      moved: false,
    }
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const distance = event.clientX - drag.startX
    if (Math.abs(distance) > 4 && !drag.moved) {
      drag.moved = true
      event.currentTarget.setPointerCapture(event.pointerId)
    }
    if (!drag.moved) return
    event.preventDefault()
    event.currentTarget.scrollLeft = drag.scrollLeft - distance
  }

  const finishPointerDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    suppressClickRef.current = drag.moved
    dragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  }

  return (
    <div className="relative flex-shrink-0 border-b border-border/70 px-3 after:pointer-events-none after:absolute after:inset-y-0 after:right-0 after:w-8 after:bg-gradient-to-l after:from-card after:to-transparent after:content-[''] sm:px-4">
      {/* react-doctor-disable-next-line react-doctor/click-events-have-key-events -- This tablist wrapper only suppresses the synthetic click after pointer dragging; keyboard activation belongs to the native tab buttons. */}
      <div
        ref={listRef}
        aria-label={label}
        aria-orientation="horizontal"
        className="scrollbar-hide flex cursor-grab touch-pan-x overscroll-x-contain gap-1 overflow-x-auto scroll-smooth pr-6 select-none active:cursor-grabbing motion-reduce:scroll-auto"
        onClickCapture={(event) => {
          if (!suppressClickRef.current) return
          event.preventDefault()
          event.stopPropagation()
          suppressClickRef.current = false
        }}
        onPointerCancel={finishPointerDrag}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointerDrag}
        role="tablist"
      >
        {tabs.map((tab, index) => {
          const isActive = activeTab === tab.id
          const TabIcon = tab.icon
          return (
            <button
              key={tab.id}
              aria-controls={`${idBase}-panel`}
              aria-selected={isActive}
              className={`-mb-px flex min-h-10 shrink-0 items-center gap-2 border-b-2 px-3 py-2 text-sm font-medium transition-colors focus-visible:relative focus-visible:z-10 focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-reduce:transition-none ${
                isActive
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:border-border hover:text-foreground'
              }`}
              id={`${idBase}-tab-${tab.id}`}
              onClick={() => onTabChange(tab.id)}
              onKeyDown={(event) => handleKeyDown(event, index)}
              role="tab"
              tabIndex={isActive ? 0 : -1}
              type="button"
            >
              <TabIcon aria-hidden="true" className="h-4 w-4" />
              {tab.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}
