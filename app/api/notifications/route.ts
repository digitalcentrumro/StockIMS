import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

export async function GET(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const searchParams = req.nextUrl.searchParams
    const unreadOnly = searchParams.get('unreadOnly') === 'true'
    const limit = parseInt(searchParams.get('limit') || '50')
    const offset = parseInt(searchParams.get('offset') || '0')

    const where: any = {
      userId: session.user.id,
      isDismissed: false,
      // Only show notifications that are scheduled for now or earlier (or have no scheduled date)
      OR: [
        { scheduledFor: null }, // Immediate notifications
        { scheduledFor: { lte: new Date() } }, // Scheduled notifications that are due
      ],
    }

    if (unreadOnly) {
      where.isRead = false
    }

    const [notifications, total, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
      }),
      prisma.notification.count({ where }),
      prisma.notification.count({
        where: {
          userId: session.user.id,
          isRead: false,
          isDismissed: false,
          OR: [
            { scheduledFor: null },
            { scheduledFor: { lte: new Date() } },
          ],
        },
      }),
    ])

    return NextResponse.json({
      notifications,
      total,
      unreadCount,
    })
  } catch (error: any) {
    console.error('Failed to fetch notifications:', error)
    return NextResponse.json({ error: error.message || 'Failed to fetch notifications' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await req.json()
    const { type, title, message, entity, entityId, userIds, actorUserId, actorName, dedupeKey, metadata } = body

    if (!type || !title || !message) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
    }

    // If userIds is provided, create notifications for specific users
    // Otherwise, create for all users
    if (userIds && Array.isArray(userIds) && userIds.length > 0) {
      const notifications = await Promise.all(
        userIds.map((userId: string) =>
          prisma.notification.create({
            data: {
              userId,
              type,
              title,
              message,
              entity,
              entityId,
              actorUserId: actorUserId || null,
              actorName: actorName || null,
              dedupeKey: dedupeKey || null,
              metadata: metadata ? JSON.stringify(metadata) : null,
            },
          })
        )
      )
      return NextResponse.json({ notifications })
    } else {
      // Create for all users
      const users = await prisma.user.findMany({ select: { id: true } })
      const notifications = await Promise.all(
        users.map((user) =>
          prisma.notification.create({
            data: {
              userId: user.id,
              type,
              title,
              message,
              entity,
              entityId,
              actorUserId: actorUserId || null,
              actorName: actorName || null,
              dedupeKey: dedupeKey ? `${dedupeKey}:${user.id}` : null,
              metadata: metadata ? JSON.stringify(metadata) : null,
            },
          })
        )
      )
      return NextResponse.json({ notifications })
    }
  } catch (error: any) {
    console.error('Failed to create notification:', error)
    return NextResponse.json({ error: error.message || 'Failed to create notification' }, { status: 500 })
  }
}
