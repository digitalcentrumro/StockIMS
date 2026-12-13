import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createAuditLog } from '@/lib/audit'
import { prisma } from '@/lib/prisma'
import { requireAuth } from '@/lib/permissions'
import {
  buildTotpUri,
  decryptMfaSecret,
  encryptMfaSecret,
  generateMfaSecret,
  verifyTotp,
} from '@/lib/mfa'

const mfaActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('begin') }),
  z.object({
    action: z.literal('enable'),
    secret: z.string().min(16).max(128),
    code: z.string().regex(/^\d{6}$/),
  }),
])

const disableSchema = z.object({ code: z.string().regex(/^\d{6}$/) })

export async function GET() {
  try {
    const permissions = await requireAuth()
    const user = await prisma.user.findUnique({
      where: { id: permissions.userId },
      select: { mfaEnabled: true, mfaEnabledAt: true },
    })
    if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 })
    return NextResponse.json(user)
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to read MFA status' },
      { status: error instanceof Error && error.message === 'Unauthorized' ? 401 : 500 },
    )
  }
}

export async function POST(request: NextRequest) {
  try {
    const permissions = await requireAuth()
    const body = mfaActionSchema.parse(await request.json())
    const user = await prisma.user.findUnique({
      where: { id: permissions.userId },
      select: { username: true, authProvider: true },
    })
    if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 })
    if (user.authProvider === 'microsoft') {
      return NextResponse.json(
        { error: 'MFA for Microsoft accounts is managed by the organization identity provider.' },
        { status: 400 },
      )
    }

    if (body.action === 'begin') {
      const secret = generateMfaSecret()
      return NextResponse.json({
        secret,
        otpauthUri: buildTotpUri(secret, user.username),
      })
    }

    if (!verifyTotp(body.secret, body.code)) {
      return NextResponse.json({ error: 'Authenticator code is invalid' }, { status: 400 })
    }

    await prisma.user.update({
      where: { id: permissions.userId },
      data: {
        mfaEnabled: true,
        mfaSecret: encryptMfaSecret(body.secret),
        mfaEnabledAt: new Date(),
        sessionVersion: { increment: 1 },
      },
    })
    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'User',
      entityId: permissions.userId,
      details: { summary: 'Enabled authenticator MFA and revoked existing sessions', action: 'mfa_enabled', sessionsRevoked: true },
    })
    return NextResponse.json({ success: true, reauthenticate: true })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid MFA request', details: error.issues }, { status: 400 })
    }
    const message = error instanceof Error ? error.message : 'Unable to configure MFA'
    return NextResponse.json({ error: message }, { status: message === 'Unauthorized' ? 401 : 500 })
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const permissions = await requireAuth()
    const { code } = disableSchema.parse(await request.json())
    const user = await prisma.user.findUnique({
      where: { id: permissions.userId },
      select: { mfaEnabled: true, mfaSecret: true },
    })
    if (!user?.mfaEnabled || !user.mfaSecret) {
      return NextResponse.json({ error: 'MFA is not enabled' }, { status: 400 })
    }
    if (!verifyTotp(decryptMfaSecret(user.mfaSecret), code)) {
      return NextResponse.json({ error: 'Authenticator code is invalid' }, { status: 400 })
    }

    await prisma.user.update({
      where: { id: permissions.userId },
      data: {
        mfaEnabled: false,
        mfaSecret: null,
        mfaEnabledAt: null,
        sessionVersion: { increment: 1 },
      },
    })
    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'User',
      entityId: permissions.userId,
      details: { summary: 'Disabled authenticator MFA and revoked existing sessions', action: 'mfa_disabled', sessionsRevoked: true },
    })
    return NextResponse.json({ success: true, reauthenticate: true })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid MFA request', details: error.issues }, { status: 400 })
    }
    const message = error instanceof Error ? error.message : 'Unable to disable MFA'
    return NextResponse.json({ error: message }, { status: message === 'Unauthorized' ? 401 : 500 })
  }
}
