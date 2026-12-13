import { NextRequest, NextResponse } from 'next/server'
import { requireOwner } from '@/lib/permissions'
import { assertNotificationChannel, sendNotificationToChannel } from '@/lib/notification-channels'
import { createRouteErrorResponse } from '@/lib/error-handler'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'

const testChannelSchema = z.object({
  channel: z.string(),
  to: z.string().email().optional(),
})

export async function POST(req: NextRequest) {
  try {
    const permissions = await requireOwner()

    const body = await req.json()
    const { channel, to } = testChannelSchema.parse(body)
    const notificationChannel = assertNotificationChannel(channel)

    const user = await prisma.user.findUnique({
      where: { id: permissions.userId },
      select: { username: true },
    })
    const fallbackEmail = user?.username?.includes('@') ? user.username : undefined
    const result = await sendNotificationToChannel(
      notificationChannel,
      {
        title: 'StockIMS test notification',
        message: 'This is a test notification sent from StockIMS integrations.',
      },
      {
        userId: permissions.userId,
        to: to || fallbackEmail,
      },
    )

    return NextResponse.json(result, { status: result.success ? 200 : 400 })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Validation error', errors: error.issues }, { status: 400 })
    }
    return createRouteErrorResponse(error, 'Failed to test notification channel', 400)
  }
}
