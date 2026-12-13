import { NextResponse } from 'next/server'
import { downloadFromS3, isS3Configured } from '@/lib/s3'
import { getSafeLocalAvatarPath, getTrustedExternalAvatarUrl, isExternalAvatarValue } from '@/lib/avatar-url'

export async function createAvatarImageResponse(avatar: string | null, requestUrl: string) {
  if (!avatar) {
    return NextResponse.json({ error: 'Avatar not found' }, { status: 404 })
  }

  if (isExternalAvatarValue(avatar)) {
    const trustedUrl = getTrustedExternalAvatarUrl(avatar)
    if (!trustedUrl) {
      return NextResponse.json({ error: 'Avatar not found' }, { status: 404 })
    }
    return NextResponse.redirect(trustedUrl)
  }

  if (avatar.startsWith('/') || avatar.startsWith('public/')) {
    const localPath = getSafeLocalAvatarPath(avatar)
    const target = localPath ? new URL(localPath, requestUrl) : null
    if (!target || target.origin !== new URL(requestUrl).origin) {
      return NextResponse.json({ error: 'Avatar not found' }, { status: 404 })
    }
    return NextResponse.redirect(target)
  }

  if (!isS3Configured()) {
    return NextResponse.json(
      { error: 'S3-compatible storage is not configured. Set STOCKIMS_STORAGE_BUCKET or a supported bucket alias.' },
      { status: 500 }
    )
  }

  const object = await downloadFromS3(avatar)
  const isVersioned = new URL(requestUrl).searchParams.has('v')
  return new NextResponse(new Uint8Array(object.body), {
    headers: {
      'Content-Type': object.contentType || 'image/webp',
      'Content-Length': String(object.contentLength),
      'Content-Disposition': 'inline',
      'Cache-Control': isVersioned
        ? 'private, max-age=31536000, immutable'
        : 'private, no-cache',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
