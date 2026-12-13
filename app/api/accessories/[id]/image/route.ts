import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { createAuditLog } from '@/lib/audit'
import { createInventoryImageResponse, replaceInventoryImage } from '@/lib/inventory-images'

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params
  try {
    const permissions = await requirePermissionKey('accessories.manage')
    const accessory = await prisma.inventoryAccessory.findUnique({
      where: { id: params.id },
      select: { officeId: true, imagePath: true, imageMimeType: true },
    })
    if (accessory) requireOfficeAccess(permissions, accessory.officeId)
    return createInventoryImageResponse(accessory?.imagePath, accessory?.imageMimeType)
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Failed to load image' }, { status: 500 })
  }
}

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params
  try {
    const permissions = await requirePermissionKey('accessories.manage')
    const accessory = await prisma.inventoryAccessory.findUnique({
      where: { id: params.id },
      select: { id: true, officeId: true, imagePath: true, createdAt: true },
    })
    if (!accessory) {
      return NextResponse.json({ error: 'Accessory not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, accessory.officeId)

    const formData = await req.formData()
    const file = formData.get('image') as File | null
    if (!file) {
      return NextResponse.json({ error: 'No image provided' }, { status: 400 })
    }

    const image = await replaceInventoryImage(file, `accessory-images/${params.id}`, accessory.imagePath)
    const updated = await prisma.inventoryAccessory.update({
      where: { id: params.id },
      data: image,
    })

    const isInitialBatchImage = req.nextUrl.searchParams.get('batchCreate') === 'true'
      && Date.now() - accessory.createdAt.getTime() < 5 * 60 * 1000
    if (!isInitialBatchImage) {
      await createAuditLog({
        userId: permissions.userId,
        action: 'UPDATE',
        entity: 'InventoryAccessory',
        entityId: params.id,
        details: { summary: `Updated the image for accessory ${params.id}`, imageFileName: image.imageFileName },
      })
    }

    return NextResponse.json(updated)
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Failed to upload image' }, { status: 400 })
  }
}
