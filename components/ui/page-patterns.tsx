"use client"

import { useState } from 'react'
import { CaretLeft, CaretRight } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

type PaginationProps = {
  page: number
  pageCount: number
  onPageChange: (page: number) => void
  itemLabel?: string
  totalItems?: number
  pageSize?: number
  className?: string
  disabled?: boolean
}

export function Pagination(props: PaginationProps) {
  return <PaginationState key={`${props.page}:${props.disabled ? 'disabled' : 'ready'}`} {...props} />
}

function PaginationState({
  page,
  pageCount,
  onPageChange,
  itemLabel = 'results',
  totalItems,
  pageSize,
  className,
  disabled = false,
}: PaginationProps) {
  const safePageCount = Math.max(1, pageCount)
  const safePage = Math.min(Math.max(1, page), safePageCount)
  const [jumpOpen, setJumpOpen] = useState(false)
  const [jumpPage, setJumpPage] = useState(String(safePage))
  const [navigationPending, setNavigationPending] = useState(false)

  const controlsDisabled = disabled || navigationPending

  const goToPage = (nextPage: number) => {
    if (controlsDisabled) return
    if (!Number.isFinite(nextPage)) return
    const targetPage = Math.min(Math.max(1, Math.round(nextPage)), safePageCount)
    if (targetPage === safePage) {
      setJumpOpen(false)
      return
    }
    // Lock synchronously on the first click. The parent query's `disabled`
    // state arrives on the next render, which otherwise leaves a small window
    // where rapid clicks can enqueue navigation against stale table data.
    setNavigationPending(true)
    onPageChange(targetPage)
    setJumpOpen(false)
  }

  const firstItem = typeof totalItems === 'number' && totalItems > 0 && pageSize
    ? (safePage - 1) * pageSize + 1
    : undefined
  const lastItem = firstItem !== undefined && pageSize
    ? Math.min(safePage * pageSize, totalItems ?? 0)
    : undefined

  return (
    <nav aria-label="Pagination" aria-busy={controlsDisabled} className={cn('flex flex-col gap-3 border-t pt-3 sm:flex-row sm:items-center sm:justify-between', className)}>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {firstItem !== undefined && lastItem !== undefined
          ? `Showing ${firstItem}-${lastItem} of ${totalItems} ${itemLabel}`
          : `Page ${safePage} of ${safePageCount}`}
        {typeof totalItems === 'number' ? ` · ${totalItems} ${itemLabel}` : ''}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" disabled={controlsDisabled || safePage <= 1} onClick={() => goToPage(1)} aria-label="Go to first page">
          First
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={controlsDisabled || safePage <= 1}
          onClick={() => goToPage(safePage - 1)}
          aria-label="Go to previous page"
        >
          <CaretLeft className="h-4 w-4" />
          Previous
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="min-w-24"
          disabled={controlsDisabled}
          onClick={() => {
            setJumpPage(String(safePage))
            setJumpOpen(true)
          }}
          aria-label={`Jump to page, currently page ${safePage} of ${safePageCount}`}
        >
          Page {safePage} of {safePageCount}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={controlsDisabled || safePage >= safePageCount}
          onClick={() => goToPage(safePage + 1)}
          aria-label="Go to next page"
        >
          Next
          <CaretRight className="h-4 w-4" />
        </Button>
        <Button type="button" variant="outline" size="sm" disabled={controlsDisabled || safePage >= safePageCount} onClick={() => goToPage(safePageCount)} aria-label="Go to last page">
          Last
        </Button>
      </div>
      <Dialog open={jumpOpen} onOpenChange={setJumpOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Jump to page</DialogTitle>
            <DialogDescription>Enter a page number from 1 to {safePageCount}.</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); goToPage(Number(jumpPage)) }}>
            <Input type="number" min={1} max={safePageCount} value={jumpPage} onChange={(event) => setJumpPage(event.target.value)} aria-label="Page number" disabled={controlsDisabled} autoFocus />
            <div className="flex justify-between gap-2">
              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" disabled={controlsDisabled} onClick={() => goToPage(1)}>First page</Button>
                <Button type="button" variant="outline" size="sm" disabled={controlsDisabled} onClick={() => goToPage(safePageCount)}>Last page</Button>
              </div>
              <Button type="submit" size="sm" disabled={controlsDisabled}>Go</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </nav>
  )
}
