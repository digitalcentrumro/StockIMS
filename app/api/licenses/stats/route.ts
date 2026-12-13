import { NextRequest, NextResponse } from 'next/server'
import { getUserLicenseCategoryPermissions, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { getClientIp, checkRateLimit } from '@/lib/security'
import { createErrorResponse } from '@/lib/error-handler'
import { isLicenseExpired, isLicenseInStock } from '@/lib/license-availability'

export const dynamic = 'force-dynamic'


export async function GET(req: NextRequest) {
  try {
    // Rate limiting
    const ip = getClientIp(req)
    const rateLimit = checkRateLimit(`licenses-stats:${ip}`, 300, 60000)
    
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: 'Too many requests. Please try again later.' },
        { 
          status: 429,
          headers: {
            'Retry-After': String(Math.ceil((rateLimit.resetTime - Date.now()) / 1000)),
          }
        }
      )
    }

    const permissions = await requirePermissionKey('licenses.view')
    const categoryIds = await getUserLicenseCategoryPermissions(permissions.userId)

    // Get all licenses with their assignments
    const allLicenses = await prisma.license.findMany({
      where: {
        categoryId: { in: categoryIds },
      },
      include: {
        assignedEmployees: true,
      },
    })

    // Calculate statistics
    const assigned = allLicenses.reduce((sum, license) => sum + license.assignedEmployees.length, 0) // Total number of assignments
    const inStock = allLicenses.filter((license) => isLicenseInStock(license)).length // Usable license records with no assignments
    const expired = allLicenses.filter((license) => isLicenseExpired(license)).length // Expired licenses
    
    const total = allLicenses.length

    const stats = {
      total,
      inStock,
      assigned,
      expired,
    }

    const response = NextResponse.json(stats)
    response.headers.set('X-RateLimit-Limit', '60')
    response.headers.set('X-RateLimit-Remaining', String(rateLimit.remaining))
    response.headers.set('X-RateLimit-Reset', String(rateLimit.resetTime))
    return response
  } catch (error: any) {
    console.error('Error fetching license statistics:', error)
    return createErrorResponse(error, 403)
  }
}
