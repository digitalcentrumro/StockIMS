import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { requireAuth, requirePermissionKey } from '@/lib/permissions'
import {
  WORKFLOW_KEYS,
  isWorkflowKey,
  normalizeWorkflowFieldSettings,
  normalizeWorkflowFields,
  sanitizeWorkflowFieldUpdates,
  type WorkflowKey,
} from '@/lib/workflow-field-settings'

const workflowFieldUpdateSchema = z.object({
  fieldKey: z.string().min(1),
  label: z.string().optional(),
  enabled: z.boolean().optional(),
  required: z.boolean().optional(),
  helperText: z.string().nullable().optional(),
  displayOrder: z.number().int().optional(),
})

const updateWorkflowFieldsSchema = z.object({
  workflowKey: z.enum(WORKFLOW_KEYS),
  fields: z.array(workflowFieldUpdateSchema),
})

function parseError(error: unknown): { message: string; status: number } {
  if (error instanceof Error) {
    if (error.message.includes('Unauthorized')) return { message: 'Unauthorized', status: 401 }
    if (error.message.includes('Forbidden')) return { message: error.message, status: 403 }
    return { message: error.message, status: 500 }
  }

  return { message: 'Unexpected error', status: 500 }
}

export async function GET(req: NextRequest) {
  try {
    await requireAuth()

    const workflowKeyParam = req.nextUrl.searchParams.get('workflowKey')
    const workflowKey = isWorkflowKey(workflowKeyParam) ? workflowKeyParam : null

    const rows = await prisma.workflowFieldSetting.findMany({
      where: workflowKey ? { workflowKey } : undefined,
      orderBy: [{ workflowKey: 'asc' }, { displayOrder: 'asc' }],
    })

    if (workflowKey) {
      return NextResponse.json({
        workflowKey,
        fields: normalizeWorkflowFields(workflowKey, rows),
      })
    }

    return NextResponse.json({
      workflows: normalizeWorkflowFieldSettings(rows),
    })
  } catch (error) {
    const parsed = parseError(error)
    console.error('Error fetching workflow field settings:', error)
    return NextResponse.json({ error: parsed.message }, { status: parsed.status })
  }
}

export async function PUT(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('manage.platformSettings')
    const body = await req.json()
    const validation = updateWorkflowFieldsSchema.safeParse(body)

    if (!validation.success) {
      return NextResponse.json(
        { error: 'Invalid workflow field settings', details: validation.error.issues },
        { status: 400 },
      )
    }

    const { workflowKey, fields } = validation.data
    const sanitizedFields = sanitizeWorkflowFieldUpdates(workflowKey as WorkflowKey, fields)

    await prisma.$transaction(
      sanitizedFields.map((field) =>
        prisma.workflowFieldSetting.upsert({
          where: {
            workflowKey_fieldKey: {
              workflowKey,
              fieldKey: field.fieldKey,
            },
          },
          update: {
            label: field.label,
            enabled: field.enabled,
            required: field.required,
            helperText: field.helperText || null,
            displayOrder: field.displayOrder,
          },
          create: {
            workflowKey,
            fieldKey: field.fieldKey,
            label: field.label,
            enabled: field.enabled,
            required: field.required,
            helperText: field.helperText || null,
            displayOrder: field.displayOrder,
          },
        }),
      ),
    )

    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'Settings',
      entityId: `workflow-fields:${workflowKey}`,
      details: {
        workflowKey,
        fields: sanitizedFields.map((field) => ({
          fieldKey: field.fieldKey,
          label: field.label,
          enabled: field.enabled,
          required: field.required,
        })),
      },
    })

    const savedRows = await prisma.workflowFieldSetting.findMany({
      where: { workflowKey },
      orderBy: { displayOrder: 'asc' },
    })

    return NextResponse.json({
      workflowKey,
      fields: normalizeWorkflowFields(workflowKey as WorkflowKey, savedRows),
    })
  } catch (error) {
    const parsed = parseError(error)
    console.error('Error saving workflow field settings:', error)
    return NextResponse.json({ error: parsed.message }, { status: parsed.status })
  }
}
