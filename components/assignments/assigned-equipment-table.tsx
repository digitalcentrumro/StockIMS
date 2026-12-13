import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { EquipmentIdentityTooltip } from '@/components/history/equipment-identity-tooltip'
import type { GroupedAssignment } from './types'
import { formatDateTime } from './assignment-utils'
import { TicketReference } from './ticket-reference'

export function AssignedEquipmentTable({
  group,
  jiraEnabled,
  jiraBaseUrl,
}: {
  group: GroupedAssignment
  jiraEnabled: boolean
  jiraBaseUrl: string | null
}) {
  return (
    <div className="hidden overflow-hidden rounded-lg border border-border/70 md:block">
      <Table className="w-full table-fixed">
        <TableHeader>
          <TableRow>
            <TableHead className="w-[34%] px-3">Equipment</TableHead>
            <TableHead className="w-[20%] px-3">Assigned date</TableHead>
            <TableHead className="w-[16%] px-3">Engineer</TableHead>
            <TableHead className="w-[15%] px-3">Request</TableHead>
            <TableHead className="w-[15%] px-3">Purchase</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {group.assignments.map((assignment) => (
            <TableRow key={assignment.id} className="hover:bg-muted/35">
              <TableCell className="px-3 py-2.5">
                <div className="min-w-0">
                  <EquipmentIdentityTooltip
                    name={assignment.equipment.equipmentType.name}
                    identifiers={{
                      assetTag: assignment.equipment.assetTag,
                      serialNumber: assignment.equipment.serialNumber,
                      imei: assignment.equipment.imei,
                    }}
                  />
                  <div className="mt-0.5 text-xs text-muted-foreground">Asset assignment</div>
                </div>
              </TableCell>
              <TableCell className="px-3 py-2.5 text-sm text-muted-foreground tabular-nums">
                {formatDateTime(assignment.assignedDate)}
              </TableCell>
              <TableCell className="px-3 py-2.5 text-sm">
                {assignment.assignedBy ? (
                  <a
                    href={`/profile?username=${encodeURIComponent(assignment.assignedBy.username)}`}
                    className="block truncate hover:text-primary hover:underline"
                  >
                    {assignment.assignedBy.name}
                  </a>
                ) : (
                  <span className="text-muted-foreground">-</span>
                )}
              </TableCell>
              <TableCell className="px-3 py-2.5">
                <TicketReference ticket={assignment.requestTicket} jiraEnabled={jiraEnabled} jiraBaseUrl={jiraBaseUrl} />
              </TableCell>
              <TableCell className="px-3 py-2.5">
                <TicketReference ticket={assignment.purchaseTicket} jiraEnabled={jiraEnabled} jiraBaseUrl={jiraBaseUrl} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
