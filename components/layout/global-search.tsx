'use client'

import {
  useEffect,
  useId,
  useReducer,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { MagnifyingGlass, Package, User, X } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { EquipmentHistoryModal } from '@/components/equipment/equipment-history-modal'
import { cn } from '@/lib/utils'
import { searchPlaceholder } from '@/lib/search-contracts'

interface GlobalSearchProps {
  collapsed?: boolean
  onNavigate?: () => void
  className?: string
}

interface GlobalSearchState {
  searchQuery: string
  debouncedSearchQuery: string
  showSearchResults: boolean
  collapsedSearchOpen: boolean
  equipmentHistoryModalOpen: boolean
  selectedEquipmentId: string | null
  activeResultIndex: number
}

const initialGlobalSearchState: GlobalSearchState = {
  searchQuery: '',
  debouncedSearchQuery: '',
  showSearchResults: false,
  collapsedSearchOpen: false,
  equipmentHistoryModalOpen: false,
  selectedEquipmentId: null,
  activeResultIndex: -1,
}

interface SearchResult {
  id: string
  type: 'employee' | 'equipment' | 'accessory' | 'consumable' | 'component' | 'networking'
  name?: string
  equipmentType?: string
  assetTag?: string
  serialNumber?: string
  imei?: string
  office?: string | { name?: string }
}

function globalSearchReducer(
  state: GlobalSearchState,
  patch: Partial<GlobalSearchState>,
): GlobalSearchState {
  return { ...state, ...patch }
}

// react-doctor-disable-next-line react-doctor/no-giant-component -- Search state, keyboard navigation, query lifecycle, and result routing remain colocated to preserve combobox behavior.
export function GlobalSearch({ collapsed = false, onNavigate, className }: GlobalSearchProps) {
  const router = useRouter()
  const [state, setSearchState] = useReducer(globalSearchReducer, initialGlobalSearchState)
  const {
    searchQuery,
    debouncedSearchQuery,
    showSearchResults,
    collapsedSearchOpen,
    equipmentHistoryModalOpen,
    selectedEquipmentId,
  } = state
  const searchRef = useRef<HTMLDivElement>(null)
  const collapsedSearchDialogRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const collapsedSearchButtonRef = useRef<HTMLButtonElement>(null)
  const [collapsedSearchTop, setCollapsedSearchTop] = useState<number | null>(null)
  const listboxId = useId()
  const liveRegionId = useId()

  useEffect(() => {
    if (searchQuery.length < 2) {
      setSearchState({ debouncedSearchQuery: '' })
      return
    }

    const timeoutId = setTimeout(() => {
      setSearchState({ debouncedSearchQuery: searchQuery })
    }, 250)

    return () => clearTimeout(timeoutId)
  }, [searchQuery])

  const {
    data: searchResults = { employees: [], equipment: [], inventory: [] },
    isFetching,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['global-search', debouncedSearchQuery],
    enabled: debouncedSearchQuery.length >= 2,
    queryFn: async () => {
      const [employeesRes, equipmentRes, inventoryRes] = await Promise.all([
        fetch(`/api/search/employees?q=${encodeURIComponent(debouncedSearchQuery)}`),
        fetch(`/api/search/equipment?q=${encodeURIComponent(debouncedSearchQuery)}`),
        fetch(`/api/search/inventory?q=${encodeURIComponent(debouncedSearchQuery)}`),
      ])

      if (!employeesRes.ok || !equipmentRes.ok || !inventoryRes.ok) {
        throw new Error('Search is temporarily unavailable')
      }

      const [employeesData, equipmentData, inventoryData] = await Promise.all([
        employeesRes.json(),
        equipmentRes.json(),
        inventoryRes.json(),
      ])

      return {
        employees: employeesData.results || [],
        equipment: equipmentData.results || [],
        inventory: inventoryData.results || [],
      }
    },
  })

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node
      const clickedSearch = searchRef.current?.contains(target) || collapsedSearchDialogRef.current?.contains(target)
      if (!clickedSearch) {
        setSearchState({ showSearchResults: false, collapsedSearchOpen: false })
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  useEffect(() => {
    const handleEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        clearSearch()
      }
    }

    document.addEventListener('keydown', handleEscape)
    return () => document.removeEventListener('keydown', handleEscape)
  }, [])

  const clearSearch = () => {
    setCollapsedSearchTop(null)
    setSearchState({
      searchQuery: '',
      debouncedSearchQuery: '',
      showSearchResults: false,
      collapsedSearchOpen: false,
      activeResultIndex: -1,
    })
  }

  useEffect(() => {
    if (!collapsed || !collapsedSearchOpen) return

    const repositionSearch = () => {
      setCollapsedSearchTop(collapsedSearchButtonRef.current?.getBoundingClientRect().top ?? null)
    }

    repositionSearch()
    window.addEventListener('resize', repositionSearch)
    return () => window.removeEventListener('resize', repositionSearch)
  }, [collapsed, collapsedSearchOpen])

  const handleSearchChange = (event: ChangeEvent<HTMLInputElement>) => {
    const nextQuery = event.target.value
    setSearchState({
      searchQuery: nextQuery,
      collapsedSearchOpen: collapsed ? true : collapsedSearchOpen,
      showSearchResults: nextQuery.length >= 2,
      activeResultIndex: -1,
    })
  }

  const handleResultClick = (result: SearchResult) => {
    if (result.type === 'employee') {
      router.push(`/employees?selected=${result.id}`)
      clearSearch()
      onNavigate?.()
    } else if (result.type === 'equipment') {
      setSearchState({ selectedEquipmentId: result.id, equipmentHistoryModalOpen: true })
      clearSearch()
    } else if (['accessory', 'consumable', 'component', 'networking'].includes(result.type)) {
      const route = result.type === 'accessory' ? 'accessories' : result.type === 'consumable' ? 'consumables' : result.type === 'component' ? 'components' : 'networking'
      router.push(`/inventory/${route}?search=${encodeURIComponent(result.assetTag || result.serialNumber || result.name || '')}`)
      clearSearch()
      onNavigate?.()
    }
  }

  const employeeResults = searchResults.employees || []
  const equipmentResults = searchResults.equipment || []
  const inventoryResults = searchResults.inventory || []
  const totalResults = employeeResults.length + equipmentResults.length + inventoryResults.length
  const allResults: SearchResult[] = [...employeeResults, ...equipmentResults, ...inventoryResults]
  const activeResultIndex = state.activeResultIndex >= totalResults ? -1 : state.activeResultIndex
  const resultsVisible = showSearchResults && searchQuery.length >= 2
  const inputVisible = !collapsed || collapsedSearchOpen || showSearchResults || searchQuery.length > 0
  const activeResult = activeResultIndex >= 0 ? allResults[activeResultIndex] : null
  const activeResultId = activeResult
    ? `${listboxId}-option-${activeResult.type}-${activeResult.id}`
    : undefined
  const liveMessage = searchQuery.length < 2
    ? 'Enter at least two characters to search.'
    : isFetching
      ? 'Searching.'
      : isError
        ? 'Search is temporarily unavailable. Retry the search.'
        : totalResults === 0
          ? 'No matching records.'
          : `${totalResults} ${totalResults === 1 ? 'result' : 'results'} available.`

  const activateResult = (nextIndex: number) => {
    setSearchState({ activeResultIndex: nextIndex })
    const nextResult = allResults[nextIndex]
    if (nextResult) {
      window.requestAnimationFrame(() => {
        document
          .getElementById(`${listboxId}-option-${nextResult.type}-${nextResult.id}`)
          ?.scrollIntoView({ block: 'nearest' })
      })
    }
  }

  const handleSearchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      clearSearch()
      if (collapsed) {
        window.setTimeout(() => collapsedSearchButtonRef.current?.focus(), 0)
      }
      return
    }

    if (!resultsVisible || isFetching || isError || totalResults === 0) return

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      activateResult(activeResultIndex < totalResults - 1 ? activeResultIndex + 1 : 0)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      activateResult(activeResultIndex > 0 ? activeResultIndex - 1 : totalResults - 1)
    } else if (event.key === 'Enter' && activeResult) {
      event.preventDefault()
      handleResultClick(activeResult)
    }
  }

  const searchField = inputVisible ? (
    <div
      ref={collapsed ? collapsedSearchDialogRef : undefined}
      role={collapsed ? 'dialog' : undefined}
      aria-modal={collapsed ? true : undefined}
      aria-label={collapsed ? 'Global search' : undefined}
      className={cn(collapsed ? 'fixed z-[10000] max-w-md' : undefined)}
      style={collapsed ? {
        top: collapsedSearchTop !== null ? `${collapsedSearchTop}px` : 'calc(3.5rem + 0.625rem)',
        left: 'calc(var(--ui-sidebar-collapsed-width) + 1rem)',
        right: '1rem',
      } : undefined}
    >
      <div className="relative">
        <MagnifyingGlass className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[hsl(var(--shell-muted))]" />
        <Input
          ref={searchInputRef}
          type="text"
          placeholder={searchPlaceholder('global')}
          className="h-9 rounded-md border-[hsl(var(--shell-border))]/55 bg-[hsl(var(--shell-input))]/45 pl-9 pr-10 text-sm text-[hsl(var(--shell-foreground))] shadow-none placeholder:text-[hsl(var(--shell-muted))]/70 focus-visible:border-[hsl(var(--shell-ring))]/40 focus-visible:bg-[hsl(var(--shell-active))]/70 focus-visible:ring-[hsl(var(--shell-ring))]/12"
          value={searchQuery}
          onChange={handleSearchChange}
          onKeyDown={handleSearchKeyDown}
          onFocus={() => {
            if (searchQuery.length >= 2 || collapsed) {
              setSearchState({ showSearchResults: true })
            }
          }}
          role="combobox"
          aria-label="Search people and inventory"
          aria-autocomplete="list"
          aria-haspopup="listbox"
          aria-expanded={resultsVisible}
          aria-controls={listboxId}
          aria-activedescendant={activeResultId}
          aria-describedby={liveRegionId}
          onBlur={() => {
            window.setTimeout(() => {
              if (!searchRef.current?.contains(document.activeElement) && !collapsedSearchDialogRef.current?.contains(document.activeElement)) {
                setSearchState({ showSearchResults: false, activeResultIndex: -1 })
              }
            }, 0)
          }}
        />
        {searchQuery && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={clearSearch}
            className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-[hsl(var(--shell-muted))] transition-colors hover:bg-[hsl(var(--shell-hover))] hover:text-[hsl(var(--shell-foreground))]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <SearchResultsPanel
        visible={resultsVisible}
        isFetching={isFetching}
        isError={isError}
        listboxId={listboxId}
        employeeResults={employeeResults}
        equipmentResults={equipmentResults}
        inventoryResults={inventoryResults}
        activeResultIndex={activeResultIndex}
        onActiveResultChange={(index) => setSearchState({ activeResultIndex: index })}
        onResultClick={handleResultClick}
        onRetry={() => void refetch()}
      />
      <span id={liveRegionId} className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveMessage}
      </span>
    </div>
  ) : null

  const collapsedSearchOverlay = collapsed && collapsedSearchOpen ? (
    <button
      type="button"
      aria-label="Close search"
      className="fixed inset-y-0 right-0 z-[9998] cursor-default bg-black/35 backdrop-blur-sm"
      style={{ left: 'var(--ui-sidebar-collapsed-width)' }}
      onClick={clearSearch}
    />
  ) : null

  const collapsedSearchPortal = collapsed && collapsedSearchOpen && typeof document !== 'undefined'
    ? createPortal(
      <>
        {collapsedSearchOverlay}
        {searchField}
      </>,
      document.body,
    )
    : null

  return (
    <>
      <div
        ref={searchRef}
        className={cn(
          'relative',
          collapsed ? 'flex justify-center' : 'w-full',
          className
        )}
      >
        {collapsed && (
          <Button
            ref={collapsedSearchButtonRef}
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 rounded-md border border-[hsl(var(--shell-border))]/55 bg-[hsl(var(--shell-input))]/45 text-[hsl(var(--shell-muted))] shadow-none hover:bg-[hsl(var(--shell-hover))] hover:text-[hsl(var(--shell-foreground))]"
            aria-label="Search"
            onClick={() => {
              setCollapsedSearchTop(collapsedSearchButtonRef.current?.getBoundingClientRect().top ?? null)
              setSearchState({ collapsedSearchOpen: true, showSearchResults: true })
              window.setTimeout(() => searchInputRef.current?.focus(), 0)
            }}
          >
            <MagnifyingGlass className="h-4 w-4" />
          </Button>
        )}

        {!collapsedSearchOpen && searchField}
      </div>

      {collapsedSearchPortal}

      <EquipmentHistoryModal
        equipmentId={selectedEquipmentId}
        open={equipmentHistoryModalOpen}
        onOpenChange={(open) => setSearchState({ equipmentHistoryModalOpen: open })}
      />
    </>
  )
}

interface SearchResultsPanelProps {
  visible: boolean
  isFetching: boolean
  isError: boolean
  listboxId: string
  employeeResults: SearchResult[]
  equipmentResults: SearchResult[]
  inventoryResults: SearchResult[]
  activeResultIndex: number
  onActiveResultChange: (index: number) => void
  onResultClick: (result: SearchResult) => void
  onRetry: () => void
}

function SearchResultsPanel({
  visible,
  isFetching,
  isError,
  listboxId,
  employeeResults,
  equipmentResults,
  inventoryResults,
  activeResultIndex,
  onActiveResultChange,
  onResultClick,
  onRetry,
}: SearchResultsPanelProps) {
  if (!visible) return null
  const totalResults = employeeResults.length + equipmentResults.length + inventoryResults.length

  if (isFetching || isError || totalResults === 0) {
    return (
      <div id={listboxId} role="status" className="absolute left-0 right-0 top-full z-[10000] mt-2 rounded-lg border border-[hsl(var(--surface-border))] bg-[hsl(var(--surface-overlay))] p-4 text-sm text-muted-foreground shadow-[var(--shadow-lg)]">
        {isFetching && 'Searching…'}
        {!isFetching && isError && (
          <div className="flex items-center justify-between gap-3">
            <span>Search is temporarily unavailable.</span>
            <Button type="button" size="sm" variant="outline" onClick={onRetry}>Retry</Button>
          </div>
        )}
        {!isFetching && !isError && 'No matching records.'}
      </div>
    )
  }

  return (
    <div id={listboxId} role="listbox" aria-label="Search results" className="absolute left-0 right-0 top-full z-[10000] mt-2 max-h-[60vh] overflow-y-auto rounded-lg border border-[hsl(var(--surface-border))] bg-[hsl(var(--surface-overlay))] shadow-[var(--shadow-lg)]">
      <div className="p-1.5">
        {employeeResults.length > 0 && <SearchSection title={`People (${employeeResults.length})`} results={employeeResults} icon="user" onResultClick={onResultClick} listboxId={listboxId} startIndex={0} activeResultIndex={activeResultIndex} onActiveResultChange={onActiveResultChange} />}
        {equipmentResults.length > 0 && <SearchSection title={`Assets (${equipmentResults.length})`} results={equipmentResults} icon="package" onResultClick={onResultClick} listboxId={listboxId} startIndex={employeeResults.length} activeResultIndex={activeResultIndex} onActiveResultChange={onActiveResultChange} className={employeeResults.length > 0 ? 'mt-1' : undefined} />}
        {inventoryResults.length > 0 && <SearchSection title={`Inventory (${inventoryResults.length})`} results={inventoryResults} icon="package" onResultClick={onResultClick} listboxId={listboxId} startIndex={employeeResults.length + equipmentResults.length} activeResultIndex={activeResultIndex} onActiveResultChange={onActiveResultChange} className={employeeResults.length > 0 || equipmentResults.length > 0 ? 'mt-1' : undefined} />}
      </div>
    </div>
  )
}

interface SearchSectionProps {
  title: string
  results: SearchResult[]
  icon: 'user' | 'package'
  onResultClick: (result: SearchResult) => void
  listboxId: string
  startIndex: number
  activeResultIndex: number
  onActiveResultChange: (index: number) => void
  className?: string
}

function SearchSection({ title, results, icon, onResultClick, listboxId, startIndex, activeResultIndex, onActiveResultChange, className }: SearchSectionProps) {
  const Icon = icon === 'user' ? User : Package

  return (
    <div className={className}>
      <div className="border-b border-[hsl(var(--surface-border))]/80 px-3 py-2 text-xs font-medium text-muted-foreground">
        {title}
      </div>
      {results.map((result, resultIndex) => {
        const absoluteIndex = startIndex + resultIndex
        const serialNumber = result.serialNumber || result.imei
        const officeName = typeof result.office === 'string' ? result.office : result.office?.name
        const secondary =
          icon === 'user'
            ? officeName || 'Unknown office'
            : `${officeName || 'Unknown office'}${serialNumber ? ` / ${serialNumber}` : ''}`

        return (
          <button
            type="button"
            key={result.id}
            id={`${listboxId}-option-${result.type}-${result.id}`}
            role="option"
            aria-selected={activeResultIndex === absoluteIndex}
            tabIndex={-1}
            onClick={() => onResultClick(result)}
            onMouseMove={() => onActiveResultChange(absoluteIndex)}
            className={cn(
              'group w-full rounded-md px-3 py-2.5 text-left transition-colors hover:bg-accent/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70',
              activeResultIndex === absoluteIndex && 'bg-accent/70',
            )}
          >
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md border border-primary/20 bg-primary/[0.12] text-primary shadow-[inset_0_1px_0_hsl(var(--surface-highlight)/0.12)] transition-colors group-hover:bg-primary/[0.18]">
                <Icon className="h-4 w-4" weight="regular" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-foreground">
                  {icon === 'user' ? result.name : result.equipmentType || result.name}
                </div>
                <div className="mt-0.5 truncate text-xs text-muted-foreground">
                  {secondary}
                </div>
              </div>
            </div>
          </button>
        )
      })}
    </div>
  )
}
