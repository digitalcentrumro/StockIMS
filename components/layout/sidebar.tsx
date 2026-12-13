'use client'

import { useEffect, useMemo, useState } from 'react'
import { usePathname } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChatCircleDots } from '@phosphor-icons/react'
import { GlobalSearch } from '@/components/layout/global-search'
import { SidebarFooter } from '@/components/layout/sidebar-footer'
import { SidebarHeader } from '@/components/layout/sidebar-header'
import { SidebarNavigation, type NavigationGroup } from '@/components/layout/sidebar-navigation'
import { useActionDialogs } from '@/components/providers/action-dialogs-provider'
import { useOffboardingWizard } from '@/components/providers/offboarding-wizard-context'
import { useOnboardingWizard } from '@/components/providers/onboarding-wizard-context'
import { useUiScale } from '@/components/providers/ui-scale-context'
import {
  DEFAULT_BRANDING_SETTINGS,
  normalizeBrandingSettings,
  type BrandingSettings,
} from '@/lib/branding'
import { getNavigationForRole, type NavigationItem } from '@/lib/navigation'
import { cn } from '@/lib/utils'

interface SidebarProps {
  collapsed: boolean
  isMobileOpen: boolean
  onMobileClose: () => void
  onToggleCollapsed: () => void
}

const alwaysExpandedItems = ['employees', 'equipment']

function findNavItem(items: NavigationItem[], id: string): NavigationItem | undefined {
  for (const item of items) {
    if (item.id === id) return item
    if (item.children) {
      const found = findNavItem(item.children, id)
      if (found) return found
    }
  }
  return undefined
}

function buildNavigationGroups(navigation: NavigationItem[]): NavigationGroup[] {
  const reports = findNavItem(navigation, 'reports')
  const reportChildren = reports?.children || []
  const reportsOnly = reportChildren.filter((item) => item.id !== 'board')
  const inventory = findNavItem(navigation, 'inventory')
  const assetItems = inventory?.children || []

  const groups: NavigationGroup[] = [
    {
      label: 'Quick Tasks',
      items: ['dashboard', 'board', 'quick-onboard', 'quick-offboard', 'transfers', 'recover-equipment']
        .map((id) => findNavItem(navigation, id))
        .filter(Boolean) as NavigationItem[],
    },
    {
      label: 'People',
      items: [findNavItem(navigation, 'employees')].filter(Boolean) as NavigationItem[],
    },
    {
      label: 'Assets',
      items: assetItems,
    },
    {
      label: 'Reports',
      items: reportsOnly,
    },
  ]

  return groups.filter((group) => group.items.length > 0)
}

export function Sidebar({ collapsed, isMobileOpen, onMobileClose, onToggleCollapsed }: SidebarProps) {
  const { data: session } = useSession()
  const pathname = usePathname()
  const { openRecoverDialog, openTransferDialog, openAddEquipmentDialog } = useActionDialogs()
  const { openOnboardingWizard } = useOnboardingWizard()
  const { openOffboardingWizard } = useOffboardingWizard()
  const queryClient = useQueryClient()
  const { settings: uiScaleSettings, updateSettings: updateUiScaleSettings, resetSettings: resetUiScaleSettings } = useUiScale()
  const [scaleControlOpen, setScaleControlOpen] = useState(false)
  const [manuallyExpandedItems, setManuallyExpandedItems] = useState<Set<string>>(new Set())
  const [manuallyCollapsedItems, setManuallyCollapsedItems] = useState<Set<string>>(new Set())
  // A mobile drawer is always expanded so its footer actions remain usable,
  // even when the desktop sidebar was previously collapsed and persisted.
  const sidebarCollapsed = collapsed && !isMobileOpen

  const { data: brandingSettings = DEFAULT_BRANDING_SETTINGS } = useQuery<BrandingSettings>({
    queryKey: ['branding-settings'],
    enabled: Boolean(session?.user),
    queryFn: async () => {
      const response = await fetch('/api/branding', { cache: 'no-store' })
      if (!response.ok) {
        return DEFAULT_BRANDING_SETTINGS
      }
      const data = await response.json()
      return normalizeBrandingSettings(data.settings)
    },
  })

  const { data: stockyStatus } = useQuery<{ allowed?: boolean }>({
    queryKey: ['stocky-status'],
    queryFn: async () => {
      const response = await fetch('/api/stocky/status', { cache: 'no-store' })
      if (!response.ok) return { allowed: false }
      return response.json()
    },
    enabled: Boolean(session?.user),
    staleTime: 15_000,
  })

  useEffect(() => {
    const handleBrandingSettingsChanged = () => {
      queryClient.invalidateQueries({ queryKey: ['branding-settings'] })
    }

    window.addEventListener('branding-settings-changed', handleBrandingSettingsChanged)

    return () => {
      window.removeEventListener('branding-settings-changed', handleBrandingSettingsChanged)
    }
  }, [queryClient])

  const navigation = useMemo(() => {
    if (!session?.user?.role) return []
    const userPermissions = {
      hasFullAccess: (session.user as any)?.hasFullAccess,
      permissions: (session.user as any)?.permissions,
      canManageUsers: (session.user as any)?.canManageUsers,
      canManageOffices: (session.user as any)?.canManageOffices,
      canManageEquipmentTypes: (session.user as any)?.canManageEquipmentTypes,
      canManageBackups: (session.user as any)?.canManageBackups,
    }
    return getNavigationForRole(session.user.role, userPermissions)
  }, [
    session?.user,
  ])

  const navigationGroups = useMemo(() => buildNavigationGroups(navigation), [navigation])

  const defaultExpandedItems = useMemo(() => {
    const expanded = new Set<string>(['inventory', 'integrations'])

    const addAlwaysExpanded = (items: NavigationItem[]) => {
      items.forEach((item) => {
        if (item.children && item.children.length > 0) {
          if (alwaysExpandedItems.includes(item.id)) {
            expanded.add(item.id)
          }
          addAlwaysExpanded(item.children)
        }
      })
    }

    addAlwaysExpanded(navigation)
    return expanded
  }, [navigation])

  const toggleExpanded = (itemId: string) => {
    if (alwaysExpandedItems.includes(itemId)) {
      return
    }

    const isCurrentlyExpanded =
      manuallyExpandedItems.has(itemId) ||
      (defaultExpandedItems.has(itemId) && !manuallyCollapsedItems.has(itemId))

    if (isCurrentlyExpanded) {
      setManuallyExpandedItems((current) => {
        const next = new Set(current)
        next.delete(itemId)
        return next
      })
      setManuallyCollapsedItems((current) => new Set(current).add(itemId))
    } else {
      setManuallyCollapsedItems((current) => {
        const next = new Set(current)
        next.delete(itemId)
        return next
      })
      setManuallyExpandedItems((current) => new Set(current).add(itemId))
    }
  }

  const runAction = (item: NavigationItem) => {
    if (item.id === 'add-equipment') {
      openAddEquipmentDialog()
    } else if (item.id === 'recover-equipment') {
      openRecoverDialog()
    } else if (item.id === 'transfers') {
      openTransferDialog()
    } else if (item.id === 'quick-onboard') {
      openOnboardingWizard()
    } else if (item.id === 'quick-offboard') {
      openOffboardingWizard()
    }

    if (window.innerWidth < 1024) {
      onMobileClose()
    }
  }

  const customLogoUrl = brandingSettings.logoUrl?.trim() || ''
  const openStocky = () => {
    window.dispatchEvent(new Event('stocky-open-request'))
    if (window.innerWidth < 1024) onMobileClose()
  }

  return (
    <>
      {isMobileOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          className="fixed inset-0 z-40 touch-none bg-black/60 backdrop-blur-sm lg:hidden"
          onClick={onMobileClose}
          onTouchMove={(event) => event.preventDefault()}
          onWheel={(event) => event.preventDefault()}
        />
      )}

      <aside
        className={cn(
          'fixed left-0 top-0 z-50 flex h-[100dvh] min-h-0 touch-pan-y flex-col border-r border-[hsl(var(--shell-border))] bg-[hsl(var(--shell-background))] text-[hsl(var(--shell-foreground))] shadow-[var(--shadow-md)]',
          'transition-[width,transform] duration-200 ease-out lg:sticky',
          isMobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0',
        )}
        style={{
          width: sidebarCollapsed
            ? 'var(--ui-sidebar-collapsed-width)'
            : 'var(--ui-sidebar-expanded-width)',
        }}
      >
        <SidebarHeader
          collapsed={sidebarCollapsed}
          customLogoUrl={customLogoUrl}
          branding={brandingSettings}
          onMobileClose={onMobileClose}
          onToggleCollapsed={onToggleCollapsed}
        />

        <div className={cn('shrink-0 border-b border-[hsl(var(--shell-border))] px-2.5 py-2.5', sidebarCollapsed && 'px-2')}>
          <GlobalSearch collapsed={sidebarCollapsed} onNavigate={onMobileClose} />
        </div>

        {stockyStatus?.allowed === true && isMobileOpen && (
          <div className="shrink-0 px-3 pt-3">
            <button
              type="button"
              title={sidebarCollapsed ? 'Stocky AI' : undefined}
              aria-label="Open Stocky AI"
              className={cn(
                'group flex h-[var(--ui-sidebar-menu-height)] w-full items-center gap-3 rounded-[4px] border border-transparent px-2.5 text-[0.8125rem] font-medium text-[hsl(var(--shell-muted))] transition-[background-color,color,border-color] hover:border-[hsl(var(--shell-border))]/70 hover:bg-[hsl(var(--shell-hover))] hover:text-[hsl(var(--shell-foreground))]',
                sidebarCollapsed && 'justify-center px-0',
              )}
              onClick={openStocky}
            >
              <ChatCircleDots className="h-[1.1875rem] w-[1.1875rem] flex-shrink-0 text-[hsl(var(--shell-muted))] group-hover:text-[hsl(var(--shell-foreground))]" />
              {!sidebarCollapsed && <span className="min-w-0 flex-1 truncate text-left">Stocky AI</span>}
            </button>
          </div>
        )}

        <SidebarNavigation
          navigationGroups={navigationGroups}
          collapsed={sidebarCollapsed}
          pathname={pathname}
          defaultExpandedItems={defaultExpandedItems}
          manuallyExpandedItems={manuallyExpandedItems}
          manuallyCollapsedItems={manuallyCollapsedItems}
          alwaysExpandedItems={alwaysExpandedItems}
          onToggleExpanded={toggleExpanded}
          onRunAction={runAction}
          onMobileClose={onMobileClose}
        />

        <SidebarFooter
          collapsed={sidebarCollapsed}
          scaleControlOpen={scaleControlOpen}
          settings={uiScaleSettings}
          onScaleControlToggle={() => setScaleControlOpen((open) => !open)}
          onUpdateSettings={updateUiScaleSettings}
          onResetSettings={resetUiScaleSettings}
          branding={brandingSettings}
        />
      </aside>
    </>
  )
}
