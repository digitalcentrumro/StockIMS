'use client'

import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { autoScrollWindowForElements } from '@atlaskit/pragmatic-drag-and-drop-auto-scroll/element'
import { monitorForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter'
import { extractClosestEdge } from '@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge'
import { announce, cleanup as cleanupLiveRegion } from '@atlaskit/pragmatic-drag-and-drop-live-region'
import { Archive, CheckCircle, Clock, Kanban, MagnifyingGlass, Plus, SpinnerGap, UserCircle, Wrench } from '@phosphor-icons/react'
import { BoardColumn } from '@/components/board/board-column'
import { BoardItemDialog } from '@/components/board/board-item-dialog'
import { BOARD_COLUMNS, boardItemTypeLabel, boardStatusLabel, boardUserName, type BoardArchiveFilter, type BoardItem, type BoardItemType, type BoardResponse, type BoardScope, type BoardStatus, type BoardUser } from '@/components/board/types'
import { useToast } from '@/components/providers/toast-context'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { SearchableCombobox } from '@/components/ui/searchable-combobox'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'

async function requestJson(url: string, init?: RequestInit) {
  const response = await fetch(url, { cache: 'no-store', ...init })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(body.error || 'Board request failed') as Error & { status?: number }
    error.status = response.status
    throw error
  }
  return body
}

function buildBoardUrl(scope: BoardScope, filters: { query: string; itemType: string; assigneeId: string; status: string; archived: BoardArchiveFilter }) {
  const params = new URLSearchParams({ scope, archived: filters.archived })
  if (filters.query) params.set('query', filters.query)
  if (filters.itemType) params.set('itemType', filters.itemType)
  if (filters.assigneeId) params.set('assigneeId', filters.assigneeId)
  if (filters.status) params.set('status', filters.status)
  return `/api/kanban?${params.toString()}`
}

function reorderLocally(items: BoardItem[], itemId: string, status: BoardStatus, position: number) {
  const moving = items.find((item) => item.id === itemId)
  if (!moving) return items
  const without = items.filter((item) => item.id !== itemId)
  const target = without.filter((item) => item.status === status).sort((a, b) => a.position - b.position)
  const index = Math.max(0, Math.min(position, target.length))
  target.splice(index, 0, { ...moving, status })
  const normalizedTarget = target.map((item, itemIndex) => ({ ...item, position: itemIndex }))
  const targetIds = new Set(normalizedTarget.map((item) => item.id))
  return [...without.filter((item) => !targetIds.has(item.id)), ...normalizedTarget]
}

export default function BoardPage() {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [scope, setScope] = useState<BoardScope>('PERSONAL')
  const [queryText, setQueryText] = useState('')
  const deferredQuery = useDeferredValue(queryText.trim())
  const [itemTypeFilter, setItemTypeFilter] = useState('')
  const [assigneeFilter, setAssigneeFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [archiveFilter, setArchiveFilter] = useState<BoardArchiveFilter>('ACTIVE')
  const [assigneeSearch, setAssigneeSearch] = useState('')
  const [selectedItem, setSelectedItem] = useState<BoardItem | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newDescription, setNewDescription] = useState('')
  const [newType, setNewType] = useState<BoardItemType>('NOTE')
  const [newAssigneeId, setNewAssigneeId] = useState('')
  const [newDueDate, setNewDueDate] = useState('')
  const [retentionDays, setRetentionDays] = useState('14')
  const [autoArchiveOpen, setAutoArchiveOpen] = useState(false)
  const filters = useMemo(() => ({ query: deferredQuery, itemType: itemTypeFilter, assigneeId: assigneeFilter, status: statusFilter, archived: archiveFilter }), [archiveFilter, assigneeFilter, deferredQuery, itemTypeFilter, statusFilter])
  const boardKey = useMemo(() => ['board', scope, filters] as const, [filters, scope])
  const boardQuery = useQuery({
    queryKey: boardKey,
    queryFn: () => requestJson(buildBoardUrl(scope, filters)) as Promise<BoardResponse>,
    placeholderData: (previousData, previousQuery) => {
      const previousKey = previousQuery?.queryKey as readonly [string, BoardScope, typeof filters] | undefined
      return previousKey?.[1] === scope && previousKey?.[2]?.archived === archiveFilter ? previousData : undefined
    },
    staleTime: 15_000,
  })
  const boardDataRef = useRef<BoardResponse | undefined>(boardQuery.data)

  const usersQuery = useQuery({
    queryKey: ['board-users', assigneeSearch],
    queryFn: () => requestJson(`/api/kanban/users?query=${encodeURIComponent(assigneeSearch)}`) as Promise<{ users: BoardUser[] }>,
    enabled: scope === 'TEAM',
    staleTime: 30_000,
  })
  const assigneeOptions = useMemo(() => [
    { value: '', label: 'All assignees' },
    { value: 'ME', label: 'Assigned to me' },
    ...(usersQuery.data?.users || []).map((user) => ({ value: user.id, label: boardUserName(user), keywords: user.username })),
  ], [usersQuery.data])
  const createAssigneeOptions = useMemo(() => [
    { value: '', label: 'Unassigned' },
    ...(usersQuery.data?.users || []).map((user) => ({ value: user.id, label: boardUserName(user), keywords: user.username })),
  ], [usersQuery.data])

  const moveMutation = useMutation({
    mutationFn: async ({ item, status, position }: { item: BoardItem; status: BoardStatus; position: number }) => requestJson(`/api/kanban/${item.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, position, expectedUpdatedAt: item.updatedAt }),
    }),
    onMutate: async ({ item, status, position }) => {
      await queryClient.cancelQueries({ queryKey: boardKey })
      const previous = queryClient.getQueryData<BoardResponse>(boardKey)
      if (previous) queryClient.setQueryData<BoardResponse>(boardKey, { ...previous, items: reorderLocally(previous.items, item.id, status, position) })
      return { previous }
    },
    onError: (error, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(boardKey, context.previous)
      toast.showError((error as Error & { status?: number }).status === 409 ? 'This card changed in another session. The latest Board has been restored.' : error.message)
    },
    onSuccess: (_data, variables) => announce(`${variables.item.title} moved to ${boardStatusLabel(variables.status)}`),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ['board'] }),
  })
  const moveItemRef = useRef(moveMutation.mutate)

  const archiveMutation = useMutation({
    mutationFn: ({ item, archived }: { item: BoardItem; archived: boolean }) => requestJson(`/api/kanban/${item.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ archived, expectedUpdatedAt: item.updatedAt }),
    }),
    onSuccess: (_body, { archived }) => { toast.showSuccess(archived ? 'Board item archived' : 'Board item restored'); void queryClient.invalidateQueries({ queryKey: ['board'] }) },
    onError: (error) => { toast.showError(error.message); void queryClient.invalidateQueries({ queryKey: ['board'] }) },
  })

  const createMutation = useMutation({
    mutationFn: () => requestJson('/api/kanban', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope,
        itemType: newType,
        title: newTitle,
        description: newDescription || null,
        ...(scope === 'TEAM' ? { assigneeId: newAssigneeId || null } : {}),
        dueDate: newDueDate ? new Date(`${newDueDate}T12:00:00.000Z`).toISOString() : null,
      }),
    }),
    onSuccess: () => {
      toast.showSuccess(`${newType === 'TASK' ? 'Task' : 'Note'} created`)
      setNewTitle(''); setNewDescription(''); setNewAssigneeId(''); setNewDueDate(''); setShowCreate(false)
      void queryClient.invalidateQueries({ queryKey: ['board'] })
    },
    onError: (error) => toast.showError(error.message),
  })

  const settingsMutation = useMutation({
    mutationFn: () => requestJson('/api/kanban/settings', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ autoArchiveDays: Number(retentionDays) }),
    }),
    onSuccess: () => {
      toast.showSuccess('Board retention updated')
      setAutoArchiveOpen(false)
      void queryClient.invalidateQueries({ queryKey: ['board'] })
    },
    onError: (error) => toast.showError(error.message),
  })

  useEffect(() => {
    boardDataRef.current = boardQuery.data
    moveItemRef.current = moveMutation.mutate
  }, [boardQuery.data, moveMutation.mutate])

  useEffect(() => {
    const stopMonitoring = monitorForElements({
      canMonitor: ({ source }) => source.data.type === 'board-item',
      onDragStart: ({ source }) => announce(`Picked up ${String(source.data.title || 'Board card')}`),
      onDrop: ({ source, location }) => {
        const item = boardDataRef.current?.items.find((candidate) => candidate.id === source.data.itemId)
        if (!item) return
        const target = location.current.dropTargets[0]
        if (!target) return
        const data = target.data
        if (data.type === 'board-card') {
          const status = data.status as BoardStatus
          const cards = (boardDataRef.current?.items || []).filter((candidate) => candidate.status === status).sort((a, b) => a.position - b.position)
          const targetIndex = cards.findIndex((candidate) => candidate.id === data.itemId)
          const edge = extractClosestEdge(data)
          moveItemRef.current({ item, status, position: Math.max(0, targetIndex + (edge === 'bottom' ? 1 : 0)) })
        } else if (data.type === 'board-column') {
          moveItemRef.current({ item, status: data.status as BoardStatus, position: Number(data.position || 0) })
        }
      },
    })
    const stopWindowScroll = autoScrollWindowForElements()
    return () => { stopMonitoring(); stopWindowScroll(); cleanupLiveRegion() }
  }, [])

  const itemsByStatus = useMemo(() => Object.fromEntries(BOARD_COLUMNS.map((column) => [column.status, (boardQuery.data?.items || []).filter((item) => item.status === column.status).sort((a, b) => a.position - b.position)])) as Record<BoardStatus, BoardItem[]>, [boardQuery.data?.items])
  const columnPaginationKey = useMemo(
    () => JSON.stringify([scope, filters]),
    [filters, scope],
  )
  const stats = boardQuery.data?.stats || { open: 0, inProgress: 0, assignedToMe: 0, completedThisWeek: 0 }

  return (
    <div className="space-y-5 p-4 sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-card p-4 shadow-sm">
        <div className="flex items-center gap-3"><span className="rounded-lg border border-border bg-muted p-2"><Kanban className="h-5 w-5" /></span><div><h1 className="text-xl font-semibold">Board</h1><p className="text-sm text-muted-foreground">Personal notes and lightweight shared team tasks.</p></div></div>
        <Button onClick={() => setShowCreate(true)}><Plus className="h-4 w-4" />New {scope === 'PERSONAL' ? 'personal' : 'shared'} item</Button>
      </header>

      <Tabs value={scope} onValueChange={(value) => { setScope(value as BoardScope); setArchiveFilter('ACTIVE'); setAssigneeFilter('') }}>
        <TabsList><TabsTrigger value="PERSONAL">Personal</TabsTrigger><TabsTrigger value="TEAM">Team Shared</TabsTrigger></TabsList>
      </Tabs>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon={Archive} label="Open" value={stats.open} />
        <Stat icon={Clock} label="In Progress" value={stats.inProgress} />
        <Stat icon={UserCircle} label="Assigned to Me" value={stats.assignedToMe} />
        <Stat icon={CheckCircle} label="Completed This Week" value={stats.completedThisWeek} />
      </div>

      <Dialog open={showCreate} onOpenChange={setShowCreate} closeOnOutsideClick>
        <DialogContent className="max-w-3xl" onClose={() => setShowCreate(false)}>
          <DialogHeader>
            <DialogTitle>Create {scope === 'PERSONAL' ? 'a personal' : 'a Team Shared'} item</DialogTitle>
            <DialogDescription>Add a note or task to the {scope === 'PERSONAL' ? 'Personal' : 'Team Shared'} Board.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 md:grid-cols-2">
            <FieldSelect label="Type" value={newType} onChange={(value) => setNewType(value as BoardItemType)} options={[['NOTE', 'Note'], ['TASK', 'Task']]} />
            <div className="space-y-1.5"><Label htmlFor="new-board-title">Title</Label><Input id="new-board-title" value={newTitle} onChange={(event) => setNewTitle(event.target.value)} placeholder="Short, clear title" /></div>
            <div className="space-y-1.5 md:col-span-2"><Label htmlFor="new-board-description">Description</Label><Textarea id="new-board-description" rows={4} value={newDescription} onChange={(event) => setNewDescription(event.target.value)} placeholder="Optional details" /></div>
            <div className="space-y-1.5"><Label htmlFor="new-board-due">Due date</Label><Input id="new-board-due" type="date" value={newDueDate} onChange={(event) => setNewDueDate(event.target.value)} /></div>
            {scope === 'TEAM' ? <div className="space-y-1.5"><Label>Assigned to</Label><SearchableCombobox value={newAssigneeId} options={createAssigneeOptions} onChange={(value) => setNewAssigneeId(String(value))} ariaLabel="Assign new Team Shared item" placeholder="Unassigned" searchPlaceholder="Search users by name or username" searchValue={assigneeSearch} onSearchValueChange={setAssigneeSearch} filterOptions={false} loading={usersQuery.isFetching} /></div> : <div className="flex items-end pb-2 text-sm text-muted-foreground">Assigned automatically to you</div>}
            <div className="flex justify-end gap-2 md:col-span-2"><Button type="button" variant="ghost" onClick={() => setShowCreate(false)}>Cancel</Button><Button disabled={!newTitle.trim() || createMutation.isPending} onClick={() => createMutation.mutate()}>{createMutation.isPending ? <SpinnerGap className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}Create</Button></div>
          </div>
        </DialogContent>
      </Dialog>

      <section className="rounded-xl border border-border/80 bg-card p-4 shadow-sm">
        <div className={`grid gap-3 md:grid-cols-2 ${boardQuery.data?.viewer.canManageSettings ? 'xl:grid-cols-6' : 'xl:grid-cols-5'}`}>
            <div className="min-w-0 space-y-1.5"><Label htmlFor="board-search">Search</Label><div className="relative"><MagnifyingGlass className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input id="board-search" className="h-10 pl-9 pr-9" value={queryText} onChange={(event) => setQueryText(event.target.value)} placeholder="Search title, description, creator, or assignee" />{boardQuery.isFetching && !boardQuery.isLoading && <SpinnerGap aria-label="Updating Board results" className="absolute right-3 top-3 h-4 w-4 animate-spin text-muted-foreground" />}</div></div>
          <FieldSelect label="Type" value={itemTypeFilter} onChange={setItemTypeFilter} options={[['', 'All types'], ['NOTE', 'Notes'], ['TASK', 'Tasks']]} />
          <div className="min-w-0 space-y-1.5"><Label>Assignee</Label><SearchableCombobox value={assigneeFilter} options={scope === 'TEAM' ? assigneeOptions : assigneeOptions.slice(0, 2)} onChange={(value) => setAssigneeFilter(String(value))} ariaLabel="Filter Board by assignee" placeholder="All assignees" searchPlaceholder="Search application users" searchValue={assigneeSearch} onSearchValueChange={setAssigneeSearch} filterOptions={false} loading={usersQuery.isFetching} /></div>
          <FieldSelect label="Status" value={statusFilter} onChange={setStatusFilter} options={[['', 'All statuses'], ...BOARD_COLUMNS.map((column) => [column.status, column.title])]} />
          <FieldSelect label="Archived state" value={archiveFilter} onChange={(value) => setArchiveFilter(value as BoardArchiveFilter)} options={[['ACTIVE', 'Active Board'], ['ARCHIVED', 'Board History'], ['ALL', 'Active + archived']]} />
          {boardQuery.data?.viewer.canManageSettings && (
            <div className="min-w-0 space-y-1.5">
              <Label>Board automation</Label>
              <Button
                type="button"
                variant="outline"
                className="h-10 w-full"
                onClick={() => {
                  setRetentionDays(String(boardQuery.data?.settings.autoArchiveDays ?? 14))
                  setAutoArchiveOpen(true)
                }}
              >
                <Wrench className="h-4 w-4" />
                Auto-archive
              </Button>
            </div>
          )}
        </div>
      </section>

      <Dialog open={autoArchiveOpen} onOpenChange={setAutoArchiveOpen} closeOnOutsideClick>
        <DialogContent className="max-w-md" onClose={() => setAutoArchiveOpen(false)}>
          <DialogHeader>
            <DialogTitle>Auto-archive Done</DialogTitle>
            <DialogDescription>Choose how long completed Board items remain visible before they move to Board History.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="board-retention">Archive Done items after</Label>
              <div className="flex items-center gap-2">
                <Input
                  id="board-retention"
                  className="w-24 text-center"
                  type="number"
                  min={1}
                  max={365}
                  value={retentionDays}
                  onChange={(event) => setRetentionDays(event.target.value.slice(0, 3))}
                />
                <span className="text-sm text-muted-foreground">days</span>
              </div>
              <p className="text-xs text-muted-foreground">Current saved setting: {boardQuery.data?.settings.autoArchiveDays ?? 14} days.</p>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setAutoArchiveOpen(false)}>Cancel</Button>
              <Button
                type="button"
                onClick={() => settingsMutation.mutate()}
                disabled={settingsMutation.isPending || Number(retentionDays) < 1 || Number(retentionDays) > 365}
              >
                {settingsMutation.isPending ? <SpinnerGap className="h-4 w-4 animate-spin" /> : <Wrench className="h-4 w-4" />}
                Save
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {boardQuery.isLoading && <div className="flex min-h-80 items-center justify-center"><SpinnerGap className="h-7 w-7 animate-spin text-muted-foreground" /></div>}
      {boardQuery.isError && <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-6 text-center text-destructive">{boardQuery.error.message}</div>}
      {boardQuery.data && archiveFilter === 'ACTIVE' && (
        <div className="flex gap-4 overflow-x-auto pb-2">
          {BOARD_COLUMNS.map((column) => <BoardColumn key={column.status} {...column} items={itemsByStatus[column.status]} paginationKey={columnPaginationKey} onOpen={setSelectedItem} onMove={(item, status, position) => moveMutation.mutate({ item, status, position })} onArchive={(item) => archiveMutation.mutate({ item, archived: true })} />)}
        </div>
      )}
      {boardQuery.data && archiveFilter !== 'ACTIVE' && (
        <section className="overflow-hidden rounded-xl border border-border/80 bg-card shadow-sm">
          <div className="border-b border-border/80 px-4 py-3"><h2 className="font-semibold">{archiveFilter === 'ARCHIVED' ? 'Board History' : 'All Board items'}</h2><p className="text-sm text-muted-foreground">Archived items remain available and can be restored.</p></div>
          <div className="divide-y divide-border/70">
            {boardQuery.data.items.map((item) => <div key={item.id} className="grid items-center gap-3 px-4 py-3 sm:grid-cols-[minmax(220px,1fr)_130px_180px_180px_auto]"><button type="button" className="text-left font-semibold hover:underline" onClick={() => setSelectedItem(item)}>{item.title}<span className="mt-0.5 block text-xs font-normal text-muted-foreground">{boardItemTypeLabel(item.itemType)}</span></button><span className="text-sm">{boardStatusLabel(item.status)}</span><UserLink user={item.createdBy} fallback="Unknown creator" /><UserLink user={item.assignee} fallback="Unassigned" /><div className="flex justify-end">{item.archivedAt ? <Button size="sm" variant="outline" onClick={() => archiveMutation.mutate({ item, archived: false })}>Restore</Button> : <Button size="sm" variant="ghost" onClick={() => archiveMutation.mutate({ item, archived: true })}>Archive</Button>}</div></div>)}
            {boardQuery.data.items.length === 0 && <div className="p-10 text-center text-sm text-muted-foreground">No Board items match the current filters.</div>}
          </div>
        </section>
      )}

      <BoardItemDialog itemId={selectedItem?.id || null} scope={scope} open={Boolean(selectedItem)} onOpenChange={(open) => { if (!open) setSelectedItem(null) }} onChanged={() => void queryClient.invalidateQueries({ queryKey: ['board'] })} />
    </div>
  )
}

function Stat({ icon: Icon, label, value }: { icon: typeof Archive; label: string; value: number }) {
  return <div className="rounded-xl border border-border/80 bg-card p-4 shadow-sm"><div className="flex items-center justify-between"><div><p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p></div><span className="rounded-lg bg-muted p-2"><Icon className="h-5 w-5" /></span></div></div>
}

function FieldSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: string[][] }) {
  return <div className="min-w-0 space-y-1.5"><Label>{label}</Label><Select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} className="h-10 w-full">{options.map(([optionValue, optionLabel]) => <option key={optionValue} value={optionValue}>{optionLabel}</option>)}</Select></div>
}

function UserLink({ user, fallback }: { user: BoardUser | null; fallback: string }) {
  return user ? <Link href={`/profile?userId=${encodeURIComponent(user.id)}`} className="truncate text-sm font-medium hover:underline">{boardUserName(user)}</Link> : <span className="text-sm text-muted-foreground">{fallback}</span>
}
