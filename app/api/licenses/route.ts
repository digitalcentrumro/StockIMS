import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getCostSettings } from '@/lib/cost-settings-server'
import { createAuditLog } from '@/lib/audit'
import {
  canManageLicenseCategory,
  getUserLicenseCategoryPermissions,
  isOwner,
  requirePermissionKey,
} from '@/lib/permissions'
import { createErrorResponse } from '@/lib/error-handler'
import { createLicenseAlertNotifications, createNotificationsForAllUsers, createNotificationsForTrackingUsers } from '@/lib/notifications'
import {
  calculateExpirationDate,
  deriveLicenseStatus,
  parseOptionalDate,
  type LicensePeriod,
  type LicenseType,
} from '@/lib/license-periods'
import { z } from 'zod'

const statusSchema = z.enum(['ACTIVE', 'EXPIRED', 'RENEWAL_NEEDED']).default('ACTIVE')
const smartLicenseSchema = z.object({
  productId: z.string().min(1),
  licenseType: z.enum(['KEY', 'SUBSCRIPTION']).default('KEY'),
  period: z.enum(['PERMANENT', 'MONTHLY', 'QUARTERLY', 'ANNUAL', 'CUSTOM']).default('PERMANENT'),
  keys: z.array(z.string()).optional(),
  licenseKey: z.string().optional().nullable(),
  quantity: z.number().int().min(1).max(5000).optional(),
  purchaseDate: z.string().optional().nullable(),
  startDate: z.string().optional().nullable(),
  expirationDate: z.string().optional().nullable(),
  status: statusSchema,
  assignedEmployeeIds: z.array(z.string()).optional(),
  unitCost: z.number().min(0).optional().nullable(),
  currency: z.string().max(8).optional().nullable(),
})

const legacyCreateLicenseSchema = z.object({
  name: z.string().min(1),
  categoryId: z.string(),
  licenseKey: z.string().optional().nullable(),
  purchaseDate: z.string().optional().nullable(),
  expirationDate: z.string().optional().nullable(),
  status: statusSchema,
  assignedEmployeeIds: z.array(z.string()).optional(),
})

const legacyBulkLicensesSchema = z.object({
  licenses: z.array(z.object({
    name: z.string().min(1),
    licenseKey: z.string().optional().nullable(),
  })),
  sharedFields: z.object({
    categoryId: z.string(),
    purchaseDate: z.string().optional().nullable(),
    expirationDate: z.string().optional().nullable(),
    status: statusSchema,
    assignedEmployeeIds: z.array(z.string()).optional(),
  }),
})

const getLicensesQuerySchema = z.object({
  page: z.string().optional().transform((val) => val ? parseInt(val, 10) : 1),
  limit: z.string().optional().transform((val) => val ? parseInt(val, 10) : 50),
  categoryId: z.string().optional(),
  productId: z.string().optional(),
  status: z.enum(['ACTIVE', 'EXPIRED', 'RENEWAL_NEEDED']).optional(),
  all: z.string().optional().transform((val) => val === 'true'),
})

const licenseInclude = {
  category: true,
  product: true,
  assignedEmployees: {
    include: {
      employee: true,
    },
  },
}

async function ensureCanManageCategory(permissions: Awaited<ReturnType<typeof requirePermissionKey>>, categoryId: string) {
  if (isOwner(permissions)) {
    return
  }

  const canManage = await canManageLicenseCategory(permissions, categoryId)
  if (!canManage) {
    throw new Error('Forbidden: No permission for this category')
  }
}

async function getOrCreateLegacyProduct(categoryId: string, name: string) {
  const category = await prisma.licenseCategory.findUnique({
    where: { id: categoryId },
  })

  if (!category) {
    throw new Error('Category not found')
  }

  return prisma.licenseProduct.upsert({
    where: {
      categoryId_name: {
        categoryId,
        name,
      },
    },
    update: {},
    create: {
      categoryId,
      name,
    },
    include: { category: true },
  })
}

function buildLicenseDates(input: {
  period: LicensePeriod
  purchaseDate?: string | null
  startDate?: string | null
  expirationDate?: string | null
  status?: string | null
}) {
  const purchaseDate = parseOptionalDate(input.purchaseDate)
  const startDate = parseOptionalDate(input.startDate) || purchaseDate || new Date()
  const customExpirationDate = parseOptionalDate(input.expirationDate)
  const expirationDate = calculateExpirationDate(input.period, startDate, customExpirationDate)

  if (input.period === 'CUSTOM' && !expirationDate) {
    throw new Error('Custom period requires an expiration date')
  }

  return {
    purchaseDate,
    startDate,
    expirationDate,
    status: deriveLicenseStatus(expirationDate, input.status),
  }
}

function normalizeKeys(input: { licenseType: LicenseType; keys?: string[]; licenseKey?: string | null }) {
  if (input.licenseType !== 'KEY') {
    return []
  }

  const keys = (input.keys || []).flatMap((key) => {
    const trimmedKey = key.trim()
    return trimmedKey ? [trimmedKey] : []
  })

  if (input.licenseKey?.trim()) {
    keys.push(input.licenseKey.trim())
  }

  return Array.from(new Set(keys))
}

async function assignEmployeesToLicenses(licenseIds: string[], employeeIds?: string[], assignedById?: string) {
  if (!employeeIds?.length) {
    return
  }

  await prisma.licenseAssignment.createMany({
    data: licenseIds.flatMap((licenseId) =>
      employeeIds.map((employeeId) => ({ licenseId, employeeId, assignedById }))
    ),
    skipDuplicates: true,
  })
}

export async function GET(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('licenses.view')

    const searchParams = req.nextUrl.searchParams
    const validatedQuery = getLicensesQuerySchema.parse({
      page: searchParams.get('page') || '1',
      limit: searchParams.get('limit') || '50',
      categoryId: searchParams.get('categoryId') || undefined,
      productId: searchParams.get('productId') || undefined,
      status: searchParams.get('status') || undefined,
      all: searchParams.get('all') || undefined,
    })

    const returnAll = validatedQuery.all === true
    const page = Math.max(1, validatedQuery.page)
    const limit = Math.min(200, Math.max(1, validatedQuery.limit))
    const skip = (page - 1) * limit
    const categoryIds = await getUserLicenseCategoryPermissions(permissions.userId)
    const where: any = { categoryId: { in: categoryIds } }

    if (validatedQuery.categoryId) {
      if (!categoryIds.includes(validatedQuery.categoryId)) {
        return createErrorResponse('Forbidden', 403)
      }
      where.categoryId = validatedQuery.categoryId
    }
    if (validatedQuery.productId) where.productId = validatedQuery.productId
    if (validatedQuery.status) where.status = validatedQuery.status

    const [licenses, total] = await Promise.all([
      prisma.license.findMany({
        where,
        include: licenseInclude,
        orderBy: [{ category: { name: 'asc' } }, { product: { name: 'asc' } }, { createdAt: 'desc' }],
        ...(returnAll ? {} : { skip, take: limit }),
      }),
      prisma.license.count({ where }),
    ])

    return NextResponse.json({
      licenses,
      pagination: {
        page: returnAll ? 1 : page,
        limit: returnAll ? total : limit,
        total,
        totalPages: returnAll ? 1 : Math.ceil(total / limit),
        hasMore: returnAll ? false : page * limit < total,
      },
    })
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid query parameters', errors: error.errors }, { status: 400 })
    }
    return createErrorResponse(error, 500)
  }
}

export async function POST(req: NextRequest) {
  try {
    const [permissions, body] = await Promise.all([
      requirePermissionKey('licenses.manage'),
      req.json(),
    ])

    const costSettings = await getCostSettings()
    let createdLicenseIds: string[] = []
    let productName = ''
    let categoryName = ''

    if (body.productId) {
      const data = smartLicenseSchema.parse(body)
      const product = await prisma.licenseProduct.findUnique({
        where: { id: data.productId },
        include: { category: true },
      })

      if (!product) {
        return createErrorResponse('Product not found', 404)
      }

      await ensureCanManageCategory(permissions, product.categoryId)

      const dates = buildLicenseDates({
        period: data.period,
        purchaseDate: data.purchaseDate,
        startDate: data.startDate,
        expirationDate: data.expirationDate,
        status: data.status,
      })
      const keys = normalizeKeys({ licenseType: data.licenseType, keys: data.keys, licenseKey: data.licenseKey })
      const quantity = data.licenseType === 'SUBSCRIPTION' ? data.quantity || 1 : keys.length

      if (data.licenseType === 'KEY' && keys.length === 0) {
        return NextResponse.json({ error: 'Key-based licenses require at least one key' }, { status: 400 })
      }

      const createdLicenses = await prisma.$transaction(
        Array.from({ length: quantity }).map((_, index) =>
          prisma.license.create({
            data: {
              name: product.name,
              categoryId: product.categoryId,
              productId: product.id,
              licenseType: data.licenseType,
              period: data.period,
              startDate: dates.startDate,
              licenseKey: data.licenseType === 'KEY' ? keys[index] : null,
              purchaseDate: dates.purchaseDate,
              expirationDate: dates.expirationDate,
              status: dates.status,
              unitCost: data.unitCost ?? null,
              currency: data.unitCost == null ? null : costSettings.currency,
            },
          })
        )
      )

      createdLicenseIds = createdLicenses.map((license) => license.id)
      productName = product.name
      categoryName = product.category.name
      await assignEmployeesToLicenses(createdLicenseIds, data.assignedEmployeeIds, permissions.userId)
    } else if (body.licenses && Array.isArray(body.licenses)) {
      const data = legacyBulkLicensesSchema.parse(body)
      await ensureCanManageCategory(permissions, data.sharedFields.categoryId)

      const uniqueProductNames = Array.from(new Set(data.licenses.map((license) => license.name)))
      const products = await Promise.all(
        uniqueProductNames.map((name) => getOrCreateLegacyProduct(data.sharedFields.categoryId, name))
      )
      const productsByName = new Map(products.map((product) => [product.name, product]))
      const createOperations = data.licenses.map((license) => {
        const product = productsByName.get(license.name)
        if (!product) {
          throw new Error(`Product not found for license "${license.name}"`)
        }
        const dates = buildLicenseDates({
          period: 'PERMANENT',
          purchaseDate: data.sharedFields.purchaseDate,
          expirationDate: data.sharedFields.expirationDate,
          status: data.sharedFields.status,
        })
        return prisma.license.create({
          data: {
            name: product.name,
            categoryId: product.categoryId,
            productId: product.id,
            licenseType: license.licenseKey ? 'KEY' : 'SUBSCRIPTION',
            period: 'PERMANENT',
            startDate: dates.startDate,
            licenseKey: license.licenseKey || null,
            purchaseDate: dates.purchaseDate,
            expirationDate: dates.expirationDate,
            status: dates.status,
          },
        })
      })

      const createdLicenses = await prisma.$transaction(createOperations)

      createdLicenseIds = createdLicenses.map((license) => license.id)
      productName = data.licenses[0]?.name || 'Licenses'
      const category = await prisma.licenseCategory.findUnique({ where: { id: data.sharedFields.categoryId } })
      categoryName = category?.name || 'Unknown category'
      await assignEmployeesToLicenses(createdLicenseIds, data.sharedFields.assignedEmployeeIds, permissions.userId)
    } else {
      const data = legacyCreateLicenseSchema.parse(body)
      await ensureCanManageCategory(permissions, data.categoryId)
      const product = await getOrCreateLegacyProduct(data.categoryId, data.name)
      const dates = buildLicenseDates({
        period: 'PERMANENT',
        purchaseDate: data.purchaseDate,
        expirationDate: data.expirationDate,
        status: data.status,
      })

      const license = await prisma.license.create({
        data: {
          name: product.name,
          categoryId: product.categoryId,
          productId: product.id,
          licenseType: data.licenseKey ? 'KEY' : 'SUBSCRIPTION',
          period: 'PERMANENT',
          startDate: dates.startDate,
          licenseKey: data.licenseKey || null,
          purchaseDate: dates.purchaseDate,
          expirationDate: dates.expirationDate,
          status: dates.status,
        },
      })

      createdLicenseIds = [license.id]
      productName = product.name
      categoryName = product.category.name
      await assignEmployeesToLicenses(createdLicenseIds, data.assignedEmployeeIds, permissions.userId)
    }

    const [licensesWithAssignments, user] = await Promise.all([
      prisma.license.findMany({
        where: { id: { in: createdLicenseIds } },
        include: licenseInclude,
      }),
      prisma.user.findUnique({
        where: { id: permissions.userId },
        select: { name: true, username: true },
      }),
      createAuditLog({
        userId: permissions.userId,
        action: 'CREATE',
        entity: 'License',
        entityId: createdLicenseIds[0],
        details: {
          count: createdLicenseIds.length,
          productName,
          categoryName,
          bulk: createdLicenseIds.length > 1,
        },
      }),
    ])

    const userName = user?.name || user?.username || 'Unknown User'
    await createNotificationsForAllUsers({
      type: 'LICENSE_ADDED',
      title: createdLicenseIds.length > 1 ? 'New Licenses Added' : 'New License Added',
      message: `${createdLicenseIds.length} ${productName} license${createdLicenseIds.length === 1 ? '' : 's'} in ${categoryName} added by ${userName}`,
      entity: 'License',
      entityId: createdLicenseIds[0],
    })

    const assignmentNotifications = licensesWithAssignments.flatMap((license) =>
      license.assignedEmployees.map((assignment) => ([
        createLicenseAlertNotifications({
          event: 'assigned',
          licenseId: license.id,
          title: 'License assigned',
          message: `${license.product?.name || license.name} was assigned to ${assignment.employee.name} by ${userName}.`,
          actorUserId: permissions.userId,
          actorName: userName,
          employeeId: assignment.employeeId,
          employeeOfficeId: assignment.employee.officeId,
          metadata: {
            licenseName: license.product?.name || license.name,
            employeeName: assignment.employee.name,
          },
        }),
        createNotificationsForTrackingUsers(assignment.employeeId, {
          type: 'LICENSE_ASSIGNED',
          title: 'License assigned',
          message: `${license.product?.name || license.name} was assigned to ${assignment.employee.name} by ${userName}.`,
          entity: 'License',
          entityId: license.id,
          actorUserId: permissions.userId,
          actorName: userName,
          metadata: {
            licenseName: license.product?.name || license.name,
            employeeName: assignment.employee.name,
          },
        }),
      ])),
    ).flat()
    if (assignmentNotifications.length > 0) {
      await Promise.all(assignmentNotifications)
    }

    return NextResponse.json(
      createdLicenseIds.length === 1 ? licensesWithAssignments[0] : licensesWithAssignments,
      { status: 201 }
    )
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Validation error', errors: error.errors }, { status: 400 })
    }
    if (typeof error.message === 'string' && error.message.startsWith('Forbidden')) {
      return createErrorResponse(error.message, 403)
    }
    if (error.message === 'Category not found' || error.message === 'Custom period requires an expiration date') {
      return createErrorResponse(error.message, 400)
    }
    return createErrorResponse(error, 500)
  }
}
