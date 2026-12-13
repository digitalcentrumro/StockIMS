import Link from 'next/link'
import { CaretDown } from '@phosphor-icons/react'
import type { ReactNode } from 'react'
import type { NavigationItem } from '@/lib/navigation'
import { cn } from '@/lib/utils'

export interface NavigationGroup {
  label: string
  items: NavigationItem[]
}

export function SidebarNavigation({
  navigationGroups,
  collapsed,
  pathname,
  defaultExpandedItems,
  manuallyExpandedItems,
  manuallyCollapsedItems,
  alwaysExpandedItems,
  onToggleExpanded,
  onRunAction,
  onMobileClose,
}: {
  navigationGroups: NavigationGroup[]
  collapsed: boolean
  pathname: string
  defaultExpandedItems: Set<string>
  manuallyExpandedItems: Set<string>
  manuallyCollapsedItems: Set<string>
  alwaysExpandedItems: string[]
  onToggleExpanded: (itemId: string) => void
  onRunAction: (item: NavigationItem) => void
  onMobileClose: () => void
}) {
  const isActive = (href?: string) => {
    if (!href) return false
    if (href.includes('?')) return false
    const hrefWithoutQuery = href.split('?')[0]
    if (pathname === hrefWithoutQuery) return true
    return pathname.startsWith(`${hrefWithoutQuery}/`)
  }

  const renderNavItem = (item: NavigationItem, level = 0): ReactNode => {
    const hasChildren = Boolean(item.children?.length)
    const active = isActive(item.href)
    const expanded =
      collapsed ||
      manuallyExpandedItems.has(item.id) ||
      (defaultExpandedItems.has(item.id) && !manuallyCollapsedItems.has(item.id))
    const Icon = item.icon
    const isAction =
      item.id === 'add-equipment' ||
      item.id === 'recover-equipment' ||
      item.id === 'transfers' ||
      item.id === 'quick-onboard' ||
      item.id === 'quick-offboard'

    const content = (
      <>
        <Icon
          className={cn(
            'h-[1.1875rem] w-[1.1875rem] flex-shrink-0',
            active
              ? 'text-[hsl(var(--shell-active-foreground))]'
              : 'text-[hsl(var(--shell-muted))] group-hover:text-[hsl(var(--shell-foreground))]',
          )}
          weight={active ? 'fill' : 'regular'}
        />
        {!collapsed && (
          <>
            <span className="min-w-0 flex-1 truncate text-left">{item.label}</span>
            {item.badge && (
              <span className="rounded-[4px] border border-[hsl(var(--shell-border))] bg-[hsl(var(--shell-active))] px-1.5 py-0.5 text-xs font-semibold text-[hsl(var(--shell-active-foreground))]">
                {item.badge}
              </span>
            )}
            {hasChildren && !alwaysExpandedItems.includes(item.id) && (
              <CaretDown
                className={cn(
                  'h-3.5 w-3.5 text-[hsl(var(--shell-muted))] transition-transform',
                  expanded && 'rotate-180',
                )}
              />
            )}
          </>
        )}
      </>
    )

    const itemClassName = cn(
      'group flex h-[var(--ui-sidebar-menu-height)] w-full items-center gap-3 rounded-[4px] px-2.5 text-[0.8125rem] font-medium transition-[background-color,color,border-color]',
      active
        ? 'border border-[hsl(var(--shell-border))]/80 bg-[hsl(var(--shell-active))] text-[hsl(var(--shell-active-foreground))] shadow-[inset_0_1px_0_hsl(var(--surface-highlight)/0.08)]'
        : 'border border-transparent text-[hsl(var(--shell-muted))] hover:border-[hsl(var(--shell-border))]/70 hover:bg-[hsl(var(--shell-hover))] hover:text-[hsl(var(--shell-foreground))]',
      collapsed && 'justify-center px-0',
      !collapsed && level === 1 && 'pl-8',
      !collapsed && level >= 2 && 'pl-11',
    )

    const children = hasChildren && expanded ? (
      <div className={cn('mt-1 space-y-1', collapsed && 'space-y-1.5')}>
        {item.children!.map((child) => renderNavItem(child, level + 1))}
      </div>
    ) : null

    if (hasChildren && !item.href && !isAction) {
      return (
        <div key={item.id}>
          <button
            type="button"
            title={collapsed ? item.label : undefined}
            className={itemClassName}
            onClick={() => onToggleExpanded(item.id)}
          >
            {content}
          </button>
          {children}
        </div>
      )
    }

    if (isAction) {
      return (
        <button
          key={item.id}
          type="button"
          title={collapsed ? item.label : undefined}
          className={itemClassName}
          onClick={() => onRunAction(item)}
        >
          {content}
        </button>
      )
    }

    return (
      <div key={item.id}>
        <Link
          href={item.href || '#'}
          title={collapsed ? item.label : undefined}
          className={itemClassName}
          onClick={() => {
            if (window.innerWidth < 1024) {
              onMobileClose()
            }
          }}
        >
          {content}
        </Link>
        {children}
      </div>
    )
  }

  return (
    <nav aria-label="Main navigation" className="scrollbar-sidebar min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain px-3 py-3">
      <div className="space-y-5">
        {navigationGroups.map((group) => (
          <div key={group.label} className="space-y-1.5">
            {!collapsed && (
              <div className="px-2 text-xs font-semibold uppercase tracking-[0.06em] text-[hsl(var(--shell-muted))]/75">
                {group.label}
              </div>
            )}
            <div className="space-y-1">
              {group.items.map((item) => renderNavItem(item))}
            </div>
          </div>
        ))}
      </div>
    </nav>
  )
}
