'use client'

import Link from 'next/link'
import { useState } from 'react'
import {
  ArrowRight,
  ArrowCounterClockwise,
  ArrowsLeftRight,
  Buildings,
  CheckCircle,
  Heartbeat,
  ClockCounterClockwise,
  CursorClick,
  Key,
  Network,
  Package,
  Pulse,
  Users,
  Warehouse,
  type Icon,
} from '@phosphor-icons/react'
import { type DashboardStatsProps } from './dashboard-types'
import { AnimatedNumber, AnimatedProgressBar } from './animated-dashboard-value'
import EquipmentStatisticsTabs from './equipment-statistics-tabs'
import TimeBasedChartsTabs from './time-based-charts-tabs'
import ActivityHistory from './activity-history'
import { DashboardInsightPanel } from './dashboard-insight-panel'
import { DynamicGreeting } from '@/components/dashboard/dynamic-greeting'
import { EnterprisePanel } from '@/components/enterprise/enterprise-panel'
import { StatusDot } from '@/components/ui/status-dot'
import { cn } from '@/lib/utils'

const dashboardNumberFormatter = new Intl.NumberFormat('en-US')

interface DashboardWorkspaceProps {
  userName: string
  stats: DashboardStatsProps
  operations: {
    recentInventoryChanges: number
    recentTransfers: number
    recentRecoveries: number
  }
  equipmentAnalytics: {
    mostUsedEquipment: Array<{ equipmentType: string; count: number }>
    equipmentAddedOverTime: {
      monthly: Array<{ month: string; count: number }>
      quarterly: Array<{ quarter: string; count: number }>
      yearly: Array<{ year: string; count: number }>
    }
    equipmentByCategory: Array<{
      category: string
      models: Array<{ name: string; count: number }>
      totalCount: number
    }>
  }
  timeAnalytics: {
    network: {
      monthly: Array<{ month: string; count: number }>
      quarterly: Array<{ quarter: string; count: number }>
      yearly: Array<{ year: string; count: number }>
    }
    teamActivity: Array<{ userId: string | null; userName: string; actionCount: number }>
    employeesStatistics: {
      daily: Array<{ date: string; joined: number; left: number }>
      weekly: Array<{ week: string; joined: number; left: number }>
      quarterly: Array<{ quarter: string; joined: number; left: number }>
      yearly: Array<{ year: string; joined: number; left: number }>
    }
    stockValues: Array<{ label: string; value: number }>
    officeCosts: Array<{ officeId: string; label: string; value: number }>
    historicalCosts: {
      monthly: Array<{ label: string; value: number }>
      quarterly: Array<{ label: string; value: number }>
      yearly: Array<{ label: string; value: number }>
    }
    costsEnabled: boolean
    currency: string
  }
}

export default function DashboardWorkspace({
  userName,
  stats,
  operations,
  equipmentAnalytics,
  timeAnalytics,
}: DashboardWorkspaceProps) {
  const licenseAttention = stats.expiredLicenses + stats.renewalNeededLicenses
  const networkAttention = stats.inactiveNetworkEquipment + stats.disconnectedNetworkEquipment
  const weeklyOps = operations.recentInventoryChanges + operations.recentTransfers + operations.recentRecoveries
  const [selectedInsightId, setSelectedInsightId] = useState<string | null>(null)

  return (
    <div className="enterprise-dashboard min-w-0 space-y-3">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-medium text-primary">
            <Pulse className="h-4 w-4" weight="fill" />
            Enterprise inventory command
          </div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-foreground md:text-[1.75rem]">
            Dashboard
          </h1>
          <div className="mt-1 text-sm leading-5 text-muted-foreground">
            <DynamicGreeting userName={userName} />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex h-9 items-center gap-2 rounded-[4px] border border-border/80 bg-card/70 px-3 text-xs font-medium text-muted-foreground shadow-sm">
            <Heartbeat className="h-4 w-4 text-primary" weight="fill" />
            <span className="tabular-nums">{weeklyOps} changes this week</span>
          </div>
        </div>
      </div>

      <HybridDashboard
        stats={stats}
        operations={operations}
        equipmentAnalytics={equipmentAnalytics}
        timeAnalytics={timeAnalytics}
        licenseAttention={licenseAttention}
        networkAttention={networkAttention}
        onOpenInsight={setSelectedInsightId}
      />

      <DashboardInsightPanel
        insightId={selectedInsightId}
        onClose={() => setSelectedInsightId(null)}
      />
    </div>
  )
}

function HybridDashboard({
  stats,
  operations,
  equipmentAnalytics,
  timeAnalytics,
  licenseAttention,
  networkAttention,
  onOpenInsight,
}: {
  stats: DashboardStatsProps
  operations: DashboardWorkspaceProps['operations']
  equipmentAnalytics: DashboardWorkspaceProps['equipmentAnalytics']
  timeAnalytics: DashboardWorkspaceProps['timeAnalytics']
  licenseAttention: number
  networkAttention: number
  onOpenInsight: (id: string) => void
}) {
  return (
    <div className="space-y-3">
      <HybridMetricRibbon stats={stats} onOpenInsight={onOpenInsight} />

      <div className="grid min-w-0 items-stretch gap-3 xl:grid-cols-[minmax(0,1.45fr)_minmax(360px,0.75fr)] 2xl:grid-cols-[minmax(0,1.5fr)_minmax(520px,0.72fr)]">
        <div className="min-w-0 space-y-3">
          <div className="hidden lg:block">
            <EquipmentStatisticsTabs
              mostUsedEquipment={equipmentAnalytics.mostUsedEquipment}
              equipmentAddedOverTime={equipmentAnalytics.equipmentAddedOverTime}
              equipmentByCategory={equipmentAnalytics.equipmentByCategory}
            />
          </div>

          <div className="grid min-w-0 gap-3 min-[520px]:grid-cols-2 xl:grid-cols-[0.9fr_1.25fr_0.8fr_0.8fr]">
            <HybridStatusPanel
              title="Equipment status"
              icon={Package}
              rows={[
                { label: 'Total', value: stats.totalEquipment, tone: 'neutral' },
                { label: 'Assigned', value: stats.assignedEquipment, tone: 'primary' },
                { label: 'In stock', value: stats.inStockEquipment, tone: 'success' },
                { label: 'Needs retrieval', value: stats.transferredEquipment, tone: 'info', insightId: 'offboarded-unrecovered-equipment' },
              ]}
              onOpenInsight={onOpenInsight}
            />
            <div className="hidden h-full min-[480px]:block min-[520px]:col-span-2 xl:col-span-1">
              <HybridLicenseStats
                active={stats.activeLicenses}
                expired={stats.expiredLicenses}
                renewalNeeded={stats.renewalNeededLicenses}
                total={stats.totalLicenses}
              />
            </div>
            <HybridStatusPanel
              title="License attention"
              icon={Key}
              rows={[
                { label: 'Total', value: stats.totalLicenses, tone: 'neutral' },
                { label: 'Active', value: stats.activeLicenses, tone: 'success' },
                { label: 'Expired', value: stats.expiredLicenses, tone: 'danger', insightId: 'expired-licenses' },
                { label: 'Renewal needed', value: stats.renewalNeededLicenses, tone: 'warning', insightId: 'renewal-needed-licenses' },
              ]}
              onOpenInsight={onOpenInsight}
            />
            <HybridStatusPanel
              title="Network equipment"
              icon={Network}
              rows={[
                { label: 'Total', value: stats.totalNetworkEquipment, tone: 'neutral' },
                { label: 'Active', value: stats.activeNetworkEquipment, tone: 'success' },
                { label: 'Inactive', value: stats.inactiveNetworkEquipment, tone: 'warning', insightId: 'network-inactive' },
                { label: 'Disconnected', value: stats.disconnectedNetworkEquipment, tone: 'danger', insightId: 'network-disconnected' },
              ]}
              onOpenInsight={onOpenInsight}
            />
          </div>

          <div className="grid min-w-0 gap-3 2xl:grid-cols-[minmax(0,1.45fr)_minmax(300px,0.55fr)]">
            <TimeBasedChartsTabs
              network={timeAnalytics.network}
              teamActivity={timeAnalytics.teamActivity}
              employeesStatistics={timeAnalytics.employeesStatistics}
              stockValues={timeAnalytics.stockValues}
              officeCosts={timeAnalytics.officeCosts}
              historicalCosts={timeAnalytics.historicalCosts}
              costsEnabled={timeAnalytics.costsEnabled}
              currency={timeAnalytics.currency}
            />
            <div className="grid gap-3 min-[480px]:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
              <HybridActionCard
                href="/inventory-changes"
                icon={Package}
                label="Inventory changes"
                value={operations.recentInventoryChanges}
                description="Equipment changes in the last 7 days"
              />
              <HybridActionCard
                href="/assignments"
                icon={ClockCounterClockwise}
                label="Movement review"
                value={operations.recentTransfers + operations.recentRecoveries}
                description={`${operations.recentTransfers} transfers / ${operations.recentRecoveries} recoveries`}
              />
              <HybridActionCard
                href="/inventory/licenses"
                icon={Key}
                label="License attention"
                value={licenseAttention}
                description={`${stats.expiredLicenses} expired / ${stats.renewalNeededLicenses} renewal needed`}
                insightId="renewal-needed-licenses"
                onOpenInsight={onOpenInsight}
              />
              <HybridActionCard
                href="/inventory/networking"
                icon={Network}
                label="Network attention"
                value={networkAttention}
                description={`${stats.inactiveNetworkEquipment} inactive / ${stats.disconnectedNetworkEquipment} disconnected`}
                insightId="network-attention"
                onOpenInsight={onOpenInsight}
              />
            </div>
          </div>
        </div>

        <div className="relative min-w-0 xl:min-h-0">
          <div className="xl:absolute xl:inset-0 xl:flex xl:min-h-0">
            <ActivityHistory />
          </div>
        </div>
      </div>
    </div>
  )
}

function HybridMetricRibbon({ stats, onOpenInsight }: { stats: DashboardStatsProps; onOpenInsight: (id: string) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4 2xl:grid-cols-8">
      <HybridMetricCard
        label="Equipment utilization"
        value={`${stats.equipmentUtilization}%`}
        description={`${formatNumber(stats.assignedEquipment)} of ${formatNumber(stats.totalEquipment)} assets assigned`}
        icon={Package}
        progress={stats.equipmentUtilization}
        emphasized
      />
      <HybridMetricCard
        label="Employees"
        value={stats.totalEmployees}
        description={`${formatNumber(stats.activeEmployees)} active / ${formatNumber(stats.formerEmployees)} former`}
        icon={Users}
      />
      <HybridMetricCard
        label="Licenses"
        value={stats.totalLicenses}
        description={`${formatNumber(stats.activeLicenses)} active / ${formatNumber(stats.expiredLicenses + stats.renewalNeededLicenses)} need attention`}
        icon={Key}
      />
      <HybridMetricCard
        label="Offices"
        value={stats.totalOffices}
        description="Active inventory locations"
        icon={Buildings}
      />
      <HybridMetricCard
        label="Transfers"
        value={stats.totalTransfers}
        description={`${stats.transfersLast7Days} in 7d / ${stats.transfersLast30Days} in 30d / ${stats.transfersLast3Months} in 90d`}
        icon={ArrowsLeftRight}
      />
      <HybridMetricCard
        label="Recoveries"
        value={stats.totalRecoveries}
        description={`${stats.recoveriesLast7Days} in 7d / ${stats.recoveriesLast30Days} in 30d / ${stats.recoveriesLast3Months} in 90d`}
        icon={ArrowCounterClockwise}
      />
      <HybridMetricCard
        label="Equipment in stock"
        value={stats.inStockEquipment}
        description={`${formatNumber(stats.transferredEquipment)} assets need retrieval`}
        icon={Warehouse}
      />
      <HybridMetricCard
        label="Assigned licenses"
        value={stats.assignedLicenses}
        description={`${formatNumber(stats.inStockLicenses)} active licenses in stock`}
        icon={CheckCircle}
      />
    </div>
  )
}

function HybridMetricCard({
  label,
  value,
  description,
  icon: Icon,
  progress,
  emphasized = false,
  insightId,
  onOpenInsight,
}: {
  label: string
  value: number | string
  description: string
  icon: Icon
  progress?: number
  emphasized?: boolean
  insightId?: string
  onOpenInsight?: (id: string) => void
}) {
  return (
    <div
      role={insightId ? 'button' : undefined}
      tabIndex={insightId ? 0 : undefined}
      onClick={insightId ? () => onOpenInsight?.(insightId) : undefined}
      onKeyDown={insightId ? (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onOpenInsight?.(insightId)
        }
      } : undefined}
      className={cn(
        'relative min-h-[4.5rem] overflow-hidden rounded-lg border border-border/80 bg-card text-card-foreground shadow-[var(--shadow-sm)] transition-[background-color,border-color,box-shadow] lg:min-h-[5.375rem]',
        emphasized && 'border-primary/25 bg-primary/[0.06]',
        insightId && 'cursor-pointer hover:border-primary/35 hover:bg-accent/35',
      )}
    >
      <div className={cn('flex h-full flex-col justify-between p-2.5 lg:p-3', insightId && 'pb-8')}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
      <div className={cn('truncate text-xs font-medium', emphasized ? 'text-primary' : 'text-muted-foreground')}>
              {label}
            </div>
            <div className={cn('metric-number mt-1 text-[1.25rem] font-semibold leading-none tabular-nums lg:mt-1.5 lg:text-[1.5rem]', emphasized ? 'text-primary' : 'text-foreground')}>
              {typeof value === 'number' ? formatNumber(value) : value}
            </div>
          </div>
          <span className="hidden rounded-[4px] border border-border/70 bg-muted/45 p-1.5 text-muted-foreground sm:inline-flex">
            <Icon className="h-4 w-4" weight={emphasized ? 'fill' : 'regular'} />
          </span>
        </div>
        <div>
      <div className="mt-1.5 line-clamp-1 text-xs leading-4 text-muted-foreground lg:mt-2 lg:line-clamp-2">{description}</div>
          {typeof progress === 'number' && (
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, Math.max(0, progress))}%` }} />
            </div>
          )}
        </div>
        {insightId ? (
          <span className="pointer-events-none absolute bottom-2.5 right-2.5 rounded border border-primary/20 bg-primary/10 p-1 text-primary">
            <CursorClick className="h-3.5 w-3.5" />
          </span>
        ) : null}
      </div>
    </div>
  )
}

function HybridStatusPanel({
  title,
  icon: Icon,
  rows,
  onOpenInsight,
}: {
  title: string
  icon: Icon
  rows: Array<{ label: string; value: number; tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'primary'; insightId?: string }>
  onOpenInsight?: (id: string) => void
}) {
  return (
    <EnterprisePanel title={title} icon={Icon} responsiveSpacing contentClassName="space-y-3">
        {rows.map((row) => (
          <button
            key={row.label}
            type="button"
            disabled={!row.insightId}
            onClick={row.insightId ? () => onOpenInsight?.(row.insightId!) : undefined}
            className={cn(
              'grid w-full grid-cols-[0.5rem_minmax(0,1fr)_auto] items-center gap-x-2 rounded-[4px] px-1 py-0.5 text-xs',
              row.insightId && 'cursor-pointer hover:bg-accent/60',
              !row.insightId && 'cursor-default',
            )}
          >
            <span
              className={cn(
                'h-2 w-2 rounded-full',
                row.tone === 'success' && 'bg-emerald-500',
                row.tone === 'warning' && 'bg-amber-500',
                row.tone === 'danger' && 'bg-red-500',
                row.tone === 'info' && 'bg-sky-500',
                row.tone === 'neutral' && 'bg-muted-foreground',
                row.tone === 'primary' && 'bg-primary',
              )}
              aria-hidden="true"
            />
            <span className="min-w-0 truncate text-left text-muted-foreground">{row.label}</span>
            <span className="metric-number font-semibold text-foreground">{formatNumber(row.value)}</span>
          </button>
        ))}
    </EnterprisePanel>
  )
}

function HybridLicenseStats({
  active,
  expired,
  renewalNeeded,
  total,
}: {
  active: number
  expired: number
  renewalNeeded: number
  total: number
}) {
  const items = [
    { label: 'Active', value: active, tone: 'success' as const },
    { label: 'Expired', value: expired, tone: 'danger' as const },
    { label: 'Renewal needed', value: renewalNeeded, tone: 'warning' as const },
  ]

  return (
    <EnterprisePanel title="License statistics" icon={Key} responsiveSpacing className="h-full" contentClassName="grid gap-2 min-[480px]:grid-cols-2 xl:grid-cols-3">
        {items.map((item, index) => {
          const percent = total > 0 ? Math.round((item.value / total) * 100) : 0
          const animationKey = `license-statistics-${item.label}-${item.value}-${total}`

          return (
            <div key={item.label} className={cn('rounded-[4px] border border-border/70 bg-[hsl(var(--surface-raised))] p-2.5 lg:p-3', index === 0 && 'min-[480px]:col-span-2 xl:col-span-1')}>
                  <StatusDot tone={item.tone} label={item.label} className="text-xs font-medium text-muted-foreground" />
              <AnimatedNumber
                value={item.value}
                format="number"
                replayKey={animationKey}
                delay={index * 80}
                className="metric-number mt-1.5 block text-[1.0625rem] font-semibold leading-none tabular-nums text-foreground lg:text-[1.3125rem]"
              />
                    <div className="mt-1 text-xs text-muted-foreground">
                <AnimatedNumber value={percent} suffix="%" replayKey={`${animationKey}-percent`} delay={index * 80} /> of total
              </div>
              <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-muted">
                <AnimatedProgressBar
                  value={item.value}
                  max={total}
                  replayKey={`${animationKey}-bar`}
                  delay={index * 80}
                  className="h-full rounded-full bg-primary"
                />
              </div>
            </div>
          )
        })}
    </EnterprisePanel>
  )
}

function HybridActionCard({
  href,
  icon: Icon,
  label,
  value,
  description,
  insightId,
  onOpenInsight,
}: {
  href: string
  icon: Icon
  label: string
  value: number
  description: string
  insightId?: string
  onOpenInsight?: (id: string) => void
}) {
  if (insightId) {
    return (
      <button
        type="button"
        onClick={() => onOpenInsight?.(insightId)}
        className="group relative flex min-h-[6rem] flex-col justify-between rounded-lg border border-border/80 bg-card p-2.5 text-left text-card-foreground shadow-[var(--shadow-sm)] transition-[background-color,border-color] hover:border-primary/30 hover:bg-accent/35 lg:min-h-[7.625rem] lg:p-3"
      >
        <HybridActionCardContent icon={Icon} label={label} value={value} description={description} />
      </button>
    )
  }

  return (
    <Link
      href={href}
      className="group flex min-h-[6rem] flex-col justify-between rounded-lg border border-border/80 bg-card p-2.5 text-card-foreground shadow-[var(--shadow-sm)] transition-[background-color,border-color] hover:border-primary/30 hover:bg-accent/35 lg:min-h-[7.625rem] lg:p-3"
    >
      <HybridActionCardContent icon={Icon} label={label} value={value} description={description} />
    </Link>
  )
}

function HybridActionCardContent({
  icon: Icon,
  label,
  value,
  description,
}: {
  icon: Icon
  label: string
  value: number
  description: string
}) {
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-xs font-medium text-muted-foreground">
          <span className="rounded-[4px] border border-border/70 bg-muted/45 p-1.5">
            <Icon className="h-4 w-4" />
          </span>
          <span className="truncate">{label}</span>
        </div>
        <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
      </div>
      <div>
        <div className="metric-number text-[1.375rem] font-semibold leading-none tabular-nums text-foreground lg:text-[1.75rem]">
          {formatNumber(value)}
        </div>
        <div className="mt-1 line-clamp-2 text-xs leading-4 text-muted-foreground lg:mt-1.5">{description}</div>
        <MiniSparkline className="mt-2 hidden text-muted-foreground sm:block lg:mt-3" />
      </div>
    </>
  )
}

function MiniSparkline({ className }: { className?: string }) {
  return (
    <svg className={cn('h-5 w-full', className)} viewBox="0 0 120 24" fill="none" aria-hidden="true">
      <path d="M2 17L16 19L30 16L44 18L58 15L72 17L86 13L100 18L118 11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" opacity="0.72" />
    </svg>
  )
}

function formatNumber(value: number) {
  return dashboardNumberFormatter.format(value)
}
