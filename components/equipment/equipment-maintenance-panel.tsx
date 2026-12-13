'use client'

import { useCallback, useEffect, useState } from 'react'
import { ArrowCounterClockwise, FileText, PencilSimple, Trash, UploadSimple, Wrench } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/components/providers/toast-context'

interface MaintenanceRecord {
  id: string
  status: string
  provider: string | null
  issue: string
  rmaTicket: string | null
  dateSent: string
  expectedReturn: string | null
  returnedAt: string | null
  resolution: string | null
  cost: string | number | null
  currency: string | null
  attachments: MaintenanceAttachment[]
  createdAt: string
  updatedAt: string
  deletedAt: string | null
  deletedBy: string | null
}

interface MaintenanceAttachment {
  id: string
  fileName: string
  fileUrl: string
  fileType: string | null
  notes: string | null
  createdAt: string
}

const emptyRepairForm = {
  issue: '',
  provider: '',
  rmaTicket: '',
  expectedReturn: '',
}

type MaintenanceFormState = {
  issue: string
  provider: string
  rmaTicket: string
  dateSent: string
  expectedReturn: string
  resolution: string
  cost: string
  currency: string
}

const emptyMaintenanceForm: MaintenanceFormState = {
  issue: '',
  provider: '',
  rmaTicket: '',
  dateSent: '',
  expectedReturn: '',
  resolution: '',
  cost: '',
  currency: '',
}

function dateInputValue(value: string | null) {
  return value ? new Date(value).toISOString().slice(0, 10) : ''
}

function maintenanceFormFromRecord(record: MaintenanceRecord): MaintenanceFormState {
  return {
    issue: record.issue,
    provider: record.provider || '',
    rmaTicket: record.rmaTicket || '',
    dateSent: dateInputValue(record.dateSent),
    expectedReturn: dateInputValue(record.expectedReturn),
    resolution: record.resolution || '',
    cost: record.cost === null ? '' : String(record.cost),
    currency: record.currency || '',
  }
}

type AttachmentFormState = {
  fileName: string
  file: File | null
  notes: string
}

const emptyAttachmentForm: AttachmentFormState = {
  fileName: '',
  file: null,
  notes: '',
}

/* legacy MaintenanceRecordCard retained outside the active panel implementation
            {record.provider || 'No provider'} Â· {record.rmaTicket || 'No RMA'} Â· Sent {new Date(record.dateSent).toLocaleDateString('en-US', { timeZone: 'UTC' })}
          </div>
          {record.resolution && <div className="mt-2 text-xs text-muted-foreground">{record.resolution}</div>}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className="rounded-full border border-border/70 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">{record.status === 'OPEN' ? 'In repair' : record.status === 'RETURNED' ? 'Returned' : 'Deleted'}</span>
          {record.status === 'OPEN' && <Button size="sm" variant="outline" onClick={onReturn} disabled={saving}><ArrowCounterClockwise className="h-4 w-4" />Return</Button>}
          {record.status !== 'DELETED' && (
            <>
              <Button size="sm" variant="ghost" onClick={onStartEdit} disabled={saving}><PencilSimple className="h-4 w-4" />Edit</Button>
              <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={onDelete} disabled={saving}><Trash className="h-4 w-4" />Delete</Button>
            </>
          )}
        </div>
      </div>
      {editing && (
        <div className="mt-3 grid gap-2 border-t border-border/70 pt-3 md:grid-cols-2">
          <div className="space-y-1 md:col-span-2"><Label>Issue</Label><Textarea value={editForm.issue} onChange={(event) => onEditFormChange({ issue: event.target.value })} /></div>
          <div className="space-y-1"><Label>Provider</Label><Input value={editForm.provider} onChange={(event) => onEditFormChange({ provider: event.target.value })} /></div>
          <div className="space-y-1"><Label>RMA / Ticket</Label><Input value={editForm.rmaTicket} onChange={(event) => onEditFormChange({ rmaTicket: event.target.value })} /></div>
          <div className="space-y-1"><Label>Date sent</Label><Input type="date" value={editForm.dateSent} onChange={(event) => onEditFormChange({ dateSent: event.target.value })} /></div>
          <div className="space-y-1"><Label>Expected return</Label><Input type="date" value={editForm.expectedReturn} onChange={(event) => onEditFormChange({ expectedReturn: event.target.value })} /></div>
          <div className="space-y-1 md:col-span-2"><Label>Resolution</Label><Textarea value={editForm.resolution} onChange={(event) => onEditFormChange({ resolution: event.target.value })} placeholder="Resolution or repair outcome" /></div>
          <div className="space-y-1"><Label>Cost</Label><Input type="number" min="0" step="0.01" value={editForm.cost} onChange={(event) => onEditFormChange({ cost: event.target.value })} /></div>
          <div className="space-y-1"><Label>Currency</Label><Input value={editForm.currency} onChange={(event) => onEditFormChange({ currency: event.target.value })} placeholder="EUR" /></div>
          <div className="flex justify-end gap-2 md:col-span-2"><Button size="sm" variant="ghost" onClick={onCancelEdit}>Cancel</Button><Button size="sm" onClick={onSave} disabled={saving}>{saving ? 'Saving...' : 'Save changes'}</Button></div>
        </div>
      )}
      <div className="mt-3 border-t border-border/70 pt-3">
        <div className="mb-2 text-xs font-medium text-muted-foreground">Attachments</div>
        {record.attachments.length === 0 ? <div className="text-xs text-muted-foreground">No attachments.</div> : (
          <div className="space-y-1">
            {record.attachments.map((attachment) => (
              <div key={attachment.id} className="flex items-center justify-between gap-2 rounded-md bg-muted/40 px-2 py-1.5">
                <a href={`/api/maintenance/attachments/${attachment.id}`} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1 text-xs text-primary hover:underline">
                  <FileText className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{attachment.fileName}</span>
                </a>
                {!record.deletedAt && <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive hover:text-destructive" onClick={() => onDeleteAttachment(attachment.id)} disabled={saving} aria-label={`Delete ${attachment.fileName}`}><Trash className="h-3.5 w-3.5" /></Button>}
              </div>
            ))}
          </div>
        )}
        {!record.deletedAt && <div className="mt-3 grid gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)_auto]">
          <Input value={attachmentForm.fileName} onChange={(event) => onAttachmentFormChange({ fileName: event.target.value })} placeholder="Document name" />
          <Input key={attachmentInputVersion} type="file" accept="application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg" onChange={(event) => {
            const file = event.target.files?.[0] || null
            onAttachmentFormChange({ file, fileName: attachmentForm.fileName || file?.name.replace(/\.[^/.]+$/, '') || '' })
          }} />
          <Button size="sm" variant="outline" onClick={onAddAttachment} disabled={saving}><UploadSimple className="h-4 w-4" />Upload</Button>
        </div>}
      </div>
    </div>
  )
 }
 */

// react-doctor-disable-next-line react-doctor/no-giant-component -- Maintenance editing, attachment lifecycle, and shared refresh state intentionally stay together so a report cannot become stale between related mutations.
export function EquipmentMaintenancePanel({
  equipmentId,
  onChanged,
}: {
  equipmentId: string
  onChanged?: () => void
}) {
  const toast = useToast()
  const [records, setRecords] = useState<MaintenanceRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [repairForm, setRepairForm] = useState(emptyRepairForm)
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null)
  const [editForm, setEditForm] = useState<MaintenanceFormState>(emptyMaintenanceForm)
  const [attachmentForms, setAttachmentForms] = useState<Record<string, AttachmentFormState>>({})
  const [attachmentInputVersions, setAttachmentInputVersions] = useState<Record<string, number>>({})

  const fetchRecords = useCallback(async () => {
    setLoading(true)
    try {
      const response = await fetch(`/api/maintenance?equipmentId=${equipmentId}`, { cache: 'no-store' })
      if (!response.ok) throw new Error('Failed to load maintenance records')
      const data = await response.json()
      setRecords(data.records || [])
    } catch (error) {
      toast.showError(error instanceof Error ? error.message : 'Failed to load maintenance records')
    } finally {
      setLoading(false)
    }
  }, [equipmentId, toast])

  useEffect(() => {
    fetchRecords()
  }, [fetchRecords])

  const sendToRepair = async () => {
    if (!repairForm.issue.trim()) {
      toast.showError('Issue is required')
      return
    }

    setSaving(true)
    try {
      const response = await fetch('/api/maintenance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          equipmentId,
          issue: repairForm.issue,
          provider: repairForm.provider || null,
          rmaTicket: repairForm.rmaTicket || null,
          expectedReturn: repairForm.expectedReturn || null,
        }),
      })

      if (!response.ok) {
        const error = await response.json().catch(() => ({}))
        throw new Error(error.error || 'Failed to send equipment to repair')
      }

      setRepairForm(emptyRepairForm)
      await fetchRecords()
      onChanged?.()
      toast.showSuccess('Equipment sent to repair')
    } catch (error) {
      toast.showError(error instanceof Error ? error.message : 'Failed to send equipment to repair')
    } finally {
      setSaving(false)
    }
  }

  const returnFromRepair = async (recordId: string) => {
    setSaving(true)
    try {
      const response = await fetch(`/api/maintenance/${recordId}/return`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nextLifecycleStage: 'READY',
        }),
      })

      if (!response.ok) {
        const error = await response.json().catch(() => ({}))
        throw new Error(error.error || 'Failed to return equipment')
      }

      await fetchRecords()
      onChanged?.()
      toast.showSuccess('Equipment returned from repair')
    } catch (error) {
      toast.showError(error instanceof Error ? error.message : 'Failed to return equipment')
    } finally {
      setSaving(false)
    }
  }

  const startEditing = (record: MaintenanceRecord) => {
    setEditingRecordId(record.id)
    setEditForm(maintenanceFormFromRecord(record))
  }

  const updateMaintenance = async (recordId: string) => {
    if (!editForm.issue.trim()) {
      toast.showError('Issue is required')
      return
    }
    const parsedCost = editForm.cost.trim() ? Number(editForm.cost) : null
    if (parsedCost !== null && (!Number.isFinite(parsedCost) || parsedCost < 0)) {
      toast.showError('Cost must be a valid non-negative number')
      return
    }

    setSaving(true)
    try {
      const response = await fetch(`/api/maintenance/${recordId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          issue: editForm.issue,
          provider: editForm.provider || null,
          rmaTicket: editForm.rmaTicket || null,
          dateSent: editForm.dateSent || null,
          expectedReturn: editForm.expectedReturn || null,
          resolution: editForm.resolution || null,
          cost: parsedCost,
          currency: editForm.currency || null,
        }),
      })
      if (!response.ok) {
        const error = await response.json().catch(() => ({}))
        throw new Error(error.error || 'Failed to update maintenance report')
      }
      setEditingRecordId(null)
      setEditForm(emptyMaintenanceForm)
      await fetchRecords()
      onChanged?.()
      toast.showSuccess('Maintenance report updated')
    } catch (error) {
      toast.showError(error instanceof Error ? error.message : 'Failed to update maintenance report')
    } finally {
      setSaving(false)
    }
  }

  const deleteMaintenance = async (recordId: string) => {
    setSaving(true)
    try {
      const response = await fetch(`/api/maintenance/${recordId}`, { method: 'DELETE' })
      if (!response.ok) {
        const error = await response.json().catch(() => ({}))
        throw new Error(error.error || 'Failed to delete maintenance report')
      }
      setEditingRecordId(null)
      await fetchRecords()
      onChanged?.()
      toast.showSuccess('Maintenance report deleted')
    } catch (error) {
      toast.showError(error instanceof Error ? error.message : 'Failed to delete maintenance report')
    } finally {
      setSaving(false)
    }
  }

  const updateAttachmentForm = (recordId: string, patch: Partial<AttachmentFormState>) => {
    setAttachmentForms((current) => ({
      ...current,
      [recordId]: { ...(current[recordId] || emptyAttachmentForm), ...patch },
    }))
  }

  const addAttachment = async (recordId: string) => {
    const form = attachmentForms[recordId] || emptyAttachmentForm
    if (!form.fileName.trim() || !form.file) {
      toast.showError('Document name and file are required')
      return
    }

    setSaving(true)
    try {
      const formData = new FormData()
      formData.append('fileName', form.fileName)
      formData.append('file', form.file)
      if (form.notes) formData.append('notes', form.notes)

      const response = await fetch(`/api/maintenance/${recordId}/attachments`, {
        method: 'POST',
        body: formData,
      })

      if (!response.ok) {
        const error = await response.json().catch(() => ({}))
        throw new Error(error.error || 'Failed to add attachment')
      }

      setAttachmentForms((current) => ({ ...current, [recordId]: emptyAttachmentForm }))
      setAttachmentInputVersions((current) => ({ ...current, [recordId]: (current[recordId] || 0) + 1 }))
      await fetchRecords()
      toast.showSuccess('Attachment uploaded')
    } catch (error) {
      toast.showError(error instanceof Error ? error.message : 'Failed to add attachment')
    } finally {
      setSaving(false)
    }
  }

  const deleteAttachment = async (attachmentId: string) => {
    setSaving(true)
    try {
      const response = await fetch(`/api/maintenance/attachments/${attachmentId}`, { method: 'DELETE' })
      if (!response.ok) {
        const error = await response.json().catch(() => ({}))
        throw new Error(error.error || 'Failed to delete attachment')
      }
      await fetchRecords()
      toast.showSuccess('Attachment deleted')
    } catch (error) {
      toast.showError(error instanceof Error ? error.message : 'Failed to delete attachment')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="rounded-lg border border-border/80 bg-muted/20 p-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Wrench className="h-4 w-4" />
            Maintenance
          </div>
          <p className="mt-1 text-xs text-muted-foreground">Repair/RMA records for this equipment.</p>
        </div>
      </div>

      <div className="mt-3 grid gap-2 md:grid-cols-3">
        <div className="space-y-1 md:col-span-3">
          <Label htmlFor={`maintenance-issue-${equipmentId}`}>Issue</Label>
          <Textarea
            id={`maintenance-issue-${equipmentId}`}
            value={repairForm.issue}
            onChange={(event) => setRepairForm((current) => ({ ...current, issue: event.target.value }))}
            placeholder="Describe the repair issue"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`maintenance-provider-${equipmentId}`}>Provider</Label>
          <Input
            id={`maintenance-provider-${equipmentId}`}
            value={repairForm.provider}
            onChange={(event) => setRepairForm((current) => ({ ...current, provider: event.target.value }))}
            placeholder="Service provider"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`maintenance-rma-${equipmentId}`}>RMA / Ticket</Label>
          <Input
            id={`maintenance-rma-${equipmentId}`}
            value={repairForm.rmaTicket}
            onChange={(event) => setRepairForm((current) => ({ ...current, rmaTicket: event.target.value }))}
            placeholder="RMA-123"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`maintenance-return-${equipmentId}`}>Expected Return</Label>
          <Input
            id={`maintenance-return-${equipmentId}`}
            type="date"
            value={repairForm.expectedReturn}
            onChange={(event) => setRepairForm((current) => ({ ...current, expectedReturn: event.target.value }))}
          />
        </div>
        <div className="flex items-end justify-end md:col-span-3">
          <Button size="sm" onClick={sendToRepair} disabled={saving}>
            <Wrench className="h-4 w-4" />
            {saving ? 'Saving...' : 'Send to Repair'}
          </Button>
        </div>
      </div>

      <div className="mt-4 space-y-2">
        {loading ? (
          <div className="text-xs text-muted-foreground">Loading maintenance records...</div>
        ) : records.length === 0 ? (
          <div className="text-xs text-muted-foreground">No maintenance records yet.</div>
        ) : (
          records.map((record) => {
            const attachmentForm = attachmentForms[record.id] || emptyAttachmentForm
            return (
            <div key={record.id} className="rounded-md border border-border/70 bg-background p-3 text-sm">
              <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
                <div>
                  <div className="font-medium">{record.issue}</div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {record.provider || 'No provider'} · {record.rmaTicket || 'No RMA'} · Sent {new Date(record.dateSent).toLocaleDateString('en-US', { timeZone: 'UTC' })}
                  </div>
                  {record.resolution && <div className="mt-2 text-xs text-muted-foreground">{record.resolution}</div>}
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <span className="rounded-full border border-border/70 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">{record.status === 'OPEN' ? 'In repair' : record.status === 'RETURNED' ? 'Returned' : 'Deleted'}</span>
                  {record.status === 'OPEN' && (
                    <Button size="sm" variant="outline" onClick={() => returnFromRepair(record.id)} disabled={saving}>
                      <ArrowCounterClockwise className="h-4 w-4" />
                      Return
                    </Button>
                  )}
                  {record.status !== 'DELETED' && (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => startEditing(record)} disabled={saving}>
                        <PencilSimple className="h-4 w-4" />
                        Edit
                      </Button>
                      <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => toast.showConfirm('Delete this maintenance report? It will remain visible in Equipment history as deleted.', () => { void deleteMaintenance(record.id) })} disabled={saving}>
                        <Trash className="h-4 w-4" />
                        Delete
                      </Button>
                    </>
                  )}
                </div>
              </div>
              {editingRecordId === record.id && (
                <div className="mt-3 grid gap-2 border-t border-border/70 pt-3 md:grid-cols-2">
                  <div className="space-y-1 md:col-span-2"><Label>Issue</Label><Textarea value={editForm.issue} onChange={(event) => setEditForm((current) => ({ ...current, issue: event.target.value }))} /></div>
                  <div className="space-y-1"><Label>Provider</Label><Input value={editForm.provider} onChange={(event) => setEditForm((current) => ({ ...current, provider: event.target.value }))} /></div>
                  <div className="space-y-1"><Label>RMA / Ticket</Label><Input value={editForm.rmaTicket} onChange={(event) => setEditForm((current) => ({ ...current, rmaTicket: event.target.value }))} /></div>
                  <div className="space-y-1"><Label>Date sent</Label><Input type="date" value={editForm.dateSent} onChange={(event) => setEditForm((current) => ({ ...current, dateSent: event.target.value }))} /></div>
                  <div className="space-y-1"><Label>Expected return</Label><Input type="date" value={editForm.expectedReturn} onChange={(event) => setEditForm((current) => ({ ...current, expectedReturn: event.target.value }))} /></div>
                  <div className="space-y-1 md:col-span-2"><Label>Resolution</Label><Textarea value={editForm.resolution} onChange={(event) => setEditForm((current) => ({ ...current, resolution: event.target.value }))} placeholder="Resolution or repair outcome" /></div>
                  <div className="space-y-1"><Label>Cost</Label><Input type="number" min="0" step="0.01" value={editForm.cost} onChange={(event) => setEditForm((current) => ({ ...current, cost: event.target.value }))} /></div>
                  <div className="space-y-1"><Label>Currency</Label><Input value={editForm.currency} onChange={(event) => setEditForm((current) => ({ ...current, currency: event.target.value }))} placeholder="EUR" /></div>
                  <div className="flex justify-end gap-2 md:col-span-2"><Button size="sm" variant="ghost" onClick={() => setEditingRecordId(null)}>Cancel</Button><Button size="sm" onClick={() => void updateMaintenance(record.id)} disabled={saving}>{saving ? 'Saving...' : 'Save changes'}</Button></div>
                </div>
              )}
              <div className="mt-3 border-t border-border/70 pt-3">
                <div className="mb-2 text-xs font-medium text-muted-foreground">Attachments</div>
                {record.attachments.length === 0 ? (
                  <div className="text-xs text-muted-foreground">No attachments.</div>
                ) : (
                  <div className="space-y-1">
                    {record.attachments.map((attachment) => (
                      <div key={attachment.id} className="flex items-center justify-between gap-2 rounded-md bg-muted/40 px-2 py-1.5">
                        <a
                          href={`/api/maintenance/attachments/${attachment.id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex min-w-0 items-center gap-1 text-xs text-primary hover:underline"
                        >
                          <FileText className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{attachment.fileName}</span>
                        </a>
                        {!record.deletedAt && <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-destructive hover:text-destructive"
                          onClick={() => deleteAttachment(attachment.id)}
                          disabled={saving}
                        >
                          <Trash className="h-3.5 w-3.5" />
                        </Button>}
                      </div>
                    ))}
                  </div>
                )}
                {!record.deletedAt && <div className="mt-3 grid gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)_auto]">
                  <Input
                    value={attachmentForm.fileName}
                    onChange={(event) => updateAttachmentForm(record.id, { fileName: event.target.value })}
                    placeholder="Document name"
                  />
                  <Input
                    key={attachmentInputVersions[record.id] || 0}
                    type="file"
                    accept="application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg"
                    onChange={(event) => {
                      const file = event.target.files?.[0] || null
                      updateAttachmentForm(record.id, {
                        file,
                        fileName: attachmentForm.fileName || file?.name.replace(/\.[^/.]+$/, '') || '',
                      })
                    }}
                  />
                  <Button size="sm" variant="outline" onClick={() => addAttachment(record.id)} disabled={saving}>
                    <UploadSimple className="h-4 w-4" />
                    Upload
                  </Button>
                </div>}
              </div>
            </div>
            )
          })
        )}
      </div>
    </div>
  )
}
