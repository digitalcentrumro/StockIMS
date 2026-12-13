import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    let body: { isRead?: boolean } = {}
    try {
      body = await req.json()
    } catch {
      body = {}
    }
    const { isRead } = body

    // Verify the notification belongs to the user
    const notification = await prisma.notification.findUnique({
      where: { id: params.id },
    })

    if (!notification) {
      return NextResponse.json({ error: 'Notification not found' }, { status: 404 })
    }

    if (notification.userId !== session.user.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const updated = await prisma.notification.update({
      where: { id: params.id },
      data: { isRead: isRead !== undefined ? isRead : true },
    })

    return NextResponse.json(updated)
  } catch (error: any) {
    console.error('Failed to update notification:', error)
    return NextResponse.json({ error: error.message || 'Failed to update notification' }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    // Verify the notification belongs to the user
    const notification = await prisma.notification.findUnique({
      where: { id: params.id },
    })

    if (!notification) {
      return NextResponse.json({ error: 'Notification not found' }, { status: 404 })
    }

    if (notification.userId !== session.user.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    await prisma.notification.update({
      where: { id: params.id },
      data: { isDismissed: true, isRead: true },
    })

    return NextResponse.json({ success: true })
  } catch (error: any) {
    console.error('Failed to delete notification:', error)
    return NextResponse.json({ error: error.message || 'Failed to delete notification' }, { status: 500 })
  }
}

