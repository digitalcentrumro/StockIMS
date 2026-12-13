import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { hashPassword, verifyPassword } from '@/lib/auth'
import { resolveAvatarDisplayUrl } from '@/lib/s3'
import { validatePassword } from '@/lib/password-policy'
import { z } from 'zod'
import { createAuditLog } from '@/lib/audit'

const updateProfileSchema = z.object({
  name: z.string().trim().min(1, 'Display name is required').max(100, 'Display name must be 100 characters or fewer').optional(),
  currentPassword: z.string().optional(),
  newPassword: z.string().min(6).optional(),
})

export async function GET() {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        id: true,
        name: true,
        username: true,
        avatar: true,
        createdAt: true,
        updatedAt: true,
        isActive: true,
        passwordChangedAt: true,
        role: true,
        roleId: true,
        authProvider: true,
        mfaEnabled: true,
        mfaEnabledAt: true,
        canManageUsers: true,
        canManageOffices: true,
        canManageEquipmentTypes: true,
        canManageBackups: true,
        assignedOffices: {
          include: {
            office: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
      },
    })

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 })
    }

    const userWithAvatar = {
      ...user,
      avatar: resolveAvatarDisplayUrl(user.avatar, {
        updatedAt: user.updatedAt,
      }),
    }
    return NextResponse.json(userWithAvatar)
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to fetch user data' },
      { status: 400 }
    )
  }
}

export async function PUT(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await req.json()
    const data = updateProfileSchema.parse(body)

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
    })

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 })
    }

    const updateData: any = {}

    // Update name if provided
    if (data.name !== undefined) {
      updateData.name = data.name
    }

    // Update password if provided
    if (data.newPassword) {
      if (!data.currentPassword) {
        return NextResponse.json(
          { error: 'Current password is required' },
          { status: 400 }
        )
      }

      if (!user.password) {
        return NextResponse.json(
          { error: 'User has no password set' },
          { status: 400 }
        )
      }
      const isPasswordValid = await verifyPassword(data.currentPassword, user.password)
      if (!isPasswordValid) {
        return NextResponse.json(
          { error: 'Current password is incorrect' },
          { status: 400 }
        )
      }

      const validation = validatePassword(data.newPassword)
      if (!validation.valid) {
        return NextResponse.json(
          { error: 'Password does not meet security requirements', errors: validation.errors },
          { status: 400 },
        )
      }
      updateData.password = await hashPassword(data.newPassword)
      updateData.passwordChangedAt = new Date()
      updateData.sessionVersion = { increment: 1 }
    }

    // Check if user is Microsoft auth - don't allow password changes
    const currentUser = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { authProvider: true },
    })

    if (data.newPassword && currentUser?.authProvider === 'microsoft') {
      return NextResponse.json(
        { error: 'Password cannot be changed for Microsoft accounts' },
        { status: 400 }
      )
    }

    const updatedUser = await prisma.user.update({
      where: { id: session.user.id },
      data: updateData,
      select: {
        id: true,
        name: true,
        username: true,
        avatar: true,
        createdAt: true,
        updatedAt: true,
        isActive: true,
        passwordChangedAt: true,
        mfaEnabled: true,
        mfaEnabledAt: true,
        role: true,
        roleId: true,
        authProvider: true,
        canManageUsers: true,
        canManageOffices: true,
        canManageEquipmentTypes: true,
        canManageBackups: true,
        assignedOffices: {
          include: {
            office: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
      },
    })

    const userWithAvatar = {
      ...updatedUser,
      avatar: resolveAvatarDisplayUrl(updatedUser.avatar, {
        updatedAt: updatedUser.updatedAt,
      }),
    }
    const changedFields = [
      ...(data.name !== undefined && data.name !== user.name ? ['displayName'] : []),
      ...(data.newPassword ? ['password'] : []),
    ]
    if (changedFields.length > 0) {
      await createAuditLog({
        userId: session.user.id,
        action: data.newPassword ? 'SECURITY_UPDATE' : 'UPDATE',
        entity: 'User',
        entityId: session.user.id,
        details: {
          summary: data.newPassword ? 'Changed account password and revoked existing sessions' : 'Updated profile information',
          changedFields,
          previousName: data.name !== undefined && data.name !== user.name ? user.name : undefined,
          newName: data.name !== undefined && data.name !== user.name ? data.name : undefined,
          sessionsRevoked: Boolean(data.newPassword),
        },
      })
    }
    return NextResponse.json({ ...userWithAvatar, reauthenticate: Boolean(data.newPassword) })
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 })
    }
    return NextResponse.json(
      { error: error.message || 'Failed to update profile' },
      { status: 400 }
    )
  }
}
