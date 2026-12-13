'use client'

import React, { useState } from 'react'
import { useSession } from 'next-auth/react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { FileText, FloppyDisk, PencilSimple, Plus, Trash, X } from '@phosphor-icons/react'
import { useToast } from '@/components/providers/toast-context'
import { formatDistanceToNow } from 'date-fns'
import { useQuery, useQueryClient } from '@tanstack/react-query'

const Edit = PencilSimple
const Save = FloppyDisk
const Trash2 = Trash

interface EquipmentNote {
  id: string
  note: string
  createdAt: string
  updatedAt: string
  user: {
    id: string
    username: string
    name: string | null
  }
}

interface EquipmentNotesProps {
  equipmentId: string
}

function useEquipmentNotes({ equipmentId }: EquipmentNotesProps) {
  const { data: session } = useSession()
  const toast = useToast()
  const queryClient = useQueryClient()
  const notesQueryKey = ['equipment', equipmentId, 'notes'] as const
  const { data: notes = [], isLoading: loading } = useQuery<EquipmentNote[]>({
    queryKey: notesQueryKey,
    queryFn: async () => {
      const res = await fetch(`/api/equipment/${equipmentId}/notes`)
      if (!res.ok) {
        throw new Error('Failed to fetch notes')
      }
      return res.json()
    },
    enabled: Boolean(equipmentId),
  })
  const [newNote, setNewNote] = useState('')
  const [addingNote, setAddingNote] = useState(false)
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null)
  const [editingNoteText, setEditingNoteText] = useState('')
  const [showAddNote, setShowAddNote] = useState(false)

  const handleAddNote = async () => {
    if (!newNote.trim() || !equipmentId) {
      return
    }

    setAddingNote(true)
    try {
      const res = await fetch(`/api/equipment/${equipmentId}/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: newNote }),
      })

      if (res.ok) {
        const note = await res.json()
        queryClient.setQueryData<EquipmentNote[]>(notesQueryKey, (previous = []) => [note, ...previous])
        setNewNote('')
        setShowAddNote(false)
        toast.showSuccess('Note added successfully')
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to add note')
      }
    } catch (error) {
      console.error('Failed to add note:', error)
      toast.showError('Failed to add note')
    } finally {
      setAddingNote(false)
    }
  }

  const handleEditNote = (note: EquipmentNote) => {
    setEditingNoteId(note.id)
    setEditingNoteText(note.note)
  }

  const handleSaveNote = async () => {
    if (!equipmentId || !editingNoteId || !editingNoteText.trim()) return

    try {
      const res = await fetch(`/api/equipment/${equipmentId}/notes`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ noteId: editingNoteId, note: editingNoteText }),
      })

      if (res.ok) {
        const updatedNote = await res.json()
        queryClient.setQueryData<EquipmentNote[]>(notesQueryKey, (previous = []) =>
          previous.map((note) => (note.id === editingNoteId ? updatedNote : note))
        )
        setEditingNoteId(null)
        setEditingNoteText('')
        toast.showSuccess('Note updated successfully')
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to update note')
      }
    } catch (error) {
      console.error('Failed to update note:', error)
      toast.showError('Failed to update note')
    }
  }

  const handleCancelEdit = () => {
    setEditingNoteId(null)
    setEditingNoteText('')
  }

  const handleDeleteNote = async (noteId: string) => {
    if (!equipmentId) return

    toast.showConfirm(
      'Are you sure you want to delete this note?',
      async () => {
        try {
          const res = await fetch(`/api/equipment/${equipmentId}/notes/${noteId}`, {
            method: 'DELETE',
          })

          if (res.ok) {
            queryClient.setQueryData<EquipmentNote[]>(notesQueryKey, (previous = []) =>
              previous.filter((note) => note.id !== noteId)
            )
            toast.showSuccess('Note deleted successfully')
          } else {
            const error = await res.json().catch(() => ({ error: 'Failed to delete note' }))
            toast.showError(error.error || 'Failed to delete note')
          }
        } catch (error) {
          console.error('Failed to delete note:', error)
          toast.showError('Failed to delete note')
        }
      }
    )
  }

  const canEditNote = (note: EquipmentNote): boolean => {
    if (!session?.user?.id) return false
    // Users can edit their own notes, or Owners can edit any note
    return note.user.id === session.user.id
  }

  const canDeleteNote = (note: EquipmentNote): boolean => {
    if (!session?.user?.id) return false
    // Users can delete their own notes, or Owners can delete any note
    return note.user.id === session.user.id || (session.user as any)?.role === 'Owner'
  }

  if (loading) {
    return (
      <Card className="border-0 shadow-none">
        <CardContent className="py-4">
          <div className="text-center text-muted-foreground">
            <p className="text-xs">Loading notes...</p>
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label className="text-sm font-semibold">Notes</Label>
        {!showAddNote && (
          <Button
            onClick={() => setShowAddNote(true)}
            variant="outline"
            size="sm"
            className="h-7 text-xs"
          >
            <Plus className="h-3 w-3 mr-1" />
            Add Note
          </Button>
        )}
      </div>

      {/* Add Note Form - shown when Add Note button is clicked */}
      {showAddNote && (
        <div className="space-y-2 p-2 border rounded bg-muted/20">
          <Textarea
            placeholder="Enter your note..."
            value={newNote}
            onChange={(e) => setNewNote(e.target.value)}
            rows={2}
            className="resize-none text-sm"
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <Button
              onClick={() => {
                setShowAddNote(false)
                setNewNote('')
              }}
              variant="outline"
              size="sm"
              className="h-7 text-xs"
            >
              Cancel
            </Button>
            <Button
              onClick={async () => {
                await handleAddNote()
                if (newNote.trim()) {
                  setShowAddNote(false)
                }
              }}
              disabled={!newNote.trim() || addingNote}
              size="sm"
              className="h-7 text-xs"
            >
              {addingNote ? 'Adding...' : 'Done'}
            </Button>
          </div>
        </div>
      )}

      {/* Notes List */}
      {notes.length === 0 ? (
        !showAddNote && (
          <p className="text-xs text-muted-foreground py-2">No notes</p>
        )
      ) : (
        <div className="space-y-2 max-h-48 overflow-y-auto">
          {notes.map((note) => (
            <div
              key={note.id}
              className="p-2 border rounded bg-muted/20 hover:bg-muted/40 transition-colors"
            >
              {editingNoteId === note.id ? (
                <div className="space-y-2">
                  <Textarea
                    value={editingNoteText}
                    onChange={(e) => setEditingNoteText(e.target.value)}
                    rows={2}
                    className="resize-none text-sm"
                  />
                  <div className="flex justify-end gap-2">
                    <Button
                      onClick={handleCancelEdit}
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                    >
                      Cancel
                    </Button>
                    <Button
                      onClick={handleSaveNote}
                      disabled={!editingNoteText.trim()}
                      size="sm"
                      className="h-7 text-xs"
                    >
                      Done
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <p className="text-xs text-foreground whitespace-pre-wrap break-words">
                    {note.note}
                  </p>
                  <div className="flex items-center justify-between mt-1.5 pt-1.5 border-t">
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span className="font-medium">
                        {note.user.name || note.user.username}
                      </span>
                      <span>•</span>
                      <span>{formatDistanceToNow(new Date(note.createdAt), { addSuffix: true })}</span>
                    </div>
                    {(canEditNote(note) || canDeleteNote(note)) && (
                      <div className="flex items-center gap-0.5">
                        {canEditNote(note) && (
                          <Button
                            onClick={() => handleEditNote(note)}
                            variant="ghost"
                            size="sm"
                            className="h-6 w-6 p-0"
                          >
                            <Edit className="h-3 w-3" />
                          </Button>
                        )}
                        {canDeleteNote(note) && (
                          <Button
                            onClick={() => handleDeleteNote(note.id)}
                            variant="ghost"
                            size="sm"
                            className="h-6 w-6 p-0 text-destructive hover:text-destructive"
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function EquipmentNotes(props: EquipmentNotesProps) {
  return useEquipmentNotes(props)
}






















