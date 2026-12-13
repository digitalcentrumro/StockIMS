import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { createRouteErrorResponse } from '@/lib/error-handler'

const schema = z.object({
  sourceEquipmentId: z.string().min(1),
  equipmentIds: z.array(z.string().min(1)).min(1).max(500),
})

export async function POST(request: NextRequest) {
  try {
    const permissions = await requirePermissionKey('equipment.manage')
    const input = schema.parse(await request.json())
    const equipmentIds = Array.from(new Set([input.sourceEquipmentId, ...input.equipmentIds]))
    const equipment = await prisma.equipment.findMany({ where: { id: { in: equipmentIds } }, select: { id: true, officeId: true } })
    if (equipment.length !== equipmentIds.length) return NextResponse.json({ error: 'One or more equipment records were not found.' }, { status: 404 })
    equipment.forEach((item) => requireOfficeAccess(permissions, item.officeId))
    const sourceDocuments = await prisma.equipmentInvoice.findMany({ where: { equipmentId: input.sourceEquipmentId, uploadedBy: permissions.userId }, orderBy: { createdAt: 'desc' }, take: 10 })
    if (sourceDocuments.length === 0) return NextResponse.json({ error: 'No source documents were found.' }, { status: 400 })
    await prisma.equipmentInvoice.createMany({ data: input.equipmentIds.flatMap((equipmentId) => sourceDocuments.map((document) => ({ equipmentId, fileName: document.fileName, filePath: document.filePath, fileSize: document.fileSize, mimeType: document.mimeType, uploadedBy: permissions.userId }))) })
    return NextResponse.json({ shared: true, equipmentCount: input.equipmentIds.length, documentCount: sourceDocuments.length })
  } catch (error) {
    return createRouteErrorResponse(error, 'Failed to share batch documents')
  }
}
