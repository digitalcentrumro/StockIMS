import { format } from 'date-fns'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { Assignment, GroupedAssignment } from './types'

export function getInitials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase()
}

export function formatDateTime(value: string) {
  return format(new Date(value), 'MMM dd, yyyy, h:mm a')
}

function getAssignmentDateBounds(assignments: Assignment[]) {
  return assignments.reduce(
    (bounds, assignment) => {
      const date = new Date(assignment.assignedDate)
      if (!bounds.first || date < bounds.first) bounds.first = date
      if (!bounds.last || date > bounds.last) bounds.last = date
      return bounds
    },
    { first: null as Date | null, last: null as Date | null },
  )
}

export function getAssignmentWindow(group: GroupedAssignment) {
  const { first, last } = getAssignmentDateBounds(group.assignments)

  if (!first || !last) {
    return {
      compact: '-',
      full: '-',
    }
  }

  const firstDate = format(first, 'MMM dd, yyyy')
  const lastDate = format(last, 'MMM dd, yyyy')

  if (firstDate === lastDate) {
    return {
      compact: firstDate,
      full: format(first, 'MMM dd, yyyy, h:mm a'),
    }
  }

  return {
    compact: `${firstDate} - ${lastDate}`,
    full: `${format(first, 'MMM dd, yyyy, h:mm a')} - ${format(last, 'MMM dd, yyyy, h:mm a')}`,
  }
}

export function getEquipmentPreview(assignments: Assignment[]) {
  return Array.from(new Set(assignments.map((assignment) => assignment.equipment.equipmentType.name)))
}

export function getTicketCount(group: GroupedAssignment) {
  return group.assignments.reduce((count, assignment) => {
    return count + (assignment.purchaseTicket ? 1 : 0) + (assignment.requestTicket ? 1 : 0)
  }, 0)
}

export function handleKeyboardOpen(event: ReactKeyboardEvent, onOpen: () => void) {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    onOpen()
  }
}
