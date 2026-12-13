import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getCostSettings } from '@/lib/cost-settings-server'
import { createAuditLog } from '@/lib/audit'
import { requirePermissionKey, canManageLicenseCategory } from '@/lib/permissions'
import { createErrorResponse } from '@/lib/error-handler'
import {
  calculateExpirationDate,
  deriveLicenseStatus,
  parseOptionalDate,
  type LicensePeriod,
} from '@/lib/license-periods'
import { z } from 'zod'

const updateLicenseSchema = z.object({
  name: z.string().min(1).optional(),
  categoryId: z.string().optional(),
  productId: z.string().optional(),
  licenseType: z.enum(['KEY', 'SUBSCRIPTION']).optional(),
  period: z.enum(['PERMANENT', 'MONTHLY', 'QUARTERLY', 'ANNUAL', 'CUSTOM']).optional(),
  startDate: z.string().optional().nullable(),
  licenseKey: z.string().optional().nullable(),
  purchaseDate: z.string().optional().nullable(),
  expirationDate: z.string().optional().nullable(),
  status: z.enum(['ACTIVE', 'EXPIRED', 'RENEWAL_NEEDED']).default('ACTIVE'),
  assignedEmployeeIds: z.array(z.string()).optional(),
  unitCost: z.number().min(0).optional().nullable(),
  currency: z.string().max(8).optional().nullable(),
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

async function resolveProductForUpdate(
  data: z.infer<typeof updateLicenseSchema>,
  existing: { categoryId: string; name: string }
) {
  if (data.productId) {
    const product = await prisma.licenseProduct.findUnique({
      where: { id: data.productId },
      include: { category: true },
    })

    if (!product) {
      throw new Error('Product not found')
    }

    return product
  }

  const categoryId = data.categoryId || existing.categoryId
  const name = data.name || existing.name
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
    create: { categoryId, name },
    include: { category: true },
  })
}

function buildDates(
  data: z.infer<typeof updateLicenseSchema>,
  existing: { period: string; startDate: Date | null; purchaseDate: Date | null; expirationDate: Date | null }
) {
  const period = (data.period || existing.period || 'PERMANENT') as LicensePeriod
  const purchaseDate = data.purchaseDate !== undefined ? parseOptionalDate(data.purchaseDate) : existing.purchaseDate
  const startDate = parseOptionalDate(data.startDate) || purchaseDate || existing.startDate || new Date()
  const customExpirationDate = data.expirationDate !== undefined ? parseOptionalDate(data.expirationDate) : existing.expirationDate
  const expirationDate = calculateExpirationDate(period, startDate, customExpirationDate)

  if (period === 'CUSTOM' && !expirationDate) {
    throw new Error('Custom period requires an expiration date')
  }

  return {
    period,
    purchaseDate,
    startDate,
    expirationDate,
    status: deriveLicenseStatus(expirationDate, data.status),
  }
}

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params
  try {
    const permissions = await requirePermissionKey('licenses.view')
    const license = await prisma.license.findUnique({
      where: { id: params.id },
      include: licenseInclude,
    })

    if (!license) {
      return createErrorResponse('License not found', 404)
    }

    const canView = await canManageLicenseCategory(permissions, license.categoryId)
    if (!canView) {
      return createErrorResponse('Forbidden: No permission for this category', 403)
    }

    return NextResponse.json(license)
  } catch (error: any) {
    return createErrorResponse(error, 500)
  }
}

export async function PUT(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params
  try {
    const permissions = await requirePermissionKey('licenses.manage')
    const body = await req.json()
    const data = updateLicenseSchema.parse(body)
    const costSettings = await getCostSettings()

    const existing = await prisma.license.findUnique({
      where: { id: params.id },
    })

    if (!existing) {
      return createErrorResponse('License not found', 404)
    }

    const canManageExisting = await canManageLicenseCategory(permissions, existing.categoryId)
    if (!canManageExisting) {
      return createErrorResponse('Forbidden: No permission for this category', 403)
    }

    if (data.categoryId && data.categoryId !== existing.categoryId) {
      const canManageTarget = await canManageLicenseCategory(permissions, data.categoryId)
      if (!canManageTarget) {
        return createErrorResponse('Forbidden: No permission for this category', 403)
      }
    }

    const product = await resolveProductForUpdate(data, existing)

    const canManageProduct = await canManageLicenseCategory(permissions, product.categoryId)
    if (!canManageProduct) {
      return createErrorResponse('Forbidden: No permission for this category', 403)
    }

    const dates = buildDates(data, existing)
    const license = await prisma.license.update({
      where: { id: params.id },
      data: {
        name: product.name,
        categoryId: product.categoryId,
        productId: product.id,
        licenseType: data.licenseType || existing.licenseType,
        period: dates.period,
        startDate: dates.startDate,
        licenseKey: data.licenseKey || null,
        purchaseDate: dates.purchaseDate,
        expirationDate: dates.expirationDate,
        status: dates.status,
        unitCost: data.unitCost === undefined ? existing.unitCost : data.unitCost,
        currency: data.unitCost === null ? null : (data.unitCost === undefined ? existing.currency : costSettings.currency),
      },
    })

    if (data.assignedEmployeeIds !== undefined) {
      await prisma.licenseAssignment.deleteMany({
        where: { licenseId: license.id },
      })

      if (data.assignedEmployeeIds.length > 0) {
        await prisma.licenseAssignment.createMany({
          data: data.assignedEmployeeIds.map((employeeId) => ({
            licenseId: license.id,
            employeeId,
            assignedById: permissions.userId,
          })),
          skipDuplicates: true,
        })
      }
    }

    const licenseWithAssignments = await prisma.license.findUnique({
      where: { id: license.id },
      include: licenseInclude,
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'License',
      entityId: license.id,
      details: {
        licenseName: license.name,
        productName: license.name,
        licenseKey: license.licenseKey,
        status: license.status,
        oldStatus: existing.status,
        startDate: license.startDate,
        oldStartDate: existing.startDate,
        expirationDate: license.expirationDate,
        oldExpirationDate: existing.expirationDate,
        unitCost: license.unitCost,
        oldUnitCost: existing.unitCost,
        currency: license.currency,
        categoryId: license.categoryId,
        productId: license.productId,
      },
    })

    return NextResponse.json(licenseWithAssignments)
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Validation error', errors: error.errors }, { status: 400 })
    }
    if (error.message === 'Product not found' || error.message === 'Category not found') {
      return createErrorResponse(error.message, 404)
    }
    if (error.message === 'Custom period requires an expiration date') {
      return createErrorResponse(error.message, 400)
    }
    return createErrorResponse(error, 500)
  }
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params
  try {
    const permissions = await requirePermissionKey('licenses.manage')
    const license = await prisma.license.findUnique({
      where: { id: params.id },
      include: {
        category: true,
        product: true,
        assignedEmployees: { select: { id: true } },
      },
    })

    if (!license) {
      return createErrorResponse('License not found', 404)
    }

    const canManage = await canManageLicenseCategory(permissions, license.categoryId)
    if (!canManage) {
      return createErrorResponse('Forbidden: No permission for this category', 403)
    }
    if (license.assignedEmployees.length > 0) return NextResponse.json({ error: 'Unassign this license before deleting it.' }, { status: 400 })

    await prisma.license.delete({
      where: { id: params.id },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'DELETE',
      entity: 'License',
      entityId: params.id,
      details: {
        licenseName: license.name,
        productName: license.product?.name,
        categoryId: license.categoryId,
      },
    })

    return NextResponse.json({ success: true })
  } catch (error: any) {
    return createErrorResponse(error, 500)
  }
}
