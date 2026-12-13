import { NextRequest, NextResponse } from 'next/server'
import { createAuditLog } from '@/lib/audit'
import { createErrorResponse } from '@/lib/error-handler'
import { getCurrentUserPermissions, isOwner } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { getIntegrationConfig } from '@/lib/integrations'
import { commitMdmSync, isMdmSyncProvider, parseMdmSampleRows, previewMdmSync } from '@/lib/mdm-sync'
import { notifyOperationalEvent } from '@/lib/notification-events'
import { z } from 'zod'

const runSyncSchema = z.object({
  mode: z.enum(['PREVIEW', 'CREATE_MISSING', 'UPDATE_SELECTED']).default('PREVIEW'),
  mapping: z.record(z.string(), z.any()).optional(),
  confirmed: z.boolean().default(false),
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
    const data = runSyncSchema.parse(body)
    if (data.mode !== 'PREVIEW' && !data.confirmed) {
      return createErrorResponse('Manual confirmation is required before committing MDM sync changes.', 400)
    }

    const integration = await prisma.integration.findUnique({ where: { name: provider } })
    const config = await getIntegrationConfig(provider)
    const rows = data.sampleRows || parseMdmSampleRows(data.samplePayload ?? config?.samplePayload)
    const mapping = mappingFor(data.mapping || config?.mapping)
    const missingFields = requiredFieldsForProvider(provider).filter((field) => !config?.[field])
    const hasOfflineRows = rows.length > 0
    const configured = Boolean(integration?.enabled && config && missingFields.length === 0)
    const canRun = configured || hasOfflineRows
    const status = canRun ? 'COMPLETED' : 'FAILED'
    const summary = status === 'COMPLETED'
      ? data.mode === 'PREVIEW'
        ? await previewMdmSync({ provider, mode: 'PREVIEW', mapping, rows })
        : await commitMdmSync({ provider, mode: data.mode, mapping, rows })
      : {
          provider,
          mode: data.mode,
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
        mode: data.mode,
        status,
        mapping: JSON.stringify(mapping),
        summary: JSON.stringify(summary),
        createdBy: permissions.userId,
        logs: {
          create: {
            level: canRun ? 'INFO' : 'ERROR',
            message: summary.message,
            details: JSON.stringify({ missingFields, confirmed: data.confirmed, offlineRows: rows.length }),
          },
        },
      },
      include: { logs: true },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'RUN_SYNC',
      entity: 'Integration',
      entityId: job.id,
      details: {
        provider,
        mode: data.mode,
        status,
        created: summary.create,
        updated: summary.update,
      },
    })

    if (status === 'FAILED') {
      await notifyOperationalEvent({
        type: 'sync_failed',
        title: 'MDM sync failed',
        message: summary.message,
        entity: 'Integration',
        entityId: job.id,
        link: '/manage/integrations',
      })
    }

    return NextResponse.json({ job, summary }, { status: canRun ? 200 : 400 })
  } catch (error) {
    try {
      await notifyOperationalEvent({
        type: 'sync_failed',
        title: 'MDM sync failed',
        message: error instanceof Error ? error.message : 'MDM sync failed.',
        entity: 'Integration',
        entityId: params.id,
        link: '/manage/integrations',
      })
    } catch (notificationError) {
      console.error('Failed to send sync failure notification:', notificationError)
    }
    return createErrorResponse(error instanceof Error ? error.message : 'Failed to run sync', 500)
  }
}
