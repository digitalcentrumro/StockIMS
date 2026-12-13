export const WORKFLOW_DOCUMENTS_INTEGRATION_NAME = 'onboarding_offboarding_documents'

export interface WorkflowDocumentSettings {
  includeLicenses: boolean
  includeRemoteStatus: boolean
  includeEntity: boolean
  includeLineManager: boolean
}

export const DEFAULT_WORKFLOW_DOCUMENT_SETTINGS: WorkflowDocumentSettings = {
  includeLicenses: true,
  includeRemoteStatus: true,
  includeEntity: true,
  includeLineManager: true,
}

export function normalizeWorkflowDocumentSettings(value: unknown): WorkflowDocumentSettings {
  const input = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  return {
    includeLicenses: input.includeLicenses !== false,
    includeRemoteStatus: input.includeRemoteStatus !== false,
    includeEntity: input.includeEntity !== false,
    includeLineManager: input.includeLineManager !== false,
  }
}
