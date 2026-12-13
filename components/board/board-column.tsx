'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { CaretLeft, CaretRight } from '@phosphor-icons/react'
import { autoScrollForElements } from '@atlaskit/pragmatic-drag-and-drop-auto-scroll/element'
import { combine } from '@atlaskit/pragmatic-drag-and-drop/combine'
import { dropTargetForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { BOARD_COLUMN_PAGE_SIZE, getBoardColumnPage } from '@/lib/board-pagination'
import { BoardCard } from './board-card'
import type { BoardItem, BoardStatus } from './types'

const tones: Record<string, string> = {
  slate: 'bg-slate-500',
  sky: 'bg-sky-500',
  violet: 'bg-violet-500',
  emerald: 'bg-emerald-500',
}

type BoardColumnProps = {
  status: BoardStatus
  title: string
  description: string
  tone: string
  items: BoardItem[]
  onOpen: (item: BoardItem) => void
  onMove: (item: BoardItem, status: BoardStatus, position: number) => void
  onArchive: (item: BoardItem) => void
  paginationKey: string
}

export function BoardColumn(props: BoardColumnProps) {
  return <BoardColumnPage key={props.paginationKey} {...props} />
}

function BoardColumnPage({
  status,
  title,
  description,
  tone,
  items,
  onOpen,
  onMove,
  onArchive,
}: BoardColumnProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [over, setOver] = useState(false)
  const [page, setPage] = useState(1)
  const pageDetails = getBoardColumnPage(items.length, page)
  const visibleItems = useMemo(
    () => items.slice(pageDetails.start, pageDetails.end),
    [items, pageDetails.end, pageDetails.start],
  )

  useEffect(() => {
    const element = ref.current
    if (!element) return
    return combine(
      dropTargetForElements({
        element,
        canDrop: ({ source }) => source.data.type === 'board-item',
        getData: () => ({
          type: 'board-column',
          status,
          position: Math.min(pageDetails.start + visibleItems.length, items.length),
        }),
        onDragEnter: () => setOver(true),
        onDragLeave: () => setOver(false),
        onDrop: () => setOver(false),
      }),
      autoScrollForElements({ element, getAllowedAxis: () => 'vertical' }),
    )
  }, [items.length, pageDetails.start, status, visibleItems.length])

  return (
    <section data-board-status={status} className="flex min-h-[460px] min-w-[280px] flex-1 flex-col rounded-xl border border-border/80 bg-muted/15">
      <header className="border-b border-border/75 px-3 py-3">
        <div className="flex items-center gap-2">
          <span className={cn('h-2.5 w-2.5 rounded-full', tones[tone])} />
          <h2 className="text-sm font-semibold">{title}</h2>
          <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">{items.length}</span>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{description}</p>
      </header>
      <div ref={ref} className={cn('flex min-h-[390px] flex-1 flex-col gap-3 overflow-y-auto p-3 transition-colors', over && 'bg-primary/[0.045]')}>
        {visibleItems.map((item, index) => (
          <BoardCard
            key={item.id}
            item={item}
            index={pageDetails.start + index}
            itemCount={items.length}
            archived={false}
            onOpen={() => onOpen(item)}
            onMove={(nextStatus, position) => onMove(item, nextStatus, position)}
            onArchive={() => onArchive(item)}
          />
        ))}
        {items.length === 0 && <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-border p-5 text-center text-xs text-muted-foreground">Drop a card here or create a new item.</div>}
      </div>
      {items.length > BOARD_COLUMN_PAGE_SIZE && (
        <footer className="flex items-center justify-between gap-2 border-t border-border/75 px-3 py-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            disabled={pageDetails.page <= 1}
            aria-label={`Previous ${title} page`}
            onClick={() => setPage(Math.max(1, pageDetails.page - 1))}
          >
            <CaretLeft className="h-4 w-4" />
          </Button>
          <span className="text-xs tabular-nums text-muted-foreground">Page {pageDetails.page} of {pageDetails.totalPages}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            disabled={pageDetails.page >= pageDetails.totalPages}
            aria-label={`Next ${title} page`}
            onClick={() => setPage(Math.min(pageDetails.totalPages, pageDetails.page + 1))}
          >
            <CaretRight className="h-4 w-4" />
          </Button>
        </footer>
      )}
    </section>
  )
}
