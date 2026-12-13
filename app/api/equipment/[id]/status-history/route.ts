import { NextRequest, NextResponse } from 'next/server'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('equipment.view')

    const equipment = await prisma.equipment.findUnique({
      where: { id: params.id },
      include: {
        office: true,
      },
    })

    if (!equipment) {
      return NextResponse.json({ error: 'Equipment not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, equipment.officeId)

    const statusHistory = await prisma.equipmentStatusHistory.findMany({
      where: { equipmentId: params.id },
      include: {
        user: {
          select: {
            id: true,
            username: true,
            name: true,
          },
        },
      },
      orderBy: { changedAt: 'desc' },
    })

    return NextResponse.json(statusHistory)
  } catch (error: any) {
    console.error('Error fetching status history:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to fetch status history' },
      { status: 500 }
    )
  }
}


