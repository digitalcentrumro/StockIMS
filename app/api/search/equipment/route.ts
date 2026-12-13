import { NextRequest, NextResponse } from 'next/server'
import { officeScopeWhere, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'

export const dynamic = 'force-dynamic'


export async function GET(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('equipment.view')
    const searchParams = req.nextUrl.searchParams
    const query = searchParams.get('q') || ''
    
    if (query.length < 2) {
      return NextResponse.json({ results: [] })
    }

    const equipment = await prisma.equipment.findMany({
      where: {
        officeId: officeScopeWhere(permissions),
        OR: [
          {
            assetTag: {
              contains: query.trim(),
              mode: 'insensitive',
            },
          },
          {
            serialNumber: {
              contains: query.trim(),
              mode: 'insensitive',
            },
          },
          {
            imei: {
              contains: query.trim(),
              mode: 'insensitive',
            },
          },
        ],
      },
      include: {
        equipmentType: {
          select: {
            name: true,
          },
        },
        office: {
          select: {
            id: true,
            name: true,
          },
        },
        assignments: {
          include: {
            employee: {
              select: {
                id: true,
                name: true,
              },
            },
          },
          take: 1,
        },
      },
      take: 10,
    })

    const results = equipment.map((eq) => {
      const assignedEmployee = eq.assignments[0]?.employee
      
      return {
        id: eq.id,
        type: 'equipment',
        assetTag: eq.assetTag,
        serialNumber: eq.serialNumber,
        imei: eq.imei,
        equipmentType: eq.equipmentType.name,
        status: eq.status,
        office: eq.office,
        assignedEmployee: assignedEmployee || null,
      }
    })

    return NextResponse.json({ results })
  } catch (error: any) {
    console.error('Equipment search error:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to search equipment' },
      { status: 500 }
    )
  }
}

