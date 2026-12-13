'use client'

import dynamic from 'next/dynamic'
import { Suspense, useMemo, useState } from 'react'
import type { ComponentType } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  Buildings,
  CaretLeft,
  CaretRight,
  Database,
  DownloadSimple,
  PlugsConnected,
  QrCode,
  ShieldCheck,
  UploadSimple,
  UserGear,
} from '@phosphor-icons/react'
import type { Icon } from '@phosphor-icons/react'
import { EnterpriseStatusChip } from '@/components/enterprise/enterprise-panel'
import { cn } from '@/lib/utils'

const UsersPage = dynamic(() => import('@/app/(dashboard)/users/page'), { ssr: false, loading: ManageTabLoading })
const RolesPage = dynamic(() => import('@/app/(dashboard)/roles/page'), { ssr: false, loading: ManageTabLoading })
const OfficesPage = dynamic(() => import('@/app/(dashboard)/manage/offices/page'), { ssr: false, loading: ManageTabLoading })
const BackupsPage = dynamic(() => import('@/app/(dashboard)/manage/backups/page'), { ssr: false, loading: ManageTabLoading })
const ExportPage = dynamic(() => import('@/app/(dashboard)/manage/export/page'), { ssr: false, loading: ManageTabLoading })
const ImportPage = dynamic(() => import('@/app/(dashboard)/manage/import/page'), { ssr: false, loading: ManageTabLoading })
const LabelTemplatesPage = dynamic(() => import('@/app/(dashboard)/manage/labels/page'), { ssr: false, loading: ManageTabLoading })
const IntegrationsPage = dynamic(() => import('@/app/(dashboard)/manage/integrations/page'), {
  ssr: false,
  loading: ManageTabLoading,
})

type ManageTabId =
  | 'users'
  | 'roles'
  | 'offices'
  | 'backups'
  | 'import'
  | 'labels'
  | 'export'
  | 'integrations-settings'

interface ManageTab {
  id: ManageTabId
  label: string
  icon: Icon
  component: ComponentType
}

const manageTabs: ManageTab[] = [
  {
    id: 'integrations-settings',
    label: 'Integrations & Settings',
    icon: PlugsConnected,
    component: IntegrationsPage,
  },
  {
    id: 'offices',
    label: 'Offices',
    icon: Buildings,
    component: OfficesPage,
  },
  {
    id: 'users',
    label: 'Users',
    icon: UserGear,
    component: UsersPage,
  },
  {
    id: 'roles',
    label: 'Roles',
    icon: ShieldCheck,
    component: RolesPage,
  },
  {
    id: 'labels',
    label: 'Equipment QR',
    icon: QrCode,
    component: LabelTemplatesPage,
  },
  {
    id: 'import',
    label: 'Import Center',
    icon: UploadSimple,
    component: ImportPage,
  },
  {
    id: 'export',
    label: 'Export',
    icon: DownloadSimple,
    component: ExportPage,
  },
  {
    id: 'backups',
    label: 'Backups',
    icon: Database,
    component: BackupsPage,
  },
]

const organizationTabIds: ManageTabId[] = ['integrations-settings', 'offices', 'users', 'roles', 'labels']
const dataControlTabIds: ManageTabId[] = ['import', 'export', 'backups']

function ManageTabLoading() {
  return (
    <div className="rounded-lg border border-border/80 bg-card p-6 text-sm text-muted-foreground shadow-[var(--shadow-sm)]">
      Loading manage surface...
    </div>
  )
}

function ManagePageContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [manageNavCollapsed, setManageNavCollapsed] = useState(true)
  const requestedTabParam = searchParams.get('tab')
  const requestedTab = (requestedTabParam === 'integrations' ? 'integrations-settings' : requestedTabParam) as ManageTabId | null
  const activeTab = useMemo(
    () => manageTabs.find((tab) => tab.id === requestedTab) || manageTabs[0],
    [requestedTab]
  )
  const ActiveComponent = activeTab.component

  const selectTab = (tabId: ManageTabId) => {
    const params = new URLSearchParams(searchParams.toString())
    params.set('tab', tabId)
    router.replace(`/manage?${params.toString()}`, { scroll: false })
  }

  return (
    <div className={cn('grid min-h-[calc(100vh-9.75rem)] gap-3', manageNavCollapsed ? 'xl:grid-cols-[64px_minmax(0,1fr)]' : 'xl:grid-cols-[280px_minmax(0,1fr)]')}>
      <aside className="hidden min-h-0 overflow-hidden rounded-lg border border-border/80 bg-card shadow-[var(--shadow-sm)] xl:flex xl:flex-col">
        <div className={cn('border-b border-border/80', manageNavCollapsed ? 'p-2' : 'p-4')}>
          <div className={cn('flex items-start justify-between gap-3', manageNavCollapsed && 'justify-center')}>
            <div className={cn('min-w-0', manageNavCollapsed && 'hidden')}>
              <div className="text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">Settings</div>
              <h1 className="mt-1 text-xl font-semibold tracking-tight">Manage</h1>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                System administration, configuration, and operational controls.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setManageNavCollapsed((collapsed) => !collapsed)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border/70 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              aria-label={manageNavCollapsed ? 'Expand manage navigation' : 'Collapse manage navigation'}
            >
              {manageNavCollapsed ? <CaretRight className="h-4 w-4" /> : <CaretLeft className="h-4 w-4" />}
            </button>
          </div>
        </div>
        <nav className={cn('min-h-0 flex-1 overflow-y-auto', manageNavCollapsed ? 'p-1.5' : 'p-2')} aria-label="Manage settings">
          <div className="space-y-5">
            <ManageTreeGroup collapsed={manageNavCollapsed} title="Organization" items={manageTabs.filter((tab) => organizationTabIds.includes(tab.id))} activeTab={activeTab.id} onSelect={selectTab} />
            <ManageTreeGroup collapsed={manageNavCollapsed} title="Data Control" items={manageTabs.filter((tab) => dataControlTabIds.includes(tab.id))} activeTab={activeTab.id} onSelect={selectTab} />
          </div>
        </nav>
      </aside>

      <section aria-label={`${activeTab.label} management tab`} className="min-w-0 overflow-hidden rounded-lg border border-border/80 bg-card shadow-[var(--shadow-sm)]">
        <div className="flex flex-col gap-3 border-b border-border/80 px-4 py-2.5 md:flex-row md:items-center md:justify-between">
          <div className="text-xs font-medium text-muted-foreground">Manage / {activeTab.label}</div>
          <EnterpriseStatusChip tone="info">Enterprise settings</EnterpriseStatusChip>
        </div>
        <div className="min-h-0 overflow-y-auto p-3">
          <div className="xl:hidden mb-3 overflow-x-auto">
            <div className="flex w-max gap-1 rounded-lg border border-border/80 bg-muted/30 p-1">
              {manageTabs.map((tab) => {
                const Icon = tab.icon
                const active = tab.id === activeTab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => selectTab(tab.id)}
                    className={cn(
                      'inline-flex h-9 shrink-0 items-center gap-2 rounded-[4px] px-3 text-[13px] font-medium transition-colors',
                      active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground',
                    )}
                  >
                    <Icon className="h-4 w-4" weight={active ? 'fill' : 'regular'} />
                    {tab.label}
                  </button>
                )
              })}
            </div>
          </div>
          <ActiveComponent />
        </div>
      </section>
    </div>
  )
}

function ManageTreeGroup({
  title,
  items,
  activeTab,
  onSelect,
  collapsed,
}: {
  title: string
  items: ManageTab[]
  activeTab: ManageTabId | null
  onSelect: (tabId: ManageTabId) => void
  collapsed: boolean
}) {
  if (items.length === 0) return null
  return (
    <div>
      <div className={cn('px-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground', collapsed && 'sr-only')}>
        {title}
      </div>
      <div className="mt-1 space-y-1">
        {items.map((item) => {
          const Icon = item.icon
          const active = item.id === activeTab
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              title={collapsed ? item.label : undefined}
              className={cn(
                'flex h-9 w-full items-center gap-2 rounded-md px-2.5 text-left text-[13px] font-medium transition-colors',
                collapsed && 'justify-center px-0',
                active ? 'bg-primary/10 text-foreground shadow-[inset_3px_0_0_hsl(var(--primary))]' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
              )}
            >
              <Icon className="h-4 w-4 shrink-0" weight={active ? 'fill' : 'regular'} />
              <span className={cn('truncate', collapsed && 'sr-only')}>{item.label}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

export default function ManagePage() {
  return (
    <Suspense fallback={<ManageTabLoading />}>
      <ManagePageContent />
    </Suspense>
  )
}
