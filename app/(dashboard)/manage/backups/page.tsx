'use client'

import { useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'
import { Button } from '@/components/ui/button'
import { Pagination as SharedPagination } from '@/components/ui/page-patterns'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  CaretLeft,
  CaretRight,
  Clock,
  Database,
  DownloadSimple,
  HardDrive,
  Plus,
  ShieldCheck,
  Trash,
} from '@phosphor-icons/react'
import { format } from 'date-fns'
import { useToast } from '@/components/providers/toast-context'
import { useQuery } from '@tanstack/react-query'
import {
  BACKUP_DESTINATION_LABELS,
  BACKUP_TRIGGER_LABELS,
  BACKUP_VERIFICATION_LABELS,
  DEFAULT_BACKUP_CONFIG,
  normalizeBackupConfig,
  type BackupConfig as BackupConfigSettings,
} from '@/lib/backup-config'

const ChevronLeft = CaretLeft
const ChevronRight = CaretRight
const Download = DownloadSimple
const RefreshCw = ArrowClockwise
const RotateCcw = ArrowCounterClockwise

interface Backup {
  filename: string
  size: number
  createdAt: string
  storage: 'local' | 's3'
}

interface BackupStats {
  totalBackups: number
  totalSize: number
  oldestBackup: string | null
  newestBackup: string | null
}

interface BackupApiResponse {
  backups: Backup[]
  stats: BackupStats | null
  demoReadOnly?: boolean
}

const formatFrequency = (config: BackupConfigSettings | null): string => {
  if (!config) return 'Every 8 hours'
  if (config.frequency === 1) return 'Every 1 hour'
  if (config.frequency === 24) return 'Every 24 hours'
  return `Every ${config.frequency} hours`
}

const formatFileSize = (bytes: number): string => {
  if (bytes === 0) return '0 Bytes'
  const k = 1024
  const sizes = ['Bytes', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return Math.round(bytes / Math.pow(k, i) * 100) / 100 + ' ' + sizes[i]
}

function useBackupsPage() {
  const { data: session } = useSession()
  const toast = useToast()
  const {
    data: backupData = { backups: [], stats: null },
    isLoading: backupsLoading,
    refetch: refetchBackups,
  } = useQuery<BackupApiResponse>({
    queryKey: ['backups'],
    queryFn: async () => {
      const res = await fetch('/api/backup')
      if (!res.ok) {
        throw new Error('Failed to fetch backups')
      }
      const data = await res.json()
      return {
        backups: data.backups || [],
        stats: data.stats || null,
        demoReadOnly: data.demoReadOnly === true,
      }
    },
  })
  const backups = backupData.backups
  const stats = backupData.stats
  const demoReadOnly = backupData.demoReadOnly === true

  const { data: backupConfig = DEFAULT_BACKUP_CONFIG, isLoading: backupConfigLoading } = useQuery<BackupConfigSettings>({
    queryKey: ['integrations', 'backups', 'config'],
    queryFn: async () => {
      const integrationsRes = await fetch('/api/integrations')
      if (!integrationsRes.ok) {
        return DEFAULT_BACKUP_CONFIG
      }
      const integrations = await integrationsRes.json()
      const backupIntegration = integrations.find((integration: any) => integration.name === 'backups')
      if (!backupIntegration) {
        return DEFAULT_BACKUP_CONFIG
      }
      try {
        return normalizeBackupConfig(JSON.parse(backupIntegration.config), backupIntegration.enabled)
      } catch {
        return normalizeBackupConfig(null, backupIntegration.enabled)
      }
    },
  })
  const displayedBackupConfig = backupConfig
  const loading = backupsLoading || backupConfigLoading
  const [restoreDialogOpen, setRestoreDialogOpen] = useState(false)
  const [selectedBackup, setSelectedBackup] = useState<Backup | null>(null)
  const [creatingBackup, setCreatingBackup] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [downloadingBackup, setDownloadingBackup] = useState<string | null>(null)
  const [deletingBackup, setDeletingBackup] = useState<string | null>(null)
  const [currentPage, setCurrentPage] = useState(1)
  const itemsPerPage = 15

  // Check if current user can manage backups
  const canManageBackups = (session?.user as any)?.canManageBackups === true
  const canUseBackupActions = canManageBackups && !demoReadOnly

  const handleCreateBackup = async () => {
    setCreatingBackup(true)
    try {
      const res = await fetch('/api/backup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create' }),
      })

      if (res.ok) {
        toast.showSuccess('Backup created successfully')
        await refetchBackups()
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to create backup')
      }
    } catch (error) {
      console.error('Failed to create backup:', error)
      toast.showError('Failed to create backup')
    } finally {
      setCreatingBackup(false)
    }
  }

  const handleRestore = async () => {
    if (!selectedBackup) return

    setRestoring(true)
    try {
      const res = await fetch('/api/backup/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ backupFilename: selectedBackup.filename }),
      })

      if (res.ok) {
        toast.showSuccess('Database restored successfully. Please restart the application.')
        setRestoreDialogOpen(false)
        setSelectedBackup(null)
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to restore backup')
      }
    } catch (error) {
      console.error('Failed to restore backup:', error)
      toast.showError('Failed to restore backup')
    } finally {
      setRestoring(false)
    }
  }

  const handleDownload = async (backup: Backup) => {
    setDownloadingBackup(backup.filename)
    try {
      const res = await fetch(`/api/backup/download?filename=${encodeURIComponent(backup.filename)}`)

      if (!res.ok) {
        const error = await res.json().catch(() => ({}))
        toast.showError(error.error || 'Failed to download backup')
        return
      }

      const blob = await res.blob()
      const url = window.URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = backup.filename
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(url)
      toast.showSuccess('Backup download started')
    } catch (error) {
      console.error('Failed to download backup:', error)
      toast.showError('Failed to download backup')
    } finally {
      setDownloadingBackup(null)
    }
  }

  const handleDelete = async (backup: Backup) => {
    setDeletingBackup(backup.filename)
    try {
      const res = await fetch(`/api/backup?filename=${encodeURIComponent(backup.filename)}`, { method: 'DELETE' })
      if (!res.ok) {
        const error = await res.json().catch(() => ({}))
        throw new Error(error.error || 'Failed to delete backup')
      }
      toast.showSuccess('Backup deleted successfully')
      await refetchBackups()
    } catch (error) {
      toast.showError(error instanceof Error ? error.message : 'Failed to delete backup')
    } finally {
      setDeletingBackup(null)
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <p className="text-center text-muted-foreground py-8">Loading backups...</p>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Database Backups</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Manage automatic and manual database backups.
          </p>
        </div>
        {canUseBackupActions && (
          <Button onClick={handleCreateBackup} disabled={creatingBackup} size="sm" title="Create backup">
            {creatingBackup ? (
              <>
                <RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                Creating...
              </>
            ) : (
              <>
                <Plus className="h-3.5 w-3.5 mr-1.5" />
                Create Backup
              </>
            )}
          </Button>
        )}
      </div>

      {demoReadOnly && (
        <Card className="border-violet-500/40 bg-violet-500/5">
          <CardContent className="flex items-start gap-2 px-4 py-3 text-xs text-muted-foreground">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-violet-600 dark:text-violet-400" />
            <p>
              This read-only sample shows how encrypted backups appear in StockIMS. Real deployments can create,
              verify, download, and restore backups; those actions are disabled in the public demo.
            </p>
          </CardContent>
        </Card>
      )}

      {/* Statistics */}
      {stats && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <Card className="border-border/50">
            <CardHeader className="pb-2 px-4 pt-4">
              <CardTitle className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <Database className="h-3.5 w-3.5" />
                Total Backups
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-4">
              <div className="text-xl font-bold">{stats.totalBackups}</div>
            </CardContent>
          </Card>
          <Card className="border-border/50">
            <CardHeader className="pb-2 px-4 pt-4">
              <CardTitle className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <HardDrive className="h-3.5 w-3.5" />
                Total Size
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-4">
              <div className="text-xl font-bold">
                {formatFileSize(stats.totalSize)}
              </div>
            </CardContent>
          </Card>
          <Card className="border-border/50">
            <CardHeader className="pb-2 px-4 pt-4">
              <CardTitle className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <Clock className="h-3.5 w-3.5" />
                Oldest Backup
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-4">
              <div className="text-xs font-semibold">
                {stats.oldestBackup
                  ? format(new Date(stats.oldestBackup), 'MMM dd, yyyy HH:mm')
                  : 'N/A'}
              </div>
            </CardContent>
          </Card>
          <Card className="border-border/50">
            <CardHeader className="pb-2 px-4 pt-4">
              <CardTitle className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <RefreshCw className="h-3.5 w-3.5" />
                Newest Backup
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-4">
              <div className="text-xs font-semibold">
                {stats.newestBackup
                  ? format(new Date(stats.newestBackup), 'MMM dd, yyyy HH:mm')
                  : 'N/A'}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Info Card */}
      <Card className="border-border/50">
        <CardHeader className="pb-2 px-4 pt-4">
          <CardTitle className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <HardDrive className="h-3.5 w-3.5" />
            Backup Information
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4 pb-4">
          {displayedBackupConfig?.enabled ? (
            <>
              <p className="text-xs text-muted-foreground mb-3">
                Backup trigger mode is {BACKUP_TRIGGER_LABELS[displayedBackupConfig.triggerMode].toLowerCase()}. Backups older than {displayedBackupConfig.retentionDays} {displayedBackupConfig.retentionDays === 1 ? 'day' : 'days'} are automatically deleted.
              </p>
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center gap-2">
                  <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>
                    <strong className="font-semibold">Trigger Mode:</strong> {BACKUP_TRIGGER_LABELS[displayedBackupConfig.triggerMode]}
                  </span>
                </div>
                {displayedBackupConfig.triggerMode === 'app_scheduler' && (
                  <div className="flex items-center gap-2">
                    <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                    <span>
                      <strong className="font-semibold">Backup Frequency:</strong> {formatFrequency(displayedBackupConfig)}
                    </span>
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <Database className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>
                    <strong className="font-semibold">Retention Period:</strong> {displayedBackupConfig.retentionDays} {displayedBackupConfig.retentionDays === 1 ? 'day' : 'days'} (old backups are automatically cleaned up)
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Download className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>
                    <strong className="font-semibold">Backup Location:</strong> <code className="text-[10px] bg-muted px-1.5 py-0.5 rounded">{displayedBackupConfig.destinationType === 's3' ? 'S3 bucket' : displayedBackupConfig.folderLocation}</code>
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <HardDrive className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>
                    <strong className="font-semibold">Destination:</strong> {BACKUP_DESTINATION_LABELS[displayedBackupConfig.destinationType]}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-3.5 w-3.5 text-muted-foreground" />
                  <span className="flex items-center gap-2">
                    <strong className="font-semibold">Storage Verification:</strong>
                    <Badge variant={displayedBackupConfig.verificationStatus === 'verified_active' ? 'default' : 'outline'}>
                      {BACKUP_VERIFICATION_LABELS[displayedBackupConfig.verificationStatus]}
                    </Badge>
                  </span>
                </div>
              </div>
            </>
          ) : (
            <p className="text-xs text-muted-foreground">
              Automatic backups are currently disabled. Enable them in the Integrations settings.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Backups List */}
      <Card className="border-border/50">
        <CardHeader className="pb-2 px-4 pt-4">
          <CardTitle className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Available Backups</CardTitle>
        </CardHeader>
        <CardContent className="px-4 pb-4">
          {backups.length === 0 ? (
            <div className="text-center py-6 text-muted-foreground">
              <Database className="h-6 w-6 mx-auto mb-1.5 opacity-50" />
              <p className="text-xs">No backups available yet.</p>
              <p className="text-xs mt-1">
                Create your first backup or wait for the automatic backup service to run.
              </p>
            </div>
          ) : (
            <>
              {/* Group backups by day */}
              {(() => {
                // Group backups by day
                const groupedByDay = backups.reduce((acc, backup) => {
                  const date = new Date(backup.createdAt)
                  const dayKey = format(date, 'yyyy-MM-dd')
                  const dayLabel = format(date, 'dd.MM.yyyy')
                  
                  if (!acc[dayKey]) {
                    acc[dayKey] = {
                      label: dayLabel,
                      backups: []
                    }
                  }
                  acc[dayKey].backups.push(backup)
                  return acc
                }, {} as Record<string, { label: string; backups: Backup[] }>)
                
                // Sort days (newest first)
                const sortedDays = Object.keys(groupedByDay).sort((a, b) => b.localeCompare(a))
                
                // Get backups for current page (10 per page)
                const allBackupsForPage: Array<{ dayLabel: string; backup: Backup }> = []
                sortedDays.forEach(dayKey => {
                  groupedByDay[dayKey].backups.forEach(backup => {
                    allBackupsForPage.push({
                      dayLabel: groupedByDay[dayKey].label,
                      backup
                    })
                  })
                })
                
                const totalPages = Math.ceil(allBackupsForPage.length / itemsPerPage)
                const effectivePage = totalPages > 0 ? Math.min(currentPage, totalPages) : 1
                const startIndex = (effectivePage - 1) * itemsPerPage
                const endIndex = startIndex + itemsPerPage
                const paginatedBackups = allBackupsForPage.slice(startIndex, endIndex)
                
                // Group paginated backups by day for display
                const displayGroups: Record<string, Backup[]> = {}
                paginatedBackups.forEach(({ dayLabel, backup }) => {
                  if (!displayGroups[dayLabel]) {
                    displayGroups[dayLabel] = []
                  }
                  displayGroups[dayLabel].push(backup)
                })
                
                return (
                  <>
                    <div className="space-y-4">
                      {sortedDays.reduce<JSX.Element[]>((groups, dayKey) => {
                          const dayLabel = groupedByDay[dayKey].label
                          const dayBackups = displayGroups[dayLabel]
                          if (!dayBackups) {
                            return groups
                          }
                          
                          groups.push(
                            <div key={dayKey} className="space-y-1.5">
                              <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide border-b border-border/50 pb-1">
                                {dayLabel}
                              </div>
                              {dayBackups.map((backup) => (
                                <div
                                  key={backup.filename}
                                  className="flex items-center justify-between p-2.5 border border-border/50 rounded-md hover:bg-muted/30 transition-colors"
                                >
                                  <div className="flex-1 min-w-0">
                                    <div className="text-sm font-medium truncate">{backup.filename}</div>
                                    <div className="text-xs text-muted-foreground mt-0.5">
                                      {format(new Date(backup.createdAt), 'HH:mm:ss')} - {formatFileSize(backup.size)}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1.5 ml-2">
                                    {canUseBackupActions && (
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={() => handleDownload(backup)}
                                        disabled={downloadingBackup === backup.filename}
                                        aria-label={`Download backup ${backup.filename}`}
                                        title={`Download backup ${backup.filename}`}
                                      >
                                        {downloadingBackup === backup.filename ? (
                                          <RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                                        ) : (
                                          <Download className="h-3.5 w-3.5 mr-1.5" />
                                        )}
                                        Download
                                      </Button>
                                    )}
                                    {canUseBackupActions && (
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={() => {
                                          setSelectedBackup(backup)
                                          setRestoreDialogOpen(true)
                                        }}
                                        aria-label={`Restore backup ${backup.filename}`}
                                        title={`Restore backup ${backup.filename}`}
                                      >
                                        <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
                                        Restore
                                      </Button>
                                    )}
                                    {canUseBackupActions && (
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        className="text-destructive hover:text-destructive"
                                        onClick={() => toast.showConfirm(`Delete backup ${backup.filename}? This cannot be undone.`, () => { void handleDelete(backup) })}
                                        disabled={deletingBackup === backup.filename}
                                        aria-label={`Delete backup ${backup.filename}`}
                                        title={`Delete backup ${backup.filename}`}
                                      >
                                        <Trash className="mr-1.5 h-3.5 w-3.5" />
                                        {deletingBackup === backup.filename ? 'Deleting...' : 'Delete'}
                                      </Button>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )
                          return groups
                        }, [])}
                    </div>
                    
                    {/* Pagination */}
                    {totalPages > 1 && (
                      <SharedPagination page={effectivePage} pageCount={totalPages} pageSize={itemsPerPage} totalItems={allBackupsForPage.length} itemLabel="backups" onPageChange={setCurrentPage} className="mt-4" />
                    )}
                  </>
                )
              })()}
            </>
          )}
        </CardContent>
      </Card>

      {/* Restore Confirmation Dialog */}
      <Dialog open={restoreDialogOpen} onOpenChange={setRestoreDialogOpen}>
        <DialogContent>
          <DialogHeader className="pb-3">
            <DialogTitle className="text-base font-semibold">Restore Database</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              This will replace the current database with the selected backup. 
              A safety backup of the current database will be created before restoring.
              <strong className="block mt-2 text-destructive">
                You will need to restart the application after restoring.
              </strong>
            </DialogDescription>
          </DialogHeader>
          {selectedBackup && (
            <div className="space-y-4">
              <div>
                <p className="text-sm font-medium">Backup File:</p>
                <p className="text-sm text-muted-foreground">{selectedBackup.filename}</p>
              </div>
              <div>
                <p className="text-sm font-medium">Created:</p>
                <p className="text-sm text-muted-foreground">
                  {format(new Date(selectedBackup.createdAt), 'MMM dd, yyyy HH:mm:ss')}
                </p>
              </div>
              <div>
                <p className="text-sm font-medium">Size:</p>
                <p className="text-sm text-muted-foreground">{formatFileSize(selectedBackup.size)}</p>
              </div>
              <div className="flex justify-end gap-2 pt-4">
                <Button
                  variant="outline"
                  onClick={() => {
                    setRestoreDialogOpen(false)
                    setSelectedBackup(null)
                  }}
                  disabled={restoring}
                >
                  Cancel
                </Button>
                <Button
                  variant="destructive"
                  onClick={handleRestore}
                  disabled={restoring}
                >
                  {restoring ? (
                    <>
                      <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                      Restoring...
                    </>
                  ) : (
                    <>
                      <RotateCcw className="h-4 w-4 mr-2" />
                      Restore Database
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default function BackupsPage() {
  return useBackupsPage()
}
