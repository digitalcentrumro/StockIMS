import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUserPermissions, isOwner } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { getIntegrationSecretKeys, getMaskedIntegrationConfig, INTEGRATION_NAMES } from '@/lib/integrations'
import { createErrorResponse, createValidationErrorResponse } from '@/lib/error-handler'
import { normalizeBackupConfig } from '@/lib/backup-config'
import { validateBackupEncryptionEnvironment } from '@/lib/backup'
import { restartBackupService } from '@/lib/backup-scheduler'
import { STOCKY_INTEGRATION_NAME, normalizeStockyConfig } from '@/lib/stocky'
import { prepareSecureConfigForSave } from '@/lib/integration-secrets'
import { IntegrationConfigurationError, validateIntegrationConfig } from '@/lib/integration-validation'
import { z } from 'zod'

const createIntegrationSchema = z.object({
  name: z.enum(INTEGRATION_NAMES),
  enabled: z.boolean(),
  config: z.record(z.string(), z.any()),
})

export async function GET(req: NextRequest) {
  try {
    const permissions = await getCurrentUserPermissions()
    if (!permissions) {
      return createErrorResponse('Unauthorized', 401)
    }

    const canViewAll = permissions.hasFullAccess || permissions.permissions['manage.integrations'] === true
    const allowedNames = canViewAll
      ? undefined
      : [
          ...(permissions.permissions['manage.backups'] ? ['backups'] : []),
          ...(permissions.permissions['export.run'] ? ['export'] : []),
          ...(permissions.permissions['equipment.view'] || permissions.permissions['employees.view'] ? ['qr_protection'] : []),
        ]
    if (allowedNames && allowedNames.length === 0) {
      return createErrorResponse('Forbidden: integration access required', 403)
    }

    const integrations = await prisma.integration.findMany({
      where: allowedNames ? { name: { in: allowedNames } } : undefined,
      orderBy: { name: 'asc' },
    })

    // Mask sensitive values for all users (even Owners when viewing)
    const maskedIntegrations = await Promise.all(
      integrations.map(async (integration) => {
        try {
          const maskedConfig = await getMaskedIntegrationConfig(integration.name)
          if (maskedConfig) {
            return {
              ...integration,
              config: JSON.stringify(maskedConfig),
            }
          }
          return { ...integration, config: '{}' }
        } catch (error: any) {
          console.error(`Error masking config for ${integration.name}:`, error?.message || error)
          return { ...integration, config: '{}' }
        }
      })
    )

    return NextResponse.json(maskedIntegrations)
  } catch (error: any) {
    console.error('Error fetching integrations:', error)
    console.error('Error message:', error?.message)
    console.error('Error stack:', error?.stack)
    return createErrorResponse(`Failed to fetch integrations: ${error?.message || 'Unknown error'}`, 500)
  }
}

export async function POST(req: NextRequest) {
  try {
    const permissions = await getCurrentUserPermissions()
    if (!permissions) {
      return createErrorResponse('Unauthorized', 401)
    }

    // Only Owners can create/update integrations
    if (!isOwner(permissions)) {
      return createErrorResponse('Forbidden: Owner access required', 403)
    }

    const body = await req.json()
    const validation = createIntegrationSchema.safeParse(body)

    if (!validation.success) {
      return createValidationErrorResponse(validation.error.issues)
    }

    const { name, enabled, config } = validation.data
    validateIntegrationConfig(name, config)
    if (name === 'azure_sso') {
      return NextResponse.json(
        { error: 'Microsoft SSO is configured through deployment environment variables and requires an application restart.' },
        { status: 400 },
      )
    }

    // Get existing integration to preserve sensitive values if not provided
    const existing = await prisma.integration.findUnique({
      where: { name },
    })

    let finalConfig = config

    let existingConfig: Record<string, any> = {}
    if (existing?.config) {
      try {
        existingConfig = JSON.parse(existing.config)
      } catch {
        existingConfig = {}
      }
    }

    const secretKeys = getIntegrationSecretKeys(name)
    if (secretKeys.length > 0) {
      finalConfig = prepareSecureConfigForSave(config, existingConfig, secretKeys)
    }

    if (name === 'backups') {
      if (enabled) validateBackupEncryptionEnvironment()
      finalConfig = normalizeBackupConfig(finalConfig, enabled)
    }

    if (name === STOCKY_INTEGRATION_NAME) {
      finalConfig = normalizeStockyConfig(finalConfig, enabled)
    }

    // Update or create integration
    const integration = await prisma.integration.upsert({
      where: { name },
      update: {
        enabled,
        config: JSON.stringify(finalConfig),
      },
      create: {
        name,
        enabled,
        config: JSON.stringify(finalConfig),
      },
    })

    if (name === 'backups') {
      await restartBackupService()
    }

    // Audit log
    await createAuditLog({
      userId: permissions.userId,
      action: existing ? 'UPDATE' : 'CREATE',
      entity: 'Integration',
      entityId: integration.id,
      details: {
        name: integration.name,
        enabled: integration.enabled,
        // Don't log sensitive values
        configKeys: Object.keys(finalConfig),
      },
    })

    // Return masked config
    const maskedConfig = await getMaskedIntegrationConfig(integration.name)

    return NextResponse.json({
      ...integration,
      config: maskedConfig ? JSON.stringify(maskedConfig) : integration.config,
    })
  } catch (error) {
    console.error('Error creating/updating integration:', error)
    if (error instanceof Error && error.message.startsWith('Forbidden')) {
      return createErrorResponse(error.message, 403)
    }
    if (error instanceof IntegrationConfigurationError) {
      return NextResponse.json({ error: error.message }, { status: 400 })
    }
    return createErrorResponse('Failed to create/update integration', 500)
  }
}
