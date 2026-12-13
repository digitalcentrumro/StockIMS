'use client'

import Image from 'next/image'
import { useTheme } from 'next-themes'
import { cn } from '@/lib/utils'

export function DefaultBrandMark({
  small = false,
  className,
}: {
  small?: boolean
  className?: string
}) {
  const { theme } = useTheme()
  const isLightTheme = theme === 'light' || theme === 'cool-mist'

  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex shrink-0 items-center',
        small ? 'h-8 w-8' : 'h-10 w-10',
        className,
      )}
    >
      <Image
        src={isLightTheme ? '/brand/stockims-mark-black.png' : '/brand/stockims-mark-white.png'}
        alt=""
        width={512}
        height={512}
        className="h-full w-full object-contain object-center"
      />
    </span>
  )
}
