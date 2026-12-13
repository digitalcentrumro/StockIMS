import { Buildings, CalendarBlank, ClipboardText } from '@phosphor-icons/react'
import type { GroupedAssignment } from './types'
import { getAssignmentWindow, getEquipmentPreview, getTicketCount } from './assignment-utils'
import { EmployeeAvatar } from './employee-avatar'

export function AssignmentMobileCard({
  group,
  onOpen,
}: {
  group: GroupedAssignment
  onOpen: () => void
}) {
  const window = getAssignmentWindow(group)
  const equipmentPreview = getEquipmentPreview(group.assignments)
  const primaryTicket = group.assignments.find((assignment) => assignment.requestTicket || assignment.purchaseTicket)
  const ticketCount = getTicketCount(group)

  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-full cursor-pointer rounded-lg border border-border/70 bg-card p-4 text-left shadow-sm transition-[background-color,border-color,box-shadow] duration-150 hover:border-primary/30 hover:bg-muted/30 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      <div className="flex items-start gap-3">
        <EmployeeAvatar name={group.employee.name} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{group.employee.name}</div>
          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Buildings className="h-3.5 w-3.5" />
            <span className="truncate">{group.employee.office.name}</span>
          </div>
        </div>
        <div className="rounded-md border border-primary/15 bg-primary/10 px-2 py-1 text-xs font-semibold text-primary tabular-nums">
          {group.equipmentCount}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {equipmentPreview.slice(0, 3).map((name) => (
          <span key={name} className="rounded-md border border-border/70 bg-background px-2 py-1 text-xs text-muted-foreground">
            {name}
          </span>
        ))}
        {equipmentPreview.length > 3 && (
          <span className="rounded-md border border-border/70 bg-background px-2 py-1 text-xs text-muted-foreground">
            +{equipmentPreview.length - 3}
          </span>
        )}
      </div>

      <div className="mt-3 grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
        <div className="flex items-center gap-1.5">
          <CalendarBlank className="h-3.5 w-3.5" />
          <span className="truncate">{window.compact}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <ClipboardText className="h-3.5 w-3.5" />
          <span className="truncate">{ticketCount} ticket ref{ticketCount !== 1 ? 's' : ''}</span>
        </div>
      </div>

      {(primaryTicket?.requestTicket || primaryTicket?.purchaseTicket) && (
        <div className="mt-3 border-t border-border/60 pt-3 text-xs">
          <span className="font-mono font-medium text-primary">
            {primaryTicket.requestTicket || primaryTicket.purchaseTicket}
          </span>
        </div>
      )}
    </button>
  )
}
