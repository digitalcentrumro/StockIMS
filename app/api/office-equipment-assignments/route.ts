import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import {
  officeScopeWhere,
  requireOfficeAccess,
  requirePermissionKey,
} from '@/lib/permissions'
import { createAuditLog } from '@/lib/audit'
import { z } from 'zod'

const createAssignmentSchema = z.object({
  equipmentId: z.string(),
  officeId: z.string(),
  purchaseTicket: z.string().optional().nullable(),
  requestTicket: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  initialBatchCreation: z.boolean().optional().default(false),
})

export async function GET(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('equipment.view')
    const searchParams = req.nextUrl.searchParams
    const officeId = searchParams.get('officeId')

    const where: any = {}
    if (officeId) {
      requireOfficeAccess(permissions, officeId)
      where.officeId = officeId
    } else {
      const officeScope = officeScopeWhere(permissions)
      if (officeScope) where.officeId = officeScope
    }

    const assignments = await prisma.officeEquipmentAssignment.findMany({
      where,
      include: {
        equipment: {
          include: {
            equipmentType: true,
            office: true,
          },
        },
        office: true,
        user: {
          select: {
            id: true,
            name: true,
            username: true,
          },
        },
      },
      orderBy: { assignedDate: 'desc' },
    })

    return NextResponse.json(assignments)
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to fetch office equipment assignments' },
      { status: 403 }
    )
  }
}

export async function POST(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('equipment.assign')
    const body = await req.json()
    const data = createAssignmentSchema.parse(body)

    requireOfficeAccess(permissions, data.officeId)

    // Get equipment to check it exists and is available
    const equipment = await prisma.equipment.findUnique({
      where: { id: data.equipmentId },
      include: {
        equipmentType: {
          include: {
            equipmentCategory: true,
          },
        },
        officeAssignment: true,
        assignments: true,
      },
    })

    if (!equipment) {
      return NextResponse.json({ error: 'Equipment not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, equipment.officeId)

    // Check if equipment is already assigned to an office
    if (equipment.officeAssignment) {
      return NextResponse.json(
        { error: 'Equipment is already assigned to an office' },
        { status: 400 }
      )
    }

    // Check if equipment is assigned to an employee
    if (equipment.assignments.length > 0) {
      return NextResponse.json(
        { error: 'Equipment is currently assigned to an employee' },
        { status: 400 }
      )
    }

    // Check if equipment type is for offices
    // Use the category from equipmentType.equipmentCategory if available, otherwise look it up
    const category = equipment.equipmentType.equipmentCategory || await prisma.equipmentCategory.findFirst({
      where: { name: equipment.equipmentType.category },
    })

    if (category && category.assignmentType !== 'OFFICE') {
      return NextResponse.json(
        { error: 'This equipment type is not configured for office assignment' },
        { status: 400 }
      )
    }

    // For office equipment, we don't check status - it can be assigned regardless of status
    // Office equipment is created with ASSIGNED status and then assigned to office

    // Create assignment
    const assignment = await prisma.officeEquipmentAssignment.create({
      data: {
        equipmentId: data.equipmentId,
        officeId: data.officeId,
        assignedBy: permissions.userId,
        purchaseTicket: data.purchaseTicket || null,
        requestTicket: data.requestTicket || null,
        notes: data.notes || null,
      },
      include: {
        equipment: {
          include: {
            equipmentType: true,
          },
        },
        office: true,
      },
    })

    // Update equipment status (only if not already ASSIGNED)
    // Office equipment is created with ASSIGNED status, so this may be a no-op
    const oldStatus = equipment.status
    if (oldStatus !== 'ASSIGNED') {
      await Promise.all([
        prisma.equipment.update({
          where: { id: data.equipmentId },
          data: { status: 'ASSIGNED' },
        }),
        prisma.equipmentStatusHistory.create({
          data: {
            equipmentId: data.equipmentId,
            fromStatus: oldStatus,
            toStatus: 'ASSIGNED',
            reason: 'Equipment assigned to office',
            changedBy: permissions.userId,
          },
        }),
      ])
    }
    // If already ASSIGNED (office equipment created with this status), no update needed

    const isInitialCreationAssignment = data.initialBatchCreation
      && Date.now() - equipment.createdAt.getTime() < 5 * 60 * 1000
    if (!isInitialCreationAssignment) {
      await createAuditLog({
        userId: permissions.userId,
        action: 'ASSIGN',
        entity: 'OfficeEquipmentAssignment',
        entityId: assignment.id,
        details: {
          equipmentId: data.equipmentId,
          equipmentTypeId: assignment.equipment.equipmentType.id,
          equipmentTypeName: assignment.equipment.equipmentType.name,
          officeId: data.officeId,
          officeName: assignment.office.name,
          purchaseTicket: data.purchaseTicket,
          requestTicket: data.requestTicket,
        },
      })
    }

    return NextResponse.json(assignment, { status: 201 })
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 })
    }
    return NextResponse.json(
      { error: error.message || 'Failed to create office equipment assignment' },
      { status: 400 }
    )
  }
}

