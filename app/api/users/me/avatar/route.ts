import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { deleteFromS3, isS3Configured, resolveAvatarDisplayUrl, uploadToS3 } from '@/lib/s3'
import { createAvatarImageResponse } from '../../avatar-response'
import { randomUUID } from 'crypto'
import sharp from 'sharp'
import { createAuditLog } from '@/lib/audit'

const ALLOWED_AVATAR_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const ALLOWED_AVATAR_FORMATS = new Set(['jpeg', 'png', 'webp'])

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const formData = await req.formData()
    const file = formData.get('avatar') as File

    if (!file) {
      return NextResponse.json({ error: 'No file provided' }, { status: 400 })
    }

    if (!ALLOWED_AVATAR_MIME_TYPES.has(file.type)) {
      return NextResponse.json({ error: 'Avatar must be a JPEG, PNG, or WebP image' }, { status: 400 })
    }

    // Validate file size (max 2MB)
    if (file.size > 2 * 1024 * 1024) {
      return NextResponse.json({ error: 'File size must be less than 2MB' }, { status: 400 })
    }

    // First, verify the user exists in the database
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { id: true },
    })

    if (!user) {
      return NextResponse.json(
        { error: 'User not found. Please log in again.' },
        { status: 404 }
      )
    }

    if (!isS3Configured()) {
      return NextResponse.json(
        { error: 'S3-compatible storage is not configured. Set STOCKIMS_STORAGE_BUCKET or a supported bucket alias.' },
        { status: 500 }
      )
    }

    const bytes = await file.arrayBuffer()
    const buffer = Buffer.from(bytes)
    const image = sharp(buffer, { failOn: 'error', limitInputPixels: 16_777_216 })
    const metadata = await image.metadata()
    if (!metadata.format || !ALLOWED_AVATAR_FORMATS.has(metadata.format)) {
      return NextResponse.json({ error: 'Avatar content must be a valid JPEG, PNG, or WebP image' }, { status: 400 })
    }

    const safeAvatar = await image
      .rotate()
      .resize(512, 512, { fit: 'cover', withoutEnlargement: true })
      .webp({ quality: 85 })
      .toBuffer()
    const s3Key = `avatars/${session.user.id}/${randomUUID()}.webp`

    await uploadToS3({
      key: s3Key,
      body: safeAvatar,
      contentType: 'image/webp',
    })

    // Update user avatar in database
    try {
      const existingAvatar = await prisma.user.findUnique({
        where: { id: session.user.id },
        select: { avatar: true },
      })

      if (existingAvatar?.avatar?.startsWith('avatars/')) {
        try {
          await deleteFromS3(existingAvatar.avatar)
        } catch (deleteError) {
          console.warn('Failed to delete previous avatar:', deleteError)
        }
      }

      const updatedUser = await prisma.user.update({
        where: { id: session.user.id },
        data: { avatar: s3Key },
        select: { id: true, avatar: true, updatedAt: true },
      })
      await createAuditLog({
        userId: session.user.id,
        action: 'SECURITY_UPDATE',
        entity: 'User',
        entityId: session.user.id,
        details: { summary: 'Replaced profile avatar', changedFields: ['avatar'], previousAvatar: Boolean(existingAvatar?.avatar), format: 'webp' },
      })

      return NextResponse.json({
        avatar: resolveAvatarDisplayUrl(updatedUser.avatar, {
          updatedAt: updatedUser.updatedAt,
        }),
      })
    } catch (updateError: any) {
      // If update fails, clean up the uploaded file
      try {
        await deleteFromS3(s3Key)
      } catch (cleanupError) {
        console.error('Failed to clean up uploaded file:', cleanupError)
      }

      // Handle Prisma record not found error
      if (updateError.code === 'P2025') {
        return NextResponse.json(
          { error: 'User not found. Please log in again.' },
          { status: 404 }
        )
      }

      throw updateError
    }
  } catch (error: any) {
    console.error('Avatar upload error:', error)
    
    // Handle Prisma record not found error
    if (error.code === 'P2025') {
      return NextResponse.json(
        { error: 'User not found. Please log in again.' },
        { status: 404 }
      )
    }

    return NextResponse.json(
      { error: error.message || 'Failed to upload avatar' },
      { status: 400 }
    )
  }
}

export async function GET(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { avatar: true },
    })

    return createAvatarImageResponse(user?.avatar || null, req.url)
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to fetch avatar' },
      { status: 400 }
    )
  }
}

export async function DELETE() {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const existing = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { avatar: true },
    })
    if (!existing) {
      return NextResponse.json({ error: 'User not found. Please log in again.' }, { status: 404 })
    }

    const updatedUser = await prisma.user.update({
      where: { id: session.user.id },
      data: { avatar: null },
      select: { updatedAt: true },
    })

    if (existing.avatar?.startsWith('avatars/')) {
      try {
        await deleteFromS3(existing.avatar)
      } catch (deleteError) {
        console.warn('Failed to delete removed avatar object:', deleteError)
      }
    }

    await createAuditLog({
      userId: session.user.id,
      action: 'SECURITY_UPDATE',
      entity: 'User',
      entityId: session.user.id,
      details: { summary: 'Removed profile avatar', changedFields: ['avatar'], previousAvatar: Boolean(existing.avatar) },
    })

    return NextResponse.json({ avatar: null, updatedAt: updatedUser.updatedAt })
  } catch (error: any) {
    console.error('Avatar removal error:', error)
    return NextResponse.json({ error: error.message || 'Failed to remove avatar' }, { status: 400 })
  }
}
