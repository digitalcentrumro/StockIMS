import { NextRequest, NextResponse } from 'next/server'
import { requireOwner } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { createErrorResponse, createNotFoundResponse } from '@/lib/error-handler'
import { resolveAvatarDisplayUrl } from '@/lib/s3'
import { cacheKeys, invalidateCache } from '@/lib/cache'
import {
  ALL_PERMISSION_KEYS,
  getLegacyPermissionFlags,
  getPermissionDependencyIssues,
  getRoleFallbackPermissions,
  sanitizePermissionPayload,
} from '@/lib/access-control'
import { z } from 'zod'

const updateRoleSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  userIds: z.array(z.string()).optional(),
  hasFullAccess: z.boolean().optional(),
  permissions: z.record(z.string(), z.boolean()).optional(),
})

export async function PUT(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requireOwner()
    const body = await req.json()
    const data = updateRoleSchema.parse(body)

    // Check if role exists
    const existingRole = await prisma.role.findUnique({
      where: { id: params.id },
    })

    if (!existingRole) {
      return createNotFoundResponse('Role not found')
    }

    if (existingRole.isSystem && data.name && data.name !== existingRole.name) {
      return NextResponse.json({ error: 'System role names are fixed because access policies reference their built-in purpose.' }, { status: 400 })
    }
    if (
      existingRole.isSystem &&
      data.hasFullAccess !== undefined &&
      data.hasFullAccess !== existingRole.hasFullAccess
    ) {
      return NextResponse.json({ error: 'A system role cannot be promoted to or demoted from full access.' }, { status: 400 })
    }

    // Check if new name already exists (excluding current role)
    const nameConflict = await prisma.role.findFirst({
      where: {
        name: data.name,
        id: { not: params.id },
      },
    })

    if (nameConflict) {
      return NextResponse.json(
        { error: 'Role name already exists' },
        { status: 400 }
      )
    }

    // Track if hasFullAccess is being changed
    const wasFullAccess = existingRole.hasFullAccess
    const willBeFullAccess = data.hasFullAccess !== undefined ? data.hasFullAccess : wasFullAccess

    // Update role name and hasFullAccess if provided
    const updateData: any = {}
    if (data.name) {
      updateData.name = data.name
    }
    if (data.hasFullAccess !== undefined) {
      updateData.hasFullAccess = data.hasFullAccess
    }
    const nextPermissionMap = willBeFullAccess
      ? sanitizePermissionPayload(Object.fromEntries(ALL_PERMISSION_KEYS.map((key) => [key, true])))
      : sanitizePermissionPayload(data.permissions ?? existingRole.permissions ?? Object.fromEntries(
          getRoleFallbackPermissions(data.name || existingRole.name, false).map((key) => [key, true])
        ))
    const dependencyIssues = getPermissionDependencyIssues(nextPermissionMap)
    if (dependencyIssues.length > 0) {
      return NextResponse.json({
        error: `Permission conflict: ${dependencyIssues.map((issue) => issue.message).join(' ')}`,
        issues: dependencyIssues,
      }, { status: 400 })
    }
    if (data.permissions !== undefined || data.hasFullAccess !== undefined || data.name) {
      updateData.permissions = nextPermissionMap
    }

    const role = await prisma.role.update({
      where: { id: params.id },
      data: updateData,
    })
    const legacy = getLegacyPermissionFlags(nextPermissionMap)

    // If hasFullAccess status changed, update all users with this role
    if (data.hasFullAccess !== undefined && wasFullAccess !== willBeFullAccess) {
      if (willBeFullAccess) {
        // Enabling full access: grant all permissions to all users with this role
        await prisma.user.updateMany({
          where: { roleId: params.id },
          data: {
            canManageUsers: true,
            canManageOffices: true,
            canManageEquipmentTypes: true,
            canManageBackups: true,
          },
        })
      } else {
        // Disabling full access: check if users have other full access roles
        const usersWithThisRole = await prisma.user.findMany({
          where: { roleId: params.id },
          select: { id: true, roleId: true },
        })

        // Get all full access roles (excluding this one)
        const otherFullAccessRoles = await prisma.role.findMany({
          where: {
            hasFullAccess: true,
            id: { not: params.id },
          },
          select: { id: true },
        })

        const otherFullAccessRoleIds = otherFullAccessRoles.map(r => r.id)
        const otherFullAccessRoleIdSet = new Set(otherFullAccessRoleIds)

        const usersLosingFullAccess: string[] = []
        for (const user of usersWithThisRole) {
          if (!otherFullAccessRoleIdSet.has(user.roleId)) {
            usersLosingFullAccess.push(user.id)
          }
        }

        if (usersLosingFullAccess.length > 0) {
          await prisma.user.updateMany({
            where: { id: { in: usersLosingFullAccess } },
            data: {
              canManageUsers: false,
              canManageOffices: false,
              canManageEquipmentTypes: false,
              canManageBackups: false,
            },
          })
        }
      }
    }

    // Handle user assignments if provided
    if (data.userIds !== undefined) {
      // Get current users with this role
      const currentUsers = await prisma.user.findMany({
        where: { roleId: params.id },
        select: { id: true },
      })
      const currentUserIds = new Set(currentUsers.map(u => u.id))
      const newUserIds = new Set(data.userIds)

      // Find users to add and remove
      const usersToAdd = data.userIds.filter(id => !currentUserIds.has(id))
      const usersToRemove = Array.from(currentUserIds).filter(id => !newUserIds.has(id))

      // Update users
      if (usersToAdd.length > 0) {
        await prisma.user.updateMany({
          where: { id: { in: usersToAdd } },
          data: { roleId: params.id },
        })
      }

      if (usersToRemove.length > 0) {
        const defaultRole = await prisma.role.findFirst({
          where: { isSystem: true, name: 'User' },
        })
        if (!defaultRole) throw new Error('Default User role is missing')
        await prisma.user.updateMany({
          where: { id: { in: usersToRemove } },
          data: { roleId: defaultRole.id },
        })
      }
    }

    await prisma.user.updateMany({
      where: { roleId: params.id },
      data: willBeFullAccess
        ? {
            canManageUsers: true,
            canManageOffices: true,
            canManageEquipmentTypes: true,
            canManageBackups: true,
          }
        : legacy,
    })

    invalidateCache(cacheKeys.roles())

    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'Role',
      entityId: role.id,
      details: {
        oldName: existingRole.name,
        newName: data.name || existingRole.name,
        userIds: data.userIds,
        hasFullAccess: data.hasFullAccess !== undefined ? data.hasFullAccess : existingRole.hasFullAccess,
        permissions: nextPermissionMap,
      },
    })

    // Return role with users
    const roleWithUsers = await prisma.role.findUnique({
      where: { id: params.id },
      include: {
        users: {
          select: {
            id: true,
            name: true,
            username: true,
            avatar: true,
            updatedAt: true,
          },
        },
        _count: {
          select: {
            users: true,
          },
        },
      },
    })

    if (!roleWithUsers) {
      return createNotFoundResponse('Role not found')
    }

    const roleWithAvatars = {
      ...roleWithUsers,
      users: await Promise.all(
        roleWithUsers.users.map(async (user) => ({
          ...user,
          avatar: resolveAvatarDisplayUrl(user.avatar, {
            userId: user.id,
            updatedAt: user.updatedAt,
          }),
        }))
      ),
    }

    return NextResponse.json(roleWithAvatars)
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 })
    }
    return createErrorResponse(error, 400)
  }
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requireOwner()

    // Check if role exists
    const role = await prisma.role.findUnique({
      where: { id: params.id },
      include: {
        _count: {
          select: {
            users: true,
          },
        },
      },
    })

    if (!role) {
      return createNotFoundResponse('Role not found')
    }

    // Cannot delete system roles
    if (role.isSystem) {
      return NextResponse.json(
        { error: 'Cannot delete system roles' },
        { status: 400 }
      )
    }

    // Check if role is in use
    if (role._count.users > 0) {
      return NextResponse.json(
        { error: 'Cannot delete role that is assigned to users. Please reassign users first.' },
        { status: 400 }
      )
    }

    await prisma.role.delete({
      where: { id: params.id },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'DELETE',
      entity: 'Role',
      entityId: params.id,
      details: { name: role.name },
    })

    invalidateCache(cacheKeys.roles())

    return NextResponse.json({ success: true })
  } catch (error: any) {
    return createErrorResponse(error, 400)
  }
}
