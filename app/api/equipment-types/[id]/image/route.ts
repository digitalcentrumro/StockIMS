import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requirePermissionKey, requireAuth } from '@/lib/permissions'
import { createInventoryImageResponse, replaceInventoryImage } from '@/lib/inventory-images'
import { createAuditLog } from '@/lib/audit'
import { cacheKeys, invalidateCache } from '@/lib/cache'

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params
  try {
    await requireAuth()
    const equipmentType = await prisma.equipmentType.findUnique({
      where: { id: params.id },
      select: { imagePath: true, imageMimeType: true },
    })
    return createInventoryImageResponse(equipmentType?.imagePath, equipmentType?.imageMimeType)
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Failed to load image' }, { status: 500 })
  }
}

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params
  try {
    const permissions = await requirePermissionKey('manage.equipmentTypes')
    const equipmentType = await prisma.equipmentType.findUnique({
      where: { id: params.id },
      select: { id: true, imagePath: true },
    })
    if (!equipmentType) {
      return NextResponse.json({ error: 'Equipment type not found' }, { status: 404 })
    }

    const formData = await req.formData()
    const file = formData.get('image') as File | null
    if (!file) {
      return NextResponse.json({ error: 'No image provided' }, { status: 400 })
    }

    const image = await replaceInventoryImage(file, `equipment-type-images/${params.id}`, equipmentType.imagePath)
    const updated = await prisma.equipmentType.update({
      where: { id: params.id },
      data: image,
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'EquipmentType',
      entityId: params.id,
      details: { imageFileName: image.imageFileName },
    })
    invalidateCache(cacheKeys.equipmentTypes())

    return NextResponse.json(updated)
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Failed to upload image' }, { status: 400 })
  }
}
