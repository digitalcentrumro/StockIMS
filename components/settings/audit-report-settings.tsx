'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ShieldWarning } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { DetailSidePanel } from '@/components/history/detail-side-panel'
import { useToast } from '@/components/providers/toast-context'
import { fetchWithCsrf } from '@/lib/utils'

interface AuditSetting {
  key: string
  label: string
  description: string
  group: string
  securitySensitive?: boolean
  enabled: boolean
}

export default function AuditReportSettings({
  showCard = true,
  open: controlledOpen,
  onOpenChange,
}: {
  showCard?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
} = {}) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [internalOpen, setInternalOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [overrides, setOverrides] = useState<Record<string, boolean>>({})
  const open = controlledOpen ?? internalOpen
  const setOpen = onOpenChange ?? setInternalOpen

  const settingsQuery = useQuery<{ settings: AuditSetting[] }>({
    queryKey: ['audit-event-settings'],
    queryFn: async () => {
      const response = await fetch('/api/settings/audit-events')
      if (!response.ok) throw new Error('Unable to load audit-report settings')
      return response.json()
    },
  })

  const settings = (settingsQuery.data?.settings || []).map((setting) => ({
    ...setting,
    enabled: overrides[setting.key] ?? setting.enabled,
  }))

  const save = async () => {
    setSaving(true)
    try {
      const response = await fetchWithCsrf('/api/settings/audit-events', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: settings.map(({ key, enabled }) => ({ eventKey: key, enabled })) }),
      })
      if (!response.ok) throw new Error((await response.json()).error || 'Unable to save settings')
      queryClient.setQueryData(['audit-event-settings'], { settings })
      toast.showSuccess('Audit-report settings saved')
      setOverrides({})
      setOpen(false)
    } catch (error) {
      toast.showError(error instanceof Error ? error.message : 'Unable to save audit-report settings')
    } finally {
      setSaving(false)
    }
  }

  const groups = [...new Set(settings.map((setting) => setting.group))]

  return (
    <>
      {showCard && <div className="rounded-lg border border-border/80 bg-background p-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold">Audit Reports</h2>
          <p className="mt-1 text-xs text-muted-foreground">Choose which event families StockIMS records in its audit trail.</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => setOpen(true)} disabled={settingsQuery.isLoading}>Configure</Button>
      </div>
      </div>}

      <DetailSidePanel
        open={open}
        onOpenChange={setOpen}
        title="Audit Reports"
        description="Optional event families can be disabled for future activity. Security-sensitive events remain mandatory."
        actions={<Button size="sm" onClick={save} disabled={saving}>{saving ? 'Saving...' : 'Save changes'}</Button>}
        className="sm:w-[min(calc(100vw-2rem),680px)]"
      >
        <div className="mb-4 flex gap-3 rounded-md border border-amber-300/60 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <ShieldWarning className="mt-0.5 h-4 w-4 shrink-0" />
          <p>Authentication, account-security, and backup events are always recorded. Optional changes apply only to new activity.</p>
        </div>
        <div className="space-y-5">
          {groups.map((group) => (
            <section key={group}>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{group}</h3>
              <div className="divide-y rounded-md border border-border/80">
                {settings.map((setting) => setting.group === group ? (
                  <label
                    key={setting.key}
                    className={`flex items-center gap-3 px-3 py-2.5 ${setting.securitySensitive ? 'cursor-not-allowed bg-muted/20' : 'cursor-pointer hover:bg-muted/30'}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 text-sm font-medium">{setting.label}{setting.securitySensitive && <span className="text-[10px] text-amber-600">Always recorded</span>}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">{setting.description}</span>
                    </span>
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-primary"
                      checked={setting.enabled}
                      disabled={setting.securitySensitive}
                      onChange={(event) => setOverrides((current) => ({ ...current, [setting.key]: event.target.checked }))}
                    />
                  </label>
                ) : null)}
              </div>
            </section>
          ))}
        </div>
      </DetailSidePanel>
    </>
  )
}
