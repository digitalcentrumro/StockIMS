'use client'

import { useState } from 'react'
import { useTheme } from 'next-themes'
import dynamic from 'next/dynamic'
import { MeasuredResponsiveContainer } from '@/components/charts/measured-responsive-container'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Package, Pulse, TrendUp, Warehouse } from '@phosphor-icons/react'
import { getChartColors, isDarkTheme } from '@/lib/chart-colors'
import { AnimatedNumber, AnimatedProgressBar } from './animated-dashboard-value'
import { DashboardTabList } from '@/components/dashboard/dashboard-tab-list'

const Activity = Pulse
const TrendingUp = TrendUp

const Area = dynamic(() => import('recharts').then((mod) => mod.Area), { ssr: false })
const AreaChart = dynamic(() => import('recharts').then((mod) => mod.AreaChart), { ssr: false })
const Bar = dynamic(() => import('recharts').then((mod) => mod.Bar), { ssr: false })
const BarChart = dynamic(() => import('recharts').then((mod) => mod.BarChart), { ssr: false })
const CartesianGrid = dynamic(() => import('recharts').then((mod) => mod.CartesianGrid), { ssr: false })
const Cell = dynamic(() => import('recharts').then((mod) => mod.Cell), { ssr: false })
Cell.displayName = 'Cell'
const Tooltip = dynamic(() => import('recharts').then((mod) => mod.Tooltip), { ssr: false })
const XAxis = dynamic(() => import('recharts').then((mod) => mod.XAxis), { ssr: false })
const YAxis = dynamic(() => import('recharts').then((mod) => mod.YAxis), { ssr: false })

interface EquipmentStatisticsTabsProps {
  mostUsedEquipment: Array<{
    equipmentType: string
    count: number
  }>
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

type TabType = 'most-used' | 'added-over-time' | 'by-category'
type TimePeriod = 'month' | 'quarter' | 'year'

const tabs = [
  { id: 'by-category' as TabType, label: 'Equipment in use by Category', icon: Activity },
  { id: 'most-used' as TabType, label: 'Most Used Equipment', icon: Package },
  { id: 'added-over-time' as TabType, label: 'Equipment Added Over Time', icon: TrendingUp },
]

const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="rounded-md border bg-background/95 p-2 shadow-md backdrop-blur-sm">
        <p className="mb-1 text-xs font-semibold">{label || payload[0].payload?.equipmentType || payload[0].name}</p>
        <p className="text-base font-bold text-primary">{payload[0].value}</p>
      </div>
    )
  }
  return null
}

function useEquipmentStatisticsTabs({
  mostUsedEquipment,
  equipmentAddedOverTime,
  equipmentByCategory,}: EquipmentStatisticsTabsProps) {
  const { theme } = useTheme()
  const colors = getChartColors(isDarkTheme(theme))
  const [activeTab, setActiveTab] = useState<TabType>('by-category')
  const [timePeriod, setTimePeriod] = useState<TimePeriod>('month')

  const getTimeData = () => {
    switch (timePeriod) {
      case 'month': return equipmentAddedOverTime.monthly
      case 'quarter': return equipmentAddedOverTime.quarterly
      case 'year': return equipmentAddedOverTime.yearly
      default: return equipmentAddedOverTime.monthly
    }
  }

  const timeData = getTimeData()
  const timeDataKey = timePeriod === 'month' ? 'month' : timePeriod === 'quarter' ? 'quarter' : 'year'

  return (
    <Card className="flex h-[21.875rem] max-h-[21.875rem] min-w-0 flex-col overflow-hidden focus:outline-none focus-visible:outline-none">
      <CardHeader className="border-b border-border/70 px-3 py-2.5 sm:px-4 sm:py-3">
        <div className="flex items-center gap-3">
          <div className="p-1.5 bg-primary/10 rounded-lg">
            <Package className="h-4 w-4 text-primary" />
          </div>
          <div>
            <CardTitle className="text-sm font-semibold">Equipment statistics</CardTitle>
            <CardDescription className="text-xs">Comprehensive equipment analytics and insights</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="p-0 flex flex-col flex-1 min-h-0">
        {/* Tabs */}
        <DashboardTabList
          activeTab={activeTab}
          idBase="equipment-statistics"
          label="Equipment statistics views"
          onTabChange={setActiveTab}
          tabs={tabs}
        />

        {/* Tab Content */}
        <div
          aria-labelledby={`equipment-statistics-tab-${activeTab}`}
          className="min-h-0 flex-1 overflow-hidden p-3 sm:p-4"
          id="equipment-statistics-panel"
          role="tabpanel"
          tabIndex={0}
        >
          {activeTab === 'most-used' && (
            mostUsedEquipment.length > 0 ? (
              <div className="h-[190px] min-h-0 w-full min-w-0">
                <MeasuredResponsiveContainer>
                <BarChart
                  data={mostUsedEquipment}
                  layout="vertical"
                  margin={{ top: 14, right: 18, left: 0, bottom: 8 }}
                  barCategoryGap="24%"
                >
                  <XAxis
                    type="number"
                    tick={{ fontSize: '0.6875rem', fill: colors.axis, fontWeight: 500 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(value) => value.toString()}
                  />
                  <YAxis
                    dataKey="equipmentType"
                    type="category"
                    width={220}
                    tick={{ fontSize: '0.6875rem', fill: colors.legendText, fontWeight: 500 }}
                    axisLine={false}
                    tickLine={false}
                    interval={0}
                  />
                  <Tooltip content={<CustomTooltip />} cursor={{ fill: 'transparent' }} />
                  <Bar
                    dataKey="count"
                    radius={[0, 8, 8, 0]}
                    barSize={28}
                    fill={colors.bars[0]}
                  >
                    {mostUsedEquipment.map((entry, index) => (
                      <Cell
                        key={`cell-${JSON.stringify(entry)}`}
                        fill={colors.bars[index % colors.bars.length]}
                      />
                    ))}
                  </Bar>
                </BarChart>
                </MeasuredResponsiveContainer>
              </div>
            ) : (
              <div className="text-center py-12 text-muted-foreground">
                <Package className="h-12 w-12 mx-auto mb-3 opacity-50" />
                <p className="text-sm">No equipment data available</p>
              </div>
            )
          )}

          {activeTab === 'added-over-time' && (
            timeData.length > 0 ? (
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
                    <AreaChart
                      data={timeData}
                      margin={{ top: 8, right: 20, left: 0, bottom: 12 }}
                    >
                      <defs>
                        <linearGradient id="colorEquipment" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={colors.gradients.start} stopOpacity={0.28} />
                          <stop offset="95%" stopColor={colors.gradients.end} stopOpacity={1} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke={colors.grid}
                        opacity={0.35}
                      />
                      <XAxis
                        dataKey={timeDataKey}
                        tick={{ fontSize: '0.6875rem', fill: colors.axis, fontWeight: 500 }}
                        axisLine={false}
                        tickLine={false}
                        angle={timePeriod === 'month' ? -45 : 0}
                        textAnchor={timePeriod === 'month' ? 'end' : 'middle'}
                        height={timePeriod === 'month' ? 46 : 32}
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
                        fill="url(#colorEquipment)"
                        dot={{ fill: colors.primary, r: 3, strokeWidth: 2, stroke: 'hsl(var(--background))' }}
                        activeDot={{ r: 5, strokeWidth: 2, stroke: 'hsl(var(--background))' }}
                      />
                    </AreaChart>
                  </MeasuredResponsiveContainer>
                </div>
                <div className="mt-2 flex w-full flex-shrink-0 items-center justify-between border-t pt-2 text-xs">
                  <div className="flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                    <span className="text-xs text-muted-foreground">
                      Total: {timeData.reduce((sum, item) => sum + item.count, 0)} units
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: colors.primary }} />
                    <span className="text-xs text-muted-foreground whitespace-nowrap">Equipment Added</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-center py-12 text-muted-foreground">
                <Warehouse className="h-12 w-12 mx-auto mb-3 opacity-50" />
                <p className="text-sm">No equipment data available</p>
              </div>
            )
          )}

          {activeTab === 'by-category' && (
            equipmentByCategory.length > 0 ? (
              <div className="h-full w-full overflow-y-auto">
                <div className="min-h-full w-full overflow-x-hidden py-1">
                  <div className="grid min-h-full w-full grid-cols-1 content-start gap-3 pb-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                  {equipmentByCategory.map((categoryData, categoryIndex) => {
                    const sortedModels = categoryData.models.toSorted((a, b) => b.count - a.count)
                    const chartData = sortedModels.map((model) => ({
                      name: model.name,
                      value: model.count,
                    }))
                    const maxValue = Math.max(...chartData.map((entry) => entry.value), 1)
                    const categoryAnimationKey = `${activeTab}-${categoryData.category}-${categoryData.totalCount}`

                    return (
                      <div key={categoryData.category} className="min-w-0 rounded-lg border border-border/70 bg-card p-3">
                        <div className="flex min-w-0 flex-col gap-2">
                          <div className="flex items-start justify-between gap-3">
                            <h3 className="min-w-0 truncate text-[0.8125rem] font-semibold leading-tight text-foreground">{categoryData.category}</h3>
                <span className="shrink-0 text-xs text-muted-foreground">
                              <AnimatedNumber
                                value={categoryData.totalCount}
                                replayKey={categoryAnimationKey}
                                delay={categoryIndex * 70}
                              /> {categoryData.totalCount === 1 ? 'item' : 'items'}
                            </span>
                          </div>
                          {chartData.length > 0 ? (
                            <div className="max-h-[8.5rem] space-y-2 overflow-y-auto pr-1 [scrollbar-width:thin]">
                              {chartData.map((entry, index) => (
                    <div key={`${categoryData.category}-bar-${entry.name}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 text-xs">
                                  <span className="truncate text-muted-foreground">{entry.name}</span>
                                  <span className="metric-number font-medium text-foreground">
                                    <AnimatedNumber
                                      value={entry.value}
                                      replayKey={`${categoryAnimationKey}-${entry.name}`}
                                      delay={categoryIndex * 70 + index * 45}
                                    />
                                  </span>
                                  <div className="col-span-2 h-2 overflow-hidden rounded-full bg-muted">
                                    <AnimatedProgressBar
                                      value={entry.value}
                                      max={maxValue}
                                      minPercent={6}
                                      replayKey={`${categoryAnimationKey}-bar-${entry.name}`}
                                      delay={categoryIndex * 70 + index * 45}
                                      className="h-full rounded-full"
                                      style={{
                                        backgroundColor: colors.bars[(categoryIndex + index) % colors.bars.length],
                                      }}
                                    />
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="text-center py-6 text-muted-foreground flex-1 flex flex-col items-center justify-center">
                              <Activity className="h-6 w-6 mx-auto mb-1.5 opacity-50" />
                <p className="text-xs">No {categoryData.category.toLowerCase()} data</p>
                            </div>
                          )}
                        </div>
                      </div>
                    )
                  })}
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-center py-12 text-muted-foreground w-full">
                <Activity className="h-12 w-12 mx-auto mb-3 opacity-50" />
                <p className="text-sm">No equipment category data available</p>
              </div>
            )
          )}
        </div>
      </CardContent>
    </Card>
  )
}

export default function EquipmentStatisticsTabs(props: EquipmentStatisticsTabsProps) {
  return useEquipmentStatisticsTabs(props)
}
