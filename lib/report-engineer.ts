export interface ReportEngineer {
  id: string | null
  name: string
}

export const UNATTRIBUTED_REPORT_ENGINEER: ReportEngineer = {
  id: null,
  name: 'Imported / legacy record',
}

export function resolveReportEngineer(audit: {
  actorType?: string | null
  user?: {
    id: string
    name?: string | null
    username?: string | null
  } | null
} | null | undefined): ReportEngineer {
  if (audit?.user) {
    return {
      id: audit.user.id,
      name: audit.user.name || audit.user.username || 'Unnamed user',
    }
  }

  if (audit?.actorType === 'SYSTEM') {
    return { id: null, name: 'System' }
  }

  return UNATTRIBUTED_REPORT_ENGINEER
}
