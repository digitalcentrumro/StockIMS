import { NextRequest, NextResponse } from 'next/server'
import { createAuditLog } from '@/lib/audit'
import { createErrorResponse } from '@/lib/error-handler'
import { getCurrentUserPermissions, isOwner } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { getIntegrationConfig } from '@/lib/integrations'
import { isMdmSyncProvider, parseMdmSampleRows, previewMdmSync } from '@/lib/mdm-sync'
import { z } from 'zod'

const previewSchema = z.object({
  mapping: z.record(z.string(), z.any()).optional(),
  sampleRows: z.array(z.record(z.string(), z.any())).optional(),
  samplePayload: z.any().optional(),
})

function requiredFieldsForProvider(provider: string) {
  if (provider === 'mdm_entra' || provider === 'mdm_intune') return ['tenantId', 'clientId', 'clientSecret']
  if (provider === 'mdm_jamf') return ['baseUrl']
  return []
}

function mappingFor(value: unknown) {
  if (!value) return {}
  if (typeof value === 'string') {
    try {
      return JSON.parse(value)
    } catch {
      return {}
    }
  }
  if (typeof value === 'object') return value as Record<string, unknown>
  return {}
}

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params

  try {
    const permissions = await getCurrentUserPermissions()
    if (!permissions) {
      return createErrorResponse('Unauthorized', 401)
    }

    if (!isOwner(permissions)) {
      return createErrorResponse('Forbidden: Owner access required', 403)
    }

    const provider = params.id
    if (!isMdmSyncProvider(provider)) {
      return createErrorResponse('Unsupported sync provider', 400)
    }

    const body = await req.json().catch(() => ({}))
    const data = previewSchema.parse(body)
    const integration = await prisma.integration.findUnique({ where: { name: provider } })
    const config = await getIntegrationConfig(provider)
    const rows = data.sampleRows || parseMdmSampleRows(data.samplePayload ?? config?.samplePayload)
    const missingFields = requiredFieldsForProvider(provider).filter((field) => !config?.[field])
    const hasOfflineRows = rows.length > 0
    const configured = Boolean(integration?.enabled && config && missingFields.length === 0)
    const status = configured || hasOfflineRows ? 'COMPLETED' : 'FAILED'
    const summary = status === 'COMPLETED'
      ? await previewMdmSync({
          provider,
          mode: 'PREVIEW',
          mapping: mappingFor(data.mapping || config?.mapping),
          rows,
        })
      : {
          provider,
          mode: 'PREVIEW',
          totalRows: 0,
          create: 0,
          update: 0,
          skip: 0,
          error: missingFields.length,
          records: [],
          message: 'Provider is not configured and no offline sample/export rows were provided.',
        }

    const job = await prisma.integrationSyncJob.create({
      data: {
        provider,
        mode: 'PREVIEW',
        status,
        mapping: JSON.stringify(data.mapping || {}),
        summary: JSON.stringify(summary),
        createdBy: permissions.userId,
        logs: {
          create: {
            level: status === 'COMPLETED' ? 'INFO' : 'ERROR',
            message: summary.message,
            details: JSON.stringify({ missingFields, offlineRows: rows.length }),
          },
        },
      },
      include: { logs: true },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'PREVIEW_SYNC',
      entity: 'Integration',
      entityId: job.id,
      details: { provider, status, missingFields },
    })

    return NextResponse.json({ job, summary }, { status: status === 'COMPLETED' ? 200 : 400 })
  } catch (error) {
    return createErrorResponse(error instanceof Error ? error.message : 'Failed to preview sync', 500)
  }
}
