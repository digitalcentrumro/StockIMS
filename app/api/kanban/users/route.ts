import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { createErrorResponse } from '@/lib/error-handler'
import { requirePermissionKey } from '@/lib/permissions'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    await requirePermissionKey('board.manageTeam')
    const query = req.nextUrl.searchParams.get('query')?.trim().slice(0, 80) || ''
    const users = await prisma.user.findMany({
      where: {
        isActive: true,
        deletedAt: null,
        ...(query ? {
          OR: [
            { name: { contains: query, mode: 'insensitive' as const } },
            { username: { contains: query, mode: 'insensitive' as const } },
          ],
        } : {}),
      },
      select: { id: true, name: true, username: true, avatar: true },
      orderBy: [{ name: 'asc' }, { username: 'asc' }],
      take: 20,
    })
    return NextResponse.json({ users })
  } catch (error) {
    return createErrorResponse(error, 500)
  }
}
