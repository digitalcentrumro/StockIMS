import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getUserLicenseCategoryPermissions, getUserNetworkingOfficePermissions } from '@/lib/permissions'
import { resolveEffectivePermissions, sanitizeOverridePayload } from '@/lib/access-control'

export async function GET() {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const userId = session.user.id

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
