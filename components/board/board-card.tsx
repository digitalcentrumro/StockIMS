'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowsOutCardinal, Archive, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, CalendarBlank, ChatText, NotePencil } from '@phosphor-icons/react'
import { combine } from '@atlaskit/pragmatic-drag-and-drop/combine'
import { draggable, dropTargetForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter'
import { attachClosestEdge, extractClosestEdge, type Edge } from '@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { BOARD_COLUMNS, BOARD_STATUS_BADGE_CLASS, boardItemTypeLabel, boardStatusLabel, boardUserAvatarUrl, boardUserInitials, boardUserName, type BoardItem, type BoardStatus } from './types'

const DATE = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Europe/Bucharest' })

export function BoardCard({
  item,
  index,
  itemCount,
  archived,
  onOpen,
  onMove,
  onArchive,
}: {
  item: BoardItem
  index: number
  itemCount: number
  archived: boolean
  onOpen: () => void
  onMove: (status: BoardStatus, position: number) => void
  onArchive: () => void
}) {
  const cardRef = useRef<HTMLDivElement>(null)
  const handleRef = useRef<HTMLButtonElement>(null)
  const [dragging, setDragging] = useState(false)
  const [closestEdge, setClosestEdge] = useState<Edge | null>(null)
  const statusIndex = BOARD_COLUMNS.findIndex((column) => column.status === item.status)

  useEffect(() => {
    const element = cardRef.current
    const handle = handleRef.current
    if (!element || !handle || archived) return
    return combine(
      draggable({
        element,
        dragHandle: handle,
        getInitialData: () => ({ type: 'board-item', itemId: item.id, status: item.status, position: item.position, title: item.title }),
        onDragStart: () => setDragging(true),
        onDrop: () => setDragging(false),
      }),
      dropTargetForElements({
        element,
        canDrop: ({ source }) => source.data.type === 'board-item' && source.data.itemId !== item.id,
        getData: ({ input, element: target }) => attachClosestEdge(
          { type: 'board-card', itemId: item.id, status: item.status, position: item.position },
          { input, element: target, allowedEdges: ['top', 'bottom'] },
        ),
        onDrag: ({ self }) => setClosestEdge(extractClosestEdge(self.data)),
        onDragLeave: () => setClosestEdge(null),
        onDrop: () => setClosestEdge(null),
      }),
    )
  }, [archived, item.id, item.position, item.status, item.title])

  return (
    <div className="relative">
      {closestEdge === 'top' && <div className="absolute -top-1.5 left-2 right-2 z-10 h-0.5 rounded bg-primary" />}
      <div
        ref={cardRef}
        data-board-item-id={item.id}
        className={cn(
          'rounded-lg border border-border/80 bg-card p-3 shadow-sm transition-[opacity,border-color,box-shadow] hover:border-primary/35 hover:shadow-md',
          dragging && 'opacity-45',
          archived && 'bg-muted/25',
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70">
            <span className={cn('board-status-badge mb-1 inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide', BOARD_STATUS_BADGE_CLASS[item.status])}>
              {item.itemType === 'TASK' ? <NotePencil className="h-3 w-3" /> : <ChatText className="h-3 w-3" />}
              {boardItemTypeLabel(item.itemType)}
            </span>
            <span className="block break-words text-sm font-semibold text-foreground hover:underline">{item.title}</span>
          </button>
          {!archived && (
            <Button ref={handleRef} variant="ghost" size="icon" className="h-7 w-7 cursor-grab active:cursor-grabbing" aria-label={`Drag ${item.title}`}>
              <ArrowsOutCardinal className="h-4 w-4" />
            </Button>
          )}
        </div>
        {item.description && <p className="mt-2 line-clamp-2 text-xs leading-5 text-muted-foreground">{item.description}</p>}
        {item.dueDate && (
          <div className="mt-2 flex items-center gap-1 text-xs text-muted-foreground"><CalendarBlank className="h-3.5 w-3.5" />Due {DATE.format(new Date(item.dueDate))}</div>
        )}
        <div className="mt-3 grid grid-cols-2 gap-3 border-t border-border/70 pt-2 text-xs">
          <UserLine label="Created by" user={item.createdBy} />
          <UserLine label="Assigned to" user={item.assignee} />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-1 border-t border-border/70 pt-2">
          {!archived && (
            <>
              <Button variant="ghost" size="icon" className="h-7 w-7" disabled={statusIndex <= 0} aria-label={`Move ${item.title} to previous status`} onClick={() => onMove(BOARD_COLUMNS[statusIndex - 1]?.status || item.status, 0)}><ArrowLeft className="h-3.5 w-3.5" /></Button>
              <Button variant="ghost" size="icon" className="h-7 w-7" disabled={statusIndex >= BOARD_COLUMNS.length - 1} aria-label={`Move ${item.title} to next status`} onClick={() => onMove(BOARD_COLUMNS[statusIndex + 1]?.status || item.status, 0)}><ArrowRight className="h-3.5 w-3.5" /></Button>
              <Button variant="ghost" size="icon" className="h-7 w-7" disabled={index === 0} aria-label={`Move ${item.title} up`} onClick={() => onMove(item.status, index - 1)}><ArrowUp className="h-3.5 w-3.5" /></Button>
              <Button variant="ghost" size="icon" className="h-7 w-7" disabled={index >= itemCount - 1} aria-label={`Move ${item.title} down`} onClick={() => onMove(item.status, index + 1)}><ArrowDown className="h-3.5 w-3.5" /></Button>
              <Button variant="ghost" size="icon" className="ml-auto h-7 w-7" aria-label={`Archive ${item.title}`} onClick={onArchive}><Archive className="h-3.5 w-3.5" /></Button>
            </>
          )}
          {archived && <span className="text-muted-foreground">Archived from {boardStatusLabel(item.status)}</span>}
        </div>
      </div>
      {closestEdge === 'bottom' && <div className="absolute -bottom-1.5 left-2 right-2 z-10 h-0.5 rounded bg-primary" />}
    </div>
  )
}

function UserLine({ label, user }: { label: string; user: BoardItem['createdBy'] | null }) {
  return (
    <div className="min-w-0">
      <span className="mb-1 block text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{label}</span>
      {user ? (
        <Link href={`/profile?userId=${encodeURIComponent(user.id)}`} className="flex min-w-0 items-center gap-1.5 font-medium hover:underline">
          <Avatar src={boardUserAvatarUrl(user)} alt={boardUserName(user)} initials={boardUserInitials(user)} size="xs" />
          <span className="truncate">{boardUserName(user)}</span>
        </Link>
      ) : <span className="font-medium text-muted-foreground">Unassigned</span>}
    </div>
  )
}
