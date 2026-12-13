import * as React from 'react'
import Image from 'next/image'
import { cn } from '@/lib/utils'

const sizeClasses = {
  xs: 'h-5 w-5 text-[10px]',
  sm: 'h-7 w-7 text-xs',
  md: 'h-9 w-9 text-sm',
  lg: 'h-11 w-11 text-sm',
  xl: 'h-14 w-14 text-base',
} as const

function Avatar({
  src,
  alt,
  initials,
  size = 'md',
  isSquare = false,
  className,
}: {
  src?: string | null
  alt?: string
  initials?: string
  size?: keyof typeof sizeClasses
  isSquare?: boolean
  className?: string
}) {
  return (
    <div
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden border border-primary/15 bg-primary/10 font-semibold text-primary shadow-sm',
        isSquare ? 'rounded-md' : 'rounded-full',
        sizeClasses[size],
        className,
      )}
    >
      {src ? (
        <Image
          src={src}
          alt={alt || initials || 'Avatar'}
          width={56}
          height={56}
          className="h-full w-full object-cover"
          unoptimized
        />
      ) : (
        <span>{initials || '?'}</span>
      )}
    </div>
  )
}

export { Avatar }
