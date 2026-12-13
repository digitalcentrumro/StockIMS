import { prisma } from './prisma'

export type SetupRuntimeState = 'not_configured' | 'in_progress' | 'ready' | 'needs_attention'

interface SetupCheck {
  ok: boolean
  message: string
}

export interface SetupRuntimeStatus {
  state: SetupRuntimeState
  setupNeeded: boolean
  setupStarted: boolean
  setupComplete: boolean
  minimalSetupComplete: boolean
  needsAttention: boolean
  checks: {
    ownerAccount: SetupCheck
    roles: SetupCheck
    coreIntegrations: SetupCheck
    equipmentCategories: SetupCheck
  }
  configurationIssues: string[]
}

export async function getSetupRuntimeStatus(): Promise<SetupRuntimeStatus> {
  const [roles, integrations, equipmentCategoryCount, userCount] = await Promise.all([
    prisma.role.findMany({
      select: { id: true, name: true, hasFullAccess: true },
    }),
    prisma.integration.findMany({
      where: {
        name: {
          in: ['ticket_settings', 'qr_protection', 'backups', 'workspace_branding'],
        },
      },
      select: { name: true },
    }),
    prisma.equipmentCategory.count(),
    prisma.user.count(),
  ])

  const fullAccessRoleIds: string[] = []
  for (const role of roles) {
    if (role.hasFullAccess) {
      fullAccessRoleIds.push(role.id)
    }
  }
  const fullAccessUserCount = fullAccessRoleIds.length > 0
    ? await prisma.user.count({ where: { roleId: { in: fullAccessRoleIds } } })
    : 0
  const integrationNames = new Set(integrations.map((integration) => integration.name))
  const missingCoreIntegrations = ['ticket_settings', 'qr_protection', 'backups', 'workspace_branding']
    .filter((name) => !integrationNames.has(name))

  const checks: SetupRuntimeStatus['checks'] = {
    ownerAccount: {
      ok: fullAccessUserCount > 0,
      message: fullAccessUserCount > 0
        ? 'At least one full-access owner/admin account exists.'
        : 'Create at least one owner/admin account.',
    },
    roles: {
      ok: roles.length > 0,
      message: roles.length > 0
        ? 'Application roles are available.'
        : 'Create application roles.',
    },
    coreIntegrations: {
      ok: missingCoreIntegrations.length === 0,
      message: missingCoreIntegrations.length === 0
        ? 'Core integrations have default configuration.'
        : `Missing core integration defaults: ${missingCoreIntegrations.join(', ')}.`,
    },
    equipmentCategories: {
      ok: equipmentCategoryCount > 0,
      message: equipmentCategoryCount > 0
        ? 'Equipment categories are available.'
        : 'Create default equipment categories.',
    },
  }

  const configurationIssues: string[] = []
  for (const check of Object.values(checks)) {
    if (!check.ok) {
      configurationIssues.push(check.message)
    }
  }
  const minimalSetupComplete = fullAccessUserCount > 0
  const setupComplete = configurationIssues.length === 0
  const setupStarted = minimalSetupComplete && !setupComplete
  const needsAttention = userCount > 0 && fullAccessUserCount === 0
  const state: SetupRuntimeState = setupComplete
    ? 'ready'
    : needsAttention
      ? 'needs_attention'
      : minimalSetupComplete
        ? 'in_progress'
        : 'not_configured'

  return {
    state,
    setupNeeded: !setupComplete,
    setupStarted,
    setupComplete,
    minimalSetupComplete,
    needsAttention,
    checks,
    configurationIssues,
  }
}

export function publicSetupStatusPayload(status: SetupRuntimeStatus) {
  return {
    state: status.state,
    setupNeeded: status.setupNeeded,
    setupStarted: status.setupStarted,
    setupComplete: status.setupComplete,
    minimalSetupComplete: status.minimalSetupComplete,
    needsAttention: status.needsAttention,
    checks: status.checks,
    configurationIssues: status.configurationIssues,
    infrastructureSetupManaged: false,
    runtime: {
      deploymentMode: 'self_hosted',
      appUrl: process.env.STOCKIMS_APP_URL || process.env.NEXTAUTH_URL || null,
    },
  }
}
