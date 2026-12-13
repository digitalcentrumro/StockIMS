import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { reserveEquipmentAssetTags } from '@/lib/equipment-identity'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'

const schema = z.object({ officeId: z.string().min(1), equipmentTypeId: z.string().min(1), quantity: z.number().int().min(1).max(500), reservedAssetTags: z.array(z.string()).max(1000).optional() })

export async function POST(request: NextRequest) {
  try {
    const permissions = await requirePermissionKey('equipment.manage')
    const data = schema.parse(await request.json())
    requireOfficeAccess(permissions, data.officeId)
    const assetTags = await reserveEquipmentAssetTags({
      officeId: data.officeId,
      equipmentTypeId: data.equipmentTypeId,
    }, data.quantity)
    return NextResponse.json({ assetTags })
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Validation error', errors: error.errors }, { status: 400 })
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Failed to prepare equipment identities' }, { status: 400 })
  }
}
