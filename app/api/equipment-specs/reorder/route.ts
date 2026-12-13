import { NextRequest, NextResponse } from 'next/server'
import { requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { z } from 'zod'

const reorderSchema = z.object({
  type: z.enum(['CPU', 'RAM', 'STORAGE', 'GPU']),
  specIds: z.array(z.string()),
})

export async function POST(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('manage.equipmentTypes')
    const body = await req.json()
    const data = reorderSchema.parse(body)

    // Update order for each spec based on its position in the array
    const updates = data.specIds.map((specId, index) => 
      prisma.equipmentSpec.update({
        where: { id: specId },
        data: { order: index },
      })
    )

    await prisma.$transaction(updates)

    // Create audit log for reordering
    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'EquipmentSpecs',
      entityId: data.specIds[0] || '',
      details: {
        summary: `Reordered ${data.type} standard specifications (${data.specIds.length} entries)`,
        specType: data.type,
        reordered: true,
        count: data.specIds.length,
      },
    })

    return NextResponse.json({ success: true })
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 })
    }
    return NextResponse.json(
      { error: error.message || 'Failed to reorder specs' },
      { status: 400 }
    )
  }
}
