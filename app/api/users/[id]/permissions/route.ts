import { NextRequest, NextResponse } from 'next/server'
import { getUserLicenseCategoryPermissions, getUserNetworkingOfficePermissions, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { resolveEffectivePermissions, sanitizeOverridePayload } from '@/lib/access-control'

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    await requirePermissionKey('manage.users')

    const userId = params.id

    const [licenseCategoryPermissions, networkingOfficePermissions] = await Promise.all([
      getUserLicenseCategoryPermissions(userId),
      getUserNetworkingOfficePermissions(userId),
    ])
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        permissionOverrides: true,
        role: {
          select: {
            name: true,
            hasFullAccess: true,
            permissions: true,
          },
        },
      },
    })

    const permissionOverrides = sanitizeOverridePayload(user?.permissionOverrides)
    const effectivePermissions = user
      ? resolveEffectivePermissions({
          roleName: user.role.name,
          hasFullAccess: user.role.hasFullAccess,
          rolePermissions: user.role.permissions,
          userOverrides: permissionOverrides,
        })
      : {}

    return NextResponse.json({
      licenseCategoryPermissions,
      networkingOfficePermissions,
      permissionOverrides,
      effectivePermissions,
    })
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to fetch permissions' },
      { status: 500 }
    )
  }
}
