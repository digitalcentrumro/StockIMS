import Link from 'next/link'
import { cn } from '@/lib/utils'

const linkClassName = 'font-medium text-foreground underline decoration-border underline-offset-4 transition-colors hover:text-primary hover:decoration-primary focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70'

export function HistoryEmployeeLink({
  employeeId,
  name,
  className,
}: {
  employeeId: string
  name: string
  className?: string
}) {
  return (
    <Link href={`/employees/${encodeURIComponent(employeeId)}`} className={cn(linkClassName, className)}>
      {name}
    </Link>
  )
}

export function HistoryEngineerLink({
  userId,
  name,
  className,
}: {
  userId?: string | null
  name: string
  className?: string
}) {
  if (!userId) {
    return <span className={className}>{name}</span>
  }

  return (
    <Link href={`/profile?userId=${encodeURIComponent(userId)}`} className={cn(linkClassName, className)}>
      {name}
    </Link>
  )
}
