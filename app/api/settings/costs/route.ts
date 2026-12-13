import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { getCurrentUserPermissions, isOwner } from '@/lib/permissions'
import { COST_SETTINGS_INTEGRATION_NAME } from '@/lib/cost-settings'
import { getCostSettings } from '@/lib/cost-settings-server'

const schema = z.object({ enabled: z.boolean(), currency: z.string().regex(/^[A-Z]{3}$/) })

export async function GET() {
  const permissions = await getCurrentUserPermissions()
  if (!permissions) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return NextResponse.json(await getCostSettings())
}

export async function PUT(request: NextRequest) {
  const permissions = await getCurrentUserPermissions()
  if (!permissions || !isOwner(permissions)) return NextResponse.json({ error: 'Owner access required' }, { status: 403 })
  const data = schema.parse(await request.json())
  const integration = await prisma.integration.upsert({
    where: { name: COST_SETTINGS_INTEGRATION_NAME },
    update: { enabled: data.enabled, config: JSON.stringify({ currency: data.currency }) },
    create: { name: COST_SETTINGS_INTEGRATION_NAME, enabled: data.enabled, config: JSON.stringify({ currency: data.currency }) },
  })
  await createAuditLog({ userId: permissions.userId, action: 'UPDATE', entity: 'Integration', entityId: integration.id, details: { name: 'Costs and Currency Settings', enabled: data.enabled, currency: data.currency } })
  return NextResponse.json(data)
}
