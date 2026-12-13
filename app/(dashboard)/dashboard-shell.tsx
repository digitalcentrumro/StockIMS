'use client'

import { useEffect, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { Sidebar } from '@/components/layout/sidebar'
import { AppHeader } from '@/components/layout/app-header'
import { SystemStatusFooter } from '@/components/layout/system-status-footer'
import { GlobalActionDialogs } from '@/components/dialogs/global-action-dialogs'
import { OnboardingWizardProvider } from '@/components/providers/onboarding-wizard-provider'
import { OffboardingWizardProvider } from '@/components/providers/offboarding-wizard-provider'
import { SessionInactivityGuard } from '@/components/auth/session-inactivity-guard'
import { RealtimeQuerySync } from '@/components/providers/realtime-query-sync'
import { PermissionRouteGuard } from '@/components/auth/permission-route-guard'

const SIDEBAR_EVENT = 'stockims-sidebar-collapsed-change'

function subscribeSidebarCollapsed(callback: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === 'sidebar-collapsed') callback()
  }
  window.addEventListener('storage', onStorage)
  window.addEventListener(SIDEBAR_EVENT, callback)
  return () => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener(SIDEBAR_EVENT, callback)
  }
}

function getSidebarCollapsedSnapshot() {
  return window.localStorage.getItem('sidebar-collapsed') === 'true'
}

export function DashboardShell({ children }: { children: ReactNode }) {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)
  const sidebarCollapsed = useSyncExternalStore(subscribeSidebarCollapsed, getSidebarCollapsedSnapshot, () => false)

  useEffect(() => {
    if (!isMobileMenuOpen) return

    const previousOverflow = document.body.style.overflow
    const previousTouchAction = document.body.style.touchAction
    const previousOverscrollBehavior = document.documentElement.style.overscrollBehavior
    document.body.style.overflow = 'hidden'
    document.body.style.touchAction = 'none'
    document.documentElement.style.overscrollBehavior = 'none'

    return () => {
      document.body.style.overflow = previousOverflow
      document.body.style.touchAction = previousTouchAction
      document.documentElement.style.overscrollBehavior = previousOverscrollBehavior
    }
  }, [isMobileMenuOpen])

  const toggleSidebarCollapsed = () => {
    const next = !sidebarCollapsed
    localStorage.setItem('sidebar-collapsed', String(next))
    window.dispatchEvent(new Event(SIDEBAR_EVENT))
  }

  return (
    <SessionInactivityGuard>
      <OnboardingWizardProvider>
        <OffboardingWizardProvider>
        <RealtimeQuerySync />
        <div
          className="flex h-[100dvh] min-h-0 overflow-hidden bg-background"
          style={{
            '--ui-sidebar-current-width': sidebarCollapsed
              ? 'var(--ui-sidebar-collapsed-width)'
              : 'var(--ui-sidebar-expanded-width)',
          } as CSSProperties}
        >
          <Sidebar
            collapsed={sidebarCollapsed}
            isMobileOpen={isMobileMenuOpen}
            onMobileClose={() => setIsMobileMenuOpen(false)}
            onToggleCollapsed={toggleSidebarCollapsed}
          />
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <AppHeader
              mobileMenuOpen={isMobileMenuOpen}
              onMenuClick={() => setIsMobileMenuOpen((open) => !open)}
            />
            <main
              className={`min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain bg-[hsl(var(--surface-canvas))]${isMobileMenuOpen ? ' pointer-events-none lg:pointer-events-auto' : ''}`}
              aria-hidden={isMobileMenuOpen || undefined}
              style={{ padding: 'var(--ui-main-padding)' }}
            >
              <PermissionRouteGuard>{children}</PermissionRouteGuard>
            </main>
            <SystemStatusFooter />
            <GlobalActionDialogs />
          </div>
        </div>
        </OffboardingWizardProvider>
      </OnboardingWizardProvider>
    </SessionInactivityGuard>
  )
}
