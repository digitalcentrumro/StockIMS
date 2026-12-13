'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useMutation, useQuery } from '@tanstack/react-query'
import { CalendarBlank, ChatText, ClockCounterClockwise, FloppyDisk, PencilSimple, SpinnerGap, Trash } from '@phosphor-icons/react'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { SearchableCombobox } from '@/components/ui/searchable-combobox'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/components/providers/toast-context'
import { canEditBoardNote } from '@/lib/board-note-policy'
import { BOARD_COLUMNS, boardStatusLabel, boardUserAvatarUrl, boardUserInitials, boardUserName, type BoardHistoryEntry, type BoardItemDetails, type BoardItemType, type BoardScope, type BoardStatus, type BoardUser } from './types'

const DATE_TIME = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Bucharest' })

async function fetchDetails(id: string) {
  const response = await fetch(`/api/kanban/${id}`, { cache: 'no-store' })
  if (!response.ok) throw new Error('Failed to load Board item details')
  return response.json() as Promise<{ item: BoardItemDetails; viewer: { id: string }; history: BoardHistoryEntry[] }>
}

export function BoardItemDialog({ itemId, scope, open, onOpenChange, onChanged }: {
  itemId: string | null
  scope: BoardScope
  open: boolean
  onOpenChange: (open: boolean) => void
  onChanged: () => void
}) {
  const query = useQuery({
    queryKey: ['board-item', itemId],
    queryFn: () => fetchDetails(itemId!),
    enabled: open && Boolean(itemId),
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange} closeOnOutsideClick>
      <DialogContent className="max-w-5xl" onClose={() => onOpenChange(false)}>
        <DialogHeader>
          <DialogTitle>{query.data?.item.title || 'Board item details'}</DialogTitle>
          <DialogDescription>Details, comments, and complete activity history.</DialogDescription>
        </DialogHeader>
        {query.isLoading && <div className="flex min-h-64 items-center justify-center"><SpinnerGap className="h-6 w-6 animate-spin text-muted-foreground" /></div>}
        {query.isError && <div className="rounded border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{query.error.message}</div>}
        {query.data && (
          <BoardItemDialogBody
            key={`${query.data.item.id}-${query.data.item.updatedAt}`}
            item={query.data.item}
            viewerId={query.data.viewer.id}
            history={query.data.history}
            scope={scope}
            onChanged={() => { void query.refetch(); onChanged() }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function BoardItemDialogBody({ item, viewerId, history, scope, onChanged }: { item: BoardItemDetails; viewerId: string; history: BoardHistoryEntry[]; scope: BoardScope; onChanged: () => void }) {
  const toast = useToast()
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- The keyed BoardItemDialogBody intentionally captures one editable snapshot and remounts when the server item version changes.
  const [title, setTitle] = useState(item.title)
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- The keyed BoardItemDialogBody intentionally captures one editable snapshot and remounts when the server item version changes.
  const [description, setDescription] = useState(item.description || '')
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- The keyed BoardItemDialogBody intentionally captures one editable snapshot and remounts when the server item version changes.
  const [itemType, setItemType] = useState<BoardItemType>(item.itemType)
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- The keyed BoardItemDialogBody intentionally captures one editable snapshot and remounts when the server item version changes.
  const [status, setStatus] = useState<BoardStatus>(item.status)
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- The keyed BoardItemDialogBody intentionally captures one editable snapshot and remounts when the server item version changes.
  const [dueDate, setDueDate] = useState(item.dueDate ? item.dueDate.slice(0, 10) : '')
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- The keyed BoardItemDialogBody intentionally captures one editable snapshot and remounts when the server item version changes.
  const [assigneeId, setAssigneeId] = useState(item.assignee?.id || '')
  const [assigneeSearch, setAssigneeSearch] = useState('')
  const [comment, setComment] = useState('')
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null)
  const [editingComment, setEditingComment] = useState('')
  const usersQuery = useQuery({
    queryKey: ['board-users', assigneeSearch],
    queryFn: async () => {
      const response = await fetch(`/api/kanban/users?query=${encodeURIComponent(assigneeSearch)}`, { cache: 'no-store' })
      if (!response.ok) throw new Error('Failed to load application users')
      return response.json() as Promise<{ users: BoardUser[] }>
    },
    enabled: scope === 'TEAM',
    staleTime: 30_000,
  })
  const userOptions = useMemo(() => [
    { value: '', label: 'Unassigned' },
    ...(usersQuery.data?.users || []).map((user) => ({ value: user.id, label: boardUserName(user), keywords: user.username })),
  ], [usersQuery.data])

  const save = useMutation({
    mutationFn: async () => {
      const response = await fetch(`/api/kanban/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          description: description || null,
          itemType,
          status,
          dueDate: dueDate ? new Date(`${dueDate}T12:00:00.000Z`).toISOString() : null,
          ...(scope === 'TEAM' ? { assigneeId: assigneeId || null } : {}),
          expectedUpdatedAt: item.updatedAt,
        }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || (response.status === 409 ? 'This item changed in another session. Reload and try again.' : 'Failed to save Board item'))
      return body
    },
    onSuccess: () => { toast.showSuccess('Board item updated'); onChanged() },
    onError: (error) => { toast.showError(error.message); onChanged() },
  })
  const addComment = useMutation({
    mutationFn: async () => {
      const response = await fetch(`/api/kanban/${item.id}/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: comment }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || 'Failed to add comment')
    },
    onSuccess: () => {
      setComment('')
      toast.showSuccess('Comment added')
      onChanged()
    },
    onError: (error) => toast.showError(error.message),
  })
  const editComment = useMutation({
    mutationFn: async ({ noteId, body }: { noteId: string; body: string }) => {
      const response = await fetch(`/api/kanban/${item.id}/notes/${noteId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body }),
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.error || 'Failed to edit comment')
    },
    onSuccess: () => {
      setEditingNoteId(null)
      setEditingComment('')
      toast.showSuccess('Comment updated')
      onChanged()
    },
    onError: (error) => toast.showError(error.message),
  })
  const deleteComment = useMutation({
    mutationFn: async (noteId: string) => {
      const response = await fetch(`/api/kanban/${item.id}/notes/${noteId}`, { method: 'DELETE' })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.error || 'Failed to delete comment')
    },
    onSuccess: () => {
      toast.showSuccess('Comment deleted')
      onChanged()
    },
    onError: (error) => toast.showError(error.message),
  })

  return (
    <div className="space-y-5">
      <div className="grid gap-3 rounded-lg border border-border/80 bg-muted/15 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <UserSummary label="Created by" user={item.createdBy} />
        <UserSummary label="Assigned to" user={item.assignee} />
        <Summary label="Created" value={DATE_TIME.format(new Date(item.createdAt))} />
        <Summary label="Updated" value={DATE_TIME.format(new Date(item.updatedAt))} />
      </div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.9fr)]">
        <section className="space-y-4 rounded-lg border border-border/80 p-4">
          <div className="flex items-center gap-2"><CalendarBlank className="h-4 w-4" /><h3 className="font-semibold">Details</h3></div>
          <div className="space-y-1.5"><Label htmlFor="board-title">Title</Label><Input id="board-title" value={title} onChange={(event) => setTitle(event.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="board-description">Description</Label><Textarea id="board-description" rows={5} value={description} onChange={(event) => setDescription(event.target.value)} /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <FieldSelect label="Type" value={itemType} onChange={(value) => setItemType(value as BoardItemType)} options={[['NOTE', 'Note'], ['TASK', 'Task']]} />
            <FieldSelect label="Status" value={status} onChange={(value) => setStatus(value as BoardStatus)} options={BOARD_COLUMNS.map((column) => [column.status, column.title])} />
            <div className="space-y-1.5"><Label htmlFor="board-due-date">Due date</Label><Input id="board-due-date" type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></div>
            {scope === 'TEAM' ? (
              <div className="space-y-1.5">
                <Label>Assigned to</Label>
                <SearchableCombobox
                  value={assigneeId}
                  options={userOptions}
                  onChange={(value) => setAssigneeId(String(value))}
                  ariaLabel="Assign Board item to application user"
                  placeholder="Unassigned"
                  searchPlaceholder="Search application users by name or username"
                  searchValue={assigneeSearch}
                  onSearchValueChange={setAssigneeSearch}
                  filterOptions={false}
                  loading={usersQuery.isFetching}
                />
              </div>
            ) : <Summary label="Personal assignee" value={boardUserName(item.assignee)} />}
          </div>
          <div className="flex justify-end"><Button onClick={() => save.mutate()} disabled={!title.trim() || save.isPending}><FloppyDisk className="h-4 w-4" />Save changes</Button></div>
        </section>
        <div className="space-y-5">
          <section className="rounded-lg border border-border/80 p-4">
            <div className="mb-3 flex items-center gap-2"><ChatText className="h-4 w-4" /><h3 className="font-semibold">Comments ({item.notes.length})</h3></div>
            <Textarea aria-label="New Board comment" rows={3} placeholder="Add a comment…" value={comment} onChange={(event) => setComment(event.target.value)} />
            <div className="mt-2 flex justify-end"><Button size="sm" onClick={() => addComment.mutate()} disabled={!comment.trim() || addComment.isPending}>Add comment</Button></div>
            <div className="mt-4 max-h-56 space-y-3 overflow-y-auto">
              {item.notes.map((note) => {
                const isOwnComment = note.author.id === viewerId
                const isEditing = editingNoteId === note.id
                const canEdit = isOwnComment && canEditBoardNote(note.createdAt)
                return (
                  <article key={note.id} className="rounded border border-border/70 bg-muted/20 p-3 text-sm">
                    <div className="flex items-start justify-between gap-2">
                      <UserLink user={note.author} />
                      {isOwnComment && (
                        <div className="flex shrink-0 items-center gap-1">
                          {canEdit && !isEditing && <Button type="button" variant="ghost" size="icon" className="h-7 w-7" aria-label="Edit comment" onClick={() => { setEditingNoteId(note.id); setEditingComment(note.body) }}><PencilSimple className="h-3.5 w-3.5" /></Button>}
                          <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-destructive" aria-label="Delete comment" disabled={deleteComment.isPending} onClick={() => deleteComment.mutate(note.id)}><Trash className="h-3.5 w-3.5" /></Button>
                        </div>
                      )}
                    </div>
                    {isEditing ? (
                      <div className="mt-2 space-y-2">
                        <Textarea aria-label="Edit Board comment" rows={3} value={editingComment} onChange={(event) => setEditingComment(event.target.value)} />
                        <div className="flex justify-end gap-2">
                          <Button type="button" variant="ghost" size="sm" onClick={() => { setEditingNoteId(null); setEditingComment('') }}>Cancel</Button>
                          <Button type="button" size="sm" disabled={!editingComment.trim() || editComment.isPending} onClick={() => editComment.mutate({ noteId: note.id, body: editingComment.trim() })}>Save</Button>
                        </div>
                      </div>
                    ) : <p className="mt-2 whitespace-pre-wrap text-muted-foreground">{note.body}</p>}
                    <p className="mt-2 text-xs text-muted-foreground">{DATE_TIME.format(new Date(note.createdAt))}{note.updatedAt !== note.createdAt ? ' · Edited' : ''}</p>
                  </article>
                )
              })}
              {item.notes.length === 0 && <p className="text-sm text-muted-foreground">No comments yet.</p>}
            </div>
          </section>
          <section className="rounded-lg border border-border/80 p-4">
            <div className="mb-3 flex items-center gap-2"><ClockCounterClockwise className="h-4 w-4" /><h3 className="font-semibold">Activity history ({history.length})</h3></div>
            <div className="max-h-72 space-y-3 overflow-y-auto">
              {history.map((entry) => <div key={entry.id} className="border-l-2 border-border pl-3 text-sm"><p className="font-medium">{entry.details.summary || entry.action}</p><div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">{entry.actor && <UserLink user={entry.actor} />}<span>· {DATE_TIME.format(new Date(entry.createdAt))}</span></div></div>)}
              {history.length === 0 && <p className="text-sm text-muted-foreground">No recorded activity.</p>}
            </div>
          </section>
        </div>
      </div>
      {item.archivedAt && <p className="rounded border border-amber-500/30 bg-amber-500/10 p-3 text-sm">Archived {DATE_TIME.format(new Date(item.archivedAt))}. Restore it from the Board history filter.</p>}
      {!item.archivedAt && <p className="text-xs text-muted-foreground">Current status: {boardStatusLabel(item.status)}</p>}
    </div>
  )
}

function FieldSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: string[][] }) {
  return <div className="space-y-1.5"><Label>{label}</Label><Select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} className="h-9">{options.map(([optionValue, optionLabel]) => <option key={optionValue} value={optionValue}>{optionLabel}</option>)}</Select></div>
}

function Summary({ label, value }: { label: string; value: string }) {
  return <div><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-sm font-semibold">{value}</p></div>
}

function UserSummary({ label, user }: { label: string; user: BoardUser | null }) {
  return <div><p className="text-xs text-muted-foreground">{label}</p><div className="mt-1">{user ? <UserLink user={user} /> : <span className="text-sm font-semibold text-muted-foreground">Unassigned</span>}</div></div>
}

function UserLink({ user }: { user: BoardUser }) {
  return <Link href={`/profile?userId=${encodeURIComponent(user.id)}`} className="inline-flex min-w-0 items-center gap-1.5 font-semibold hover:underline"><Avatar src={boardUserAvatarUrl(user)} alt={boardUserName(user)} initials={boardUserInitials(user)} size="xs" /><span className="truncate">{boardUserName(user)}</span></Link>
}
