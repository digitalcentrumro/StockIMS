'use client'

import { useQuery } from '@tanstack/react-query'
import { format } from 'date-fns'
import { Key, Package } from '@phosphor-icons/react'
import { DetailSidePanel, DetailSidePanelSections } from '@/components/history/detail-side-panel'
import { EquipmentIdentityTooltip } from '@/components/history/equipment-identity-tooltip'
import type { GroupedAssignment } from './types'
import { getAssignmentWindow, getTicketCount } from './assignment-utils'
import { AssignedEquipmentMobileList } from './assigned-equipment-mobile-list'
import { AssignedEquipmentTable } from './assigned-equipment-table'
import { AssignmentSummaryTable } from './assignment-summary-table'
import { RevealValue } from '@/components/ui/reveal-value'

export function AssignmentDetailDrawer({
  group,
  open,
  onOpenChange,
  jiraEnabled,
  jiraBaseUrl,
}: {
  group: GroupedAssignment | null
  open: boolean
  onOpenChange: (open: boolean) => void
  jiraEnabled: boolean
  jiraBaseUrl: string | null
}) {
  const { data: relatedAssignments = [] } = useQuery<Array<{
    id: string
    entity: string
    createdAt: string
    details: Record<string, unknown> | string | null
    enrichedDetails?: Record<string, unknown> | null
    user?: { id?: string; name?: string | null; username?: string | null } | null
  }>>({
    queryKey: ['assignment-related-assets', group?.employeeId, group?.assignments[0]?.assignedDate],
    enabled: open && Boolean(group?.employeeId),
    queryFn: async () => {
      if (!group) return []
      const date = group.assignments[0]?.assignedDate.slice(0, 10)
      if (!date) return []
      const response = await fetch(`/api/audit?action=ASSIGN&dateFrom=${date}&dateTo=${date}&search=${encodeURIComponent(group.employeeId)}&limit=500`)
      if (!response.ok) return []
      const payload = await response.json()
      return Array.isArray(payload.logs) ? payload.logs : []
    },
  })
  if (!group) {
    return null
  }

  const assignmentWindow = getAssignmentWindow(group)
  const ticketCount = getTicketCount(group)
  const relatedAssetRows = relatedAssignments.flatMap((entry) => {
    if (!['License', 'InventoryAccessory'].includes(entry.entity)) return []
    let details: Record<string, unknown> = {}
    try {
      details = entry.enrichedDetails || (typeof entry.details === 'string' ? JSON.parse(entry.details) : entry.details || {})
    } catch {
      details = {}
    }
    if (details.employeeId !== group.employeeId) return []
    return [{ ...entry, details }]
  })
  const assignedLicenses = relatedAssetRows.filter((entry) => entry.entity === 'License')
  const assignedAccessories = relatedAssetRows.filter((entry) => entry.entity === 'InventoryAccessory')

  return (
    <DetailSidePanel
      open={open}
      onOpenChange={onOpenChange}
      title={`${group.employee.name} assignment details`}
      description={`${group.employee.office.name} / ${assignmentWindow.compact}`}
      size="wide"
      contentClassName="px-3 py-3 sm:px-4 sm:py-4"
      actions={(
        <div className="flex flex-wrap justify-end gap-2">
          <span className="rounded-[4px] border border-primary/15 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary tabular-nums">
            {group.equipmentCount} item{group.equipmentCount !== 1 ? 's' : ''}
          </span>
          <span className="rounded-[4px] border border-border/70 bg-background px-2.5 py-1 text-xs font-medium text-muted-foreground tabular-nums">
            {ticketCount} ticket ref{ticketCount !== 1 ? 's' : ''}
          </span>
        </div>
      )}
    >
      <DetailSidePanelSections>
            <section className="min-w-0">
              <div className="mb-2 flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold">Record summary</h3>
                <span className="rounded-[4px] border border-border/70 bg-background px-2 py-1 text-xs text-muted-foreground">
                  Grouped
                </span>
              </div>
              <AssignmentSummaryTable group={group} />
            </section>

            <section className="min-w-0">
              <div className="mb-2 flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold">Assigned equipment & accessories</h3>
                  <p className="text-xs text-muted-foreground">
                    {group.assignments.length + assignedAccessories.length} physical asset assignment{group.assignments.length + assignedAccessories.length !== 1 ? 's' : ''} in this employee record
                  </p>
                </div>
                <Package className="h-4 w-4 text-muted-foreground" />
              </div>

              <AssignedEquipmentTable group={group} jiraEnabled={jiraEnabled} jiraBaseUrl={jiraBaseUrl} />
              <AssignedEquipmentMobileList group={group} jiraEnabled={jiraEnabled} jiraBaseUrl={jiraBaseUrl} />
              {assignedAccessories.length > 0 && (
                <div className="mt-3 overflow-x-auto rounded-lg border border-border/70">
                  <table className="min-w-full text-sm">
                    <thead className="bg-muted/45 text-left text-xs uppercase text-muted-foreground"><tr><th className="px-3 py-2">Accessory</th><th className="px-3 py-2">Assigned</th></tr></thead>
                    <tbody>{assignedAccessories.map((entry) => {
                      const name = String(entry.details.accessoryName || entry.details.name || 'Accessory')
                      return <tr key={entry.id} className="border-t border-border/60"><td className="px-3 py-2 font-medium"><EquipmentIdentityTooltip name={name} identifiers={{ assetTag: String(entry.details.assetTag || '') || null, serialNumber: String(entry.details.serialNumber || '') || null, imei: String(entry.details.imei || '') || null }} /></td><td className="px-3 py-2">{format(new Date(entry.createdAt), 'MMM dd, yyyy, h:mm a')}</td></tr>
                    })}</tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="min-w-0">
              <div className="mb-2 flex items-center justify-between gap-3"><div><h3 className="text-sm font-semibold">Assigned licenses</h3><p className="text-xs text-muted-foreground">{assignedLicenses.length} license assignment{assignedLicenses.length !== 1 ? 's' : ''}</p></div><Key className="h-4 w-4 text-muted-foreground" /></div>
              {assignedLicenses.length === 0 ? <div className="rounded-lg border border-dashed border-border/70 px-3 py-5 text-sm text-muted-foreground">No license assignments recorded for this employee.</div> : (
                <div className="overflow-x-auto rounded-lg border border-border/70"><table className="min-w-full text-sm"><thead className="bg-muted/45 text-left text-xs uppercase text-muted-foreground"><tr><th className="px-3 py-2">License</th><th className="px-3 py-2">Key / seat</th><th className="px-3 py-2">Request ticket</th><th className="px-3 py-2">Assigned</th><th className="px-3 py-2">Engineer</th></tr></thead><tbody>{assignedLicenses.map((entry) => <tr key={entry.id} className="border-t border-border/60"><td className="px-3 py-2 font-medium">{String(entry.details.productName || entry.details.licenseName || 'License')}</td><td className="px-3 py-2"><RevealValue value={String(entry.details.licenseKey || entry.details.key || '')} /></td><td className="px-3 py-2">{String(entry.details.requestTicket || '-')}</td><td className="px-3 py-2">{format(new Date(entry.createdAt), 'MMM dd, yyyy, h:mm a')}</td><td className="px-3 py-2 font-medium">{entry.user?.username ? <a href={`/profile?username=${encodeURIComponent(entry.user.username)}`} className="hover:text-primary hover:underline">{entry.user.name || entry.user.username}</a> : entry.user?.name || 'System'}</td></tr>)}</tbody></table></div>
              )}
            </section>
      </DetailSidePanelSections>
    </DetailSidePanel>
  )
}
