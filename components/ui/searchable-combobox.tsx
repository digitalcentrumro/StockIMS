'use client'

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import { CaretDown, Check, MagnifyingGlass, SpinnerGap, X } from '@phosphor-icons/react'
import { cn } from '@/lib/utils'

export interface SearchableComboboxOption {
  value: string
  label: string
  keywords?: string
  description?: ReactNode
  disabled?: boolean
}

interface SearchableComboboxProps {
  value: string | string[]
  options: ReadonlyArray<SearchableComboboxOption>
  onChange: (value: string | string[]) => void
  ariaLabel: string
  searchPlaceholder: string
  placeholder?: string
  emptyText?: string
  loading?: boolean
  disabled?: boolean
  multiple?: boolean
  closeOnSelect?: boolean
  filterOptions?: boolean
  searchValue?: string
  onSearchValueChange?: (value: string) => void
  id?: string
  className?: string
  triggerClassName?: string
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

interface PopupPosition {
  top: number
  left: number
  width: number
  maxHeight: number
}

const subscribeToPortalTarget = () => () => undefined
const getPortalTarget = () => document.body
const getServerPortalTarget = () => null

function ComboboxTrigger({
  triggerRef,
  baseId,
  ariaLabel,
  listboxId,
  open,
  disabled,
  selectedLabel,
  hasSelection,
  triggerClassName,
  openCombobox,
  close,
}: {
  triggerRef: RefObject<HTMLButtonElement>
  baseId: string
  ariaLabel: string
  listboxId: string
  open: boolean
  disabled: boolean
  selectedLabel: string
  hasSelection: boolean
  triggerClassName?: string
  openCombobox: () => void
  close: (restoreFocus: boolean) => void
}) {
  return (
    <button
      ref={triggerRef}
      id={baseId}
      type="button"
      aria-label={ariaLabel}
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={open ? listboxId : undefined}
      disabled={disabled}
      onClick={() => open ? close(false) : openCombobox()}
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
          event.preventDefault()
          if (!open) openCombobox()
        } else if (event.key === 'Escape' && open) {
          event.preventDefault()
          close(true)
        }
      }}
      className={cn(
        'flex h-10 w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 text-left text-sm shadow-sm transition-[background-color,border-color,color] hover:border-primary/40 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
        triggerClassName,
      )}
    >
      <span className={cn('truncate', !hasSelection && 'text-muted-foreground')}>{selectedLabel}</span>
      <CaretDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
    </button>
  )
}

function normalizeForSearch(value: string) {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

function ComboboxPopup({
  portalTarget,
  popupPosition,
  popupRef,
  inputRef,
  inputId,
  ariaLabel,
  searchPlaceholder,
  listboxId,
  statusId,
  baseId,
  activeIndex,
  query,
  setQuery,
  setActiveIndex,
  handleInputKeyDown,
  loading,
  filteredOptions,
  emptyText,
  selectedValues,
  multiple,
  selectOption,
}: {
  portalTarget: HTMLElement | null
  popupPosition: PopupPosition | null
  popupRef: RefObject<HTMLDivElement>
  inputRef: RefObject<HTMLInputElement>
  inputId: string
  ariaLabel: string
  searchPlaceholder: string
  listboxId: string
  statusId: string
  baseId: string
  activeIndex: number
  query: string
  setQuery: (query: string) => void
  setActiveIndex: (index: number) => void
  handleInputKeyDown: (event: ReactKeyboardEvent<HTMLInputElement>) => void
  loading: boolean
  filteredOptions: ReadonlyArray<SearchableComboboxOption>
  emptyText: string
  selectedValues: ReadonlySet<string>
  multiple: boolean
  selectOption: (option: SearchableComboboxOption) => void
}) {
  if (!portalTarget || !popupPosition) return null
  return createPortal(
    <div
      ref={popupRef}
      data-stockims-combobox-popup="true"
      className="fixed z-[12050] flex overflow-hidden rounded-lg border border-border/80 bg-popover text-popover-foreground shadow-[var(--shadow-md)]"
      style={{
        top: popupPosition.top,
        left: popupPosition.left,
        width: popupPosition.width,
        maxHeight: popupPosition.maxHeight,
      }}
    >
      <div className="flex min-h-0 w-full flex-col">
        <div className="border-b border-border/70 p-2">
          <div className="relative">
            <MagnifyingGlass className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              ref={inputRef}
              id={inputId}
              role="combobox"
              aria-label={ariaLabel}
              aria-autocomplete="list"
              aria-expanded="true"
              aria-controls={listboxId}
              aria-describedby={statusId}
              aria-activedescendant={activeIndex >= 0 ? `${baseId}-option-${activeIndex}` : undefined}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setActiveIndex(-1)
              }}
              onKeyDown={handleInputKeyDown}
              placeholder={searchPlaceholder}
              autoComplete="off"
              className="h-9 w-full rounded-md border border-input bg-background px-8 text-sm outline-none transition-colors focus:border-primary/50 focus:ring-2 focus:ring-ring/30"
            />
            {query ? (
              <button
                type="button"
                aria-label={`Clear ${ariaLabel.toLowerCase()}`}
                onClick={() => {
                  setQuery('')
                  window.requestAnimationFrame(() => inputRef.current?.focus())
                }}
                className="absolute right-1.5 top-1/2 rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
          <span id={statusId} className="sr-only" aria-live="polite">
            {loading ? 'Loading options' : `${filteredOptions.length} option${filteredOptions.length === 1 ? '' : 's'} available. Use arrow keys to navigate.`}
          </span>
        </div>
        <div id={listboxId} role="listbox" aria-label={`${ariaLabel} options`} aria-multiselectable={multiple || undefined} className="min-h-0 overflow-y-auto p-1">
          {loading ? (
            <div className="flex items-center justify-center gap-2 px-3 py-6 text-sm text-muted-foreground">
              <SpinnerGap className="h-4 w-4 animate-spin" /> Loading options…
            </div>
          ) : filteredOptions.length === 0 ? (
            <div className="px-3 py-6 text-center text-sm text-muted-foreground">{emptyText}</div>
          ) : filteredOptions.map((option, index) => {
            const selected = selectedValues.has(option.value)
            const active = index === activeIndex
            return (
              <button
                key={option.value}
                id={`${baseId}-option-${index}`}
                type="button"
                role="option"
                aria-selected={selected}
                disabled={option.disabled}
                tabIndex={-1}
                onMouseEnter={() => !option.disabled && setActiveIndex(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => selectOption(option)}
                className={cn(
                  'flex w-full items-start gap-2 rounded-md px-3 py-2 text-left text-sm outline-none transition-colors',
                  active && 'bg-accent text-accent-foreground',
                  selected && 'font-medium',
                  option.disabled && 'cursor-not-allowed opacity-50',
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{option.label}</span>
                  {option.description ? <span className="mt-0.5 block text-xs font-normal text-muted-foreground">{option.description}</span> : null}
                </span>
                <Check className={cn('mt-0.5 h-4 w-4 shrink-0', selected ? 'opacity-100' : 'opacity-0')} />
              </button>
            )
          })}
        </div>
      </div>
    </div>,
    portalTarget,
  )
}

export function SearchableCombobox({
  value,
  options,
  onChange,
  ariaLabel,
  searchPlaceholder,
  placeholder = 'Select an option',
  emptyText = 'No matching options',
  loading = false,
  disabled = false,
  multiple = false,
  closeOnSelect = !multiple,
  filterOptions = true,
  searchValue,
  onSearchValueChange,
  id,
  className,
  triggerClassName,
  open: controlledOpen,
  onOpenChange,
}: SearchableComboboxProps) {
  const generatedId = useId()
  const baseId = id || `combobox-${generatedId.replace(/:/g, '')}`
  const listboxId = `${baseId}-listbox`
  const inputId = `${baseId}-input`
  const statusId = `${baseId}-status`
  const [internalOpen, setInternalOpen] = useState(false)
  const open = controlledOpen ?? internalOpen
  const [internalQuery, setInternalQuery] = useState('')
  const query = searchValue ?? internalQuery
  const [activeIndex, setActiveIndex] = useState(-1)
  const documentPortalTarget = useSyncExternalStore(subscribeToPortalTarget, getPortalTarget, getServerPortalTarget)
  const [popupPortalTarget, setPopupPortalTarget] = useState<HTMLElement | null>(null)
  const [popupPosition, setPopupPosition] = useState<PopupPosition | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popupRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const selectedValues = useMemo(
    () => new Set(Array.isArray(value) ? value : value ? [value] : []),
    [value],
  )

  const setQuery = useCallback((nextQuery: string) => {
    if (searchValue === undefined) setInternalQuery(nextQuery)
    onSearchValueChange?.(nextQuery)
  }, [onSearchValueChange, searchValue])

  const filteredOptions = useMemo(() => {
    if (!filterOptions || !query.trim()) return [...options]
    const normalizedQuery = normalizeForSearch(query.trim())
    return options.filter((option) => normalizeForSearch(
      `${option.label} ${option.keywords || ''}`,
    ).includes(normalizedQuery))
  }, [filterOptions, options, query])

  const enabledIndexes = useMemo(
    () => filteredOptions.flatMap((option, index) => option.disabled ? [] : [index]),
    [filteredOptions],
  )

  const selectedOptions = options.filter((option) => selectedValues.has(option.value))
  const selectedLabel = multiple
    ? selectedOptions.length === 0
      ? placeholder
      : selectedOptions.length === 1
        ? selectedOptions[0].label
        : `${selectedOptions.length} selected`
    : selectedOptions[0]?.label || placeholder

  const setOpen = useCallback((nextOpen: boolean) => {
    if (controlledOpen === undefined) setInternalOpen(nextOpen)
    onOpenChange?.(nextOpen)
  }, [controlledOpen, onOpenChange])

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false)
    setQuery('')
    setActiveIndex(-1)
    if (restoreFocus) {
      window.requestAnimationFrame(() => triggerRef.current?.focus())
    }
  }, [setOpen, setQuery])

  const openCombobox = useCallback(() => {
    setQuery('')
    setPopupPortalTarget(triggerRef.current?.closest<HTMLDialogElement>('dialog') || documentPortalTarget)
    const selectedIndex = options.findIndex((option) => selectedValues.has(option.value) && !option.disabled)
    const firstEnabledIndex = options.findIndex((option) => !option.disabled)
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : firstEnabledIndex)
    setOpen(true)
  }, [documentPortalTarget, options, selectedValues, setOpen, setQuery])

  const updatePopupPosition = useCallback(() => {
    const trigger = triggerRef.current
    if (!trigger) return
    const rect = trigger.getBoundingClientRect()
    const viewportPadding = 8
    const gap = 4
    const preferredHeight = 300
    const availableBelow = window.innerHeight - rect.bottom - gap - viewportPadding
    const availableAbove = rect.top - gap - viewportPadding
    const opensAbove = availableBelow < 180 && availableAbove > availableBelow
    const maxHeight = Math.min(preferredHeight, Math.max(144, opensAbove ? availableAbove : availableBelow))
    const width = Math.min(Math.max(rect.width, 240), window.innerWidth - viewportPadding * 2)
    const left = Math.min(Math.max(viewportPadding, rect.left), window.innerWidth - width - viewportPadding)
    const proposedTop = opensAbove ? rect.top - gap - maxHeight : rect.bottom + gap
    const top = Math.min(
      Math.max(viewportPadding, proposedTop),
      window.innerHeight - maxHeight - viewportPadding,
    )
    setPopupPosition({ top, left, width, maxHeight })
  }, [])

  const activateBoundary = useCallback((boundary: 'first' | 'last') => {
    if (enabledIndexes.length === 0) {
      setActiveIndex(-1)
      return
    }
    setActiveIndex(boundary === 'first' ? enabledIndexes[0] : enabledIndexes[enabledIndexes.length - 1])
  }, [enabledIndexes])

  const moveActive = useCallback((direction: 1 | -1) => {
    if (enabledIndexes.length === 0) return
    const currentPosition = enabledIndexes.indexOf(activeIndex)
    const nextPosition = currentPosition === -1
      ? direction === 1 ? 0 : enabledIndexes.length - 1
      : (currentPosition + direction + enabledIndexes.length) % enabledIndexes.length
    setActiveIndex(enabledIndexes[nextPosition])
  }, [activeIndex, enabledIndexes])

  const selectOption = useCallback((option: SearchableComboboxOption) => {
    if (option.disabled) return
    if (multiple) {
      const nextValues = new Set(selectedValues)
      if (nextValues.has(option.value)) nextValues.delete(option.value)
      else nextValues.add(option.value)
      onChange(Array.from(nextValues))
    } else {
      onChange(option.value)
    }
    if (closeOnSelect) close(true)
  }, [close, closeOnSelect, multiple, onChange, selectedValues])

  const handleInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      moveActive(1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      moveActive(-1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      activateBoundary('first')
    } else if (event.key === 'End') {
      event.preventDefault()
      activateBoundary('last')
    } else if (event.key === 'Enter' && activeIndex >= 0) {
      event.preventDefault()
      const option = filteredOptions[activeIndex]
      if (option) selectOption(option)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close(true)
    } else if (event.key === 'Tab') {
      close(false)
    }
  }

  useEffect(() => {
    if (!open) return
    updatePopupPosition()
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (!rootRef.current?.contains(target) && !popupRef.current?.contains(target)) close(false)
    }
    document.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('resize', updatePopupPosition)
    window.addEventListener('scroll', updatePopupPosition, true)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('resize', updatePopupPosition)
      window.removeEventListener('scroll', updatePopupPosition, true)
    }
  }, [close, open, updatePopupPosition])

  useEffect(() => {
    if (!open || !popupPosition) return
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus())
    return () => window.cancelAnimationFrame(frame)
  }, [open, popupPosition])

  useEffect(() => {
    if (!open) return
    if (activeIndex >= filteredOptions.length || filteredOptions[activeIndex]?.disabled) {
      setActiveIndex(enabledIndexes[0] ?? -1)
    }
  }, [activeIndex, enabledIndexes, filteredOptions, open])

  const popup = open ? (
    <ComboboxPopup
      portalTarget={popupPortalTarget || documentPortalTarget}
      popupPosition={popupPosition}
      popupRef={popupRef}
      inputRef={inputRef}
      inputId={inputId}
      ariaLabel={ariaLabel}
      searchPlaceholder={searchPlaceholder}
      listboxId={listboxId}
      statusId={statusId}
      baseId={baseId}
      activeIndex={activeIndex}
      query={query}
      setQuery={setQuery}
      setActiveIndex={setActiveIndex}
      handleInputKeyDown={handleInputKeyDown}
      loading={loading}
      filteredOptions={filteredOptions}
      emptyText={emptyText}
      selectedValues={selectedValues}
      multiple={multiple}
      selectOption={selectOption}
    />
  ) : null

  return (
    <div ref={rootRef} className={cn('relative min-w-0', className)}>
      <ComboboxTrigger
        triggerRef={triggerRef}
        baseId={baseId}
        ariaLabel={ariaLabel}
        listboxId={listboxId}
        open={open}
        disabled={disabled}
        selectedLabel={selectedLabel}
        hasSelection={selectedOptions.length > 0}
        triggerClassName={triggerClassName}
        openCombobox={openCombobox}
        close={close}
      />
      {popup}
    </div>
  )
}
