import { NextRequest, NextResponse } from 'next/server'
import { createAuditLog } from '@/lib/audit'
import { createErrorResponse } from '@/lib/error-handler'
import { sendTransactionalEmail } from '@/lib/email'
import { getCurrentUserPermissions, isOwner } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { getIntegrationConfig } from '@/lib/integrations'
import { sendNotificationToChannel } from '@/lib/notification-channels'

const PROVIDER_LABELS: Record<string, string> = {
  email_smtp: 'Email / SMTP',
  slack: 'Slack',
  teams: 'Microsoft Teams',
  mdm_entra: 'Microsoft Entra ID',
  mdm_intune: 'Microsoft Intune',
  mdm_jamf: 'Jamf',
}

function requiredFieldsForProvider(provider: string) {
  if (provider === 'email_smtp') return ['host', 'port', 'from']
  if (provider === 'slack' || provider === 'teams') return ['webhookUrl']
  if (provider === 'mdm_entra' || provider === 'mdm_intune') return ['tenantId', 'clientId', 'clientSecret']
  if (provider === 'mdm_jamf') return ['baseUrl']
  return []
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
    const label = PROVIDER_LABELS[provider]
    if (!label) {
      return createErrorResponse('Unsupported integration provider', 400)
    }

    const body = await req.json().catch(() => ({}))
    const integration = await prisma.integration.findUnique({ where: { name: provider } })
    const config = await getIntegrationConfig(provider)
    const requiredFields = requiredFieldsForProvider(provider)
    const missingFields = requiredFields.filter((field) => !config?.[field])

    if (!integration?.enabled || !config || missingFields.length > 0) {
      return NextResponse.json(
        {
          configured: false,
          success: false,
          provider,
          missingFields,
          error: `${label} is not fully configured.`,
        },
        { status: 400 },
      )
    }

    let result: Record<string, any>
    if (provider === 'email_smtp') {
      const user = await prisma.user.findUnique({
        where: { id: permissions.userId },
        select: { username: true },
      })
      const to = typeof body.to === 'string' && body.to.includes('@')
        ? body.to
        : user?.username?.includes('@')
          ? user.username
          : ''
      if (!to) {
        return NextResponse.json(
          {
            configured: true,
            success: false,
            provider,
            error: 'Provide a recipient email address for the SMTP test.',
          },
          { status: 400 },
        )
      }
      result = await sendTransactionalEmail({
        to,
        subject: 'StockIMS SMTP test',
        text: 'This is a test email sent from StockIMS.',
        html: '<p>This is a test email sent from StockIMS.</p>',
        tags: [{ name: 'event', value: 'smtp_test' }],
      })
    } else if (provider === 'slack' || provider === 'teams') {
      result = await sendNotificationToChannel(provider, {
        title: 'StockIMS integration test',
        message: `The ${label} webhook is connected.`,
      })
    } else {
      result = {
        configured: true,
        success: true,
        provider,
        mode: 'configuration_check',
        message: `${label} credentials are present. Preview sync can be run next.`,
      }
    }

    await createAuditLog({
      userId: permissions.userId,
      action: 'TEST',
      entity: 'Integration',
      entityId: provider,
      details: {
        provider,
        success: result.success === true,
      },
    })

    return NextResponse.json(result, { status: result.success === false ? 400 : 200 })
  } catch (error) {
    return createErrorResponse(error instanceof Error ? error.message : 'Failed to test integration', 500)
  }
}
