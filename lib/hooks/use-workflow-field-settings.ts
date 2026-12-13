'use client'

import { useCallback, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  getDefaultWorkflowFields,
  getWorkflowField,
  getWorkflowFieldLabel,
  isWorkflowFieldEnabled,
  isWorkflowFieldRequired,
  type WorkflowFieldSetting,
  type WorkflowKey,
} from '@/lib/workflow-field-settings'

export function useWorkflowFieldSettings(workflowKey: WorkflowKey, enabled = true) {
  const defaultFields = useMemo(() => getDefaultWorkflowFields(workflowKey), [workflowKey])
  const { data, isLoading } = useQuery<WorkflowFieldSetting[]>({
    queryKey: ['workflow-field-settings', workflowKey],
    enabled,
    staleTime: 30_000,
    queryFn: async () => {
      const response = await fetch(`/api/settings/workflow-fields?workflowKey=${workflowKey}`)
      if (!response.ok) {
        throw new Error('Failed to load workflow field settings')
      }

      const data = await response.json()
      return data.fields || defaultFields
    },
  })

  const sortedFields = useMemo(() => {
    return (data || defaultFields).toSorted((a, b) => a.displayOrder - b.displayOrder)
  }, [data, defaultFields])

  const field = useCallback((fieldKey: string) => getWorkflowField(sortedFields, fieldKey), [sortedFields])
  const isEnabled = useCallback((fieldKey: string) => isWorkflowFieldEnabled(sortedFields, fieldKey), [sortedFields])
  const isRequired = useCallback((fieldKey: string) => isWorkflowFieldRequired(sortedFields, fieldKey), [sortedFields])
  const label = useCallback(
    (fieldKey: string, fallback: string) => getWorkflowFieldLabel(sortedFields, fieldKey, fallback),
    [sortedFields],
  )
  const requiredLabel = useCallback(
    (fieldKey: string, fallback: string) => {
      const fieldLabel = label(fieldKey, fallback)
      return isRequired(fieldKey) ? `${fieldLabel} *` : fieldLabel
    },
    [isRequired, label],
  )

  return {
    fields: sortedFields,
    loading: isLoading,
    field,
    isEnabled,
    isRequired,
    label,
    requiredLabel,
  }
}
