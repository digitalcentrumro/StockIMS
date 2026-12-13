import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/permissions'
import { createSafetyBackupAndRestore, InvalidBackupError, listBackups } from '@/lib/backup'
import { createRouteErrorResponse } from '@/lib/error-handler'
import { createAuditLog } from '@/lib/audit'
import { notifyOperationalEvent } from '@/lib/notification-events'

async function notifyRestoreFailure(message: string) {
  await notifyOperationalEvent({
    type: 'backup_restore_failed', title: 'Backup restoration failed', message,
    entity: 'Backup', entityId: 'restore', link: '/manage/backups',
  }).catch((notificationError) => console.error('Failed to send backup restoration notification:', notificationError))
}

// POST - Restore database from backup
export async function POST(request: NextRequest) {
  try {
    const permissions = await requirePermission('canManageBackups')

    const { backupFilename } = await request.json()

    if (!backupFilename) {
      return NextResponse.json(
        { error: 'backupFilename is required' },
        { status: 400 }
      )
    }

    // Verify backup exists
    const backups = await listBackups()
    const backupExists = backups.some((b) => b.filename === backupFilename)

    if (!backupExists) {
      return NextResponse.json(
        { error: 'Backup file not found' },
        { status: 404 }
      )
    }

    const safetyBackupPath = await createSafetyBackupAndRestore(backupFilename)
    
    // Verify restore
    const { PrismaClient } = await import('@prisma/client')
    const verifyPrisma = new PrismaClient()
    
    try {
      // Wait a moment for Prisma to reconnect
      await new Promise(resolve => setTimeout(resolve, 2000))
      
      const counts = {
        users: await verifyPrisma.user.count(),
        employees: await verifyPrisma.employee.count(),
        equipment: await verifyPrisma.equipment.count(),
      }
      
      await verifyPrisma.$disconnect()
      
      const hasData = Object.values(counts).some(c => c > 0)
      
      if (!hasData) {
        await notifyRestoreFailure('The database restore completed but verification found no application data.')
        return NextResponse.json({
          success: false,
          error: 'Database restored but appears empty. Please restart the application and check again. If the issue persists, the backup may have been empty.',
          backupFilename,
          counts,
        }, { status: 500 })
      }

      await createAuditLog({
        userId: permissions.userId,
        action: 'RESTORE',
        entity: 'Backup',
        details: { summary: `Restored database from ${backupFilename}`, backupFilename, safetyBackupIdentifier: safetyBackupPath.split(/[\\/]/).pop(), counts, outcome: 'success' },
      })
      
      return NextResponse.json({
        success: true,
        message: 'Database restored successfully. Please restart the application for changes to take effect.',
        backupFilename,
        counts,
      })
    } catch (error: any) {
      await verifyPrisma.$disconnect()
      console.error('Backup restore verification failed:', error)
      await notifyRestoreFailure('The database restore completed but its verification failed.')
      return NextResponse.json({
        success: false,
        error: 'Database restore completed but verification failed. Keep the application offline and follow the recovery runbook.',
        backupFilename,
      }, { status: 500 })
    }
  } catch (error) {
    await notifyRestoreFailure(error instanceof Error ? error.message : 'The backup restoration failed.')
    if (error instanceof InvalidBackupError) {
      return NextResponse.json({ error: 'Backup file is invalid or cannot be decrypted' }, { status: 422 })
    }
    console.error('Failed to restore backup:', error)
    return createRouteErrorResponse(error, 'Failed to restore backup')
  }
}
