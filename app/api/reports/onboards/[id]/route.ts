import { NextRequest, NextResponse } from 'next/server'
import { officeScopeWhere, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { resolveReportEngineer } from '@/lib/report-engineer'

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('reports.view')

    const employee = await prisma.employee.findFirst({
      where: {
        id: params.id,
        officeId: officeScopeWhere(permissions),
      },
      include: {
        office: {
          select: {
            id: true,
            name: true,
          },
        },
        equipmentAssignments: {
          include: {
            equipment: {
              include: {
                equipmentType: {
                  select: {
                    name: true,
                    category: true,
                  },
                },
              },
            },
          },
          orderBy: { assignedDate: 'desc' },
        },
        licenseAssignments: {
          include: {
            license: {
              include: {
                category: {
                  select: {
                    name: true,
                  },
                },
              },
            },
          },
          orderBy: { assignedAt: 'desc' },
        },
      },
    })

    if (!employee) {
      return NextResponse.json({ error: 'Employee not found' }, { status: 404 })
    }

    // Find audit log for CREATE action to get onboardedBy
    const createLog = await prisma.auditLog.findFirst({
      where: {
        entity: 'Employee',
        action: 'CREATE',
        entityId: employee.id,
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            username: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    })

    const onboardedBy = resolveReportEngineer(createLog)

    // Transform equipment assignments
    const equipment = employee.equipmentAssignments.map((assignment) => ({
      id: assignment.equipment.id,
      type: assignment.equipment.equipmentType.name,
      assetTag: assignment.equipment.assetTag,
      serialNumber: assignment.equipment.serialNumber,
      imei: assignment.equipment.imei,
      assignmentDate: assignment.assignedDate.toISOString(),
      purchaseTicket: assignment.purchaseTicket,
    }))

    // Transform license assignments
    const licenses = employee.licenseAssignments.map((assignment) => ({
      id: assignment.license.id,
      name: assignment.license.name,
      category: assignment.license.category.name,
      assignmentDate: assignment.assignedAt.toISOString(),
    }))

    return NextResponse.json({
      employee: {
        id: employee.id,
        name: employee.name,
        jobTitle: employee.jobTitle,
        office: employee.office,
        startDate: employee.startDate.toISOString(),
        endDate: employee.endDate?.toISOString() || null,
        requestTicket: employee.requestTicket,
        offboardingTicket: employee.offboardingTicket,
        onboardedBy: onboardedBy.name,
        onboardedById: onboardedBy.id,
      },
      equipment,
      licenses,
    })
  } catch (error: any) {
    console.error('Error fetching onboard details:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to fetch onboard details' },
      { status: 500 }
    )
  }
}

