import { isDemoMode, isDemoSessionOverlayEnabled } from './lib/demo-mode'

export async function registerNodeServices(): Promise<void> {
  const { initializeStorage } = await import('./lib/config/storage')

  // Required infrastructure: block startup until storage is ready.
  await initializeStorage()

  setTimeout(() => {
    import('./lib/backup-scheduler')
      .then(({ initializeBackupService }) => {
        initializeBackupService()
      })
      .catch((error) => {
        console.error(
          'Backup service initialization failed:',
          error
        )
      })
  }, 0)

  const sessionIsolatedDemo =
    isDemoMode() && isDemoSessionOverlayEnabled()

  if (sessionIsolatedDemo) {
    console.log(
      '[DEMO] Background mutation monitors disabled while session overlays are active.'
    )
    return
  }

  setTimeout(() => {
    import('./lib/notification-monitor')
      .then(({ initializeNotificationMonitor }) => {
        initializeNotificationMonitor()
      })
      .catch((error) => {
        console.error(
          'Notification monitor initialization failed:',
          error
        )
      })
  }, 0)

  setTimeout(() => {
    import('./lib/board-lifecycle')
      .then(({ initializeBoardArchiveMonitor }) => {
        initializeBoardArchiveMonitor()
      })
      .catch((error) => {
        console.error(
          'Board archive monitor initialization failed:',
          error
        )
      })
  }, 0)
}