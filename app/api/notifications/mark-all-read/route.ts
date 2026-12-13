import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const result = await prisma.notification.updateMany({
      where: {
        userId: session.user.id,
        isRead: false,
        isDismissed: false,
      },
      data: {
        isRead: true,
      },
    })

    return NextResponse.json({ count: result.count })
  } catch (error: any) {
    console.error('Failed to mark all notifications as read:', error)
    return NextResponse.json({ error: error.message || 'Failed to mark all as read' }, { status: 500 })
  }
}

