import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUserPermissions, isOwner } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { getIntegrationSecretKeys, getMaskedIntegrationConfig } from '@/lib/integrations'
import { createErrorResponse, createValidationErrorResponse } from '@/lib/error-handler'
import { normalizeBackupConfig } from '@/lib/backup-config'
import { validateBackupEncryptionEnvironment } from '@/lib/backup'
import { restartBackupService } from '@/lib/backup-scheduler'
import { STOCKY_INTEGRATION_NAME, normalizeStockyConfig } from '@/lib/stocky'
import { prepareSecureConfigForSave } from '@/lib/integration-secrets'
import { IntegrationConfigurationError, validateIntegrationConfig } from '@/lib/integration-validation'
import { z } from 'zod'

const updateIntegrationSchema = z.object({
  enabled: z.boolean().optional(),
  config: z.record(z.string(), z.any()).optional(),
})

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await getCurrentUserPermissions()
    if (!permissions) {
      return createErrorResponse('Unauthorized', 401)
    }

    const integration = await prisma.integration.findUnique({
      where: { id: params.id },
    })

    if (!integration) {
      return createErrorResponse('Integration not found', 404)
    }
    const canView = permissions.hasFullAccess ||
      permissions.permissions['manage.integrations'] === true ||
      (integration.name === 'backups' && permissions.permissions['manage.backups'] === true) ||
      (integration.name === 'export' && permissions.permissions['export.run'] === true) ||
      (integration.name === 'qr_protection' && (permissions.permissions['equipment.view'] || permissions.permissions['employees.view']))
    if (!canView) return createErrorResponse('Forbidden: integration access required', 403)
    if (integration.name === 'azure_sso') {
      return NextResponse.json(
        { error: 'Microsoft SSO is configured through deployment environment variables and requires an application restart.' },
        { status: 400 },
      )
    }

    // Return masked config
    const maskedConfig = await getMaskedIntegrationConfig(integration.name)

    return NextResponse.json({
      ...integration,
      config: maskedConfig ? JSON.stringify(maskedConfig) : integration.config,
    })
  } catch (error) {
    console.error('Error fetching integration:', error)
    return createErrorResponse('Failed to fetch integration', 500)
  }
}

export async function PUT(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await getCurrentUserPermissions()
    if (!permissions) {
      return createErrorResponse('Unauthorized', 401)
    }

    // Only Owners can update integrations
    if (!isOwner(permissions)) {
      return createErrorResponse('Forbidden: Owner access required', 403)
    }

    const integration = await prisma.integration.findUnique({
      where: { id: params.id },
    })

    if (!integration) {
      return createErrorResponse('Integration not found', 404)
    }
    if (integration.name === 'azure_sso') {
      return NextResponse.json(
        { error: 'Microsoft SSO is configured through deployment environment variables and requires an application restart.' },
        { status: 400 },
      )
    }

    const body = await req.json()
    const validation = updateIntegrationSchema.safeParse(body)

    if (!validation.success) {
      return createValidationErrorResponse(validation.error.issues)
    }

    const { enabled, config } = validation.data
    if (config) validateIntegrationConfig(integration.name, config)

    // Get existing config to preserve sensitive values if not provided
    let existingConfig: any = {}
    try {
      existingConfig = JSON.parse(integration.config)
    } catch (e) {
      // If parsing fails, use empty object
    }

    let finalConfig = config || existingConfig

    const secretKeys = getIntegrationSecretKeys(integration.name)
    if (config && secretKeys.length > 0) {
      finalConfig = prepareSecureConfigForSave(config, existingConfig, secretKeys)
    }

    if (integration.name === 'backups') {
      if (enabled ?? integration.enabled) validateBackupEncryptionEnvironment()
      finalConfig = normalizeBackupConfig(finalConfig, enabled ?? integration.enabled)
    }

    if (integration.name === STOCKY_INTEGRATION_NAME) {
      finalConfig = normalizeStockyConfig(finalConfig, enabled ?? integration.enabled)
    }

    // Update integration
    const updated = await prisma.integration.update({
      where: { id: params.id },
      data: {
        ...(enabled !== undefined && { enabled }),
        ...(config && { config: JSON.stringify(finalConfig) }),
      },
    })

    if (integration.name === 'backups') {
      await restartBackupService()
    }

    // Audit log
    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'Integration',
      entityId: updated.id,
      details: {
        name: updated.name,
        enabled: updated.enabled,
        // Don't log sensitive values
        configKeys: Object.keys(finalConfig),
      },
    })

    // Return masked config
    const maskedConfig = await getMaskedIntegrationConfig(updated.name)

    return NextResponse.json({
      ...updated,
      config: maskedConfig ? JSON.stringify(maskedConfig) : updated.config,
    })
  } catch (error) {
    console.error('Error updating integration:', error)
    if (error instanceof Error && error.message.startsWith('Forbidden')) {
      return createErrorResponse(error.message, 403)
    }
    if (error instanceof IntegrationConfigurationError) {
      return NextResponse.json({ error: error.message }, { status: 400 })
    }
    return createErrorResponse('Failed to update integration', 500)
  }
}
