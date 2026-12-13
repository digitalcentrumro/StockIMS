import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table'
import type { GroupedAssignment } from './types'
import { getAssignmentWindow, getTicketCount } from './assignment-utils'

export function AssignmentSummaryTable({ group }: { group: GroupedAssignment }) {
  const assignmentWindow = getAssignmentWindow(group)
  const ticketCount = getTicketCount(group)

  return (
    <div className="overflow-hidden rounded-lg border border-border/70">
      <Table>
        <TableBody>
          <TableRow>
            <TableCell className="min-w-0 px-3 py-2 align-top">
              <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Employee</div>
              <a href={`/employees/${group.employeeId}`} className="mt-1 block truncate text-sm font-medium hover:text-primary hover:underline">
                {group.employee.name}
              </a>
            </TableCell>
            <TableCell className="min-w-0 px-3 py-2 align-top">
              <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Office</div>
              <div className="mt-1 truncate text-sm text-muted-foreground">{group.employee.office.name}</div>
            </TableCell>
            <TableCell className="min-w-0 px-3 py-2 align-top">
              <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Window</div>
              <div className="mt-1 whitespace-nowrap text-sm text-muted-foreground tabular-nums">{assignmentWindow.full}</div>
            </TableCell>
            <TableCell className="min-w-0 px-3 py-2 align-top">
              <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Items</div>
              <div className="mt-1 text-sm text-muted-foreground tabular-nums">{group.equipmentCount}</div>
            </TableCell>
            <TableCell className="min-w-0 px-3 py-2 align-top">
              <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Ticket refs</div>
              <div className="mt-1 text-sm text-muted-foreground tabular-nums">{ticketCount}</div>
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </div>
  )
}
