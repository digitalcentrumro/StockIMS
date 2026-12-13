'use client'

import { useState, useEffect } from 'react'
import { useTheme } from 'next-themes'
import dynamic from 'next/dynamic'
import { MeasuredResponsiveContainer } from '@/components/charts/measured-responsive-container'
import Link from 'next/link'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Buildings, ChartLineUp, CurrencyDollar, Network, TrendUp, UserCheck, Users } from '@phosphor-icons/react'
import { getChartColors, isDarkTheme } from '@/lib/chart-colors'
import { useUrlParams } from '@/lib/url-params'
import { AnimatedNumber, AnimatedProgressBar } from './animated-dashboard-value'
import { DashboardTabList } from '@/components/dashboard/dashboard-tab-list'

const TrendingUp = TrendUp

const Area = dynamic(() => import('recharts').then((mod) => mod.Area), { ssr: false })
const AreaChart = dynamic(() => import('recharts').then((mod) => mod.AreaChart), { ssr: false })
const Bar = dynamic(() => import('recharts').then((mod) => mod.Bar), { ssr: false })
const BarChart = dynamic(() => import('recharts').then((mod) => mod.BarChart), { ssr: false })
const CartesianGrid = dynamic(() => import('recharts').then((mod) => mod.CartesianGrid), { ssr: false })
const Cell = dynamic(() => import('recharts').then((mod) => mod.Cell), { ssr: false })
Cell.displayName = 'Cell'
const Legend = dynamic(() => import('recharts').then((mod) => mod.Legend), { ssr: false })
const Tooltip = dynamic(() => import('recharts').then((mod) => mod.Tooltip), { ssr: false })
const XAxis = dynamic(() => import('recharts').then((mod) => mod.XAxis), { ssr: false })
const YAxis = dynamic(() => import('recharts').then((mod) => mod.YAxis), { ssr: false })

interface TimeBasedChartsTabsProps {
  network: {
    monthly: Array<{ month: string; count: number }>
    quarterly: Array<{ quarter: string; count: number }>
    yearly: Array<{ year: string; count: number }>
  }
  teamActivity: Array<{
    userId: string | null
    userName: string
    actionCount: number
  }>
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

type TabType = 'network' | 'team-activity' | 'employees' | 'stock-value' | 'office-costs' | 'historical-costs'
type TimePeriod = 'month' | 'quarter' | 'year'
type EmployeeTimePeriod = 'week' | 'month' | 'quarter' | 'year'

const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    // Handle employee statistics with multiple bars
    if (payload.length > 1) {
      return (
        <div className="rounded-md border bg-background/95 p-2 shadow-md backdrop-blur-sm">
          <p className="mb-1 text-xs font-semibold">{label}</p>
          {payload.map((entry: any) => (
            <div key={`${entry.dataKey || entry.name}-${entry.value}`} className="mb-0.5 flex items-center gap-1.5">
              <div
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: entry.color }}
              />
              <span className="text-xs">
                {entry.name}: <span className="font-bold">{entry.value}</span>
              </span>
            </div>
          ))}
        </div>
      )
    }
    return (
      <div className="rounded-md border bg-background/95 p-2 shadow-md backdrop-blur-sm">
        <p className="mb-1 text-xs font-semibold">{label}</p>
        <div className="flex items-center gap-1.5">
          <div className="h-1.5 w-1.5 rounded-full bg-primary" />
          <p className="text-base font-bold text-primary">
            {payload[0].value} {payload[0].payload?.type || 'items'}
          </p>
        </div>
      </div>
    )
  }
  return null
}

const HistoricalCostTooltip = ({ active, payload, label, currency }: any) => active && payload?.length ? (
  <div className="rounded-md border border-border bg-background/95 p-2 text-foreground shadow-md backdrop-blur-sm">
    <p className="mb-1 text-xs font-semibold">{label}</p>
    <p className="text-base font-bold text-primary">{Number(payload[0].value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {currency}</p>
  </div>
) : null

function useTimeBasedChartsTabs({
  network,
  teamActivity,
  employeesStatistics,
  stockValues,
  officeCosts,
  historicalCosts,
  costsEnabled,
  currency,}: TimeBasedChartsTabsProps) {
  const { theme } = useTheme()
  const colors = getChartColors(isDarkTheme(theme))
  const urlParams = useUrlParams()
  const [activeTab, setActiveTab] = useState<TabType>(() => {
    const chartTabFromUrl = urlParams.getParam('chartTab', 'team-activity') as TabType
    return ['network', 'team-activity', 'employees', 'stock-value', 'office-costs', 'historical-costs'].includes(chartTabFromUrl) ? chartTabFromUrl : 'team-activity'
  })
  const [timePeriod, setTimePeriod] = useState<TimePeriod>(() => {
    const timePeriodFromUrl = urlParams.getParam('timePeriod', 'month') as TimePeriod
    return ['month', 'quarter', 'year'].includes(timePeriodFromUrl) ? timePeriodFromUrl : 'month'
  })
  const [employeePeriod, setEmployeePeriod] = useState<EmployeeTimePeriod>('week')

  // Update URL when tab or time period changes
  useEffect(() => {
    urlParams.updateUrl({
      chartTab: activeTab !== 'team-activity' ? activeTab : null,
      timePeriod: timePeriod !== 'month' ? timePeriod : null,
    }, { mode: 'history' })
  }, [activeTab, timePeriod]) // eslint-disable-line react-doctor/exhaustive-deps

  const tabs = [
    { id: 'team-activity' as TabType, label: 'Team Activity', icon: Users },
    { id: 'network' as TabType, label: 'Network', icon: Network, data: network },
    { id: 'employees' as TabType, label: 'Employee Statistics', icon: UserCheck },
    ...(costsEnabled ? [
      { id: 'stock-value' as TabType, label: 'Stock Value Overview', icon: CurrencyDollar },
      { id: 'office-costs' as TabType, label: 'Office Costs', icon: Buildings },
      { id: 'historical-costs' as TabType, label: 'Historical Costs Data', icon: ChartLineUp },
    ] : []),
  ]

  const activeTabData = tabs.find(tab => tab.id === activeTab) || tabs[0]

  const getTimeData = () => {
    if (!activeTabData.data) return []
    switch (timePeriod) {
      case 'month': return activeTabData.data.monthly
      case 'quarter': return activeTabData.data.quarterly
      case 'year': return activeTabData.data.yearly
    }
  }

  const getEmployeeData = () => {
    switch (employeePeriod) {
      case 'week': return employeesStatistics.daily
      case 'month': return employeesStatistics.weekly
      case 'quarter': return employeesStatistics.quarterly
      case 'year': return employeesStatistics.yearly
    }
  }

  const timeData = getTimeData()
  const timeDataKey = timePeriod === 'month' ? 'month' : timePeriod === 'quarter' ? 'quarter' : 'year'
  const employeeData = getEmployeeData()
  const employeeDataKey = employeePeriod === 'week' ? 'date' : employeePeriod === 'month' ? 'week' : employeePeriod === 'quarter' ? 'quarter' : 'year'
  const Icon = activeTabData.icon

  // Transform team activity data for ranked bars
  const teamActivityChartData = teamActivity.map((item) => ({
    userId: item.userId,
    name: item.userName,
    value: item.actionCount,
  }))
  const maxTeamActivity = Math.max(...teamActivityChartData.map((entry) => entry.value), 1)
  const maxStockValue = Math.max(...stockValues.map((entry) => entry.value), 1)
  const maxOfficeCost = Math.max(...officeCosts.map((entry) => entry.value), 1)
  const historicalCostData = timePeriod === 'month' ? historicalCosts.monthly : timePeriod === 'quarter' ? historicalCosts.quarterly : historicalCosts.yearly


  return (
    <Card className="scrollbar-hide flex h-[21.875rem] max-h-[21.875rem] min-w-0 flex-col overflow-hidden focus:outline-none focus-visible:outline-none">
      <CardHeader className="border-b border-border/70 px-3 py-2.5 sm:px-4 sm:py-3">
        <div className="flex items-center gap-3">
          <div className="p-1.5 bg-primary/10 rounded-lg">
            <TrendingUp className="h-4 w-4 text-primary" />
          </div>
          <div>
            <CardTitle className="text-sm font-semibold">Additional statistics</CardTitle>
            <CardDescription className="text-xs">Additional analytics and insights</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="p-0 flex min-h-0 flex-1 flex-col">
        {/* Tabs */}
        <DashboardTabList
          activeTab={activeTab}
          idBase="additional-statistics"
          label="Additional statistics views"
          onTabChange={setActiveTab}
          tabs={tabs}
        />

        {/* Tab Content */}
        <div
          aria-labelledby={`additional-statistics-tab-${activeTab}`}
          className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3 sm:p-4"
          id="additional-statistics-panel"
          role="tabpanel"
          tabIndex={0}
        >
          {activeTab === 'team-activity' ? (
            teamActivityChartData.length > 0 ? (
              <div className="h-full min-h-0 w-full overflow-y-auto pr-1 [scrollbar-width:thin]">
                <div className="space-y-1.5">
                  {teamActivityChartData.map((entry, index) => (
                    <div key={`team-activity-${entry.name}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 text-xs">
                      {entry.userId ? (
                        <Link href={`/profile?userId=${encodeURIComponent(entry.userId)}`} className="truncate font-medium text-muted-foreground hover:text-foreground hover:underline">{entry.name}</Link>
                      ) : (
                        <span className="truncate font-medium text-muted-foreground">{entry.name}</span>
                      )}
                      <AnimatedNumber
                        value={entry.value}
                        replayKey={`team-activity-${activeTab}-${entry.name}-${entry.value}`}
                        delay={index * 60}
                        className="metric-number font-semibold text-foreground"
                      />
                      <div className="col-span-2 h-1.5 overflow-hidden rounded-full bg-muted">
                        <AnimatedProgressBar
                          value={entry.value}
                          max={maxTeamActivity}
                          minPercent={6}
                          replayKey={`team-activity-bar-${activeTab}-${entry.name}-${entry.value}`}
                          delay={index * 60}
                          className="h-full rounded-full"
                          style={{
                            backgroundColor: colors.bars[index % colors.bars.length],
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="text-center py-12 text-muted-foreground w-full">
                <Users className="h-12 w-12 mx-auto mb-3 opacity-50" />
                <p className="text-sm">No team activity data available</p>
              </div>
            )
          ) : activeTab === 'stock-value' ? (
            <div className="h-full min-h-0 w-full overflow-y-auto pr-1 [scrollbar-width:thin]">
              <div className="space-y-2">
                {stockValues.map((entry, index) => (
                  <div key={entry.label} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 text-xs">
                    <span className="truncate font-medium text-muted-foreground">{entry.label}</span>
                    <span className="metric-number font-semibold tabular-nums text-foreground">{entry.value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {currency}</span>
                    <div className="col-span-2 h-1.5 overflow-hidden rounded-full bg-muted">
                      <AnimatedProgressBar value={entry.value} max={maxStockValue} minPercent={entry.value > 0 ? 4 : 0} replayKey={`stock-value-${entry.label}-${entry.value}`} delay={index * 60} className="h-full rounded-full" style={{ backgroundColor: colors.bars[index % colors.bars.length] }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : activeTab === 'office-costs' ? (
            officeCosts.length > 0 ? (
              <div className="h-full min-h-0 w-full overflow-y-auto pr-1 [scrollbar-width:thin]">
                <div className="space-y-2">
                  {officeCosts.map((entry, index) => (
                    <div key={entry.officeId} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 text-xs">
                      <span className="truncate font-medium text-muted-foreground">{entry.label}</span>
                      <span className="metric-number font-semibold tabular-nums text-foreground">
                        {entry.value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {currency}
                      </span>
                      <div className="col-span-2 h-1.5 overflow-hidden rounded-full bg-muted">
                        <AnimatedProgressBar
                          value={entry.value}
                          max={maxOfficeCost}
                          minPercent={entry.value > 0 ? 4 : 0}
                          replayKey={`office-cost-${entry.officeId}-${entry.value}`}
                          delay={index * 50}
                          className="h-full rounded-full"
                          style={{ backgroundColor: colors.bars[index % colors.bars.length] }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="w-full py-12 text-center text-muted-foreground">
                <Buildings className="mx-auto mb-3 h-12 w-12 opacity-50" />
                <p className="text-sm">No office cost data available</p>
              </div>
            )
          ) : activeTab === 'historical-costs' ? (
            <div className="flex h-full min-h-0 w-full flex-col">
              <div className="flex justify-center gap-1.5 pb-3">
                {(['month', 'quarter', 'year'] as const).map((period) => (
                  <Button key={period} variant={timePeriod === period ? 'default' : 'outline'} size="sm" onClick={() => setTimePeriod(period)} className="h-8 px-3 text-xs">
                    {period === 'month' ? 'Month' : period === 'quarter' ? 'Quarter' : 'Year'}
                  </Button>
                ))}
              </div>
              <div className="min-h-0 min-w-0 flex-1">
                <MeasuredResponsiveContainer>
                  <AreaChart data={historicalCostData} margin={{ top: 8, right: 20, left: 0, bottom: 8 }}>
                    <defs><linearGradient id="colorHistoricalCosts" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor={colors.gradients.start} stopOpacity={0.28} /><stop offset="95%" stopColor={colors.gradients.end} stopOpacity={1} /></linearGradient></defs>
                    <CartesianGrid strokeDasharray="3 3" stroke={colors.grid} opacity={0.35} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: colors.axis, fontWeight: 500 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: colors.axis, fontWeight: 500 }} axisLine={false} tickLine={false} />
                    <Tooltip content={<HistoricalCostTooltip currency={currency} />} cursor={{ fill: 'transparent' }} />
                    <Area type="monotone" dataKey="value" stroke={colors.primary} fill="url(#colorHistoricalCosts)" strokeWidth={2} dot={{ fill: colors.primary, r: 3, strokeWidth: 2, stroke: 'hsl(var(--background))' }} activeDot={{ r: 5, strokeWidth: 2, stroke: 'hsl(var(--background))' }} />
                  </AreaChart>
                </MeasuredResponsiveContainer>
              </div>
            </div>
          ) : activeTab === 'employees' ? (
            <div className="flex h-full min-h-0 w-full flex-col">
              <div className="flex w-full flex-shrink-0 justify-center gap-1.5 pb-3 pt-1">
                <Button
                  variant={employeePeriod === 'week' ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setEmployeePeriod('week')}
                  className="h-8 px-3 text-xs"
                >
                  Week
                </Button>
                <Button
                  variant={employeePeriod === 'month' ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setEmployeePeriod('month')}
                  className="h-8 px-3 text-xs"
                >
                  Month
                </Button>
                <Button
                  variant={employeePeriod === 'quarter' ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setEmployeePeriod('quarter')}
                  className="h-8 px-3 text-xs"
                >
                  Quarter
                </Button>
                <Button
                  variant={employeePeriod === 'year' ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setEmployeePeriod('year')}
                  className="h-8 px-3 text-xs"
                >
                  Year
                </Button>
              </div>
              {employeeData.length > 0 ? (
                <div className="min-h-0 min-w-0 flex-1">
                  <MeasuredResponsiveContainer>
                    <BarChart
                      data={employeeData}
                      margin={{ top: 8, right: 20, left: 0, bottom: 8 }}
                      barCategoryGap="20%"
                    >
                      <XAxis
                        dataKey={employeeDataKey}
                        tick={{ fontSize: '0.6875rem', fill: colors.axis, fontWeight: 500 }}
                        axisLine={false}
                        tickLine={false}
                        angle={employeePeriod === 'week' ? -45 : 0}
                        textAnchor={employeePeriod === 'week' ? 'end' : 'middle'}
                        height={employeePeriod === 'week' ? 54 : 36}
                      />
                      <YAxis
                        tick={{ fontSize: '0.6875rem', fill: colors.axis, fontWeight: 500 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip content={<CustomTooltip />} cursor={{ fill: 'transparent' }} />
                      <Legend
                        wrapperStyle={{ fontSize: 12, paddingBottom: '8px', color: colors.legendText }}
                        iconSize={10}
                        formatter={(value) => (
                          <span style={{ color: colors.legendText }}>{value}</span>
                        )}
                      />
                      <Bar
                        dataKey="joined"
                        fill={colors.employeeJoined}
                        radius={[6, 6, 0, 0]}
                        name="Joined"
                        barSize={32}
                      >
                        {employeeData.map((entry) => (
                          <Cell
                            key={`joined-cell-${JSON.stringify(entry)}`}
                            fill={colors.employeeJoined}
                          />
                        ))}
                      </Bar>
                      <Bar
                        dataKey="left"
                        fill={colors.employeeLeft}
                        radius={[6, 6, 0, 0]}
                        name="Left"
                        barSize={32}
                      >
                        {employeeData.map((entry) => (
                          <Cell
                            key={`left-cell-${JSON.stringify(entry)}`}
                            fill={colors.employeeLeft}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </MeasuredResponsiveContainer>
                </div>
              ) : (
                <div className="text-center py-12 text-muted-foreground">
                  <UserCheck className="h-12 w-12 mx-auto mb-3 opacity-50" />
                  <p className="text-sm">No employee data available</p>
                </div>
              )}
            </div>
          ) : timeData.length > 0 ? (
            <div className="flex h-full min-h-0 w-full flex-col">
              <div className="flex w-full flex-shrink-0 flex-wrap justify-center gap-1.5 pb-3 pt-1">
                <Button
                  variant={timePeriod === 'month' ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setTimePeriod('month')}
                  className="h-8 px-3 text-xs"
                >
                  Month
                </Button>
                <Button
                  variant={timePeriod === 'quarter' ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setTimePeriod('quarter')}
                  className="h-8 px-3 text-xs"
                >
                  Quarter
                </Button>
                <Button
                  variant={timePeriod === 'year' ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setTimePeriod('year')}
                  className="h-8 px-3 text-xs"
                >
                  Year
                </Button>
              </div>
              <div className="min-h-0 min-w-0 flex-1">
                <MeasuredResponsiveContainer>
                  <AreaChart data={timeData} margin={{ top: 8, right: 20, left: 0, bottom: 8 }}>
                    <defs>
                      <linearGradient id="colorTimeBased" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={colors.gradients.start} stopOpacity={0.28} />
                        <stop offset="95%" stopColor={colors.gradients.end} stopOpacity={1} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke={colors.grid} opacity={0.35} />
                    <XAxis
                      dataKey={timeDataKey}
                      tick={{ fontSize: '0.6875rem', fill: colors.axis, fontWeight: 500 }}
                      axisLine={false}
                      tickLine={false}
                      angle={timePeriod === 'month' ? -45 : 0}
                      textAnchor={timePeriod === 'month' ? 'end' : 'middle'}
                      height={timePeriod === 'month' ? 54 : 36}
                    />
                    <YAxis
                      tick={{ fontSize: '0.6875rem', fill: colors.axis, fontWeight: 500 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip content={<CustomTooltip />} />
                    <Area
                      type="monotone"
                      dataKey="count"
                      stroke={colors.primary}
                      strokeWidth={2}
                      fill="url(#colorTimeBased)"
                      dot={{ fill: colors.primary, r: 3, strokeWidth: 2, stroke: 'hsl(var(--background))' }}
                      activeDot={{ r: 5, strokeWidth: 2, stroke: 'hsl(var(--background))' }}
                    />
                  </AreaChart>
                </MeasuredResponsiveContainer>
              </div>
              <div className="mt-2 flex flex-shrink-0 items-center justify-start border-t pt-2">
                <div className="flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-muted-foreground" />
                  <span className="text-xs text-muted-foreground">
                    Total: {timeData.reduce((sum, item) => sum + item.count, 0)} {activeTabData.label.toLowerCase()}
                  </span>
                  {activeTab === 'network' && (
                    <>
                      <span className="text-xs text-muted-foreground">/</span>
                      <div className="w-2 h-2 rounded-full" style={{ backgroundColor: colors.primary }} />
                      <span className="text-xs text-muted-foreground">Network Added</span>
                    </>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="text-center py-12 text-muted-foreground">
              <Icon className="h-12 w-12 mx-auto mb-3 opacity-50" />
              <p className="text-sm">No {activeTabData.label.toLowerCase()} data available</p>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

export default function TimeBasedChartsTabs(props: TimeBasedChartsTabsProps) {
  return <TimeBasedChartsTabsState key={String(props.costsEnabled)} {...props} />
}

function TimeBasedChartsTabsState(props: TimeBasedChartsTabsProps) {
  return useTimeBasedChartsTabs(props)
}
