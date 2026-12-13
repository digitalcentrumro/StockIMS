export const DEMO_REBUILD_CONFIRMATION = 'REBUILD_PUBLIC_DEMO_DATA_ON_STARTUP'

export type DemoBootstrapDecision =
  | { action: 'seed-empty' }
  | { action: 'reuse'; snapshotRequired: boolean }
  | { action: 'rebuild-confirmed'; reason: string }
  | { action: 'reject'; reason: string }

export function decideDemoBootstrap(input: {
  userCount: number
  ownerActive: boolean
  markerVersion: string | null
  expectedVersion: string
  baselineExists: boolean
  overlayEnabled: boolean
  rebuildConfirmation?: string
}): DemoBootstrapDecision {
  if (input.userCount === 0) return { action: 'seed-empty' }

  const confirmationMatches = input.rebuildConfirmation === DEMO_REBUILD_CONFIRMATION
  const datasetMatches = input.ownerActive && input.markerVersion === input.expectedVersion
  if (!datasetMatches) {
    const reason = !input.ownerActive
      ? 'the configured Demo owner is missing or inactive'
      : `dataset marker ${input.markerVersion || '(missing)'} does not match ${input.expectedVersion}`
    return confirmationMatches
      ? { action: 'rebuild-confirmed', reason }
      : { action: 'reject', reason }
  }

  if (input.baselineExists) return { action: 'reuse', snapshotRequired: true }

  // Session overlays never restore the shared database from a local dump, so
  // an ephemeral container filesystem must not trigger a destructive reseed.
  if (input.overlayEnabled) return { action: 'reuse', snapshotRequired: false }

  const reason = 'the reset baseline snapshot is missing while session overlays are disabled'
  return confirmationMatches
    ? { action: 'rebuild-confirmed', reason }
    : { action: 'reject', reason }
}
