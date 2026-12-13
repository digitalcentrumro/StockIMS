import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table'
import { EquipmentIdentityTooltip } from '@/components/history/equipment-identity-tooltip'
import type { GroupedAssignment } from './types'
import { formatDateTime } from './assignment-utils'
import { TicketReference } from './ticket-reference'

export function AssignedEquipmentMobileList({
  group,
  jiraEnabled,
  jiraBaseUrl,
}: {
  group: GroupedAssignment
  jiraEnabled: boolean
  jiraBaseUrl: string | null
}) {
  return (
    <div className="space-y-3 md:hidden">
      {group.assignments.map((assignment) => (
        <Table key={assignment.id} className="table-fixed">
          <TableBody>
            <TableRow>
              <TableCell className="w-[96px] bg-muted/35 px-3 py-2 text-xs font-medium text-muted-foreground">
                Equipment
              </TableCell>
              <TableCell className="max-w-0 px-3 py-2 text-sm font-medium">
                <EquipmentIdentityTooltip
                  name={assignment.equipment.equipmentType.name}
                  identifiers={{
                    assetTag: assignment.equipment.assetTag,
                    serialNumber: assignment.equipment.serialNumber,
                    imei: assignment.equipment.imei,
                  }}
                />
              </TableCell>
            </TableRow>
            <TableRow>
              <TableCell className="w-[96px] bg-muted/35 px-3 py-2 text-xs font-medium text-muted-foreground">
                Date
              </TableCell>
              <TableCell className="max-w-0 px-3 py-2 text-sm text-muted-foreground tabular-nums">
                {formatDateTime(assignment.assignedDate)}
              </TableCell>
            </TableRow>
            <TableRow>
              <TableCell className="w-[96px] bg-muted/35 px-3 py-2 text-xs font-medium text-muted-foreground">
                Engineer
              </TableCell>
              <TableCell className="max-w-0 px-3 py-2 text-sm">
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
            </TableRow>
            <TableRow>
              <TableCell className="w-[96px] bg-muted/35 px-3 py-2 text-xs font-medium text-muted-foreground">
                Request
              </TableCell>
              <TableCell className="max-w-0 px-3 py-2">
                <TicketReference ticket={assignment.requestTicket} jiraEnabled={jiraEnabled} jiraBaseUrl={jiraBaseUrl} />
              </TableCell>
            </TableRow>
            <TableRow>
              <TableCell className="w-[96px] bg-muted/35 px-3 py-2 text-xs font-medium text-muted-foreground">
                Purchase
              </TableCell>
              <TableCell className="max-w-0 px-3 py-2">
                <TicketReference ticket={assignment.purchaseTicket} jiraEnabled={jiraEnabled} jiraBaseUrl={jiraBaseUrl} />
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      ))}
    </div>
  )
}
