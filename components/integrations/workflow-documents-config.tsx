'use client'

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { useToast } from '@/components/providers/toast-context'
import {
  DEFAULT_WORKFLOW_DOCUMENT_SETTINGS,
  WORKFLOW_DOCUMENTS_INTEGRATION_NAME,
  normalizeWorkflowDocumentSettings,
  type WorkflowDocumentSettings,
} from '@/lib/workflow-document-settings'

interface WorkflowDocumentsConfigProps {
  canManage: boolean
  demoMode: boolean
  onSaved: () => void
  onClose: () => void
}

export function WorkflowDocumentsConfig({ canManage, demoMode, onSaved, onClose }: WorkflowDocumentsConfigProps) {
  const toast = useToast()
  const [settings, setSettings] = useState<WorkflowDocumentSettings>(DEFAULT_WORKFLOW_DOCUMENT_SETTINGS)
  const [saving, setSaving] = useState(false)

  const { data: savedSettings } = useQuery({
    queryKey: ['integration', WORKFLOW_DOCUMENTS_INTEGRATION_NAME],
    queryFn: async () => {
      const response = await fetch('/api/integrations', { cache: 'no-store' })
      if (!response.ok) return DEFAULT_WORKFLOW_DOCUMENT_SETTINGS
      const integrations = await response.json()
      const integration = integrations.find((item: { name: string }) => item.name === WORKFLOW_DOCUMENTS_INTEGRATION_NAME)
      if (!integration?.config) return DEFAULT_WORKFLOW_DOCUMENT_SETTINGS
      try {
        return normalizeWorkflowDocumentSettings(JSON.parse(integration.config))
      } catch {
        return DEFAULT_WORKFLOW_DOCUMENT_SETTINGS
      }
    },
  })

  useEffect(() => {
    if (savedSettings) setSettings(savedSettings)
  }, [savedSettings])

  const update = <K extends keyof WorkflowDocumentSettings>(key: K, value: WorkflowDocumentSettings[K]) => {
    setSettings((current) => ({ ...current, [key]: value }))
  }

  const save = async () => {
    if (!canManage || demoMode) return
    setSaving(true)
    try {
      const response = await fetch('/api/integrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: WORKFLOW_DOCUMENTS_INTEGRATION_NAME, enabled: true, config: settings }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Failed to save document settings.')
      toast.showSuccess('Onboarding and offboarding document settings saved.')
      onSaved()
      onClose()
    } catch (error) {
      toast.showError(error instanceof Error ? error.message : 'Failed to save document settings.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        Generated documents use the company name and website from Application Company Branding. Configure only the document content options below.
      </p>
      <div className="rounded-lg border border-border/80">
        {([
          ['includeLicenses', 'License details', 'Include licenses assigned or recovered during the workflow.'],
          ['includeRemoteStatus', 'Remote status', 'Include the employee work-location status.'],
          ['includeEntity', 'Entity', 'Include the employing company entity.'],
          ['includeLineManager', 'Line manager', 'Include the configured line manager when available.'],
        ] as const).map(([key, label, description]) => (
          <div key={key} className="flex items-center justify-between gap-4 border-b border-border/70 px-3 py-3 last:border-b-0">
            <div><p className="text-sm font-medium">{label}</p><p className="text-xs text-muted-foreground">{description}</p></div>
            <Switch checked={settings[key]} onCheckedChange={(checked) => update(key, checked)} aria-label={`Include ${label}`} />
          </div>
        ))}
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button onClick={save} disabled={saving || !canManage || demoMode}>{saving ? 'Saving...' : 'Save'}</Button>
      </div>
    </div>
  )
}
