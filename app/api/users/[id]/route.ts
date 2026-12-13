import { NextRequest, NextResponse } from 'next/server'
import { isOwner, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { hashPassword } from '@/lib/auth'
import { createAuditLog } from '@/lib/audit'
import { validatePassword } from '@/lib/password-policy'
import { cacheKeys, invalidateCache } from '@/lib/cache'
import {
  type PermissionOverrides,
  getLegacyPermissionFlags,
  getPermissionDependencyIssues,
  resolveEffectivePermissions,
  sanitizeOverridePayload,
  usesOfficeScopedData,
} from '@/lib/access-control'
import { z } from 'zod'

const updateUserSchema = z.object({
  name: z.string().min(1).optional(),
  username: z.string().min(1).optional(),
  password: z.string().min(6).optional(),
  roleId: z.string().optional(),
  officeIds: z.array(z.string()).optional(),
  canManageUsers: z.boolean().optional(),
  canManageOffices: z.boolean().optional(),
  canManageEquipmentTypes: z.boolean().optional(),
  canManageBackups: z.boolean().optional(),
  permissionOverrides: z.record(z.string(), z.boolean()).optional(),
  licenseCategoryIds: z.array(z.string()).optional(),
  networkingOfficeIds: z.array(z.string()).optional(),
  isActive: z.boolean().optional(),
})

function mergeLegacyOverrides(data: z.infer<typeof updateUserSchema>, existing: unknown): PermissionOverrides {
  const overrides = sanitizeOverridePayload(data.permissionOverrides ?? existing)
  if (data.canManageUsers !== undefined) {
    overrides['manage.users'] = data.canManageUsers
  }
  if (data.canManageOffices !== undefined) {
    overrides['manage.offices'] = data.canManageOffices
  }
  if (data.canManageEquipmentTypes !== undefined) {
    overrides['manage.equipmentTypes'] = data.canManageEquipmentTypes
  }
  if (data.canManageBackups !== undefined) {
    overrides['manage.backups'] = data.canManageBackups
  }
  return overrides
}

export async function PUT(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('manage.users')
    const body = await req.json()
    const data = updateUserSchema.parse(body)

    // Get current user to check role
    const currentUser = await prisma.user.findUnique({
      where: { id: params.id },
      include: {
        role: true,
        assignedOffices: { select: { officeId: true } },
      },
    })

    if (!currentUser) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 })
    }

    const updateData: any = {}
    if (data.name) updateData.name = data.name
    if (data.username) updateData.username = data.username
    if (data.password) {
      // Only update password if user is local auth
      if (currentUser.authProvider === 'local' || !currentUser.authProvider) {
        // Validate password against policy
        const passwordValidation = validatePassword(data.password)
        if (!passwordValidation.valid) {
          return NextResponse.json(
            { error: 'Password does not meet security requirements', errors: passwordValidation.errors },
            { status: 400 }
          )
        }
        updateData.password = await hashPassword(data.password)
        updateData.passwordChangedAt = new Date()
        updateData.sessionVersion = { increment: 1 }
      }
    }
    
    if (data.roleId) {
      // Verify role exists
      const role = await prisma.role.findUnique({
        where: { id: data.roleId },
      })
      if (!role) {
        return NextResponse.json({ error: 'Invalid role' }, { status: 400 })
      }
      updateData.roleId = data.roleId
      
      // Auto-set permissions based on role's hasFullAccess flag
      // Check if the role has full access from database
      const roleWithFullAccess = await prisma.role.findUnique({
        where: { id: data.roleId },
        select: { hasFullAccess: true },
      })

      const hasFullAccess = roleWithFullAccess?.hasFullAccess ?? false

      if (hasFullAccess) {
        updateData.permissionOverrides = {}
      }
    }

    const targetRoleId = data.roleId || currentUser.roleId
    const targetRole = await prisma.role.findUnique({
      where: { id: targetRoleId },
      select: { name: true, hasFullAccess: true, permissions: true },
    })
    const targetHasFullAccess = targetRole?.hasFullAccess ?? false
    const permissionOverrides = targetHasFullAccess ? {} : mergeLegacyOverrides(data, currentUser.permissionOverrides)
    const changesAdministrativeAccess =
      currentUser.role.hasFullAccess ||
      targetHasFullAccess ||
      permissionOverrides['manage.users'] === true ||
      permissionOverrides['manage.roles'] === true
    if (changesAdministrativeAccess && !isOwner(permissions)) {
      return NextResponse.json({ error: 'Only the Owner can change administrative access' }, { status: 403 })
    }
    if (params.id === permissions.userId && data.roleId && data.roleId !== currentUser.roleId && !isOwner(permissions)) {
      return NextResponse.json({ error: 'You cannot change your own role' }, { status: 403 })
    }
    if (data.isActive !== undefined) {
      if (params.id === permissions.userId && data.isActive === false) {
        return NextResponse.json({ error: 'You cannot disable your own account' }, { status: 400 })
      }
      updateData.isActive = data.isActive
    }
    const effectivePermissions = resolveEffectivePermissions({
      roleName: targetRole?.name || currentUser.role.name,
      hasFullAccess: targetHasFullAccess,
      rolePermissions: targetRole?.permissions,
      userOverrides: permissionOverrides,
    })
    const dependencyIssues = getPermissionDependencyIssues(effectivePermissions)
    if (dependencyIssues.length > 0) {
      return NextResponse.json({
        error: `Permission conflict: ${dependencyIssues.map((issue) => issue.message).join(' ')}`,
        issues: dependencyIssues,
      }, { status: 400 })
    }
    const effectiveOfficeIds = data.officeIds ?? currentUser.assignedOffices.map((office) => office.officeId)
    if (
      !targetHasFullAccess &&
      targetRole?.name !== 'Auditor' &&
      usesOfficeScopedData(effectivePermissions) &&
      effectiveOfficeIds.length === 0
    ) {
      return NextResponse.json({
        error: 'Access conflict: this account has permissions for office-scoped data but no Assigned Office. Assign at least one office, or remove the office-scoped permissions.',
      }, { status: 400 })
    }
    const legacy = getLegacyPermissionFlags(effectivePermissions)
    updateData.permissionOverrides = permissionOverrides
    updateData.canManageUsers = targetHasFullAccess || legacy.canManageUsers
    updateData.canManageOffices = targetHasFullAccess || legacy.canManageOffices
    updateData.canManageEquipmentTypes = targetHasFullAccess || legacy.canManageEquipmentTypes
    updateData.canManageBackups = targetHasFullAccess || legacy.canManageBackups
    if (
      data.password || data.roleId || data.permissionOverrides || data.isActive !== undefined ||
      data.officeIds !== undefined || data.licenseCategoryIds !== undefined || data.networkingOfficeIds !== undefined
    ) {
      updateData.sessionVersion = { increment: 1 }
    }

    if (currentUser.role.hasFullAccess && (!targetHasFullAccess || data.isActive === false)) {
      const activeOwnerCount = await prisma.user.count({ where: { role: { hasFullAccess: true }, isActive: true } })
      if (activeOwnerCount <= 1) {
        return NextResponse.json({ error: 'The final active Owner account cannot be demoted or disabled' }, { status: 400 })
      }
    }

    const user = await prisma.user.update({
      where: { id: params.id },
      data: updateData,
      select: {
        id: true,
        name: true,
        username: true,
        avatar: true,
        authProvider: true,
        roleId: true,
        canManageUsers: true,
        canManageOffices: true,
        canManageEquipmentTypes: true,
        canManageBackups: true,
        permissionOverrides: true,
        failedLoginAttempts: true,
        lockedUntil: true,
        isActive: true,
        lastLoginAt: true,
        passwordChangedAt: true,
        mfaEnabled: true,
        mfaEnabledAt: true,
        createdAt: true,
        updatedAt: true,
        role: true,
        assignedOffices: {
          include: {
            office: true,
          },
        },
      },
    })

    const hasFullAccess = targetHasFullAccess

    // Check if old role had full access
    const oldRole = await prisma.role.findUnique({
      where: { id: currentUser.roleId },
      select: { hasFullAccess: true },
    })
    const hadFullAccess = oldRole?.hasFullAccess ?? false
    
    // If role was changed to a full access role, automatically assign all permissions
    if (data.roleId && hasFullAccess && !hadFullAccess) {
      // Get all offices, license categories for full access roles
      const [allOffices, allCategories] = await Promise.all([
        prisma.office.findMany({ select: { id: true } }),
        prisma.licenseCategory.findMany({ select: { id: true } }),
      ])
      
      // Assign all offices (assignedOffices and networkingPermissions) to full access role users
      await Promise.all([
        ...allOffices.map((office) =>
          Promise.all([
            prisma.userOffice.upsert({
              where: {
                userId_officeId: {
                  userId: params.id,
                  officeId: office.id,
                },
              },
              update: {},
              create: {
                userId: params.id,
                officeId: office.id,
              },
            }),
            prisma.userNetworkingPermission.upsert({
              where: {
                userId_officeId: {
                  userId: params.id,
                  officeId: office.id,
                },
              },
              update: {},
              create: {
                userId: params.id,
                officeId: office.id,
              },
            }),
          ])
        ),
        // Assign all license categories
        ...allCategories.map((category) =>
          prisma.userLicenseCategoryPermission.upsert({
            where: {
              userId_categoryId: {
                userId: params.id,
                categoryId: category.id,
              },
            },
            update: {},
            create: {
              userId: params.id,
              categoryId: category.id,
            },
          })
        ),
      ])
    }

    // Update office assignments
    if (data.officeIds !== undefined) {
      // For full access role users, always assign all offices (ignore provided officeIds)
      if (hasFullAccess) {
        const allOffices = await prisma.office.findMany({ select: { id: true } })
        await prisma.userOffice.deleteMany({
          where: { userId: params.id },
        })
        if (allOffices.length > 0) {
          await prisma.userOffice.createMany({
            data: allOffices.map((office) => ({
              userId: params.id,
              officeId: office.id,
            })),
          })
        }
      } else {
        // For non-Owner users, use provided officeIds
        await prisma.userOffice.deleteMany({
          where: { userId: params.id },
        })
        if (data.officeIds.length > 0) {
          await prisma.userOffice.createMany({
            data: data.officeIds.map((officeId) => ({
              userId: params.id,
              officeId,
            })),
          })
        }
      }
    }

    // Update license category permissions
    if (data.licenseCategoryIds !== undefined) {
      // For full access role users, always assign all license categories (ignore provided categoryIds)
      if (hasFullAccess) {
        const allCategories = await prisma.licenseCategory.findMany({ select: { id: true } })
        await prisma.userLicenseCategoryPermission.deleteMany({
          where: { userId: params.id },
        })
        if (allCategories.length > 0) {
          await prisma.userLicenseCategoryPermission.createMany({
            data: allCategories.map((category) => ({
              userId: params.id,
              categoryId: category.id,
            })),
          })
        }
      } else {
        // For non-Owner users, use provided categoryIds
        await prisma.userLicenseCategoryPermission.deleteMany({
          where: { userId: params.id },
        })
        if (data.licenseCategoryIds.length > 0) {
          await prisma.userLicenseCategoryPermission.createMany({
            data: data.licenseCategoryIds.map((categoryId) => ({
              userId: params.id,
              categoryId,
            })),
          })
        }
      }
    }

    // Update networking office permissions
    if (data.networkingOfficeIds !== undefined) {
      // For full access role users, always assign all offices (ignore provided officeIds)
      if (hasFullAccess) {
        const allOffices = await prisma.office.findMany({ select: { id: true } })
        await prisma.userNetworkingPermission.deleteMany({
          where: { userId: params.id },
        })
        if (allOffices.length > 0) {
          await prisma.userNetworkingPermission.createMany({
            data: allOffices.map((office) => ({
              userId: params.id,
              officeId: office.id,
            })),
          })
        }
      } else {
        // For non-Owner users, use provided officeIds
        await prisma.userNetworkingPermission.deleteMany({
          where: { userId: params.id },
        })
        if (data.networkingOfficeIds.length > 0) {
          await prisma.userNetworkingPermission.createMany({
            data: data.networkingOfficeIds.map((officeId) => ({
              userId: params.id,
              officeId,
            })),
          })
        }
      }
    }

    const { password: _password, ...safeAuditData } = data
    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'User',
      entityId: params.id,
      details: {
        ...safeAuditData,
        passwordChanged: Boolean(data.password),
        sessionsRevoked: Boolean(data.password),
        permissionOverrides,
        effectivePermissions,
      },
    })

    return NextResponse.json(user)
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 })
    }
    return NextResponse.json(
      { error: error.message || 'Failed to update user' },
      { status: 400 }
    )
  }
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    // react-doctor-disable-next-line react-doctor/async-parallel -- Permission, delete, and audit are intentionally ordered.
    const permissions = await requirePermissionKey('manage.users')

    if (params.id === permissions.userId) {
      return NextResponse.json({ error: 'You cannot delete your own account' }, { status: 400 })
    }
    const target = await prisma.user.findUnique({ where: { id: params.id }, include: { role: true } })
    if (!target) return NextResponse.json({ error: 'User not found' }, { status: 404 })
    if (target.role.hasFullAccess) {
      if (!isOwner(permissions)) {
        return NextResponse.json({ error: 'Only the Owner can delete a full-access account' }, { status: 403 })
      }
      const ownerCount = await prisma.user.count({ where: { role: { hasFullAccess: true }, isActive: true } })
      if (ownerCount <= 1) {
        return NextResponse.json({ error: 'The final active Owner account cannot be deleted' }, { status: 400 })
      }
    }

    const fallbackRole = await prisma.role.findFirst({
      where: { hasFullAccess: false, isSystem: true },
      orderBy: [{ name: 'asc' }, { createdAt: 'asc' }],
      select: { id: true },
    })
    if (!fallbackRole) {
      return NextResponse.json({ error: 'A non-administrative system role is required before deleting users' }, { status: 409 })
    }

    await prisma.user.update({
      where: { id: params.id },
      data: {
        name: `${target.name || target.username} (Deleted)`,
        username: `deleted-${params.id}`,
        password: null,
        avatar: null,
        authProvider: 'local',
        roleId: fallbackRole.id,
        canManageUsers: false,
        canManageOffices: false,
        canManageEquipmentTypes: false,
        canManageBackups: false,
        permissionOverrides: {},
        notificationSettings: null,
        failedLoginAttempts: 0,
        lockedUntil: null,
        isActive: false,
        sessionVersion: { increment: 1 },
        mfaEnabled: false,
        mfaSecret: null,
        mfaEnabledAt: null,
        deletedAt: new Date(),
      },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'DELETE',
      entity: 'User',
      entityId: params.id,
      details: {
        targetUserName: target.name || target.username,
        targetUsername: target.username,
        targetRole: target.role.name,
      },
    })

    invalidateCache(cacheKeys.roles())

    return NextResponse.json({ success: true })
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to delete user' },
      { status: 400 }
    )
  }
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('manage.users')
    const [body, user] = await Promise.all([
      req.json(),
      prisma.user.findUnique({ where: { id: params.id }, include: { role: true } }),
    ])
    if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 })
    if (user.role.hasFullAccess && !isOwner(permissions)) {
      return NextResponse.json({ error: 'Only the Owner can manage a full-access account' }, { status: 403 })
    }
    
    // Check if this is an unlock request
    if (body.action === 'unlock') {
      await prisma.user.update({
        where: { id: params.id },
        data: {
          lockedUntil: null,
          failedLoginAttempts: 0,
        },
      })

      await createAuditLog({
        userId: permissions.userId,
        action: 'UPDATE',
        entity: 'User',
        entityId: params.id,
        details: {
          action: 'unlock',
          unlockedBy: permissions.userId,
        },
      })

      return NextResponse.json({ success: true, message: 'Account unlocked' })
    }

    if (body.action === 'revoke_sessions') {
      await prisma.user.update({ where: { id: params.id }, data: { sessionVersion: { increment: 1 } } })
      await createAuditLog({ userId: permissions.userId, action: 'UPDATE', entity: 'User', entityId: params.id, details: { action: 'sessions_revoked' } })
      return NextResponse.json({ success: true, message: 'All sessions revoked' })
    }

    if (body.action === 'enable' || body.action === 'disable') {
      if (params.id === permissions.userId && body.action === 'disable') {
        return NextResponse.json({ error: 'You cannot disable your own account' }, { status: 400 })
      }
      await prisma.user.update({
        where: { id: params.id },
        data: { isActive: body.action === 'enable', sessionVersion: { increment: 1 } },
      })
      await createAuditLog({ userId: permissions.userId, action: 'UPDATE', entity: 'User', entityId: params.id, details: { action: `account_${body.action}d` } })
      return NextResponse.json({ success: true, message: `Account ${body.action}d` })
    }

    if (body.action === 'reset_mfa') {
      await prisma.user.update({
        where: { id: params.id },
        data: { mfaEnabled: false, mfaSecret: null, mfaEnabledAt: null, sessionVersion: { increment: 1 } },
      })
      await createAuditLog({ userId: permissions.userId, action: 'UPDATE', entity: 'User', entityId: params.id, details: { action: 'mfa_reset_by_admin' } })
      return NextResponse.json({ success: true, message: 'MFA reset' })
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 })
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to unlock account' },
      { status: 400 }
    )
  }
}
