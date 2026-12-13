import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { ALL_PERMISSION_KEYS, AUDITOR_PERMISSIONS, DEFAULT_USER_PERMISSIONS, HELP_DESK_PERMISSIONS, INVENTORY_MANAGER_PERMISSIONS, createPermissionMap } from '@/lib/access-control'
import { enforceSetupSession } from '@/lib/setup-session'

const PREDEFINED_ROLES = [
  {
    name: 'Owner',
    isSystem: true,
    hasFullAccess: true,
    permissions: {
      ...createPermissionMap(ALL_PERMISSION_KEYS),
    },
  },
  {
    name: 'Inventory Manager',
    isSystem: true,
    hasFullAccess: false,
    permissions: {
      ...createPermissionMap(INVENTORY_MANAGER_PERMISSIONS),
    },
  },
  {
    name: 'Help Desk',
    isSystem: true,
    hasFullAccess: false,
    permissions: {
      ...createPermissionMap(HELP_DESK_PERMISSIONS),
    },
  },
  {
    name: 'Auditor',
    isSystem: true,
    hasFullAccess: false,
    permissions: {
      ...createPermissionMap(AUDITOR_PERMISSIONS),
    },
  },
  {
    name: 'User',
    isSystem: true,
    hasFullAccess: false,
    permissions: {
      ...createPermissionMap(DEFAULT_USER_PERMISSIONS),
    },
  },
]

export async function POST(req: NextRequest) {
  const setupAccess = await enforceSetupSession(req)
  if (setupAccess) return setupAccess

  try {
    // Create all predefined roles
    const created = await Promise.all(
      PREDEFINED_ROLES.map(roleData =>
        prisma.role.upsert({
          where: { name: roleData.name },
          update: {
            isSystem: roleData.isSystem,
            hasFullAccess: roleData.hasFullAccess,
            permissions: roleData.permissions,
          },
          create: {
            name: roleData.name,
            isSystem: roleData.isSystem,
            hasFullAccess: roleData.hasFullAccess,
            permissions: roleData.permissions,
          },
        })
      )
    )

    // Update all users with full access roles to have all permissions
    const fullAccessRoles = created.filter(r => PREDEFINED_ROLES.find(pr => pr.name === r.name)?.hasFullAccess)
    if (fullAccessRoles.length > 0) {
      const fullAccessRoleIds = fullAccessRoles.map(r => r.id)
      await prisma.user.updateMany({
        where: { roleId: { in: fullAccessRoleIds } },
        data: {
          canManageUsers: true,
          canManageOffices: true,
          canManageEquipmentTypes: true,
          canManageBackups: true,
        },
      })
    }

    return NextResponse.json({
      success: true,
      count: created.length,
      roles: created.map(r => ({ id: r.id, name: r.name })),
    })
  } catch (error: any) {
    console.error('Failed to create roles:', error)
    return NextResponse.json({ error: 'Failed to create roles' }, { status: 500 })
  }
}
