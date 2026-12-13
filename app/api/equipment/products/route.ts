import { NextRequest, NextResponse } from 'next/server'
import { requirePermissionKey } from '@/lib/permissions'
import { createErrorResponse } from '@/lib/error-handler'
import { getEquipmentProducts } from '@/lib/server/equipment-products'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('equipment.view')
    const products = await getEquipmentProducts(req.nextUrl.searchParams, permissions)
    return NextResponse.json({ products, total: products.length })
  } catch (error) {
    return createErrorResponse(error, 403)
  }
}
