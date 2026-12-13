import { randomBytes } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { officeScopeWhere, requirePermissionKey } from '@/lib/permissions'
import { pageResult, parsePageParams } from '@/lib/server-pagination'

const createSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('single'), equipmentIds: z.array(z.string()).min(1) }),
  z.object({ mode: z.literal('group'), equipmentIds: z.array(z.string()).min(2), name: z.string().trim().min(1).max(120) }),
])

const revokeSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('single'), equipmentId: z.string().min(1) }),
  z.object({ mode: z.literal('group'), groupId: z.string().min(1) }),
])

const equipmentInclude = {
  equipmentType: { select: { name: true, category: true } },
  office: { select: { id: true, name: true } },
  assignments: {
    orderBy: { assignedDate: 'desc' as const },
    take: 1,
    include: { employee: { select: { id: true, name: true } } },
  },
  qrGroup: { select: { id: true, name: true, token: true } },
}

const accessoryInclude = {
  office: { select: { id: true, name: true } },
  accessoryCategory: { select: { name: true } },
  assignments: {
    where: { returnedAt: null },
    orderBy: { assignedAt: 'desc' as const },
    take: 1,
    include: { employee: { select: { id: true, name: true } } },
  },
}

function errorResponse(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : fallback
  return NextResponse.json(
    { error: message },
    { status: message === 'Unauthorized' ? 401 : 403 },
  )
}

export async function GET(request: NextRequest) {
  const type = request.nextUrl.searchParams.get('type') || 'equipment'
  try {
    const permissions = await requirePermissionKey(type === 'accessory' ? 'accessories.manage' : 'equipment.view')
    const officeScope = officeScopeWhere(permissions)
    const params = request.nextUrl.searchParams
    const { page, pageSize, skip } = parsePageParams(params, { defaultPageSize: 15, maxPageSize: 15 })
    const search = params.get('search')?.trim()

    if (type === 'group') {
      const token = params.get('token')?.trim()
      if (!token) return NextResponse.json({ error: 'QR group token is required' }, { status: 400 })
      const group = await prisma.equipmentQrGroup.findFirst({
        where: {
          token,
          ...(officeScope ? { equipment: { some: { officeId: officeScope } } } : {}),
        },
        select: {
          id: true,
          name: true,
          token: true,
          equipment: {
            where: officeScope ? { officeId: officeScope } : undefined,
            include: equipmentInclude,
            orderBy: [{ assetTag: 'asc' }, { createdAt: 'desc' }],
            skip,
            take: pageSize,
          },
          _count: {
            select: {
              equipment: officeScope ? { where: { officeId: officeScope } } : true,
            },
          },
        },
      })
      if (!group) return NextResponse.json({ error: 'QR group not found' }, { status: 404 })
      return NextResponse.json({
        group: {
          id: group.id,
          name: group.name,
          token: group.token,
          equipment: group.equipment,
          pageInfo: pageResult([], page, pageSize, group._count.equipment).pageInfo,
        },
      })
    }

    if (type === 'groups') {
      const where = {
        ...(officeScope ? { equipment: { some: { officeId: officeScope } } } : {}),
        ...(search ? { name: { contains: search, mode: 'insensitive' as const } } : {}),
      }
      const [groups, totalItems] = await Promise.all([
        prisma.equipmentQrGroup.findMany({
          where,
          select: {
            id: true,
            name: true,
            token: true,
            createdAt: true,
            _count: {
              select: {
                equipment: officeScope ? { where: { officeId: officeScope } } : true,
              },
            },
          },
          orderBy: { createdAt: 'desc' },
          skip,
          take: pageSize,
        }),
        prisma.equipmentQrGroup.count({ where }),
      ])
      return NextResponse.json(pageResult(groups, page, pageSize, totalItems))
    }

    if (type === 'accessory') {
      const where = {
        ...(officeScope ? { officeId: officeScope } : {}),
        ...(search ? {
          OR: [
            { name: { contains: search, mode: 'insensitive' as const } },
            { assetTag: { contains: search, mode: 'insensitive' as const } },
            { serialNumber: { contains: search, mode: 'insensitive' as const } },
            { office: { name: { contains: search, mode: 'insensitive' as const } } },
            { assignments: { some: { returnedAt: null, employee: { name: { contains: search, mode: 'insensitive' as const } } } } },
          ],
        } : {}),
      }
      const [items, totalItems] = await Promise.all([
        prisma.inventoryAccessory.findMany({
          where,
          include: accessoryInclude,
          orderBy: [{ assetTag: 'asc' }, { createdAt: 'desc' }],
          skip,
          take: pageSize,
        }),
        prisma.inventoryAccessory.count({ where }),
      ])
      return NextResponse.json(pageResult(items, page, pageSize, totalItems))
    }

    const where = {
      ...(officeScope ? { officeId: officeScope } : {}),
      ...(search ? {
        OR: [
          { assetTag: { contains: search, mode: 'insensitive' as const } },
          { serialNumber: { contains: search, mode: 'insensitive' as const } },
          { imei: { contains: search, mode: 'insensitive' as const } },
          { equipmentType: { name: { contains: search, mode: 'insensitive' as const } } },
          { office: { name: { contains: search, mode: 'insensitive' as const } } },
          { assignments: { some: { employee: { name: { contains: search, mode: 'insensitive' as const } } } } },
        ],
      } : {}),
    }
    const [items, totalItems] = await Promise.all([
      prisma.equipment.findMany({
        where,
        include: equipmentInclude,
        orderBy: [{ assetTag: 'asc' }, { createdAt: 'desc' }],
        skip,
        take: pageSize,
      }),
      prisma.equipment.count({ where }),
    ])
    return NextResponse.json(pageResult(items, page, pageSize, totalItems))
  } catch (error) {
    return errorResponse(error, 'Failed to load asset QR codes')
  }
}

export async function POST(request: NextRequest) {
  try {
    const permissions = await requirePermissionKey('equipment.manage')
    const data = createSchema.parse(await request.json())
    const ids = Array.from(new Set(data.equipmentIds))
    const officeScope = officeScopeWhere(permissions)
    const matching = await prisma.equipment.findMany({
      where: { id: { in: ids }, ...(officeScope ? { officeId: officeScope } : {}) },
      select: { id: true },
    })
    if (matching.length !== ids.length) return NextResponse.json({ error: 'One or more equipment records are unavailable' }, { status: 403 })

    if (data.mode === 'single') {
      await prisma.equipment.updateMany({
        where: { id: { in: ids } },
        data: { qrGeneratedAt: new Date() },
      })
    } else {
      await prisma.$transaction(async (tx) => {
        const group = await tx.equipmentQrGroup.create({
          data: { name: data.name, token: randomBytes(18).toString('base64url'), createdBy: permissions.userId },
        })
        await tx.equipment.updateMany({
          where: { id: { in: ids } },
          data: { qrGeneratedAt: new Date(), qrGroupId: group.id },
        })
      })
    }

    await createAuditLog({
      userId: permissions.userId,
      action: 'CREATE',
      entity: 'EquipmentQr',
      details: { qrMode: data.mode, equipmentIds: ids, groupName: data.mode === 'group' ? data.name : null },
    })
    return NextResponse.json({ success: true })
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: error.issues }, { status: 400 })
    const message = error instanceof Error ? error.message : 'Failed to generate QR code'
    return NextResponse.json({ error: message }, { status: 400 })
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const permissions = await requirePermissionKey('equipment.manage')
    const data = revokeSchema.parse(await request.json())
    if (data.mode === 'single') {
      return NextResponse.json({ error: 'Individual asset QR codes are automatic and cannot be revoked' }, { status: 400 })
    }

    const officeScope = officeScopeWhere(permissions)
    const group = await prisma.equipmentQrGroup.findUnique({
      where: { id: data.groupId },
      include: { equipment: { select: { id: true, officeId: true, assetTag: true } } },
    })
    if (!group) return NextResponse.json({ error: 'QR group not found' }, { status: 404 })
    const allowedOfficeIds = officeScope ? new Set(officeScope.in) : null
    if (allowedOfficeIds && group.equipment.some((item) => !allowedOfficeIds.has(item.officeId))) {
      return NextResponse.json({ error: 'One or more equipment records are unavailable' }, { status: 403 })
    }

    const equipmentIds = group.equipment.map((item) => item.id)
    await prisma.$transaction(async (tx) => {
      await tx.equipment.updateMany({
        where: { qrGroupId: group.id },
        data: { qrGroupId: null },
      })
      await tx.equipmentQrGroup.delete({ where: { id: group.id } })
    })
    await createAuditLog({
      userId: permissions.userId,
      action: 'DELETE',
      entity: 'EquipmentQr',
      entityId: group.id,
      details: { qrMode: 'group', equipmentIds, groupName: group.name },
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: error.issues }, { status: 400 })
    const message = error instanceof Error ? error.message : 'Failed to revoke QR code'
    return NextResponse.json({ error: message }, { status: 400 })
  }
}
