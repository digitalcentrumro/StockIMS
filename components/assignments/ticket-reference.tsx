import { ArrowUpRight } from '@phosphor-icons/react'
import { CopyButton } from '@/components/ui/copy-button'
import { createJiraLink } from '@/lib/hooks/use-jira-config'
import { InlineCopy } from './inline-copy'

export function TicketReference({
  ticket,
  jiraEnabled,
  jiraBaseUrl,
}: {
  ticket: string | null
  jiraEnabled: boolean
  jiraBaseUrl: string | null
}) {
  if (!ticket) {
    return <span className="text-muted-foreground">-</span>
  }

  if (jiraEnabled && jiraBaseUrl) {
    return (
      <span className="inline-flex items-center gap-1.5" onClick={(event) => event.stopPropagation()}>
        <a
          href={createJiraLink(ticket, jiraBaseUrl) || '#'}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-mono text-xs font-medium text-primary hover:underline"
        >
          {ticket}
          <ArrowUpRight className="h-3 w-3" />
        </a>
        <CopyButton text={ticket} variant="ghost" size="icon" className="h-7 w-7 opacity-60 hover:opacity-100" />
      </span>
    )
  }

  return (
    <span className="inline-flex items-center gap-1.5" onClick={(event) => event.stopPropagation()}>
      <span className="truncate font-mono text-xs font-medium text-muted-foreground">{ticket}</span>
      <InlineCopy text={ticket} />
    </span>
  )
}
