import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { createAvatarImageResponse } from '../../avatar-response'

export async function GET(req: Request, props: { params: Promise<{ id: string }> }) {
  try {
    const [session, params] = await Promise.all([
      getServerSession(authOptions),
      props.params,
    ])

    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const user = await prisma.user.findUnique({
      where: { id: params.id },
      select: { avatar: true },
    })

    return createAvatarImageResponse(user?.avatar || null, req.url)
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to fetch avatar' },
      { status: 400 }
    )
  }
}
