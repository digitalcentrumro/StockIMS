import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { resolveAvatarDisplayUrl } from '@/lib/s3'
import { requireAuth } from '@/lib/permissions'

export async function GET(req: NextRequest) {
  try {
    const permissions = await requireAuth()

    const searchParams = req.nextUrl.searchParams
    const username = searchParams.get('username')
    const userId = searchParams.get('userId')

    if (!username && !userId) {
      return NextResponse.json({ error: 'Username or userId required' }, { status: 400 })
    }

    let user = null
    
    if (userId) {
      // Search by user ID
      user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          name: true,
          username: true,
          avatar: true,
          createdAt: true,
          updatedAt: true,
          isActive: true,
          authProvider: true,
          mfaEnabled: true,
          mfaEnabledAt: true,
          role: true,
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
    } else {
      // Decode URL-encoded username
      const decodedUsername = decodeURIComponent(username!)
      
      // First try to find by username (exact match)
      user = await prisma.user.findUnique({
        where: { username: decodedUsername },
        select: {
          id: true,
          name: true,
          username: true,
          avatar: true,
          createdAt: true,
          updatedAt: true,
          isActive: true,
          authProvider: true,
          mfaEnabled: true,
          mfaEnabledAt: true,
          role: true,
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
      
      // If not found by username, try to find by name (as fallback)
      if (!user) {
        user = await prisma.user.findFirst({
          where: { name: decodedUsername },
          select: {
            id: true,
            name: true,
            username: true,
            avatar: true,
            createdAt: true,
            updatedAt: true,
            isActive: true,
            authProvider: true,
            mfaEnabled: true,
            mfaEnabledAt: true,
            role: true,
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
      }
    }

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 })
    }

    const canViewSecurity = permissions.userId === user.id || permissions.hasFullAccess || permissions.permissions['manage.users']
    const userWithAvatar = {
      ...user,
      avatar: resolveAvatarDisplayUrl(user.avatar, {
        userId: user.id,
        updatedAt: user.updatedAt,
      }),
      authProvider: canViewSecurity ? user.authProvider : null,
      mfaEnabled: canViewSecurity ? user.mfaEnabled : null,
      mfaEnabledAt: canViewSecurity ? user.mfaEnabledAt : null,
      securityDetailsVisible: canViewSecurity,
    }
    return NextResponse.json(userWithAvatar)
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to fetch user profile' },
      { status: 400 }
    )
  }
}
