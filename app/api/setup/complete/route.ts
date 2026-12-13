import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { DEFAULT_TICKET_SETTINGS, TICKET_SETTINGS_INTEGRATION_NAME } from '@/lib/ticket-settings'
import { BRANDING_INTEGRATION_NAME, normalizeBrandingSettings } from '@/lib/branding'
import { DEFAULT_BACKUP_CONFIG, normalizeBackupConfig } from '@/lib/backup-config'
import { validateBackupEncryptionEnvironment } from '@/lib/backup'
import { enforceSetupSession } from '@/lib/setup-session'
import { DEFAULT_EQUIPMENT_CATEGORIES } from '@/lib/default-equipment-categories'

export async function POST(req: NextRequest) {
  const setupAccess = await enforceSetupSession(req)
  if (setupAccess) return setupAccess

  try {
    const body = await req.json().catch(() => ({}))
    const brandingSettings = normalizeBrandingSettings(body.branding)
    if (body.backups?.enabled === true) validateBackupEncryptionEnvironment()

    // Ensure all required integrations exist (create with defaults if missing)
    // This handles cases where setup steps were skipped or failed
    const [jiraIntegration, qrProtectionIntegration, backupsIntegration, brandingIntegration] = await Promise.all([
      prisma.integration.findUnique({ where: { name: TICKET_SETTINGS_INTEGRATION_NAME } }),
      prisma.integration.findUnique({ where: { name: 'qr_protection' } }),
      prisma.integration.findUnique({ where: { name: 'backups' } }),
      prisma.integration.findUnique({ where: { name: BRANDING_INTEGRATION_NAME } }),
    ])

    // Create missing integrations with default/disabled values
    if (!jiraIntegration) {
      await prisma.integration.create({
        data: {
          name: TICKET_SETTINGS_INTEGRATION_NAME,
          enabled: false,
          config: JSON.stringify(DEFAULT_TICKET_SETTINGS),
        },
      })
      console.log('[SETUP COMPLETE] Created missing ticket settings integration')
    }

    if (!qrProtectionIntegration) {
      await prisma.integration.create({
        data: {
          name: 'qr_protection',
          enabled: true,
          config: JSON.stringify({ mode: 'authenticated' }),
        },
      })
      console.log('[SETUP COMPLETE] Created missing QR Protection integration')
    }

    if (!backupsIntegration) {
      await prisma.integration.create({
        data: {
          name: 'backups',
          enabled: false,
          config: JSON.stringify(normalizeBackupConfig(body.backups || DEFAULT_BACKUP_CONFIG, body.backups?.enabled ?? false)),
        },
      })
      console.log('[SETUP COMPLETE] Created missing Backups integration')
    }

    if (brandingIntegration) {
      await prisma.integration.update({
        where: { name: BRANDING_INTEGRATION_NAME },
        data: {
          enabled: brandingSettings.configured,
          config: JSON.stringify(brandingSettings),
        },
      })
    } else {
      await prisma.integration.create({
        data: {
          name: BRANDING_INTEGRATION_NAME,
          enabled: brandingSettings.configured,
          config: JSON.stringify(brandingSettings),
        },
      })
    }

    console.log('[SETUP COMPLETE] Creating default equipment categories...')
    await Promise.all(DEFAULT_EQUIPMENT_CATEGORIES.map((category) =>
      prisma.equipmentCategory.upsert({
        where: { name: category.name },
        update: category,
        create: category,
      }),
    ))
    console.log('[SETUP COMPLETE] Created default equipment categories')

    // Verify setup is complete by checking for essential configuration data
    const [userCount, roleCount, officeCount] = await Promise.all([
      prisma.user.count(),
      prisma.role.count(),
      prisma.office.count(),
    ])

    if (userCount === 0 || roleCount === 0) {
      return NextResponse.json({ 
        error: 'Setup not complete. Please ensure at least one user and one role exists.' 
      }, { status: 400 })
    }

    // Find a user with full access permissions (roles with hasFullAccess = true)
    // This ensures we assign permissions to a user who can manage the system
    const fullAccessRoles = await prisma.role.findMany({
      where: { hasFullAccess: true },
      select: { id: true },
    })

    if (fullAccessRoles.length === 0) {
      return NextResponse.json({ 
        error: 'No full access role found. Please ensure at least one administrator role exists.'
      }, { status: 400 })
    }

    const roleIds = fullAccessRoles.map(r => r.id)
    const fullAccessUsers = await prisma.user.findMany({
      where: { roleId: { in: roleIds } },
      take: 1,
    })

    if (fullAccessUsers.length === 0) {
      return NextResponse.json({ 
        error: 'No user with full access permissions found. Please ensure at least one owner or administrator user exists.'
      }, { status: 400 })
    }

    const adminUser = fullAccessUsers[0]

    // Create a first location when setup has no offices/locations yet.
    if (officeCount === 0) {
      await prisma.office.create({
        data: {
          name: 'Head Office',
        },
      })
    }

    // Get all offices (if any exist)
    const offices = await prisma.office.findMany()
    
    // Note: Offices are optional - they can be created later after setup
    // We only assign permissions to offices that exist

    // Assign admin user to all offices (assignedOffices and networkingPermissions) if offices exist
    // Also assign all license categories to admin user
    const allLicenseCategories = await prisma.licenseCategory.findMany({ select: { id: true } })
    
    // Only assign permissions if there are offices or license categories
    const permissionPromises: Promise<any>[] = []
    
    // Assign all offices to admin user (assignedOffices) if offices exist
    if (offices.length > 0) {
      permissionPromises.push(
        ...offices.map(office =>
          prisma.userOffice.upsert({
            where: {
              userId_officeId: {
                userId: adminUser.id,
                officeId: office.id,
              },
            },
            update: {},
            create: {
              userId: adminUser.id,
              officeId: office.id,
            },
          })
        ),
        // Assign all offices to admin user (networkingPermissions)
        ...offices.map(office =>
          prisma.userNetworkingPermission.upsert({
            where: {
              userId_officeId: {
                userId: adminUser.id,
                officeId: office.id,
              },
            },
            update: {},
            create: {
              userId: adminUser.id,
              officeId: office.id,
            },
          })
        )
      )
    }
    
    // Assign all license categories to admin user if they exist
    if (allLicenseCategories.length > 0) {
      permissionPromises.push(
        ...allLicenseCategories.map(category =>
          prisma.userLicenseCategoryPermission.upsert({
            where: {
              userId_categoryId: {
                userId: adminUser.id,
                categoryId: category.id,
              },
            },
            update: {},
            create: {
              userId: adminUser.id,
              categoryId: category.id,
            },
          })
        )
      )
    }
    
    if (permissionPromises.length > 0) {
      await Promise.all(permissionPromises)
    }

    await prisma.integration.upsert({
      where: { name: 'app_setup' },
      update: {
        enabled: true,
        config: JSON.stringify({
          completedAt: new Date().toISOString(),
          completedByUserId: adminUser.id,
          setupVersion: 1,
          setupPath: body.setupPath || 'quick',
        }),
      },
      create: {
        name: 'app_setup',
        enabled: true,
        config: JSON.stringify({
          completedAt: new Date().toISOString(),
          completedByUserId: adminUser.id,
          setupVersion: 1,
          setupPath: body.setupPath || 'quick',
        }),
      },
    })

    return NextResponse.json({
      success: true,
      message: 'Setup completed successfully',
      summary: {
        adminAccount: adminUser.username,
        adminRole: (await prisma.role.findUnique({ where: { id: adminUser.roleId } }))?.name || 'Unknown',
        officesCount: offices.length,
      },
    })
  } catch (error: any) {
    console.error('Failed to complete setup:', error)
    return NextResponse.json({ error: 'Failed to complete setup' }, { status: 500 })
  }
}
