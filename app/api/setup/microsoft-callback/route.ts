import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { enforceSetupSession } from '@/lib/setup-session'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  return NextResponse.redirect(new URL('/setup/microsoft-callback?error=callback_requires_post', req.url))
}

export async function POST(request: NextRequest) {
  const setupAccess = await enforceSetupSession(request)
  if (setupAccess) return setupAccess

  try {
    const session = await getServerSession(authOptions)

    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
    }

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        id: true,
        username: true,
        name: true,
        role: { select: { name: true } },
      },
    })

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 })
    }

    return NextResponse.json({
      success: true,
      user: {
        id: user.id,
        username: user.username,
        email: user.username,
        name: user.name,
        role: user.role.name,
      },
    })
  } catch (error: any) {
    console.error('Failed to handle Microsoft callback:', error)
    return NextResponse.json({ error: 'Microsoft callback failed' }, { status: 500 })
  }
}
