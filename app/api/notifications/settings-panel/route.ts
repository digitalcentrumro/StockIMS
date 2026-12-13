import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getCurrentUserNotificationSettings } from '@/lib/server/notification-settings'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const [settings, offices] = await Promise.all([
      getCurrentUserNotificationSettings(session.user.id),
      prisma.office.findMany({
        orderBy: { name: 'asc' },
        select: { id: true, name: true },
      }),
    ])

    return NextResponse.json(
      { settings, offices },
      { headers: { 'Cache-Control': 'private, max-age=30, stale-while-revalidate=120' } },
    )
  } catch (error: any) {
    console.error('Failed to fetch notification settings panel:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to fetch notification settings panel' },
      { status: 500 },
    )
  }
}
