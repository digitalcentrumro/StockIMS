'use client'

import { useEffect, useMemo, useState } from 'react'
import { X } from '@phosphor-icons/react'

import { SearchableCombobox } from '@/components/ui/searchable-combobox'
import type { LookupItem, LookupResponse } from '@/lib/lookup-contracts'
import { cn } from '@/lib/utils'
import { searchPlaceholder } from '@/lib/search-contracts'

interface SmartEmployeeLookupProps {
  value: string
  onChange: (employeeId: string, employee: LookupItem | null) => void
  context: string
  ariaLabel?: string
  placeholder?: string
  type?: 'active' | 'inactive' | 'all'
  officeId?: string
  excludeId?: string
  disabled?: boolean
  className?: string
  clearable?: boolean
}

type LookupGroup = NonNullable<LookupItem['group']>

const groupLabels: Record<LookupGroup, string> = {
  recent: 'Recently selected',
  suggested: 'Suggested',
  'recently-created': 'Recently created',
  result: 'Search result',
}

export function SmartEmployeeLookup({
  value,
  onChange,
  context,
  ariaLabel = 'Employee',
  placeholder = 'Select or search employees…',
  type = 'active',
  officeId,
  excludeId,
  disabled,
  className,
  clearable = false,
}: SmartEmployeeLookupProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<LookupItem[]>([])
  const [selected, setSelected] = useState<LookupItem | null>(null)
  const [loading, setLoading] = useState(false)

  const params = useMemo(() => {
    const next = new URLSearchParams({ context, type, limit: '20' })
    if (officeId) next.set('officeId', officeId)
    if (excludeId) next.set('excludeId', excludeId)
    return next
  }, [context, excludeId, officeId, type])

  useEffect(() => {
    if (!value) {
      setSelected(null)
      return
    }
    if (selected?.id === value) return
    const controller = new AbortController()
    const selectedParams = new URLSearchParams(params)
    selectedParams.set('id', value)
    fetch(`/api/lookups/employees?${selectedParams}`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('Failed to load employee')))
      .then((data: LookupResponse) => setSelected(data.items[0] || null))
      .catch((error) => {
        if (error.name !== 'AbortError') setSelected(null)
      })
    return () => controller.abort()
  }, [params, selected?.id, value])

  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      setLoading(true)
      try {
        const searchParams = new URLSearchParams(params)
        if (query.trim().length >= 2) searchParams.set('q', query.trim())
        const response = await fetch(`/api/lookups/employees?${searchParams}`, { signal: controller.signal })
        if (!response.ok) throw new Error('Failed to load employees')
        const data = await response.json() as LookupResponse
        setItems(data.items)
      } catch (error: any) {
        if (error.name !== 'AbortError') setItems([])
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }, query.trim() ? 250 : 0)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [open, params, query])

  const availableItems = selected && !items.some((item) => item.id === selected.id)
    ? [selected, ...items]
    : items
  const options = availableItems.map((employee) => ({
    value: employee.id,
    label: employee.label,
    keywords: employee.description || undefined,
    description: [groupLabels[employee.group || 'result'], employee.description].filter(Boolean).join(' · '),
  }))

  const choose = (employeeId: string) => {
    const employee = availableItems.find((item) => item.id === employeeId)
    if (!employee) return
    setSelected(employee)
    onChange(employee.id, employee)
    setQuery('')
    void fetch('/api/lookups/employees', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entityId: employee.id, context }),
    })
  }

  return (
    <div className={cn('relative min-w-0', className)}>
      <SearchableCombobox
        value={value}
        options={options}
        onChange={(nextValue) => choose(String(nextValue))}
        ariaLabel={ariaLabel}
        searchPlaceholder={searchPlaceholder(type === 'active' ? 'activeEmployees' : 'employees')}
        placeholder={placeholder}
        emptyText={query.trim().length === 1 ? 'Enter one more character to search' : 'No employees found'}
        loading={loading}
        disabled={disabled}
        filterOptions={false}
        searchValue={query}
        onSearchValueChange={setQuery}
        open={open}
        onOpenChange={setOpen}
        triggerClassName={cn(clearable && value && 'pr-16')}
      />
      {clearable && value ? (
        <button
          type="button"
          aria-label="Clear employee"
          disabled={disabled}
          onClick={() => {
            setSelected(null)
            onChange('', null)
          }}
          className="absolute right-8 top-2 flex h-6 w-6 items-center justify-center rounded hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  )
}
