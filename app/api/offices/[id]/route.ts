import { NextRequest, NextResponse } from 'next/server'
import { requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { createErrorResponse, createNotFoundResponse } from '@/lib/error-handler'
import { cacheKeys, invalidateCache } from '@/lib/cache'
import { z } from 'zod'

const updateOfficeSchema = z.object({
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

export async function PUT(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('manage.offices')
    const body = await req.json()
    const data = updateOfficeSchema.parse(body)

    // Check if office exists
    const existingOffice = await prisma.office.findUnique({
      where: { id: params.id },
    })

    if (!existingOffice) {
      return createNotFoundResponse('Office not found')
    }

    // Check if new name already exists (excluding current office)
    const nameConflict = await prisma.office.findFirst({
      where: {
        name: data.name,
        id: { not: params.id },
      },
    })

    if (nameConflict) {
      return NextResponse.json(
        { error: 'Office name already exists' },
        { status: 400 }
      )
    }

    const officeUpdateData: any = {
      name: data.name,
      country: data.country !== undefined ? (data.country || null) : undefined,
      address: data.address !== undefined ? (data.address || null) : undefined,
      latitude: data.latitude !== undefined ? data.latitude : undefined,
      longitude: data.longitude !== undefined ? data.longitude : undefined,
      geocodedAddress: data.geocodedAddress !== undefined ? (data.geocodedAddress || null) : undefined,
      addressPlaceId: data.addressPlaceId !== undefined ? (data.addressPlaceId || null) : undefined,
      officeManager: data.officeManager !== undefined ? (data.officeManager || null) : undefined,
      contactNumber: data.contactNumber !== undefined ? (data.contactNumber || null) : undefined,
    }

    const office = await prisma.office.update({
      where: { id: params.id },
      data: officeUpdateData,
    })

    // Build audit details with all changes
    const auditDetails: any = {
      oldName: existingOffice.name,
      newName: office.name,
    }
    
    // Include country changes if applicable
    if (data.country !== undefined) {
      auditDetails.oldCountry = existingOffice.country || null
      auditDetails.country = office.country || null
    }
    
    // Include address changes if applicable
    if (data.address !== undefined) {
      auditDetails.oldAddress = existingOffice.address || null
      auditDetails.address = office.address || null
    }

    if (data.latitude !== undefined || data.longitude !== undefined || data.geocodedAddress !== undefined || data.addressPlaceId !== undefined) {
      auditDetails.oldLatitude = (existingOffice as any).latitude ?? null
      auditDetails.latitude = (office as any).latitude ?? null
      auditDetails.oldLongitude = (existingOffice as any).longitude ?? null
      auditDetails.longitude = (office as any).longitude ?? null
      auditDetails.geocodedAddress = (office as any).geocodedAddress ?? null
      auditDetails.addressPlaceId = (office as any).addressPlaceId ?? null
    }
    
    // Include office manager changes if applicable
    if (data.officeManager !== undefined) {
      auditDetails.oldOfficeManager = existingOffice.officeManager || null
      auditDetails.officeManager = office.officeManager || null
    }
    
    // Include contact number changes if applicable
    if (data.contactNumber !== undefined) {
      auditDetails.oldContactNumber = existingOffice.contactNumber || null
      auditDetails.contactNumber = office.contactNumber || null
    }

    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'Office',
      entityId: office.id,
      details: auditDetails,
    })

    invalidateCache(cacheKeys.offices())

    return NextResponse.json(office)
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 })
    }
    return createErrorResponse(error, 400)
  }
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('manage.offices')

    // Check if office exists
    const office = await prisma.office.findUnique({
      where: { id: params.id },
      include: {
        employees: { take: 1 },
        equipment: { take: 1 },
      },
    })

    if (!office) {
      return createNotFoundResponse('Office not found')
    }

    // Check if office has associated data
    if (office.employees.length > 0) {
      return NextResponse.json(
        { error: 'Cannot delete office with associated employees. Please reassign or remove employees first.' },
        { status: 400 }
      )
    }

    if (office.equipment.length > 0) {
      return NextResponse.json(
        { error: 'Cannot delete office with associated equipment. Please reassign or remove equipment first.' },
        { status: 400 }
      )
    }

    await prisma.office.delete({
      where: { id: params.id },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'DELETE',
      entity: 'Office',
      entityId: params.id,
      details: { name: office.name },
    })

    invalidateCache(cacheKeys.offices())

    return NextResponse.json({ success: true })
  } catch (error: any) {
    return createErrorResponse(error, 400)
  }
}
