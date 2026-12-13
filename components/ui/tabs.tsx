'use client'

import * as React from 'react'
import { cn } from '@/lib/utils'

interface TabsContextValue {
  value: string
  onValueChange: (value: string) => void
}

const TabsContext = React.createContext<TabsContextValue | null>(null)

function useTabsContext() {
  const context = React.useContext(TabsContext)
  if (!context) {
    throw new Error('Tabs components must be used inside Tabs')
  }
  return context
}

function Tabs({
  value,
  defaultValue,
  onValueChange,
  children,
  className,
}: {
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  children: React.ReactNode
  className?: string
}) {
  const [internalValue, setInternalValue] = React.useState(defaultValue || '')
  const activeValue = value ?? internalValue
  const setValue = React.useCallback(
    (nextValue: string) => {
      if (value === undefined) {
        setInternalValue(nextValue)
      }
      onValueChange?.(nextValue)
    },
    [onValueChange, value],
  )
  const contextValue = React.useMemo(
    () => ({ value: activeValue, onValueChange: setValue }),
    [activeValue, internalValue, setValue, value],
  )

  return (
    <TabsContext.Provider value={contextValue}>
      <div className={className}>{children}</div>
    </TabsContext.Provider>
  )
}

function TabsList({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      role="tablist"
      className={cn('inline-flex items-center gap-1 rounded-lg border border-[hsl(var(--surface-border))]/80 bg-[hsl(var(--surface-panel-muted))] p-1 shadow-[inset_0_1px_0_hsl(var(--surface-highlight)/0.10)]', className)}
      {...props}
    />
  )
}

function TabsTrigger({
  value,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { value: string }) {
  const context = useTabsContext()
  const selected = context.value === value

  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      className={cn(
        'rounded px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground',
        selected && 'bg-[hsl(var(--surface-panel))] text-foreground shadow-[var(--shadow-sm)]',
        className,
      )}
      onClick={() => context.onValueChange(value)}
      {...props}
    />
  )
}

function TabsContent({
  value,
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { value: string }) {
  const context = useTabsContext()
  if (context.value !== value) return null

  return <div role="tabpanel" className={className} {...props} />
}

export { Tabs, TabsContent, TabsList, TabsTrigger }
