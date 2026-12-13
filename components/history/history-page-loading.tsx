'use client'

import { Skeleton } from '@/components/ui/skeleton'

export function HistoryPageLoading({
  title,
  description,
}: {
  title: string
  description: string
}) {
  return (
    <main className="w-full space-y-4 px-4 py-4 sm:px-6 lg:px-8" aria-busy="true" aria-label={`Loading ${title}`}>
      <p className="sr-only" role="status" aria-live="polite">Loading {title}</p>
      <section className="rounded-lg border border-border/80 bg-card p-4">
        <div className="flex items-start gap-3">
          <Skeleton className="h-10 w-10 rounded-md" />
          <div className="space-y-2">
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
            <p className="text-sm text-muted-foreground">{description}</p>
          </div>
        </div>
      </section>
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-hidden="true">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="space-y-3 rounded-lg border border-border/70 bg-card p-4">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-8 w-20" />
            <Skeleton className="h-3 w-32" />
          </div>
        ))}
      </section>
      <section className="rounded-lg border border-border/70 bg-card p-4" aria-hidden="true">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
          {Array.from({ length: 5 }, (_, index) => <Skeleton key={index} className="h-10 w-full" />)}
        </div>
      </section>
      <section className="overflow-hidden rounded-lg border border-border/70 bg-card" aria-hidden="true">
        <div className="border-b border-border/70 p-4"><Skeleton className="h-5 w-44" /></div>
        <div className="space-y-3 p-4">
          {Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-12 w-full" />)}
        </div>
      </section>
    </main>
  )
}
