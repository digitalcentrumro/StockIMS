import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { canEditOffice, requireAuth } from '@/lib/permissions'
import { createAuditLog } from '@/lib/audit'
import { generateAndStoreWorkflowDocument } from '@/lib/workflow-documents'

const schema = z.object({
  kind: z.enum(['ONBOARDING', 'OFFBOARDING']),
  equipmentIds: z.array(z.string()).max(500).optional(),
  accessoryIds: z.array(z.string()).max(500).optional(),
  licenseIds: z.array(z.string()).max(500).optional(),
})

export async function POST(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  try {
    const permissions = await requireAuth()
    const { id: employeeId } = await props.params
    const employee = await prisma.employee.findUnique({ where: { id: employeeId }, select: { id: true, officeId: true, name: true } })
    if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 })
    if (!(await canEditOffice(permissions, employee.officeId))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const data = schema.parse(await request.json())
    const document = await generateAndStoreWorkflowDocument({
      employeeId,
      actorUserId: permissions.userId,
      ...data,
    })
    await createAuditLog({
      userId: permissions.userId,
      action: 'CREATE',
      entity: 'EmployeeDocument',
      entityId: document.id,
      details: {
        employeeId,
        employeeName: employee.name,
        documentType: document.documentType,
        fileName: document.fileName,
      },
    })
    return NextResponse.json({ document }, { status: 201 })
  } catch (error) {
    console.error('Failed to generate workflow document:', error)
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Invalid workflow document request' }, { status: 400 })
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Failed to generate workflow document' }, { status: 500 })
  }
}
