import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/permissions'
import { createBackup, cleanupOldBackups, deleteBackup, listBackups, getBackupStats } from '@/lib/backup'
import { createRouteErrorResponse } from '@/lib/error-handler'
import { createAuditLog } from '@/lib/audit'
import { isDemoMode } from '@/lib/demo-mode'
import { createManualBackupSuccessResponse } from '@/lib/backup-response'

// GET - List all backups and stats
export async function GET() {
  try {
    await requirePermission('canManageBackups')

    const [backups, stats] = await Promise.all([
      listBackups(),
      getBackupStats(),
    ])

    return NextResponse.json({
      backups: backups.map(({ filename, size, createdAt, storage }) => ({
        filename,
        size,
        createdAt,
        storage,
      })),
      stats,
      demoReadOnly: isDemoMode(),
    })
  } catch (error) {
    console.error('Failed to list backups:', error)
    return createRouteErrorResponse(error, 'Failed to list backups')
  }
}

// POST - Create a manual backup
export async function POST(request: NextRequest) {
  try {
    const permissions = await requirePermission('canManageBackups')

    const { action } = await request.json().catch(() => ({}))
    
    if (action === 'create') {
      const backupPath = await createBackup()
      await cleanupOldBackups()
      const backupIdentifier = backupPath.split(/[\\/]/).pop() || 'backup'
      await createAuditLog({
        userId: permissions.userId,
        action: 'CREATE',
        entity: 'Backup',
        details: { summary: `Created encrypted backup ${backupIdentifier}`, backupIdentifier, trigger: 'manual' },
      })
      
      return NextResponse.json(createManualBackupSuccessResponse(backupPath))
    }

    return NextResponse.json(
      { error: 'Invalid action' },
      { status: 400 }
    )
  } catch (error) {
    console.error('Failed to create backup:', error)
    return createRouteErrorResponse(error, 'Failed to create backup')
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const permissions = await requirePermission('canManageBackups')
    const filename = request.nextUrl.searchParams.get('filename')?.trim()
    if (!filename) return NextResponse.json({ error: 'Backup filename is required' }, { status: 400 })

    const storage = await deleteBackup(filename)
    await createAuditLog({
      userId: permissions.userId,
      action: 'DELETE',
      entity: 'Backup',
      details: { summary: `Deleted backup ${filename}`, backupIdentifier: filename, storage },
    })
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Failed to delete backup:', error)
    return createRouteErrorResponse(error, 'Failed to delete backup')
  }
}

