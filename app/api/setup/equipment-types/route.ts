import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'
import { enforceSetupSession } from '@/lib/setup-session'
import { DEFAULT_EQUIPMENT_CATEGORIES } from '@/lib/default-equipment-categories'

const equipmentTypesSchema = z.object({
  equipmentTypes: z.array(z.string()).optional().default([]),
})

const DEFAULT_EQUIPMENT_TYPES: Record<string, { category: string; assignmentType: 'EMPLOYEE' | 'OFFICE' }> = {
  'Lenovo E14': { category: 'Laptops', assignmentType: 'EMPLOYEE' },
  'Lenovo E16': { category: 'Laptops', assignmentType: 'EMPLOYEE' },
  'MacBook Pro 14"': { category: 'Laptops', assignmentType: 'EMPLOYEE' },
  'MacBook Pro 16"': { category: 'Laptops', assignmentType: 'EMPLOYEE' },
  'MacBook Air 13"': { category: 'Laptops', assignmentType: 'EMPLOYEE' },
  'MacBook Air 14"': { category: 'Laptops', assignmentType: 'EMPLOYEE' },
  'iPhone 16e': { category: 'Phones', assignmentType: 'EMPLOYEE' },
  'iPhone SE 3': { category: 'Phones', assignmentType: 'EMPLOYEE' },
  'iPhone SE 2': { category: 'Phones', assignmentType: 'EMPLOYEE' },
  'DELL 24" - P2425HE': { category: 'Monitors', assignmentType: 'EMPLOYEE' },
  'DELL 27" - P2725HE': { category: 'Monitors', assignmentType: 'EMPLOYEE' },
  'Custom Workstation': { category: 'Workstations', assignmentType: 'EMPLOYEE' },
}

// Migration map: old category names -> new category names
const categoryMigrationMap: Record<string, string> = {
  'Laptop': 'Laptops',
  'Phone': 'Phones',
  'Monitor': 'Monitors',
  'Workstation': 'Workstations',
  'Scanners & Printers': 'Printers & Scanners',
  'Audio/Video': 'Audio / Video',
}

export async function POST(req: NextRequest) {
  const setupAccess = await enforceSetupSession(req)
  if (setupAccess) return setupAccess

  try {
    const body = await req.json()
    const validated = equipmentTypesSchema.parse(body)

    if (validated.equipmentTypes.length === 0) {
      return NextResponse.json({ success: true, count: 0 })
    }

    // First, migrate old category names to new ones in equipment types
    for (const [oldName, newName] of Object.entries(categoryMigrationMap)) {
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Category migration is intentionally ordered to avoid old/new name conflicts.
      const oldCategory = await prisma.equipmentCategory.findUnique({
        where: { name: oldName },
      })
      const newCategory = await prisma.equipmentCategory.findUnique({
        where: { name: newName },
      })

      if (oldCategory && !newCategory) {
        // Rename the old category to the new name
        await prisma.equipmentCategory.update({
          where: { id: oldCategory.id },
          data: { name: newName },
        })
        console.log(`[SETUP] Migrated category: ${oldName} -> ${newName}`)
      } else if (oldCategory && newCategory) {
        // Both exist - migrate equipment types to new category, then delete old
        await prisma.equipmentType.updateMany({
          where: {
            OR: [
              { category: oldName },
              { categoryId: oldCategory.id },
            ],
          },
          data: {
            category: newName,
            categoryId: newCategory.id,
          },
        })
        // Delete old category if no equipment types use it
        const remainingTypes = await prisma.equipmentType.count({
          where: {
            OR: [
              { category: oldName },
              { categoryId: oldCategory.id },
            ],
          },
        })
        if (remainingTypes === 0) {
          await prisma.equipmentCategory.delete({
            where: { id: oldCategory.id },
          })
          console.log(`[SETUP] Migrated and deleted old category: ${oldName}`)
        }
      }
    }

    // Create all required equipment categories
    const categoryMap = new Map<string, string>() // category name -> category id
    
    const defaultCategories = await Promise.all(
      DEFAULT_EQUIPMENT_CATEGORIES.map(async (defaultCategory) => {
        const category = await prisma.equipmentCategory.upsert({
          where: { name: defaultCategory.name },
          update: defaultCategory,
          create: defaultCategory,
        })
        return [defaultCategory.name, category.id] as const
      })
    )
    for (const [categoryName, categoryId] of defaultCategories) {
      categoryMap.set(categoryName, categoryId)
    }

    // Ensure all equipment types have categoryId set
    await Promise.all(
      Array.from(categoryMap.entries()).map(([categoryName, categoryId]) =>
        prisma.equipmentType.updateMany({
          where: { category: categoryName },
          data: { categoryId },
        })
      )
    )

    // Delete old categories that are no longer needed (migrate equipment types first)
    const allCategories = await prisma.equipmentCategory.findMany()
    const validCategoryNames = new Set(DEFAULT_EQUIPMENT_CATEGORIES.map((category) => category.name))
    
    for (const oldCategory of allCategories) {
      if (!validCategoryNames.has(oldCategory.name)) {
        // Check if any equipment types use this category
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Each old category is checked before delete to avoid removing categories still in use.
        const typesUsingCategory = await prisma.equipmentType.count({
          where: {
            OR: [
              { category: oldCategory.name },
              { categoryId: oldCategory.id },
            ],
          },
        })

        if (typesUsingCategory === 0) {
          // Safe to delete - no equipment types using it
          await prisma.equipmentCategory.delete({
            where: { id: oldCategory.id },
          })
          console.log(`[SETUP] Deleted unused category: ${oldCategory.name}`)
        } else {
          console.log(`[SETUP] Warning: Category ${oldCategory.name} is still in use by ${typesUsingCategory} equipment type(s)`)
        }
      }
    }

    // Create equipment types with proper categoryId references
    const created = await Promise.all(
      validated.equipmentTypes.map(async (name) => {
        const typeData = DEFAULT_EQUIPMENT_TYPES[name]
        if (!typeData) {
          throw new Error(`Unknown equipment type: ${name}`)
        }

        const categoryId = categoryMap.get(typeData.category)
        if (!categoryId) {
          throw new Error(`Category not found: ${typeData.category}`)
        }

        // Find first equipment type with this name (since name is no longer unique)
        const existing = await prisma.equipmentType.findFirst({
          where: { name },
        })
        
        if (existing) {
          return prisma.equipmentType.update({
            where: { id: existing.id },
            data: {
              category: typeData.category, // Keep legacy field for backward compatibility
              categoryId: categoryId, // Set the new categoryId field
            },
          })
        } else {
          return prisma.equipmentType.create({
            data: {
              name,
              category: typeData.category, // Legacy field
              categoryId: categoryId, // New field with proper reference
              isCustom: name === 'Custom Workstation',
            },
          })
        }
      })
    )

    return NextResponse.json({
      success: true,
      count: created.length,
    })
  } catch (error: any) {
    console.error('Failed to create equipment types:', error)
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid input data' }, { status: 400 })
    }
    return NextResponse.json({ error: error.message || 'Failed to create equipment types' }, { status: 500 })
  }
}
