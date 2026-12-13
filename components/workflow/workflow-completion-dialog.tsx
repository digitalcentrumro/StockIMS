'use client'

import { useState } from 'react'
import { CheckCircle, DownloadSimple, Eye } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DocumentViewerDialog } from '@/components/documents/document-viewer-dialog'
import { useToast } from '@/components/providers/toast-context'

interface WorkflowCompletionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  kind: 'onboarding' | 'offboarding'
  employeeId: string
  employeeName: string
  documentId?: string | null
  documentFileName?: string | null
  documentError?: string | null
}

export function WorkflowCompletionDialog({
  open,
  onOpenChange,
  kind,
  employeeId,
  employeeName,
  documentId,
  documentFileName,
  documentError,
}: WorkflowCompletionDialogProps) {
  const toast = useToast()
  const [viewerOpen, setViewerOpen] = useState(false)
  const label = kind === 'onboarding' ? 'Onboarding' : 'Offboarding'
  const documentUrl = documentId ? `/api/employees/${employeeId}/documents/${documentId}` : ''
  const fileName = documentFileName || `${kind}-document.pdf`

  const handleDownload = async () => {
    if (!documentUrl) return
    try {
      const response = await fetch(documentUrl, { credentials: 'include', cache: 'no-cache' })
      if (!response.ok) throw new Error(`Document request failed with status ${response.status}`)
      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = fileName
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
      toast.showSuccess('Document downloaded successfully')
    } catch (error) {
      console.error('Failed to download workflow document:', error)
      toast.showError('Failed to download document')
    }
  }

  return (
    <>
      <Dialog open={open && !viewerOpen} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-lg">
          <DialogHeader className="space-y-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
              <CheckCircle className="h-6 w-6" weight="fill" />
            </div>
            <div className="space-y-1.5">
              <DialogTitle>{label} Complete for {employeeName}</DialogTitle>
              <DialogDescription>
                The workflow is complete. The unsigned handover record can be viewed now and remains stored in the employee Documents section for printing and signatures.
              </DialogDescription>
            </div>
          </DialogHeader>
          {documentError ? (
            <p className="rounded-md border border-amber-300/70 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              The workflow completed, but its PDF could not be stored: {documentError}
            </p>
          ) : null}
          <div className="grid gap-2 border-t pt-4 sm:grid-cols-2">
            <Button variant="outline" disabled={!documentId} onClick={() => setViewerOpen(true)}>
              <Eye className="mr-2 h-4 w-4" /> View Document
            </Button>
            <Button disabled={!documentId} onClick={() => void handleDownload()}>
              <DownloadSimple className="mr-2 h-4 w-4" /> Download Document
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <DocumentViewerDialog
        open={open && viewerOpen}
        onOpenChange={setViewerOpen}
        fileName={fileName}
        mimeType="application/pdf"
        sourceUrl={documentUrl ? `${documentUrl}?view=true` : ''}
        onDownload={handleDownload}
      />
    </>
  )
}
