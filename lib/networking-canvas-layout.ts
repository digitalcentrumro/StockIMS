export interface NetworkingCanvasPosition {
  x: number
  y: number
}

export type NetworkingCanvasPositionLike =
  | { x: number | null | undefined; y: number | null | undefined }
  | { positionX: number | null | undefined; positionY: number | null | undefined }

export const NETWORKING_CANVAS_LAYOUT = {
  startX: 500,
  startY: 80,
  horizontalSpacing: 220,
  verticalSpacing: 140,
  columns: 3,
  branchSpread: 320,
  collisionToleranceX: 130,
  collisionToleranceY: 90,
} as const

export function getDefaultNetworkingCanvasPosition(index: number): NetworkingCanvasPosition {
  const safeIndex = Math.max(0, Math.floor(index))
  const column = safeIndex % NETWORKING_CANVAS_LAYOUT.columns
  const row = Math.floor(safeIndex / NETWORKING_CANVAS_LAYOUT.columns)

  return {
    x: NETWORKING_CANVAS_LAYOUT.startX + column * NETWORKING_CANVAS_LAYOUT.horizontalSpacing,
    y: NETWORKING_CANVAS_LAYOUT.startY + row * NETWORKING_CANVAS_LAYOUT.verticalSpacing,
  }
}

function normalizeNetworkingCanvasPosition(
  position: NetworkingCanvasPositionLike
): NetworkingCanvasPosition | null {
  const xy = position as { x?: number | null; y?: number | null }
  const stored = position as { positionX?: number | null; positionY?: number | null }
  const x = xy.x ?? stored.positionX
  const y = xy.y ?? stored.positionY

  if (typeof x !== 'number' || typeof y !== 'number') {
    return null
  }

  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return null
  }

  return { x, y }
}

function isPositionOccupied(
  candidate: NetworkingCanvasPosition,
  existingPositions: NetworkingCanvasPosition[]
) {
  return existingPositions.some((position) => (
    Math.abs(position.x - candidate.x) < NETWORKING_CANVAS_LAYOUT.collisionToleranceX &&
    Math.abs(position.y - candidate.y) < NETWORKING_CANVAS_LAYOUT.collisionToleranceY
  ))
}

export function findNextAvailableNetworkingCanvasPosition(
  existingPositions: NetworkingCanvasPositionLike[],
  startIndex = 0
): NetworkingCanvasPosition {
  const normalizedPositions = existingPositions
    .map(normalizeNetworkingCanvasPosition)
    .filter((position): position is NetworkingCanvasPosition => position !== null)

  let index = Math.max(0, Math.floor(startIndex))
  const maxAttempts = Math.max(normalizedPositions.length + 24, 24)

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const candidate = getDefaultNetworkingCanvasPosition(index)
    if (!isPositionOccupied(candidate, normalizedPositions)) {
      return candidate
    }
    index += 1
  }

  return getDefaultNetworkingCanvasPosition(index)
}
