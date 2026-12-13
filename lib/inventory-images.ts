import { NextResponse } from 'next/server'
import { deleteFromS3, getS3ObjectBuffer, isS3Configured, uploadToS3 } from '@/lib/s3'
import { getSafeFileExtension, sanitizeFilename, validateFileContent } from '@/lib/security'

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_IMAGE_SIZE = 4 * 1024 * 1024

export async function uploadInventoryImage(file: File, keyPrefix: string) {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    throw new Error('Image must be JPEG, PNG, or WebP.')
  }
  if (file.size > MAX_IMAGE_SIZE) {
    throw new Error('Image must be less than 4MB.')
  }
  if (!isS3Configured()) {
    throw new Error('S3-compatible storage is not configured. Set STOCKIMS_STORAGE_BUCKET or a supported bucket alias.')
  }

  const contentIsValid = await validateFileContent(file, ALLOWED_IMAGE_TYPES)
  if (!contentIsValid) {
    throw new Error('Image content does not match its file type.')
  }

  const sanitizedName = sanitizeFilename(file.name)
  const extension = getSafeFileExtension(file.name) || file.type.split('/')[1] || 'png'
  const fileName = `${Date.now()}_${sanitizedName}${sanitizedName.endsWith(`.${extension}`) ? '' : `.${extension}`}`
  const key = `${keyPrefix}/${fileName}`
  const buffer = Buffer.from(await file.arrayBuffer())

  await uploadToS3({ key, body: buffer, contentType: file.type })

  return {
    imagePath: key,
    imageFileName: sanitizedName,
    imageMimeType: file.type,
  }
}

export async function replaceInventoryImage(file: File, keyPrefix: string, previousPath?: string | null) {
  const uploaded = await uploadInventoryImage(file, keyPrefix)
  if (previousPath) {
    try {
      await deleteFromS3(previousPath)
    } catch (error) {
      console.warn('Failed to delete previous inventory image:', error)
    }
  }
  return uploaded
}

export async function createInventoryImageResponse(imagePath: string | null | undefined, mimeType?: string | null) {
  if (!imagePath) {
    return NextResponse.json({ error: 'Image not found' }, { status: 404 })
  }

  if (!isS3Configured()) {
    return NextResponse.json(
      { error: 'S3-compatible storage is not configured. Set STOCKIMS_STORAGE_BUCKET or a supported bucket alias.' },
      { status: 500 },
    )
  }

  const buffer = await getS3ObjectBuffer(imagePath)
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      'Content-Type': mimeType || 'image/png',
      'Cache-Control': 'private, max-age=300',
    },
  })
}
