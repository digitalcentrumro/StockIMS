import { cn } from '@/lib/utils'
import { getInitials } from './assignment-utils'

export function EmployeeAvatar({ name, className }: { name: string; className?: string }) {
  return (
    <div
      className={cn(
        'flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-primary/15 bg-primary/10 text-xs font-semibold text-primary shadow-sm',
        className,
      )}
    >
      {getInitials(name)}
    </div>
  )
}
