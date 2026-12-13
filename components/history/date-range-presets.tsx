'use client'

import { format, startOfQuarter, subDays } from 'date-fns'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'

const toIsoDate = (date: Date) => format(date, 'yyyy-MM-dd')

export function DateRangePresets({
  onChange,
  value,
  id = 'quick-range',
  className,
}: {
  onChange: (range: { from: string; to: string }) => void
  value?: { from: string; to: string }
  id?: string
  className?: string
}) {
  const today = new Date()
  const presets = [
    { value: '', label: 'All time', from: '', to: '' },
    { value: 'today', label: 'Today', from: toIsoDate(today), to: toIsoDate(today) },
    { value: '7-days', label: 'Last 7 days', from: toIsoDate(subDays(today, 6)), to: toIsoDate(today) },
    { value: '30-days', label: 'Last 30 days', from: toIsoDate(subDays(today, 29)), to: toIsoDate(today) },
    { value: 'quarter', label: 'This quarter', from: toIsoDate(startOfQuarter(today)), to: toIsoDate(today) },
  ]
  const selectedPreset = presets.find((preset) => preset.from === (value?.from || '') && preset.to === (value?.to || ''))
  const selectedValue = selectedPreset?.value ?? 'custom'

  return (
    <div className={`space-y-2 ${className || ''}`} aria-label="Date range presets">
      <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">Quick range</Label>
      <Select
        id={id}
        value={selectedValue}
        onChange={(event) => {
          const preset = presets.find((candidate) => candidate.value === event.target.value)
          if (preset) onChange({ from: preset.from, to: preset.to })
        }}
      >
        {presets.map((preset) => <option key={preset.value || 'all'} value={preset.value}>{preset.label}</option>)}
        <option value="custom" disabled>Custom range</option>
      </Select>
    </div>
  )
}
