import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createAuditLog, type AuditEntity } from '@/lib/audit'
import { prisma } from '@/lib/prisma'
import { requireAuth, requirePermissionKey } from '@/lib/permissions'
import { defaultCategoryIconKey, normalizeCategoryIconPayload } from '@/lib/category-icons'
import { sanitizeCategorySvg } from '@/lib/svg-sanitizer'

const categorySchema = z.object({
  name: z.string().min(1).max(255),
  iconType: z.enum(['POOL', 'CUSTOM_SVG']).optional().default('POOL'),
  iconKey: z.string().optional().nullable(),
  iconSvg: z.string().optional().nullable(),
})

function parseCategoryPayload(body: unknown) {
  const data = categorySchema.parse(body)
  const normalized = normalizeCategoryIconPayload(data, data.name)
  return {
    name: data.name.trim(),
    iconType: normalized.iconType,
    iconKey: normalized.iconType === 'POOL' ? normalized.iconKey || defaultCategoryIconKey(data.name) : null,
    iconSvg: normalized.iconType === 'CUSTOM_SVG' ? sanitizeCategorySvg(data.iconSvg) : null,
  }
}

function categoryErrorStatus(error: unknown): number {
  const message = error instanceof Error ? error.message : String(error)
  if (message.includes('Unauthorized')) return 401
  if (message.startsWith('Forbidden')) return 403
  return 400
}

type CategoryRouteConfig = {
  modelKey: 'accessoryCategory' | 'consumableCategory' | 'componentCategory'
  relationCountKey: 'accessories' | 'consumables' | 'components'
  auditEntity: AuditEntity
}

function model(config: CategoryRouteConfig) {
  return (prisma as any)[config.modelKey]
}

export function categoryCollectionHandlers(config: CategoryRouteConfig) {
  return {
    GET: async () => {
      await requireAuth()
      const categories = await model(config).findMany({
        include: {
          _count: { select: { [config.relationCountKey]: true } },
        },
        orderBy: { name: 'asc' },
      })
      return NextResponse.json(categories)
    },

    POST: async (req: NextRequest) => {
      try {
        const permissions = await requirePermissionKey('manage.equipmentTypes')
        const data = parseCategoryPayload(await req.json())
        const category = await model(config).create({ data })

        await createAuditLog({
          userId: permissions.userId,
          action: 'CREATE',
          entity: config.auditEntity,
          entityId: category.id,
          details: { name: category.name, iconType: category.iconType, iconKey: category.iconKey },
        })

        return NextResponse.json(category, { status: 201 })
      } catch (error) {
        if (error instanceof z.ZodError) {
          return NextResponse.json({ error: 'Validation error', errors: error.errors }, { status: 400 })
        }
        return NextResponse.json(
          { error: error instanceof Error ? error.message : 'Failed to save category' },
          { status: categoryErrorStatus(error) },
        )
      }
    },
  }
}

export function categoryItemHandlers(config: CategoryRouteConfig) {
  return {
    PUT: async (req: NextRequest, props: { params: Promise<{ id: string }> }) => {
      const params = await props.params
      try {
        const permissions = await requirePermissionKey('manage.equipmentTypes')
        const data = parseCategoryPayload(await req.json())
        const existing = await model(config).findUnique({ where: { id: params.id } })
        if (!existing) {
          return NextResponse.json({ error: 'Category not found' }, { status: 404 })
        }

        const duplicate = await model(config).findFirst({
          where: { name: data.name, id: { not: params.id } },
          select: { id: true },
        })
        if (duplicate) {
          return NextResponse.json({ error: 'Category name already exists' }, { status: 400 })
        }

        const category = await model(config).update({ where: { id: params.id }, data })
        await createAuditLog({
          userId: permissions.userId,
          action: 'UPDATE',
          entity: config.auditEntity,
          entityId: category.id,
          details: { previousName: existing.name, name: category.name, iconType: category.iconType, iconKey: category.iconKey },
        })

        return NextResponse.json(category)
      } catch (error) {
        if (error instanceof z.ZodError) {
          return NextResponse.json({ error: 'Validation error', errors: error.errors }, { status: 400 })
        }
        return NextResponse.json(
          { error: error instanceof Error ? error.message : 'Failed to update category' },
          { status: categoryErrorStatus(error) },
        )
      }
    },

    DELETE: async (_req: NextRequest, props: { params: Promise<{ id: string }> }) => {
      const params = await props.params
      try {
        const permissions = await requirePermissionKey('manage.equipmentTypes')
        const existing = await model(config).findUnique({
          where: { id: params.id },
          include: { _count: { select: { [config.relationCountKey]: true } } },
        })
        if (!existing) {
          return NextResponse.json({ error: 'Category not found' }, { status: 404 })
        }

        if (existing._count?.[config.relationCountKey] > 0) {
          return NextResponse.json({ error: 'Cannot delete category that is in use.' }, { status: 400 })
        }

        await model(config).delete({ where: { id: params.id } })
        await createAuditLog({
          userId: permissions.userId,
          action: 'DELETE',
          entity: config.auditEntity,
          entityId: params.id,
          details: { name: existing.name },
        })

        return NextResponse.json({ success: true })
      } catch (error) {
        return NextResponse.json(
          { error: error instanceof Error ? error.message : 'Failed to delete category' },
          { status: categoryErrorStatus(error) },
        )
      }
    },
  }
}
