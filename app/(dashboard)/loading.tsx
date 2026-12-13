import { Skeleton } from '@/components/ui/skeleton'

export default function DashboardLoading() {
  return (
    <div className="w-full space-y-4 px-4 py-4 sm:px-6 lg:px-8" aria-busy="true" aria-label="Loading page">
      <p className="sr-only" role="status" aria-live="polite">Loading page</p>
      <section className="space-y-3 rounded-lg border border-border/80 bg-card p-4" aria-hidden="true">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-full max-w-xl" />
      </section>
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-hidden="true">
        {Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-28 w-full" />)}
      </section>
      <section className="space-y-3 rounded-lg border border-border/80 bg-card p-4" aria-hidden="true">
        <Skeleton className="h-10 w-full" />
        {Array.from({ length: 7 }, (_, index) => <Skeleton key={index} className="h-12 w-full" />)}
      </section>
    </div>
  )
}
