import { createAuditLog } from '@/lib/audit'
import { getBoardSettings } from '@/lib/board-settings'
import { prisma } from '@/lib/prisma'
import { tryAcquireBackgroundJobLease } from '@/lib/server/background-job-lease'

const globalBoardLifecycle = globalThis as typeof globalThis & {
  stockimsBoardArchiveMonitor?: ReturnType<typeof setInterval>
}

export async function archiveExpiredCompletedBoardItems(now = new Date()) {
  const { autoArchiveDays } = await getBoardSettings()
  const cutoff = new Date(now.getTime() - autoArchiveDays * 24 * 60 * 60 * 1000)
  const candidates = await prisma.kanbanItem.findMany({
    where: {
      status: 'DONE',
      archivedAt: null,
      completedAt: { lte: cutoff },
    },
    select: { id: true, title: true, scope: true, completedAt: true },
  })
  if (candidates.length === 0) return 0

  const candidateIds = candidates.map((item) => item.id)
  const result = await prisma.kanbanItem.updateMany({
    where: { id: { in: candidateIds }, archivedAt: null },
    data: { archivedAt: now },
  })

  await Promise.all(candidates.map((item) => createAuditLog({
    actorType: 'SYSTEM',
    action: 'ARCHIVE',
    entity: 'BoardItem',
    entityId: item.id,
    details: {
      summary: `Automatically archived "${item.title}" after ${autoArchiveDays} completed days`,
      title: item.title,
      scope: item.scope,
      completedAt: item.completedAt?.toISOString() || null,
      archivedAt: now.toISOString(),
      autoArchiveDays,
    },
  })))

  return result.count
}

async function runArchiveMonitorWithLease() {
  if (!await tryAcquireBackgroundJobLease('board-auto-archive', 55 * 60 * 1000)) return
  await archiveExpiredCompletedBoardItems()
}

export function initializeBoardArchiveMonitor() {
  if (globalBoardLifecycle.stockimsBoardArchiveMonitor) return
  void runArchiveMonitorWithLease().catch((error) => console.error('Initial Board archive scan failed:', error))
  globalBoardLifecycle.stockimsBoardArchiveMonitor = setInterval(() => {
    void runArchiveMonitorWithLease().catch((error) => console.error('Board archive scan failed:', error))
  }, 60 * 60 * 1000)
}
