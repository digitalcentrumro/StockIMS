import { NextRequest, NextResponse } from 'next/server'
import { createAuditLog } from '@/lib/audit'
import { createErrorResponse, createValidationErrorResponse } from '@/lib/error-handler'
import { requireAuth, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'

const labelTemplateSchema = z.object({
  name: z.string().min(1),
  config: z.record(z.string(), z.any()),
  isDefault: z.boolean().default(false),
})

function errorStatus(error: unknown, fallback: number): number {
  const message = error instanceof Error ? error.message : String(error)
  if (message.includes('Unauthorized')) return 401
  if (message.startsWith('Forbidden')) return 403
  return fallback
}

export async function GET() {
  try {
    await requireAuth()

    const templates = await prisma.labelTemplate.findMany({
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    })

    return NextResponse.json({ templates })
  } catch (error) {
    return createErrorResponse(error, errorStatus(error, 500), 'Failed to fetch label templates')
  }
}

export async function POST(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('manage.labels')

    const body = await req.json()
    const validation = labelTemplateSchema.safeParse(body)
    if (!validation.success) {
      return createValidationErrorResponse(validation.error.issues)
    }

    const data = validation.data
    if (data.isDefault) {
      await prisma.labelTemplate.updateMany({
        where: { isDefault: true },
        data: { isDefault: false },
      })
    }

    const template = await prisma.labelTemplate.upsert({
      where: { name: data.name },
      update: {
        config: JSON.stringify(data.config),
        isDefault: data.isDefault,
      },
      create: {
        name: data.name,
        config: JSON.stringify(data.config),
        isDefault: data.isDefault,
      },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'UPSERT',
      entity: 'LabelTemplate',
      entityId: template.id,
      details: {
        name: template.name,
        isDefault: template.isDefault,
      },
    })

    return NextResponse.json({ template })
  } catch (error) {
    return createErrorResponse(error, errorStatus(error, 500), 'Failed to save label template')
  }
}
