'use client'

import Link from 'next/link'
import { ArrowClockwise, WarningCircle } from '@phosphor-icons/react'

export function ServiceUnavailable({
  title = 'Application temporarily unavailable',
  description = 'The application could not reach its data services. Your data was not changed. Try again in a moment.',
}: {
  title?: string
  description?: string
}) {
  return (
    <main className="flex min-h-[min(32rem,70vh)] items-center justify-center p-6" aria-live="polite">
      <section className="w-full max-w-lg space-y-4 rounded-xl border border-border/80 bg-card p-6 text-center shadow-sm">
        <WarningCircle className="mx-auto h-10 w-10 text-amber-500" aria-hidden="true" />
        <div className="space-y-2">
          <h1 className="text-xl font-semibold text-foreground">{title}</h1>
          <p className="text-sm leading-6 text-muted-foreground">{description}</p>
        </div>
        <Link
          href="/dashboard"
          className="mx-auto inline-flex items-center gap-2 rounded-md border border-border bg-background px-3 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
        >
          <ArrowClockwise className="h-4 w-4" aria-hidden="true" />
          Try again
        </Link>
      </section>
    </main>
  )
}
