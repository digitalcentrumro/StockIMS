'use client'

import { useEffect, useState } from 'react'
import Image from 'next/image'
import { DownloadSimple, File } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useToast } from '@/components/providers/toast-context'

interface DocumentViewerDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  fileName: string
  mimeType: string
  sourceUrl: string
  onDownload: () => void | Promise<void>
}

export function DocumentViewerDialog({
  open,
  onOpenChange,
  fileName,
  mimeType,
  sourceUrl,
  onDownload,
}: DocumentViewerDialogProps) {
  const toast = useToast()
  const [viewerUrl, setViewerUrl] = useState<string | null>(null)
  const [loadError, setLoadError] = useState(false)

  useEffect(() => {
    if (!open || !sourceUrl) return

    const controller = new AbortController()
    let objectUrl: string | null = null
    setLoadError(false)

    const loadDocument = async () => {
      try {
        const response = await fetch(sourceUrl, {
          credentials: 'include',
          cache: 'no-cache',
          signal: controller.signal,
        })
        if (!response.ok) throw new Error(`Document request failed with status ${response.status}`)

        const documentBytes = await response.arrayBuffer()
        if (documentBytes.byteLength === 0) throw new Error('Document is empty')

        // Normalizing the type keeps authenticated PDFs previewable even when a
        // storage provider returns application/octet-stream.
        const contentType = mimeType || response.headers.get('content-type') || 'application/octet-stream'
        const blob = new Blob([documentBytes], { type: contentType })

        objectUrl = URL.createObjectURL(blob)
        setViewerUrl(objectUrl)
      } catch (error) {
        if (controller.signal.aborted) return
        console.error('Failed to open document viewer:', error)
        toast.showError('Failed to load document. Please try downloading it instead.')
        setLoadError(true)
      }
    }

    void loadDocument()
    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      setViewerUrl(null)
    }
  }, [mimeType, open, sourceUrl, toast])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <File className="h-5 w-5" />
            {fileName}
          </DialogTitle>
        </DialogHeader>
        <div className="flex min-h-[400px] flex-1 items-center justify-center overflow-auto rounded-lg bg-muted/30 p-4">
          {loadError ? (
            <div className="text-center text-muted-foreground">
              <File className="mx-auto mb-2 h-12 w-12 opacity-50" />
              <p>Document preview could not be loaded.</p>
              <p className="mt-1 text-sm">Please download the file instead.</p>
            </div>
          ) : viewerUrl ? (
            mimeType === 'application/pdf' ? (
              <object
                data={`${viewerUrl}#toolbar=1`}
                type="application/pdf"
                className="h-full min-h-[600px] w-full rounded-lg border-0 bg-white"
                aria-label={`PDF preview: ${fileName}`}
              >
                <div className="p-6 text-center text-muted-foreground">
                  <p>This browser could not display the PDF preview.</p>
                  <Button className="mt-3" variant="outline" onClick={() => void onDownload()}>
                    Download PDF
                  </Button>
                </div>
              </object>
            ) : mimeType.startsWith('image/') ? (
              <div className="relative h-[70vh] w-full">
                <Image
                  src={viewerUrl}
                  alt={fileName}
                  fill
                  sizes="100vw"
                  unoptimized
                  className="rounded-lg object-contain shadow-lg"
                  onError={() => toast.showError('Failed to load image. Please try downloading it.')}
                />
              </div>
            ) : (
              <div className="text-center text-muted-foreground">
                <File className="mx-auto mb-2 h-12 w-12 opacity-50" />
                <p>Preview not available for this file type</p>
                <p className="mt-1 text-sm">Please download to view</p>
              </div>
            )
          ) : (
            <div className="text-center text-muted-foreground">
              <div className="mx-auto mb-2 h-8 w-8 animate-spin rounded-full border-b-2 border-primary" />
              <p>Loading document...</p>
            </div>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 border-t pt-4">
          <Button variant="outline" onClick={() => void onDownload()}>
            <DownloadSimple className="mr-2 h-4 w-4" />
            Download
          </Button>
          <Button onClick={() => onOpenChange(false)}>Close</Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
