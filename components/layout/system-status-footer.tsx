'use client'

import Link from 'next/link'
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Archive,
  Clock,
  ClockCounterClockwise,
  Database,
  GearSix,
  HardDrives,
  Pulse,
} from '@phosphor-icons/react'
import { useDeploymentEnvironment } from '@/lib/deployment-environment'

interface HealthResponse {
  status?: 'ok' | 'degraded' | 'error'
  version?: string
  uptimeSeconds?: number
  backup?: {
    lastSuccessfulBackupAt?: string | null
    nextScheduledBackupAt?: string | null
  }
  storage?: {
    usageBytes?: number | null
    limitBytes?: number | null
  }
  checks?: {
    database?: { status?: 'ok' | 'degraded' | 'error'; message?: string }
    storage?: { status?: 'ok' | 'degraded' | 'error'; message?: string }
  }
  timestamp?: string
}

const footerDateTimeFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})

function formatBytes(bytes?: number | null) {
  if (bytes == null) return 'Not reported'
  if (bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  const value = bytes / 1024 ** index
  return `${value.toFixed(value >= 10 || index === 0 ? 0 : 1)} ${units[index]}`
}

function formatDateTime(value?: string | null) {
  if (!value) return 'Not scheduled'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Not scheduled'
  return footerDateTimeFormatter.format(date)
}

function formatUptime(seconds?: number) {
  if (seconds == null || seconds < 0) return 'Not reported'
  const days = Math.floor(seconds / 86_400)
  const hours = Math.floor((seconds % 86_400) / 3_600)
  const minutes = Math.floor((seconds % 3_600) / 60)
  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${minutes}m`
  return `${minutes}m`
}

function statusTone(status?: string) {
  if (status === 'ok') return 'text-emerald-600 dark:text-emerald-400'
  if (status === 'degraded') return 'text-amber-600 dark:text-amber-400'
  if (status === 'error') return 'text-destructive'
  return 'text-muted-foreground'
}

export function SystemStatusFooter() {
  const deployment = useDeploymentEnvironment()
  const { data } = useQuery<HealthResponse>({
    queryKey: ['system-health-footer'],
    queryFn: async () => {
      const response = await fetch('/api/health', { cache: 'no-store' })
      if (!response.ok && response.status !== 503) {
        throw new Error('Failed to load system health')
      }
      return response.json()
    },
    staleTime: 60_000,
    refetchInterval: 120_000,
    retry: false,
  })

  const serverTime = useMemo(() => formatDateTime(data?.timestamp), [data?.timestamp])
  const storageUsage = formatBytes(data?.storage?.usageBytes)
  const databaseStatus = data?.checks?.database?.status || data?.status || 'unknown'
  const storageStatus = data?.checks?.storage?.status || 'unknown'

  const items = [
    {
      label: 'Environment',
      value: deployment.label,
      detail: deployment.detail,
      icon: Pulse,
      tone: deployment.tone,
      actions: [
        { label: 'Manage Application', href: '/manage', icon: GearSix },
      ],
    },
    {
      label: 'Database',
      value: databaseStatus === 'ok' ? 'Connected' : databaseStatus,
      detail: data?.checks?.database?.message || 'Application data store',
      icon: Database,
      tone: statusTone(databaseStatus),
    },
    {
      label: 'Storage',
      value: storageUsage,
      detail: storageStatus === 'ok' ? 'Available' : storageStatus,
      icon: HardDrives,
      tone: statusTone(storageStatus),
    },
    {
      label: 'Last Backup',
      value: formatDateTime(data?.backup?.lastSuccessfulBackupAt),
      detail: data?.backup?.nextScheduledBackupAt ? `Next ${formatDateTime(data.backup.nextScheduledBackupAt)}` : 'Self-hosted policy',
      icon: Archive,
      tone: 'text-primary',
      actions: [
        { label: 'Manage Backups', href: '/manage?tab=backups', icon: Archive },
      ],
    },
    {
      label: 'App Uptime',
      value: formatUptime(data?.uptimeSeconds),
      detail: data?.status === 'ok' ? 'Since container start' : 'Health is degraded',
      icon: ClockCounterClockwise,
      tone: statusTone(data?.status),
    },
    {
      label: 'Server Time',
      value: serverTime,
      detail: data?.status === 'ok' ? 'All systems checked' : data?.status || 'Pending health check',
      icon: Clock,
      tone: statusTone(data?.status),
    },
  ]

  return (
    <footer data-app-shell className="hidden shrink-0 border-t border-[hsl(var(--shell-border))] bg-[hsl(var(--shell-background))] text-[hsl(var(--shell-foreground))] shadow-[0_-1px_0_hsl(var(--surface-highlight)/0.08)_inset] xl:block">
      <div className="mx-[var(--ui-main-padding)] grid min-h-16 grid-cols-6 divide-x divide-[hsl(var(--shell-border))]">
        {items.map((item) => {
          const Icon = item.icon
          return (
            <div key={item.label} className="flex min-w-0 items-center gap-2.5 px-3 py-2">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[hsl(var(--shell-border))] bg-[hsl(var(--shell-active))] text-[hsl(var(--shell-foreground))]">
                <Icon className="h-3.5 w-3.5" weight="regular" />
              </span>
              <div className="min-w-0">
                <div className="truncate text-xs font-medium uppercase tracking-[0.06em] text-[hsl(var(--shell-muted))]">
                  {item.label}
                </div>
                <div className="truncate text-xs font-semibold leading-4">
                  {item.value}
                </div>
                {item.actions ? (
                  <div className="mt-1 flex min-w-0 flex-wrap gap-1">
                    {item.actions.map((action) => {
                      const ActionIcon = action.icon
                      return (
                        <Link
                          key={action.label}
                          href={action.href}
                          className="inline-flex min-w-0 items-center gap-1 rounded border border-[hsl(var(--shell-border))] bg-[hsl(var(--shell-active))] px-1.5 py-0.5 text-[10px] font-semibold leading-4 text-[hsl(var(--shell-foreground))] transition-colors hover:border-[hsl(var(--shell-foreground))]/40 hover:bg-[hsl(var(--shell-hover))]"
                        >
                          <ActionIcon className="h-3 w-3 shrink-0" weight="regular" />
                          <span className="truncate">{action.label}</span>
                        </Link>
                      )
                    })}
                  </div>
                ) : (
                  <div className="truncate text-xs leading-4 text-[hsl(var(--shell-muted))]">
                    {item.detail}
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </footer>
  )
}
