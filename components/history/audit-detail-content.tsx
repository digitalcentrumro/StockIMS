import type { ReactNode } from 'react'
import { EquipmentIdentityTooltip } from '@/components/history/equipment-identity-tooltip'
import { getEquipmentIdentifiers, type EquipmentIdentifierValues } from '@/lib/equipment-identity-tooltip-data'
import { stripEquipmentIdentifiersFromText } from '@/lib/audit-equipment-details'
import { humanizeIsoDatesInAuditText } from '@/lib/audit-formatters'

export interface AuditDetailLog {
  action?: string
  entity: string
  entityId: string | null
  humanReadableDetails?: string
  enrichedDetails?: Record<string, any> | null
}

interface HighlightCandidate {
  id?: string
  name: string
  key: string
  href?: string
  identifiers?: EquipmentIdentifierValues
}

function firstDisplayString(...values: unknown[]): string | null {
  return values.find((value): value is string => typeof value === 'string' && value.trim().length > 0) || null
}

function renderCandidate(candidate: HighlightCandidate, offset: number): ReactNode {
  const key = `${candidate.key}-${candidate.id || candidate.name}-${offset}`
  if (candidate.identifiers) return <EquipmentIdentityTooltip key={key} name={candidate.name} identifiers={candidate.identifiers} />
  if (candidate.href) return <a key={key} href={candidate.href} className="font-medium text-primary hover:underline">{candidate.name}</a>
  return <span key={key} className="font-medium text-foreground">{candidate.name}</span>
}

export function renderAuditDetailContent(log: AuditDetailLog, fallbackText = ''): ReactNode {
  const text = humanizeIsoDatesInAuditText(log.humanReadableDetails || fallbackText)
  if (!text) return '-'
  const enriched = log.enrichedDetails || {}
  const employeeCandidates: HighlightCandidate[] = [
    { id: enriched.employeeId || (log.entity === 'Employee' ? log.entityId : undefined), name: enriched.employeeName, key: 'employee' },
    { id: enriched.fromEmployeeId, name: enriched.fromEmployeeName, key: 'fromEmployee' },
    { id: enriched.toEmployeeId, name: enriched.toEmployeeName, key: 'toEmployee' },
    { id: enriched.employee?.id, name: enriched.employee?.name, key: 'nestedEmployee' },
    { id: enriched.fromEmployee?.id, name: enriched.fromEmployee?.name, key: 'nestedFromEmployee' },
    { id: enriched.toEmployee?.id, name: enriched.toEmployee?.name, key: 'nestedToEmployee' },
    { id: enriched.assignedEmployee?.id, name: enriched.assignedEmployee?.name, key: 'assignedEmployee' },
  ].filter((candidate): candidate is HighlightCandidate & { id: string } => Boolean(candidate.id && typeof candidate.name === 'string' && text.includes(candidate.name)))
    .map((candidate) => ({ ...candidate, href: `/employees/${candidate.id}` }))
  const boardUserCandidates: HighlightCandidate[] = log.entity === 'BoardItem' ? [
    { id: enriched.creatorId, name: enriched.creatorName, key: 'boardCreator' },
    { id: enriched.assigneeId, name: enriched.assigneeName, key: 'boardAssignee' },
  ].filter((candidate): candidate is HighlightCandidate & { id: string } => Boolean(candidate.id && typeof candidate.name === 'string' && text.includes(candidate.name)))
    .map((candidate) => ({ ...candidate, href: `/profile?userId=${encodeURIComponent(candidate.id)}` })) : []
  const userCandidates: HighlightCandidate[] = log.entity === 'User' && log.action !== 'DELETE' ? [
    { id: log.entityId || undefined, name: enriched.userName || enriched.userUsername, key: 'targetUser' },
  ].filter((candidate): candidate is HighlightCandidate & { id: string } => Boolean(candidate.id && typeof candidate.name === 'string' && text.includes(candidate.name)))
    .map((candidate) => ({ ...candidate, href: `/profile?userId=${encodeURIComponent(candidate.id)}` })) : []

  const equipmentEntities = new Set(['Equipment', 'Transfer', 'Assignment', 'OfficeEquipmentAssignment', 'EquipmentNote', 'EquipmentStatusHistory', 'InventoryComponent', 'Component', 'EquipmentAssignment', 'NetworkingEquipment', 'NetworkingConnection'])
  const equipmentIdentifiers = getEquipmentIdentifiers(enriched)
  const equipmentName = equipmentEntities.has(log.entity) ? firstDisplayString(
    enriched.equipmentDisplayName,
    enriched.recoveredEquipmentName,
    enriched.recoveryEquipmentName,
    enriched.equipmentTypeName,
    enriched.equipmentName,
    enriched.equipment?.name,
    enriched.equipment?.equipmentTypeName,
    enriched.equipment?.equipmentType?.name,
  ) : null
  const normalizedEquipmentName = equipmentName ? stripEquipmentIdentifiersFromText(equipmentName, equipmentIdentifiers) : null
  const componentName = ['InventoryComponent', 'Component'].includes(log.entity) ? firstDisplayString(enriched.componentName, enriched.name) : null
  const accessoryName = log.entity === 'InventoryAccessory' ? firstDisplayString(enriched.accessoryName, enriched.name) : null
  const identityCandidateValues: Array<HighlightCandidate | null> = [
    normalizedEquipmentName && text.includes(normalizedEquipmentName) ? { name: normalizedEquipmentName, key: 'equipment', identifiers: equipmentIdentifiers } : null,
    componentName && text.includes(componentName) ? { name: componentName, key: 'component', identifiers: getEquipmentIdentifiers(enriched, 'component') } : null,
    accessoryName && text.includes(accessoryName) ? { name: accessoryName, key: 'accessory', identifiers: getEquipmentIdentifiers(enriched, 'accessory') } : null,
    log.entity === 'NetworkingConnection' && typeof enriched.fromEquipmentName === 'string' ? { name: enriched.fromEquipmentName, key: 'fromEquipment', identifiers: getEquipmentIdentifiers(enriched, 'fromEquipment') } : null,
    log.entity === 'NetworkingConnection' && typeof enriched.toEquipmentName === 'string' ? { name: enriched.toEquipmentName, key: 'toEquipment', identifiers: getEquipmentIdentifiers(enriched, 'toEquipment') } : null,
  ]
  const identityCandidates = identityCandidateValues.filter((candidate): candidate is HighlightCandidate => Boolean(candidate && text.includes(candidate.name)))
  const displayText = identityCandidates.reduce((value, candidate) => stripEquipmentIdentifiersFromText(value, candidate.identifiers || {}), text)
  const candidates = [...employeeCandidates, ...boardUserCandidates, ...userCandidates, ...identityCandidates]
    .filter((candidate, index, list) => list.findIndex((item) => item.key === candidate.key && item.name === candidate.name) === index)
  if (!candidates.length) return <span>{displayText}</span>

  const nodes: ReactNode[] = []
  let cursor = 0
  while (cursor < displayText.length) {
    let next: { candidate: HighlightCandidate; offset: number } | null = null
    for (const candidate of candidates) {
      const offset = displayText.indexOf(candidate.name, cursor)
      if (offset >= 0 && (!next || offset < next.offset)) next = { candidate, offset }
    }
    if (!next) {
      nodes.push(<span key={`text-${cursor}`}>{displayText.slice(cursor)}</span>)
      break
    }
    if (next.offset > cursor) nodes.push(<span key={`text-${cursor}`}>{displayText.slice(cursor, next.offset)}</span>)
    nodes.push(renderCandidate(next.candidate, next.offset))
    cursor = next.offset + next.candidate.name.length
  }
  return <>{nodes}</>
}
