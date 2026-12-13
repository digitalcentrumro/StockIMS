'use client'

import dynamic from 'next/dynamic'
import { useCallback, useRef, useSyncExternalStore, type ReactElement } from 'react'
import { cn } from '@/lib/utils'

const ResponsiveContainer = dynamic(
  () => import('recharts').then((module) => module.ResponsiveContainer),
  { ssr: false },
)

const EMPTY_SIZE = '0x0'

export function MeasuredResponsiveContainer({
  children,
  className,
}: {
  children: ReactElement
  className?: string
}) {
  const elementRef = useRef<HTMLDivElement | null>(null)

  const setElement = useCallback((node: HTMLDivElement | null) => {
    elementRef.current = node
  }, [])
  const subscribe = useCallback((onStoreChange: () => void) => {
    const element = elementRef.current
    if (!element || typeof ResizeObserver === 'undefined') return () => undefined
    const observer = new ResizeObserver(onStoreChange)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const getSnapshot = useCallback(
    () => elementRef.current ? `${elementRef.current.clientWidth}x${elementRef.current.clientHeight}` : EMPTY_SIZE,
    [],
  )
  const size = useSyncExternalStore(subscribe, getSnapshot, () => EMPTY_SIZE)
  const [width, height] = size.split('x').map(Number)
  const ready = width > 0 && height > 0

  return (
    <div ref={setElement} className={cn('h-full min-h-0 w-full min-w-0', className)}>
      {ready ? (
        <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
          {children}
        </ResponsiveContainer>
      ) : null}
    </div>
  )
}
