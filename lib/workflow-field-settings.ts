export const WORKFLOW_KEYS = ['quick_onboarding', 'quick_offboarding'] as const

export type WorkflowKey = (typeof WORKFLOW_KEYS)[number]

export interface WorkflowFieldDefinition {
  workflowKey: WorkflowKey
  fieldKey: string
  defaultLabel: string
  section: string
  displayOrder: number
  enabled: boolean
  required: boolean
  canDisable: boolean
  canRequire: boolean
  helperText: string
  protectedReason?: string
}

export interface WorkflowFieldSetting extends WorkflowFieldDefinition {
  label: string
}

export interface StoredWorkflowFieldSetting {
  workflowKey: string
  fieldKey: string
  label: string
  enabled: boolean
  required: boolean
  helperText?: string | null
  displayOrder?: number | null
}

export interface WorkflowFieldUpdate {
  fieldKey: string
  label?: string
  enabled?: boolean
  required?: boolean
  helperText?: string | null
  displayOrder?: number
}

export type WorkflowFieldSettingsByWorkflow = Record<WorkflowKey, WorkflowFieldSetting[]>

const MAX_LABEL_LENGTH = 80
const MAX_HELPER_TEXT_LENGTH = 240

export const WORKFLOW_LABELS: Record<WorkflowKey, string> = {
  quick_onboarding: 'Quick Onboarding',
  quick_offboarding: 'Quick Offboarding',
}

const DEFAULT_WORKFLOW_FIELD_DEFINITIONS: Record<WorkflowKey, WorkflowFieldDefinition[]> = {
  quick_onboarding: [
    {
      workflowKey: 'quick_onboarding',
      fieldKey: 'employee_name',
      defaultLabel: 'Name',
      section: 'Basic Information',
      displayOrder: 10,
      enabled: true,
      required: true,
      canDisable: false,
      canRequire: false,
      helperText: '',
      protectedReason: 'Required to create an employee record.',
    },
    {
      workflowKey: 'quick_onboarding',
      fieldKey: 'job_title',
      defaultLabel: 'Job Title',
      section: 'Basic Information',
      displayOrder: 20,
      enabled: true,
      required: true,
      canDisable: true,
      canRequire: true,
      helperText: '',
    },
    {
      workflowKey: 'quick_onboarding',
      fieldKey: 'department',
      defaultLabel: 'Department',
      section: 'Basic Information',
      displayOrder: 25,
      enabled: true,
      required: false,
      canDisable: true,
      canRequire: true,
      helperText: 'Department displayed with the employee job title.',
    },
    {
      workflowKey: 'quick_onboarding',
      fieldKey: 'office',
      defaultLabel: 'Office',
      section: 'Basic Information',
      displayOrder: 30,
      enabled: true,
      required: true,
      canDisable: false,
      canRequire: false,
      helperText: '',
      protectedReason: 'Required to place inventory and employee records in an office.',
    },
    {
      workflowKey: 'quick_onboarding',
      fieldKey: 'entity',
      defaultLabel: 'Entity',
      section: 'Basic Information',
      displayOrder: 40,
      enabled: true,
      required: false,
      canDisable: true,
      canRequire: true,
      helperText: '',
    },
    {
      workflowKey: 'quick_onboarding',
      fieldKey: 'start_date',
      defaultLabel: 'Start Date',
      section: 'Basic Information',
      displayOrder: 50,
      enabled: true,
      required: true,
      canDisable: false,
      canRequire: false,
      helperText: '',
      protectedReason: 'Required for employee lifecycle reporting.',
    },
    {
      workflowKey: 'quick_onboarding',
      fieldKey: 'remote_work',
      defaultLabel: 'Remote Work',
      section: 'Basic Information',
      displayOrder: 60,
      enabled: true,
      required: true,
      canDisable: true,
      canRequire: true,
      helperText: '',
    },
    {
      workflowKey: 'quick_onboarding',
      fieldKey: 'line_manager',
      defaultLabel: 'Line Manager',
      section: 'Basic Information',
      displayOrder: 65,
      enabled: true,
      required: false,
      canDisable: true,
      canRequire: true,
      helperText: 'Optional manager name displayed on the employee profile.',
    },
    {
      workflowKey: 'quick_onboarding',
      fieldKey: 'onboarding_ticket',
      defaultLabel: 'Onboarding Ticket',
      section: 'Tickets',
      displayOrder: 70,
      enabled: true,
      required: false,
      canDisable: true,
      canRequire: true,
      helperText: 'Ticket format is controlled by Custom Ticket Settings.',
    },
    {
      workflowKey: 'quick_onboarding',
      fieldKey: 'equipment_assignment',
      defaultLabel: 'Equipment Assignment',
      section: 'Assignments',
      displayOrder: 80,
      enabled: true,
      required: false,
      canDisable: true,
      canRequire: false,
      helperText: 'Controls whether the equipment step is shown in Quick Onboarding.',
    },
    {
      workflowKey: 'quick_onboarding',
      fieldKey: 'license_assignment',
      defaultLabel: 'License Assignment',
      section: 'Assignments',
      displayOrder: 90,
      enabled: true,
      required: false,
      canDisable: true,
      canRequire: false,
      helperText: 'Controls whether the license step is shown in Quick Onboarding.',
    },
  ],
  quick_offboarding: [
    {
      workflowKey: 'quick_offboarding',
      fieldKey: 'employee',
      defaultLabel: 'Employee',
      section: 'Employee',
      displayOrder: 10,
      enabled: true,
      required: true,
      canDisable: false,
      canRequire: false,
      helperText: '',
      protectedReason: 'Required to know which employee is being offboarded.',
    },
    {
      workflowKey: 'quick_offboarding',
      fieldKey: 'end_date',
      defaultLabel: 'End Date',
      section: 'Employee',
      displayOrder: 20,
      enabled: true,
      required: true,
      canDisable: false,
      canRequire: false,
      helperText: '',
      protectedReason: 'Required to close the employee lifecycle.',
    },
    {
      workflowKey: 'quick_offboarding',
      fieldKey: 'offboarding_ticket',
      defaultLabel: 'Offboarding Ticket',
      section: 'Tickets',
      displayOrder: 30,
      enabled: true,
      required: true,
      canDisable: true,
      canRequire: true,
      helperText: 'When required, this applies if the employee has equipment or licenses to process.',
    },
    {
      workflowKey: 'quick_offboarding',
      fieldKey: 'equipment_actions',
      defaultLabel: 'Equipment Actions',
      section: 'Actions',
      displayOrder: 40,
      enabled: true,
      required: false,
      canDisable: true,
      canRequire: false,
      helperText: 'Controls whether equipment recovery and transfer actions are shown.',
    },
    {
      workflowKey: 'quick_offboarding',
      fieldKey: 'license_unassignment',
      defaultLabel: 'License Unassignment',
      section: 'Actions',
      displayOrder: 50,
      enabled: true,
      required: false,
      canDisable: true,
      canRequire: false,
      helperText: 'Controls whether assigned licenses can be unassigned during Quick Offboarding.',
    },
  ],
}

export function isWorkflowKey(value: string | null | undefined): value is WorkflowKey {
  return !!value && WORKFLOW_KEYS.includes(value as WorkflowKey)
}

export function getDefaultWorkflowFields(workflowKey: WorkflowKey): WorkflowFieldSetting[] {
  return DEFAULT_WORKFLOW_FIELD_DEFINITIONS[workflowKey]
    .map((definition) => ({
      ...definition,
      label: definition.defaultLabel,
    }))
    .sort((a, b) => a.displayOrder - b.displayOrder)
}

export function isWorkflowFieldEditable(field: Pick<WorkflowFieldDefinition, 'canDisable' | 'canRequire'>): boolean {
  // Every field is configurable at least at the presentation level. Protected
  // fields keep their required/visible behavior through canDisable/canRequire,
  // while their label and helper text remain organization-customizable.
  return true
}

export function normalizeWorkflowFields(
  workflowKey: WorkflowKey,
  rows: StoredWorkflowFieldSetting[] = [],
): WorkflowFieldSetting[] {
  const rowsByField = new Map<string, StoredWorkflowFieldSetting>()
  for (const row of rows) {
    if (row.workflowKey === workflowKey) {
      rowsByField.set(row.fieldKey, row)
    }
  }

  return DEFAULT_WORKFLOW_FIELD_DEFINITIONS[workflowKey]
    .map((definition) => {
      const row = rowsByField.get(definition.fieldKey)
      const editable = isWorkflowFieldEditable(definition)
      const rowEnabled = row?.enabled ?? definition.enabled
      const enabled = definition.canDisable ? rowEnabled : true
      const rowRequired = row?.required ?? definition.required
      const required = enabled && (definition.canRequire ? rowRequired : definition.required)
      const label = editable ? cleanLabel(row?.label, definition.defaultLabel) : definition.defaultLabel
      const helperText = editable ? cleanHelperText(row?.helperText ?? definition.helperText) : definition.helperText

      return {
        ...definition,
        label,
        enabled,
        required,
        helperText,
        displayOrder: row?.displayOrder ?? definition.displayOrder,
      }
    })
    .sort((a, b) => a.displayOrder - b.displayOrder)
}

export function normalizeWorkflowFieldSettings(
  rows: StoredWorkflowFieldSetting[] = [],
): WorkflowFieldSettingsByWorkflow {
  return {
    quick_onboarding: normalizeWorkflowFields('quick_onboarding', rows),
    quick_offboarding: normalizeWorkflowFields('quick_offboarding', rows),
  }
}

export function sanitizeWorkflowFieldUpdates(
  workflowKey: WorkflowKey,
  updates: WorkflowFieldUpdate[] = [],
): WorkflowFieldSetting[] {
  const updatesByField = new Map(updates.map((update) => [update.fieldKey, update]))

  return DEFAULT_WORKFLOW_FIELD_DEFINITIONS[workflowKey].map((definition) => {
    const update = updatesByField.get(definition.fieldKey)
    const editable = isWorkflowFieldEditable(definition)
    const enabled = definition.canDisable ? update?.enabled ?? definition.enabled : true
    const required = enabled && (definition.canRequire ? update?.required ?? definition.required : definition.required)

    return {
      ...definition,
      label: editable ? cleanLabel(update?.label, definition.defaultLabel) : definition.defaultLabel,
      enabled,
      required,
      helperText: editable ? cleanHelperText(update?.helperText ?? definition.helperText) : definition.helperText,
      displayOrder: Number.isFinite(update?.displayOrder) ? update!.displayOrder! : definition.displayOrder,
    }
  })
}

export function getWorkflowField(
  fields: WorkflowFieldSetting[] | null | undefined,
  fieldKey: string,
): WorkflowFieldSetting | null {
  return fields?.find((field) => field.fieldKey === fieldKey) ?? null
}

export function isWorkflowFieldEnabled(
  fields: WorkflowFieldSetting[] | null | undefined,
  fieldKey: string,
): boolean {
  return getWorkflowField(fields, fieldKey)?.enabled !== false
}

export function isWorkflowFieldRequired(
  fields: WorkflowFieldSetting[] | null | undefined,
  fieldKey: string,
): boolean {
  return getWorkflowField(fields, fieldKey)?.required === true
}

export function getWorkflowFieldLabel(
  fields: WorkflowFieldSetting[] | null | undefined,
  fieldKey: string,
  fallback: string,
): string {
  return getWorkflowField(fields, fieldKey)?.label || fallback
}

function cleanLabel(value: string | null | undefined, fallback: string): string {
  const trimmed = typeof value === 'string' ? value.trim() : ''
  return (trimmed || fallback).slice(0, MAX_LABEL_LENGTH)
}

function cleanHelperText(value: string | null | undefined): string {
  const trimmed = typeof value === 'string' ? value.trim() : ''
  return trimmed.slice(0, MAX_HELPER_TEXT_LENGTH)
}
