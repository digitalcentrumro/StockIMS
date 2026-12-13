import { NextRequest, NextResponse } from 'next/server'
import { officeScopeWhere, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createErrorResponse } from '@/lib/error-handler'

export const dynamic = 'force-dynamic'


export async function GET(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('onboarding.manage')
    const officeScope = officeScopeWhere(permissions)
    
    const jobTitle = req.nextUrl.searchParams.get('jobTitle')
    
    if (!jobTitle || jobTitle.trim() === '') {
      return NextResponse.json({ equipment: [], licenses: [] })
    }

    const normalizedJobTitle = jobTitle.trim()
    const employees = await prisma.employee.findMany({
      where: {
        ...(officeScope ? { officeId: officeScope } : {}),
        endDate: null, // Only active employees
        jobTitle: {
          equals: normalizedJobTitle,
          mode: 'insensitive',
        },
      },
      include: {
        equipmentAssignments: {
          include: {
            equipment: {
              include: {
                equipmentType: {
                  include: {
                    equipmentCategory: true,
                  },
                },
              },
            },
          },
        },
        licenseAssignments: {
          include: {
            license: true,
          },
        },
      },
    })

    if (employees.length === 0) {
      return NextResponse.json({ equipment: [], licenses: [] })
    }

    // Aggregate equipment by type
    const equipmentCounts: Record<string, {
      equipmentType: string
      count: number
      specs: Set<string>
      category: string
      employeeIds: Set<string>
    }> = {}

    employees.forEach(employee => {
      employee.equipmentAssignments.forEach(assignment => {
        const typeName = assignment.equipment.equipmentType.name
        const categoryName =
          assignment.equipment.equipmentType.equipmentCategory?.name ||
          assignment.equipment.equipmentType.category ||
          'Other'
        if (!equipmentCounts[typeName]) {
          equipmentCounts[typeName] = {
            equipmentType: typeName,
            count: 0,
            specs: new Set<string>(),
            category: categoryName,
            employeeIds: new Set<string>(),
          }
        }
        equipmentCounts[typeName].count++
        equipmentCounts[typeName].employeeIds.add(employee.id)
        
        // Collect specs for this equipment
        const specs = [
          assignment.equipment.customCpu || assignment.equipment.cpu,
          assignment.equipment.customRam || assignment.equipment.ram,
          assignment.equipment.customStorage || assignment.equipment.storage,
          assignment.equipment.customGpu || assignment.equipment.gpu,
        ].filter(Boolean).join(' / ')
        
        if (specs) {
          equipmentCounts[typeName].specs.add(specs)
        }
      })
    })

    // Convert to array and sort by frequency
    const equipmentSuggestions = Object.values(equipmentCounts)
      .map(item => ({
        equipmentType: item.equipmentType,
        count: item.count,
        specs: item.specs.values().next().value || undefined, // Use first seen specs
        category: item.category,
        usedBy: item.employeeIds.size,
      }))
      .sort((a, b) => b.usedBy - a.usedBy)
      .slice(0, 10) // Top 10

    // Aggregate licenses
    const licenseCounts: Record<string, number> = {}

    employees.forEach(employee => {
      employee.licenseAssignments.forEach(assignment => {
        const licenseName = assignment.license.name
        licenseCounts[licenseName] = (licenseCounts[licenseName] || 0) + 1
      })
    })

    // Convert to array and sort by frequency
    const licenseSuggestions = Object.entries(licenseCounts)
      .map(([licenseName, count]) => ({ licenseName, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10) // Top 10
      .map(item => ({ licenseName: item.licenseName }))

    return NextResponse.json({
      equipment: equipmentSuggestions,
      licenses: licenseSuggestions,
    })
  } catch (error: any) {
    console.error('Error fetching equipment suggestions:', error)
    return createErrorResponse(error, 500)
  }
}
