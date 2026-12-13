'use client'

import { createTicketLink } from '@/lib/ticket-settings'

interface TicketLinksProps {
  details: any
  ticketKeys: string[]
  jiraBaseUrl: string | null
}

export function TicketLinks({ details, ticketKeys, jiraBaseUrl }: TicketLinksProps) {
  const tickets = ticketKeys.flatMap((key) => {
    const ticket = details?.[key]
    return ticket ? [{ key, ticket: String(ticket) }] : []
  })
  if (tickets.length === 0) return '-'

  return (
    <div className="flex flex-wrap gap-x-2 gap-y-1">
      {tickets.map(({ key, ticket }) => {
        const href = jiraBaseUrl ? createTicketLink(ticket, jiraBaseUrl) : null
        const ticketKey = `${key}-${ticket}`
        return href ? (
          <a
            key={ticketKey}
            href={href}
            target="_blank"
            rel="noreferrer"
            className="text-primary hover:underline"
          >
            {ticket}
          </a>
        ) : (
          <span key={ticketKey}>{ticket}</span>
        )
      })}
    </div>
  )
}
