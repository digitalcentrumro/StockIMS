import { NextRequest, NextResponse } from 'next/server'
import { requireAnyPermissionKey, requireOwner } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { createErrorResponse, createValidationErrorResponse } from '@/lib/error-handler'
import { cached, cacheKeys, invalidateCache } from '@/lib/cache'
import { resolveAvatarDisplayUrl } from '@/lib/s3'
import {
  ALL_PERMISSION_KEYS,
  getLegacyPermissionFlags,
  getPermissionDependencyIssues,
  getRoleFallbackPermissions,
  sanitizePermissionPayload,
} from '@/lib/access-control'
import { z } from 'zod'

const createRoleSchema = z.object({
  name: z.string().min(1).max(255),
  hasFullAccess: z.boolean().optional().default(false),
  permissions: z.record(z.string(), z.boolean()).optional(),
})

export async function GET() {
  try {
    // User administrators need role definitions to assign a role, while the
    // Roles page itself remains available to explicit role viewers.
    await requireAnyPermissionKey(['manage.roles', 'manage.users'])

    // Use cache for roles list (5 minute TTL)
    const cacheKey = cacheKeys.roles()
    const roles = await cached(cacheKey, async () => {
      return await prisma.role.findMany({
        orderBy: { name: 'asc' },
        include: {
          _count: {
            select: {
              users: { where: { deletedAt: null } },
            },
          },
          users: {
            where: { deletedAt: null },
            select: {
              id: true,
              name: true,
              username: true,
              avatar: true,
              updatedAt: true,
            },
            orderBy: { name: 'asc' },
          },
        },
      })
    }, 5 * 60 * 1000) // 5 minutes

    const rolesWithAvatars = await Promise.all(
      roles.map(async (role) => ({
        ...role,
        users: await Promise.all(
          role.users.map(async (user) => ({
            ...user,
            avatar: resolveAvatarDisplayUrl(user.avatar, {
              userId: user.id,
              updatedAt: user.updatedAt,
            }),
          }))
        ),
      }))
    )

    return NextResponse.json(rolesWithAvatars)
  } catch (error: any) {
    return createErrorResponse(error, 403)
  }
}

export async function POST(req: NextRequest) {
  try {
    const permissions = await requireOwner()
    const body = await req.json()
    const data = createRoleSchema.parse(body)

    // Check if role name already exists
    const existingRole = await prisma.role.findUnique({
      where: { name: data.name },
    })

    if (existingRole) {
      return NextResponse.json(
        { error: 'Role name already exists' },
        { status: 400 }
      )
    }

    const nextPermissionMap = data.hasFullAccess
      ? sanitizePermissionPayload(Object.fromEntries(ALL_PERMISSION_KEYS.map((key) => [key, true])))
      : sanitizePermissionPayload(data.permissions ?? Object.fromEntries(
          getRoleFallbackPermissions(data.name, false).map((key) => [key, true])
        ))
    const dependencyIssues = getPermissionDependencyIssues(nextPermissionMap)
    if (dependencyIssues.length > 0) {
      return NextResponse.json({
        error: `Permission conflict: ${dependencyIssues.map((issue) => issue.message).join(' ')}`,
        issues: dependencyIssues,
      }, { status: 400 })
    }

    const role = await prisma.role.create({
      data: {
        name: data.name,
        isSystem: false,
        hasFullAccess: data.hasFullAccess ?? false,
        permissions: nextPermissionMap,
      },
    })

    const legacy = getLegacyPermissionFlags(nextPermissionMap)

    // If this is a full access role, update all users with this role to have all permissions
    if (role.hasFullAccess) {
      await prisma.user.updateMany({
        where: { roleId: role.id },
        data: {
          canManageUsers: true,
          canManageOffices: true,
          canManageEquipmentTypes: true,
          canManageBackups: true,
        },
      })
    } else {
      await prisma.user.updateMany({
        where: { roleId: role.id },
        data: legacy,
      })
    }

    await createAuditLog({
      userId: permissions.userId,
      action: 'CREATE',
      entity: 'Role',
      entityId: role.id,
      details: { name: role.name, hasFullAccess: role.hasFullAccess, permissions: role.permissions },
    })

    // Invalidate roles cache
    invalidateCache(cacheKeys.roles())

    return NextResponse.json(role, { status: 201 })
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return createValidationErrorResponse(error.issues)
    }
    return createErrorResponse(error, 400)
  }
}
