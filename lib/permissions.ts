import { getServerSession } from 'next-auth'
import { authOptions } from './auth'
import { activateDemoPrismaSession, prisma } from './prisma'
import {
  type PermissionKey,
  type PermissionMap,
  getPermissionLabel,
  getLegacyPermissionFlags,
  hasWorkspaceWideOfficeScope,
  resolveEffectivePermissions,
} from './access-control'

export type UserRole = 'Owner' | 'User'

export interface UserPermissions {
  userId: string
  demoSessionId?: string
  role: string
  roleId: string
  hasFullAccess: boolean
  authProvider: string | null
  offices: string[]
  permissions: PermissionMap
  canManageUsers: boolean
  canManageOffices: boolean
  canManageEquipmentTypes: boolean
  canManageBackups: boolean
}

async function resolveUserPermissions(userId: string): Promise<UserPermissions | null> {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        isActive: true,
        roleId: true,
        authProvider: true,
        canManageUsers: true,
        canManageOffices: true,
        canManageEquipmentTypes: true,
        canManageBackups: true,
        permissionOverrides: true,
        role: {
          select: {
            id: true,
            name: true,
            hasFullAccess: true,
            permissions: true,
          },
        },
        assignedOffices: {
          select: {
            officeId: true,
          },
        },
      },
    })

    if (user?.isActive) {
      const permissionMap = resolveEffectivePermissions({
        roleName: user.role.name,
        hasFullAccess: user.role.hasFullAccess,
        rolePermissions: user.role.permissions,
        userOverrides: user.permissionOverrides,
      })
      const legacy = getLegacyPermissionFlags(permissionMap)

      return {
        userId: user.id,
        role: user.role.name,
        roleId: user.roleId,
        hasFullAccess: user.role.hasFullAccess,
        authProvider: user.authProvider,
        offices: user.assignedOffices.map((office) => office.officeId),
        permissions: permissionMap,
        canManageUsers: user.canManageUsers || legacy.canManageUsers,
        canManageOffices: user.canManageOffices || legacy.canManageOffices,
        canManageEquipmentTypes: user.canManageEquipmentTypes || legacy.canManageEquipmentTypes,
        canManageBackups: user.canManageBackups || legacy.canManageBackups,
      }
    }
  } catch (error) {
    console.error('[PERMISSIONS] Error resolving user permission map:', error)
  }

  // Never reuse stale JWT privilege flags when the authoritative database
  // record is missing or unavailable.
  return null
}

export async function getCurrentUserPermissions(): Promise<UserPermissions | null> {
  const session = await getServerSession(authOptions)
  
  if (!session?.user) {
    return null
  }

  await activateDemoPrismaSession(session.user.demoSessionId)

  const permissions = await resolveUserPermissions(session.user.id)
  return permissions
    ? { ...permissions, demoSessionId: session.user.demoSessionId }
    : null
}

export function isOwner(userPermissions: UserPermissions | null): boolean {
  return Boolean(userPermissions?.hasFullAccess && userPermissions.role === 'Owner')
}

/**
 * Check if a role has full access by querying the database
 */
async function hasFullAccessRole(roleId: string): Promise<boolean> {
  try {
    const role = await prisma.role.findUnique({
      where: { id: roleId },
      select: { hasFullAccess: true, name: true },
    })
    if (!role) return false
    // Check database flag first, then fall back to predefined roles
    return role.hasFullAccess
  } catch (error) {
    console.error('[PERMISSIONS] Error checking full access role:', error)
    return false
  }
}

export async function canEditOffice(userPermissions: UserPermissions | null, officeId: string): Promise<boolean> {
  if (!userPermissions) {
    return false
  }

  return userPermissions.hasFullAccess || userPermissions.offices.includes(officeId)
}

export async function canManageUsers(userPermissions: UserPermissions | null): Promise<boolean> {
  if (!userPermissions) {
    return false
  }

  return userPermissions.canManageUsers
}

async function canManageOffices(userPermissions: UserPermissions | null): Promise<boolean> {
  if (!userPermissions) {
    return false
  }

  return userPermissions.canManageOffices
}

async function canManageEquipmentTypes(userPermissions: UserPermissions | null): Promise<boolean> {
  if (!userPermissions) {
    return false
  }

  return userPermissions.canManageEquipmentTypes
}

async function canManageBackups(userPermissions: UserPermissions | null): Promise<boolean> {
  if (!userPermissions) {
    return false
  }

  return userPermissions.canManageBackups
}

export async function requireAuth() {
  const permissions = await getCurrentUserPermissions()
  
  if (!permissions) {
    throw new Error('Unauthorized')
  }

  return permissions
}

export async function requireOwner() {
  const permissions = await requireAuth()
  
  if (!isOwner(permissions)) {
    throw new Error('Forbidden: Owner access required')
  }

  return permissions
}

export async function requirePermission(permission: 'canManageUsers' | 'canManageOffices' | 'canManageEquipmentTypes' | 'canManageBackups') {
  const permissions = await requireAuth()
  
  if (!permissions[permission]) {
    throw new Error(`Forbidden: ${permission} permission required`)
  }

  return permissions
}

export async function requirePermissionKey(permission: PermissionKey) {
  const permissions = await requireAuth()
  if (!permissions.hasFullAccess && permissions.permissions[permission] !== true) {
    throw new Error(
      `Forbidden: You need the \"${getPermissionLabel(permission)}\" permission (${permission}) to use this page or action. Ask an administrator to update your role or user access.`,
    )
  }
  return permissions
}

export async function requireAnyPermissionKey(requiredPermissions: readonly PermissionKey[]) {
  const permissions = await requireAuth()
  if (
    !permissions.hasFullAccess &&
    !requiredPermissions.some((permission) => permissions.permissions[permission] === true)
  ) {
    const labels = requiredPermissions.map((permission) => `\"${getPermissionLabel(permission)}\"`)
    throw new Error(
      `Forbidden: You need one of these permissions to use this page or action: ${labels.join(', ')}. Ask an administrator to update your role or user access.`,
    )
  }
  return permissions
}

export function officeScopeWhere(userPermissions: UserPermissions): { in: string[] } | undefined {
  // The built-in Auditor role is intentionally workspace-wide and read-only.
  // Other non-full-access roles remain explicitly scoped to assigned offices.
  return hasGlobalOfficeAccess(userPermissions)
    ? undefined
    : { in: userPermissions.offices }
}

export function hasGlobalOfficeAccess(userPermissions: UserPermissions): boolean {
  return hasWorkspaceWideOfficeScope(userPermissions.role, userPermissions.hasFullAccess)
}

export function hasOfficeAccess(userPermissions: UserPermissions, officeId: string | null | undefined): boolean {
  if (!officeId) return false
  return hasGlobalOfficeAccess(userPermissions) || userPermissions.offices.includes(officeId)
}

export function requireOfficeAccess(userPermissions: UserPermissions, officeId: string | null | undefined) {
  if (!hasOfficeAccess(userPermissions, officeId)) {
    throw new Error(
      'Forbidden: Your role permits this action, but your account is not assigned to the selected office. Ask an administrator to add that office under Assigned Offices.',
    )
  }
}

export async function canManageLicenseCategory(userPermissions: UserPermissions | null, categoryId: string): Promise<boolean> {
  if (!userPermissions) {
    return false
  }

  // Check if user has full access role (check database flag)
  const user = await prisma.user.findUnique({
    where: { id: userPermissions.userId },
    include: { role: true },
  })

  if (user?.role) {
    const hasFull = await hasFullAccessRole(user.role.id)
    if (hasFull) {
      return true
    }
  }

  // Check if user has permission for this specific category
  const userCategoryPermissions = await getUserLicenseCategoryPermissions(userPermissions.userId)
  return userCategoryPermissions.includes(categoryId)
}

export async function canManageNetworkingOffice(userPermissions: UserPermissions | null, officeId: string): Promise<boolean> {
  if (!userPermissions) {
    return false
  }

  // Check if user has full access role (check database flag)
  const user = await prisma.user.findUnique({
    where: { id: userPermissions.userId },
    include: { role: true },
  })

  if (user?.role) {
    const hasFull = await hasFullAccessRole(user.role.id)
    if (hasFull) {
      return true
    }
  }

  // Check if user has permission for this specific office
  const userOfficePermissions = await getUserNetworkingOfficePermissions(userPermissions.userId)
  return userOfficePermissions.includes(officeId)
}

export async function getUserLicenseCategoryPermissions(userId: string): Promise<string[]> {
  // Check if user has full access - these roles always have access to all categories
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { role: true },
  })
  
  if (user?.role) {
    const hasFull = await hasFullAccessRole(user.role.id)
    if (hasFull) {
      // Return all license category IDs for full access roles
      const allCategories = await prisma.licenseCategory.findMany({
        select: { id: true },
      })
      return allCategories.map((c) => c.id)
    }
  }
  
  const permissions = await prisma.userLicenseCategoryPermission.findMany({
    where: { userId },
    select: { categoryId: true },
  })
  return permissions.map((p) => p.categoryId)
}

export async function getUserNetworkingOfficePermissions(userId: string): Promise<string[]> {
  // Check if user has full access - these roles always have access to all offices
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { role: true },
  })
  
  if (user?.role) {
    const hasFull = await hasFullAccessRole(user.role.id)
    if (hasFull) {
      // Return all office IDs for full access roles
      const allOffices = await prisma.office.findMany({
        select: { id: true },
      })
      return allOffices.map((o) => o.id)
    }
  }
  
  const permissions = await prisma.userNetworkingPermission.findMany({
    where: { userId },
    select: { officeId: true },
  })
  return permissions.map((p) => p.officeId)
}
