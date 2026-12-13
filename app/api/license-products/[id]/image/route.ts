import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAuth, requirePermissionKey } from '@/lib/permissions'
import { createInventoryImageResponse, replaceInventoryImage } from '@/lib/inventory-images'
import { createAuditLog } from '@/lib/audit'

export async function GET(_request: NextRequest, props: { params: Promise<{ id: string }> }) { const { id } = await props.params; await requireAuth(); const product = await prisma.licenseProduct.findUnique({ where: { id }, select: { imagePath: true, imageMimeType: true } }); return createInventoryImageResponse(product?.imagePath, product?.imageMimeType) }
export async function POST(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const [{ id }, permissions] = await Promise.all([
    props.params,
    requirePermissionKey('licenses.manage'),
  ])
  const product = await prisma.licenseProduct.findUnique({ where: { id }, select: { id: true, imagePath: true } }); if (!product) return NextResponse.json({ error: 'License not found' }, { status: 404 })
  const file = (await request.formData()).get('image') as File | null; if (!file) return NextResponse.json({ error: 'No image provided' }, { status: 400 })
  const image = await replaceInventoryImage(file, `license-product-images/${id}`, product.imagePath); const updated = await prisma.licenseProduct.update({ where: { id }, data: image }); await createAuditLog({ userId: permissions.userId, action: 'UPDATE', entity: 'LicenseProduct', entityId: id, details: { imageFileName: image.imageFileName } }); return NextResponse.json(updated)
}
