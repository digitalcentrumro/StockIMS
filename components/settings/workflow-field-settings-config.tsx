'use client'

import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useToast } from '@/components/providers/toast-context'
import {
  WORKFLOW_LABELS,
  getDefaultWorkflowFields,
  type WorkflowFieldSetting,
  type WorkflowFieldSettingsByWorkflow,
  type WorkflowKey,
} from '@/lib/workflow-field-settings'

interface WorkflowFieldSettingsConfigProps {
  canManage?: boolean
  onClose?: () => void
  onSaved?: () => void
}

const defaultSettings: WorkflowFieldSettingsByWorkflow = {
  quick_onboarding: getDefaultWorkflowFields('quick_onboarding'),
  quick_offboarding: getDefaultWorkflowFields('quick_offboarding'),
}

export function WorkflowFieldSettingsConfig({
  canManage = true,
  onClose,
  onSaved,
}: WorkflowFieldSettingsConfigProps) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [selectedWorkflow, setSelectedWorkflow] = useState<WorkflowKey>('quick_onboarding')
  const [draftSettings, setDraftSettings] = useState<WorkflowFieldSettingsByWorkflow | null>(null)
  const [saving, setSaving] = useState(false)

  const { data, isError, isLoading } = useQuery({
    queryKey: ['workflow-field-settings', 'all'],
    queryFn: async () => {
      const response = await fetch('/api/settings/workflow-fields')
      if (!response.ok) throw new Error('Failed to load workflow field settings')
      return response.json()
    },
    staleTime: 30_000,
  })

  const loadedSettings = useMemo<WorkflowFieldSettingsByWorkflow>(() => ({
    quick_onboarding: data?.workflows?.quick_onboarding || defaultSettings.quick_onboarding,
    quick_offboarding: data?.workflows?.quick_offboarding || defaultSettings.quick_offboarding,
  }), [data])
  const settings = draftSettings || loadedSettings

  // Keep protected fields in the editor as well. Their visibility/required
  // switches remain disabled by the field definition, but labels and helper
  // text can still be personalized.
  const selectedFields = settings[selectedWorkflow]

  const groupedFields = useMemo(() => {
    return selectedFields.reduce<Record<string, WorkflowFieldSetting[]>>((groups, field) => {
      if (!groups[field.section]) {
        groups[field.section] = []
      }
      groups[field.section].push(field)
      return groups
    }, {})
  }, [selectedFields])

  const updateField = (fieldKey: string, patch: Partial<WorkflowFieldSetting>) => {
    setDraftSettings((current) => ({
      ...current,
      ...settings,
      [selectedWorkflow]: settings[selectedWorkflow].map((field) => {
        if (field.fieldKey !== fieldKey) {
          return field
        }

        const enabled = field.canDisable ? patch.enabled ?? field.enabled : true
        const required = enabled
          ? field.canRequire
            ? patch.required ?? field.required
            : field.required
          : false

        return {
          ...field,
          ...patch,
          enabled,
          required,
        }
      }),
    }))
  }

  const resetSelectedWorkflow = () => {
    setDraftSettings((current) => ({
      ...current,
      ...settings,
      [selectedWorkflow]: getDefaultWorkflowFields(selectedWorkflow),
    }))
  }

  const saveSettings = async () => {
    if (!canManage) {
      toast.showError('You do not have permission to manage workflow fields.')
      return
    }

    setSaving(true)
    try {
      const response = await fetch('/api/settings/workflow-fields', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workflowKey: selectedWorkflow,
          fields: settings[selectedWorkflow],
        }),
      })

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({ error: 'Failed to save workflow field settings' }))
        throw new Error(errorData.error || 'Failed to save workflow field settings')
      }

      const data = await response.json()
      setDraftSettings((current) => ({
        ...settings,
        ...current,
        [selectedWorkflow]: data.fields || settings[selectedWorkflow],
      }))
      toast.showSuccess('Workflow field settings saved successfully.')
      queryClient.invalidateQueries({ queryKey: ['workflow-field-settings'] })
      onSaved?.()
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('workflowFieldSettingsChanged'))
      }
    } catch (error: any) {
      console.error('Failed to save workflow field settings:', error)
      toast.showError(error.message || 'Failed to save workflow field settings.')
    } finally {
      setSaving(false)
    }
  }

  if (isLoading) {
    return <div className="text-sm text-muted-foreground">Loading workflow field settings...</div>
  }

  if (isError) {
    return <div className="text-sm text-destructive">Failed to load workflow field settings.</div>
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-[220px_1fr] md:items-end">
        <div className="space-y-2">
          <Label htmlFor="workflow-field-workflow">Workflow</Label>
          <Select
            id="workflow-field-workflow"
            value={selectedWorkflow}
            onChange={(event) => setSelectedWorkflow(event.target.value as WorkflowKey)}
          >
            <option value="quick_onboarding">{WORKFLOW_LABELS.quick_onboarding}</option>
            <option value="quick_offboarding">{WORKFLOW_LABELS.quick_offboarding}</option>
          </Select>
        </div>
        <div className="rounded-md border bg-muted/20 px-3 py-2 text-xs leading-5 text-muted-foreground">
          These settings control labels, visibility, and required status for the selected workflow. Existing stored
          values are preserved when a field is hidden.
        </div>
      </div>

      <div className="space-y-3">
        {Object.entries(groupedFields).map(([section, fields]) => (
          <section key={section} aria-labelledby={`workflow-section-${section.replaceAll(' ', '-').toLowerCase()}`} className="overflow-hidden rounded-md border border-border/80">
            <div className="border-b border-border/70 bg-muted/30 px-3 py-2">
              <h3 id={`workflow-section-${section.replaceAll(' ', '-').toLowerCase()}`} className="text-sm font-medium">{section}</h3>
            </div>
            <div className="hidden grid-cols-[minmax(160px,0.9fr)_minmax(210px,1.1fr)_76px_76px] gap-2 border-b border-border/60 bg-muted/10 px-3 py-1.5 text-xs font-medium text-muted-foreground md:grid">
              <span>Field label</span>
              <span>Helper text</span>
              <span className="text-center">Visible</span>
              <span className="text-center">Required</span>
            </div>
            <div className="divide-y divide-border/60">
              {fields.map((field) => (
                <div key={field.fieldKey} className="grid gap-2 px-3 py-2.5 md:grid-cols-[minmax(160px,0.9fr)_minmax(210px,1.1fr)_76px_76px] md:items-center">
                    <div className="min-w-0 space-y-1">
                      <Label htmlFor={`workflow-field-${field.fieldKey}`} className="text-xs md:sr-only">Field label</Label>
                      <Input
                        id={`workflow-field-${field.fieldKey}`}
                        value={field.label}
                        onChange={(event) => updateField(field.fieldKey, { label: event.target.value })}
                        disabled={!canManage}
                        className="h-8"
                      />
                      {field.protectedReason && (
                        <p className="text-xs leading-4 text-muted-foreground">{field.protectedReason}</p>
                      )}
                    </div>
                    <div className="min-w-0 space-y-1">
                      <Label htmlFor={`workflow-field-helper-${field.fieldKey}`} className="text-xs md:sr-only">Helper text</Label>
                      <Input
                        id={`workflow-field-helper-${field.fieldKey}`}
                        value={field.helperText}
                        onChange={(event) => updateField(field.fieldKey, { helperText: event.target.value })}
                        placeholder="Optional helper text"
                        disabled={!canManage}
                        className="h-8"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-3 md:justify-center">
                      <Label htmlFor={`workflow-field-enabled-${field.fieldKey}`} className="text-sm font-normal md:sr-only">
                        Visible
                      </Label>
                      <Switch
                        id={`workflow-field-enabled-${field.fieldKey}`}
                        checked={field.enabled}
                        onCheckedChange={(checked) => updateField(field.fieldKey, { enabled: checked })}
                        disabled={!canManage || !field.canDisable}
                      />
                    </div>

                    <div className="flex items-center justify-between gap-3 md:justify-center">
                      <Label htmlFor={`workflow-field-required-${field.fieldKey}`} className="text-sm font-normal md:sr-only">
                        Required
                      </Label>
                      <Switch
                        id={`workflow-field-required-${field.fieldKey}`}
                        checked={field.required}
                        onCheckedChange={(checked) => updateField(field.fieldKey, { required: checked })}
                        disabled={!canManage || !field.enabled || !field.canRequire}
                      />
                    </div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>

      <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
        <Button type="button" variant="outline" size="sm" onClick={resetSelectedWorkflow} disabled={!canManage || saving}>
          Reset Selected Workflow
        </Button>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="button" size="sm" onClick={saveSettings} disabled={!canManage || saving}>
            {saving ? 'Saving...' : 'Save Settings'}
          </Button>
        </div>
      </div>
    </div>
  )
}
