import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { createErrorResponse } from '@/lib/error-handler'
import { cached, cacheKeys, invalidateCache } from '@/lib/cache'
import { z } from 'zod'

const createOfficeSchema = z.object({
  name: z.string().min(1).max(255),
  country: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
  geocodedAddress: z.string().optional().nullable(),
  addressPlaceId: z.string().optional().nullable(),
  officeManager: z.string().optional().nullable(),
  contactNumber: z.string().optional().nullable(),
})

export async function GET() {
  try {
    await requireAuth()
    
    // Use cache for offices list (5 minute TTL)
    const cacheKey = cacheKeys.offices()
    const offices = await cached(cacheKey, async () => {
      return await prisma.office.findMany({
        orderBy: { name: 'asc' },
        include: {
          _count: {
            select: {
              employees: true,
              equipment: true,
            },
          },
        },
      })
    }, 5 * 60 * 1000) // 5 minutes

    // All users can view all offices (assigned offices are purely informational)
    const filteredOffices = offices

    // Format response with counts
    const officesWithStats = filteredOffices.map((office) => ({
      id: office.id,
      name: office.name,
      country: office.country,
      address: office.address,
      latitude: (office as any).latitude ?? null,
      longitude: (office as any).longitude ?? null,
      geocodedAddress: (office as any).geocodedAddress ?? null,
      addressPlaceId: (office as any).addressPlaceId ?? null,
      officeManager: office.officeManager,
      contactNumber: office.contactNumber,
      employeeCount: office._count.employees,
      equipmentCount: office._count.equipment,
    }))

    return NextResponse.json(officesWithStats)
  } catch (error: any) {
    return createErrorResponse(error, 403)
  }
}

export async function POST(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('manage.offices')
    const body = await req.json()
    const data = createOfficeSchema.parse(body)

    // Check if office name already exists
    const existingOffice = await prisma.office.findUnique({
      where: { name: data.name },
    })

    if (existingOffice) {
      return NextResponse.json(
        { error: 'Office name already exists' },
        { status: 400 }
      )
    }

    const officeData: any = {
      name: data.name,
      country: data.country || null,
      address: data.address || null,
      latitude: data.latitude ?? null,
      longitude: data.longitude ?? null,
      geocodedAddress: data.geocodedAddress || null,
      addressPlaceId: data.addressPlaceId || null,
      officeManager: data.officeManager || null,
      contactNumber: data.contactNumber || null,
    }

    const office = await prisma.office.create({
      data: officeData,
    })

    // Automatically assign new office to all full access role users
    const fullAccessRoles = await prisma.role.findMany({
      where: { hasFullAccess: true },
      select: { id: true },
    })
    
    if (fullAccessRoles.length > 0) {
      const roleIds = fullAccessRoles.map(r => r.id)
      const fullAccessUsers = await prisma.user.findMany({
        where: { roleId: { in: roleIds } },
        select: { id: true },
      })
      
      // Assign office to all full access role users (assignedOffices and networkingPermissions)
      await Promise.all(
        fullAccessUsers.map((user) =>
          Promise.all([
            prisma.userOffice.upsert({
              where: {
                userId_officeId: {
                  userId: user.id,
                  officeId: office.id,
                },
              },
              update: {},
              create: {
                userId: user.id,
                officeId: office.id,
              },
            }),
            prisma.userNetworkingPermission.upsert({
              where: {
                userId_officeId: {
                  userId: user.id,
                  officeId: office.id,
                },
              },
              update: {},
              create: {
                userId: user.id,
                officeId: office.id,
              },
            }),
          ])
        )
      )
    }

    await createAuditLog({
      userId: permissions.userId,
      action: 'CREATE',
      entity: 'Office',
      entityId: office.id,
      details: { name: office.name },
    })

    // Invalidate offices cache
    invalidateCache(cacheKeys.offices())

    return NextResponse.json(office, { status: 201 })
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 })
    }
    const status = error instanceof Error && error.message.startsWith('Forbidden') ? 403 : 400
    return createErrorResponse(error, status)
  }
}
