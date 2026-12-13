import { NextResponse } from 'next/server'
import { requirePermissionKey } from '@/lib/permissions'
import { isImportType } from '@/lib/import-center'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'
import { createRouteErrorResponse } from '@/lib/error-handler'

const mappingSchema = z.object({
  importType: z.string(),
  name: z.string().min(1),
  mappings: z.record(z.string(), z.string()),
})

export async function GET(req: Request) {
  try {
    await requirePermissionKey('import.run')
    const url = new URL(req.url)
    const importType = url.searchParams.get('importType')
    if (importType && !isImportType(importType)) {
      return NextResponse.json({ error: 'Invalid import type' }, { status: 400 })
    }

    const profiles = await prisma.importMappingProfile.findMany({
      where: importType ? { importType } : undefined,
      orderBy: [{ importType: 'asc' }, { name: 'asc' }],
    })

    return NextResponse.json({
      profiles: profiles.map((profile) => ({
        id: profile.id,
        importType: profile.importType,
        name: profile.name,
        mappings: JSON.parse(profile.mappings),
        updatedAt: profile.updatedAt,
      })),
    })
  } catch (error) {
    return createRouteErrorResponse(error, 'Failed to load mappings')
  }
}

export async function POST(req: Request) {
  try {
    const permissions = await requirePermissionKey('import.run')
    const body = mappingSchema.parse(await req.json())
    if (!isImportType(body.importType)) {
      return NextResponse.json({ error: 'Invalid import type' }, { status: 400 })
    }

    const profile = await prisma.importMappingProfile.upsert({
      where: { importType_name: { importType: body.importType, name: body.name } },
      update: { mappings: JSON.stringify(body.mappings) },
      create: {
        importType: body.importType,
        name: body.name,
        mappings: JSON.stringify(body.mappings),
        createdBy: permissions.userId,
      },
    })

    return NextResponse.json({
      id: profile.id,
      importType: profile.importType,
      name: profile.name,
      mappings: JSON.parse(profile.mappings),
    })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Validation error', errors: error.issues }, { status: 400 })
    }
    return createRouteErrorResponse(error, 'Failed to save mapping')
  }
}

