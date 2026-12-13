import * as React from 'react'
import { cn } from '@/lib/utils'

const detailPillVariants = {
  neutral: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300',
  emphasis: 'bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200',
  success: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
  warning: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/50 dark:text-yellow-300',
  danger: 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300',
  info: 'bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-300',
} as const

export type DetailPillVariant = keyof typeof detailPillVariants

interface DetailPillProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: DetailPillVariant
}

function DetailPill({ variant = 'neutral', className, ...props }: DetailPillProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap px-2 py-0.5 rounded text-xs font-medium',
        detailPillVariants[variant],
        className
      )}
      {...props}
    />
  )
}

export { DetailPill }
