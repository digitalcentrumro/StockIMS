import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { hashPassword } from '@/lib/auth'
import { createAuditLog } from '@/lib/audit'
import { isOwner, requirePermissionKey } from '@/lib/permissions'
import { validatePassword } from '@/lib/password-policy'
import { createErrorResponse, createRouteErrorResponse, createValidationErrorResponse } from '@/lib/error-handler'
import { checkRateLimit, getClientIp } from '@/lib/security'
import { resolveAvatarDisplayUrl } from '@/lib/s3'
import {
  type PermissionOverrides,
  getLegacyPermissionFlags,
  getPermissionDependencyIssues,
  resolveEffectivePermissions,
  sanitizeOverridePayload,
  usesOfficeScopedData,
} from '@/lib/access-control'
import { z } from 'zod'

const createUserSchema = z.object({
  name: z.string().min(1).max(255),
  username: z.string().min(3).max(255).regex(/^[a-zA-Z0-9@._+-]+$/, {
    message: 'Username contains unsupported characters',
  }),
  password: z.string().min(12).optional(),
  roleId: z.string().min(1),
  authProvider: z.enum(['local', 'microsoft']).optional(),
  officeIds: z.array(z.string()).optional(),
  canManageUsers: z.boolean().optional(),
  canManageOffices: z.boolean().optional(),
  canManageEquipmentTypes: z.boolean().optional(),
  canManageBackups: z.boolean().optional(),
  permissionOverrides: z.record(z.string(), z.boolean()).optional(),
  licenseCategoryIds: z.array(z.string()).optional(),
  networkingOfficeIds: z.array(z.string()).optional(),
})

function mergeLegacyOverrides(data: z.infer<typeof createUserSchema>): PermissionOverrides {
  const overrides = sanitizeOverridePayload(data.permissionOverrides)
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

export async function GET(req: NextRequest) {
  try {
    await requirePermissionKey('manage.users')
    
    // Pagination
    const searchParams = req.nextUrl.searchParams
    const page = Math.max(1, parseInt(searchParams.get('page') || '1'))
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '50')))
    const skip = (page - 1) * limit

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where: { deletedAt: null },
        skip,
        take: limit,
        select: {
          id: true,
          name: true,
          username: true,
          avatar: true,
          updatedAt: true,
          role: true,
          roleId: true,
          authProvider: true,
          canManageUsers: true,
          canManageOffices: true,
          canManageEquipmentTypes: true,
          canManageBackups: true,
          permissionOverrides: true,
          lockedUntil: true,
          failedLoginAttempts: true,
          isActive: true,
          lastLoginAt: true,
          mfaEnabled: true,
          assignedOffices: {
            include: {
              office: true,
            },
          },
        },
        orderBy: { username: 'asc' },
      }),
      prisma.user.count({ where: { deletedAt: null } }),
    ])

    const usersWithAvatars = await Promise.all(
      users.map(async (user) => ({
        ...user,
        avatar: resolveAvatarDisplayUrl(user.avatar, {
          userId: user.id,
          updatedAt: user.updatedAt,
        }),
      }))
    )

    return NextResponse.json({
      users: usersWithAvatars,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    })
  } catch (error) {
    return createRouteErrorResponse(error, 'Failed to load users')
  }
}

export async function POST(req: NextRequest) {
  try {
    // Rate limiting
    const ip = getClientIp(req)
    const rateLimit = checkRateLimit(`users:${ip}`, 120, 60000)
    
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: 'Too many requests. Please try again later.' },
        { 
          status: 429,
          headers: {
            'Retry-After': String(Math.ceil((rateLimit.resetTime - Date.now()) / 1000)),
          }
        }
      )
    }

    const permissions = await requirePermissionKey('manage.users')
    const body = await req.json()
    const data = createUserSchema.parse(body)

    // Validate password if provided (required for local auth)
    if (!data.authProvider || data.authProvider === 'local') {
      if (!data.password) {
        return NextResponse.json(
          { error: 'Password is required for local accounts' },
          { status: 400 }
        )
      }
      const passwordValidation = validatePassword(data.password)
      if (!passwordValidation.valid) {
        return NextResponse.json(
          { error: 'Password does not meet security requirements', errors: passwordValidation.errors },
          { status: 400 }
        )
      }
    }

    // Check if username already exists
    const existingUser = await prisma.user.findUnique({
      where: { username: data.username },
    })

    if (existingUser) {
      return NextResponse.json(
        { error: 'Username already exists' },
        { status: 400 }
      )
    }

    // Verify role exists
    const role = await prisma.role.findUnique({
      where: { id: data.roleId },
    })

    if (!role) {
      return NextResponse.json(
        { error: 'Invalid role' },
        { status: 400 }
      )
    }

    // Set permissions based on role's hasFullAccess flag
    const roleWithFullAccess = await prisma.role.findUnique({
      where: { id: data.roleId },
      select: { hasFullAccess: true, name: true, permissions: true },
    })
    const hasFullAccess = roleWithFullAccess?.hasFullAccess ?? false
    const permissionOverrides = hasFullAccess ? {} : mergeLegacyOverrides(data)
    const grantsUserAdministration = permissionOverrides['manage.users'] === true || permissionOverrides['manage.roles'] === true
    if ((hasFullAccess || grantsUserAdministration) && !isOwner(permissions)) {
      return NextResponse.json({ error: 'Only the Owner can grant administrative access' }, { status: 403 })
    }
    const effectivePermissions = resolveEffectivePermissions({
      roleName: roleWithFullAccess?.name,
      hasFullAccess,
      rolePermissions: roleWithFullAccess?.permissions,
      userOverrides: permissionOverrides,
    })
    const dependencyIssues = getPermissionDependencyIssues(effectivePermissions)
    if (dependencyIssues.length > 0) {
      return NextResponse.json({
        error: `Permission conflict: ${dependencyIssues.map((issue) => issue.message).join(' ')}`,
        issues: dependencyIssues,
      }, { status: 400 })
    }
    const legacy = getLegacyPermissionFlags(effectivePermissions)
    const canManageUsers = hasFullAccess || legacy.canManageUsers
    const canManageOffices = hasFullAccess || legacy.canManageOffices
    const canManageEquipmentTypes = hasFullAccess || legacy.canManageEquipmentTypes
    const canManageBackups = hasFullAccess || legacy.canManageBackups

    const hashedPassword = data.password ? await hashPassword(data.password) : null

    // For full access role users, automatically assign all offices, license categories, and networking offices
    let officeIds = data.officeIds
    let licenseCategoryIds = data.licenseCategoryIds
    let networkingOfficeIds = data.networkingOfficeIds

    if (hasFullAccess) {
      // Get all offices for full access roles
      const allOffices = await prisma.office.findMany({ select: { id: true } })
      officeIds = allOffices.map((o) => o.id)
      
      // Get all license categories for full access roles
      const allCategories = await prisma.licenseCategory.findMany({ select: { id: true } })
      licenseCategoryIds = allCategories.map((c) => c.id)
      
      // Get all offices for networking permissions (same as assigned offices)
      networkingOfficeIds = allOffices.map((o) => o.id)
    }

    if (
      !hasFullAccess &&
      roleWithFullAccess?.name !== 'Auditor' &&
      usesOfficeScopedData(effectivePermissions) &&
      (!officeIds || officeIds.length === 0)
    ) {
      return NextResponse.json({
        error: 'Access conflict: this account has permissions for office-scoped data but no Assigned Office. Assign at least one office, or remove the office-scoped permissions.',
      }, { status: 400 })
    }

    const user = await prisma.user.create({
      data: {
        name: data.name,
        username: data.username,
        password: hashedPassword,
        authProvider: data.authProvider || 'local',
        roleId: data.roleId,
        canManageUsers,
        canManageOffices,
        canManageEquipmentTypes,
        canManageBackups,
        permissionOverrides,
        assignedOffices: officeIds && officeIds.length > 0
          ? {
              create: officeIds.map((officeId) => ({
                officeId,
              })),
            }
          : undefined,
        licenseCategoryPermissions: licenseCategoryIds && licenseCategoryIds.length > 0
          ? {
              create: licenseCategoryIds.map((categoryId) => ({
                categoryId,
              })),
            }
          : undefined,
        networkingPermissions: networkingOfficeIds && networkingOfficeIds.length > 0
          ? {
              create: networkingOfficeIds.map((officeId) => ({
                officeId,
              })),
            }
          : undefined,
      },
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
        licenseCategoryPermissions: {
          include: {
            category: true,
          },
        },
        networkingPermissions: {
          include: {
            office: true,
          },
        },
      },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'CREATE',
      entity: 'User',
      entityId: user.id,
      details: { username: user.username, role: user.role.name, permissionOverrides },
    })

    return NextResponse.json(user, { status: 201 })
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return createValidationErrorResponse(error.issues)
    }
    return createRouteErrorResponse(error, 'Failed to create user')
  }
}
