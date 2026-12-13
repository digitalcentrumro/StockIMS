import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { generateInventoryAssetTag } from '@/lib/inventory-asset-tags'

const generateAssetTagSchema = z.object({
  entity: z.enum(['accessory', 'consumable', 'component']),
  officeId: z.string().min(1),
  categoryId: z.string().optional().nullable(),
  categoryName: z.string().optional().nullable(),
  name: z.string().optional().nullable(),
})

export async function POST(req: NextRequest) {
  try {
    const data = generateAssetTagSchema.parse(await req.json())
    const permission = data.entity === 'accessory'
      ? 'accessories.manage'
      : data.entity === 'consumable'
        ? 'consumables.manage'
        : 'components.manage'
    const permissions = await requirePermissionKey(permission)
    requireOfficeAccess(permissions, data.officeId)
    const assetTag = await generateInventoryAssetTag(data)
    return NextResponse.json({ assetTag })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Validation error', errors: error.errors }, { status: 400 })
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Failed to generate asset tag' }, { status: 400 })
  }
}
