import { cn } from '@/lib/utils'

interface StatusDotProps {
  tone?: 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'primary'
  label?: string
  className?: string
}

const tones = {
  success: 'bg-emerald-500',
  warning: 'bg-amber-500',
  danger: 'bg-red-500',
  info: 'bg-sky-500',
  neutral: 'bg-muted-foreground',
  primary: 'bg-primary',
}

export function StatusDot({ tone = 'neutral', label, className }: StatusDotProps) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <span className={cn('h-2 w-2 rounded-full', tones[tone])} aria-hidden="true" />
      {label && <span>{label}</span>}
    </span>
  )
}
