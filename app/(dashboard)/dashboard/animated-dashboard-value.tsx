'use client'

import { useEffect, useMemo, useRef, useSyncExternalStore, type CSSProperties } from 'react'

const numberFormatter = new Intl.NumberFormat('en-US')
const defaultDuration = 980
const easeOutCubic = (progress: number) => 1 - Math.pow(1 - progress, 3)

interface CountUpOptions {
  duration?: number
  delay?: number
  replayKey?: string | number
}

type CountUpStore = {
  getSnapshot: () => number
  getServerSnapshot: () => number
  subscribe: (listener: () => void) => () => void
}

function createCountUpStore(
  targetValue: number,
  duration: number,
  delay: number,
  replayKey: string | number | undefined,
): CountUpStore {
  void replayKey
  let displayValue = 0
  let animationFrame = 0
  let timeoutId = 0
  let started = false
  const listeners = new Set<() => void>()

  const emit = () => {
    listeners.forEach((listener) => listener())
  }

  const start = () => {
    if (started) return
    started = true

    if (targetValue === 0 || typeof window === 'undefined') {
      displayValue = 0
      emit()
      return
    }

    const shouldReduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const effectiveDuration = shouldReduceMotion ? 0 : duration
    if (effectiveDuration <= 0) {
      displayValue = targetValue
      emit()
      return
    }

    timeoutId = window.setTimeout(() => {
      const startTime = performance.now()

      const tick = (now: number) => {
        const progress = Math.min((now - startTime) / effectiveDuration, 1)
        const easedProgress = easeOutCubic(progress)
        const nextValue = Math.round(targetValue * easedProgress)
        if (nextValue !== displayValue) {
          displayValue = nextValue
          emit()
        }

        if (progress < 1) {
          animationFrame = requestAnimationFrame(tick)
        }
      }

      animationFrame = requestAnimationFrame(tick)
    }, delay)
  }

  return {
    getSnapshot: () => displayValue,
    getServerSnapshot: () => 0,
    subscribe: (listener) => {
      listeners.add(listener)
      start()

      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) {
          window.clearTimeout(timeoutId)
          cancelAnimationFrame(animationFrame)
        }
      }
    },
  }
}

function useCountUp(value: number, options: CountUpOptions = {}) {
  const { duration = defaultDuration, delay = 0, replayKey } = options
  const targetValue = Number.isFinite(value) ? value : 0
  const countUpStore = useMemo(
    () => createCountUpStore(targetValue, duration, delay, replayKey),
    [delay, duration, replayKey, targetValue],
  )

  return useSyncExternalStore(
    countUpStore.subscribe,
    countUpStore.getSnapshot,
    countUpStore.getServerSnapshot,
  )
}

interface AnimatedNumberProps {
  value: number
  className?: string
  duration?: number
  delay?: number
  replayKey?: string | number
  format?: 'plain' | 'number'
  prefix?: string
  suffix?: string
}

export function AnimatedNumber({
  value,
  className,
  duration,
  delay,
  replayKey,
  format = 'plain',
  prefix = '',
  suffix = '',
}: AnimatedNumberProps) {
  const displayValue = useCountUp(value, { duration, delay, replayKey })
  const formattedValue = useMemo(() => {
    const valueText = format === 'number' ? numberFormatter.format(displayValue) : String(displayValue)
    return `${prefix}${valueText}${suffix}`
  }, [displayValue, format, prefix, suffix])

  return <span className={className}>{formattedValue}</span>
}

interface AnimatedProgressBarProps {
  value: number
  max: number
  className?: string
  style?: CSSProperties
  duration?: number
  delay?: number
  replayKey?: string | number
  minPercent?: number
}

export function AnimatedProgressBar({
  value,
  max,
  className,
  style,
  duration,
  delay,
  replayKey,
  minPercent = 0,
}: AnimatedProgressBarProps) {
  const barRef = useRef<HTMLDivElement>(null)
  const targetPercent = max > 0 ? (value / max) * 100 : 0
  const width = value > 0 ? Math.max(targetPercent, minPercent) : 0
  const targetScale = Math.min(100, width) / 100
  const animationDuration = duration ?? defaultDuration
  const animationDelay = delay ?? 0

  useEffect(() => {
    const element = barRef.current
    if (!element) return
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduceMotion || animationDuration <= 0) {
      element.style.transform = `scaleX(${targetScale})`
      return
    }

    element.style.willChange = 'transform'
    const animation = element.animate(
      [
        { transform: 'scaleX(0)' },
        { transform: `scaleX(${targetScale})` },
      ],
      {
        duration: animationDuration,
        delay: animationDelay,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'both',
      },
    )
    void animation.finished
      .then(() => {
        element.style.willChange = 'auto'
      })
      .catch(() => {
        // Cancellation is expected when a dashboard value changes or unmounts.
      })
    return () => {
      animation.cancel()
      element.style.willChange = 'auto'
    }
  }, [animationDelay, animationDuration, delay, duration, replayKey, targetScale])

  return (
    <div
      ref={barRef}
      className={className}
      style={{
        ...style,
        width: '100%',
        transform: 'scaleX(0)',
        transformOrigin: 'left center',
      }}
    />
  )
}
