import { prisma } from '@/lib/prisma'

export const BOARD_SETTINGS_INTEGRATION = 'board_settings'
export const DEFAULT_BOARD_AUTO_ARCHIVE_DAYS = 14

export interface BoardSettings {
  autoArchiveDays: number
}

export function normalizeBoardSettings(value: unknown): BoardSettings {
  const input = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const requested = Number(input.autoArchiveDays)
  return {
    autoArchiveDays: Number.isFinite(requested)
      ? Math.min(365, Math.max(1, Math.round(requested)))
      : DEFAULT_BOARD_AUTO_ARCHIVE_DAYS,
  }
}

export async function getBoardSettings(): Promise<BoardSettings> {
  const row = await prisma.integration.findUnique({
    where: { name: BOARD_SETTINGS_INTEGRATION },
    select: { config: true },
  })
  if (!row?.config) return normalizeBoardSettings(null)
  try {
    return normalizeBoardSettings(JSON.parse(row.config))
  } catch {
    return normalizeBoardSettings(null)
  }
}

export async function saveBoardSettings(value: unknown): Promise<BoardSettings> {
  const settings = normalizeBoardSettings(value)
  await prisma.integration.upsert({
    where: { name: BOARD_SETTINGS_INTEGRATION },
    create: {
      name: BOARD_SETTINGS_INTEGRATION,
      enabled: true,
      config: JSON.stringify(settings),
    },
    update: {
      enabled: true,
      config: JSON.stringify(settings),
    },
  })
  return settings
}
