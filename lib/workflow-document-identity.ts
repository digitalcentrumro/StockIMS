export type WorkflowDocumentKind = 'ONBOARDING' | 'OFFBOARDING'

const WORKFLOW_DATE_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

export function getWorkflowDocumentIdentity(kind: WorkflowDocumentKind, employeeName: string, generatedAt = new Date()) {
  const documentLabel = kind === 'ONBOARDING' ? 'Onboarding' : 'Offboarding'
  const dateParts = WORKFLOW_DATE_FORMATTER.formatToParts(generatedAt)
  const day = dateParts.find((part) => part.type === 'day')?.value || ''
  const month = dateParts.find((part) => part.type === 'month')?.value || ''
  const year = dateParts.find((part) => part.type === 'year')?.value || ''
  const displayDate = `${day} ${month} ${year}`.trim()
  const employeeSlug = employeeName
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'employee'
  const dateSlug = `${day}-${month}-${year}`.toLowerCase().replace(/\s+/g, '-')

  return {
    documentLabel,
    documentTitle: `${documentLabel} Process - ${employeeName} - ${displayDate} - Unsigned`,
    fileName: `${documentLabel.toLowerCase()}-${employeeSlug}-${dateSlug}-unsigned.pdf`,
  }
}
