'use client'

import React, { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { DownloadSimple, Eye, File, Trash, Upload, X } from '@phosphor-icons/react'
import { DocumentViewerDialog } from '@/components/documents/document-viewer-dialog'
import { useToast } from '@/components/providers/toast-context'
import { format } from 'date-fns'
import { fetchWithCsrf } from '@/lib/utils'
import { useQuery } from '@tanstack/react-query'

const Download = DownloadSimple
const Trash2 = Trash

interface EmployeeDocument {
  id: string
  fileName: string
  fileSize: number
  mimeType: string
  documentType: string
  createdAt: string
  uploadedBy: string
}

interface EmployeeDocumentsProps {
  employeeId: string | null
  onUploadComplete?: () => void
}

const DOCUMENT_TYPES = [
  'Onboarding Document',
  'Signed Onboarding Document',
  'Offboarding Document',
  'Signed Offboarding Document',
  'Invoice',
  'Other',
] as const

const formatFileSize = (bytes: number): string => {
  if (bytes === 0) return '0 Bytes'
  const k = 1024
  const sizes = ['Bytes', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return Math.round(bytes / Math.pow(k, i) * 100) / 100 + ' ' + sizes[i]
}

const getFileIcon = (mimeType: string) => {
  if (mimeType === 'application/pdf') return '📄'
  if (mimeType.startsWith('image/')) return '🖼️'
  if (mimeType.includes('zip') || mimeType.includes('rar')) return '📦'
  return '📎'
}

const canViewFile = (mimeType: string): boolean => {
  return (
    mimeType === 'application/pdf' ||
    mimeType === 'image/jpeg' ||
    mimeType === 'image/jpg' ||
    mimeType === 'image/png'
  )
}

function useEmployeeDocuments({ employeeId, onUploadComplete}: EmployeeDocumentsProps) {
  const toast = useToast()
  const {
    data: documents = [],
    isLoading: loading,
    refetch: refetchDocuments,
  } = useQuery<EmployeeDocument[]>({
    queryKey: ['employees', employeeId, 'documents'],
    queryFn: async () => {
      if (!employeeId) {
        return []
      }
      const res = await fetch(`/api/employees/${employeeId}/documents`)
      if (!res.ok) {
        throw new Error('Failed to fetch documents')
      }
      const data = await res.json()
      return data.documents || []
    },
    enabled: Boolean(employeeId),
  })
  const [uploading, setUploading] = useState(false)
  const [uploadOpen, setUploadOpen] = useState(false)
  const [selectedFiles, setSelectedFiles] = useState<File[]>([])
  const [documentType, setDocumentType] = useState<string>('Other')
  const [viewingDocument, setViewingDocument] = useState<EmployeeDocument | null>(null)
  const fileInputRef = React.useRef<HTMLInputElement>(null)

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    
    // Validate file sizes
    const invalidFiles = files.filter(file => file.size > 20 * 1024 * 1024)
    if (invalidFiles.length > 0) {
      toast.showError(`Some files exceed 20MB limit: ${invalidFiles.map(f => f.name).join(', ')}`)
      return
    }

    // Validate file types
    const allowedExtensions = ['.pdf', '.jpg', '.jpeg', '.png', '.zip', '.rar']
    const invalidTypes = files.filter(file => {
      const ext = '.' + file.name.split('.').pop()?.toLowerCase()
      return !allowedExtensions.includes(ext)
    })
    if (invalidTypes.length > 0) {
      toast.showError(`Invalid file types. Allowed: PDF, JPG, PNG, ZIP, RAR`)
      return
    }

    setSelectedFiles(files)
  }

  const handleUpload = async () => {
    if (!employeeId || selectedFiles.length === 0) {
      toast.showError('Please select files to upload')
      return
    }

    if (!documentType) {
      toast.showError('Please select a document type')
      return
    }

    try {
      setUploading(true)
      const formData = new FormData()
      selectedFiles.forEach(file => {
        formData.append('files', file)
      })
      formData.append('documentType', documentType)

      const res = await fetchWithCsrf(`/api/employees/${employeeId}/documents`, {
        method: 'POST',
        body: formData,
      })

      if (res.ok) {
        toast.showSuccess(`Successfully uploaded ${selectedFiles.length} file(s)`)
        setSelectedFiles([])
        setDocumentType('Other')
        if (fileInputRef.current) {
          fileInputRef.current.value = ''
        }
        await refetchDocuments()
        if (onUploadComplete) {
          onUploadComplete()
        }
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to upload files')
      }
    } catch (error) {
      console.error('Failed to upload files:', error)
      toast.showError('Failed to upload files')
    } finally {
      setUploading(false)
    }
  }

  const handleDownload = async (documentId: string, fileName: string) => {
    if (!employeeId) return

    try {
      const res = await fetch(`/api/employees/${employeeId}/documents/${documentId}`)
      if (res.ok) {
        const blob = await res.blob()
        const url = window.URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = fileName
        document.body.appendChild(a)
        a.click()
        window.URL.revokeObjectURL(url)
        document.body.removeChild(a)
        toast.showSuccess('File downloaded successfully')
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to download file')
      }
    } catch (error) {
      console.error('Failed to download file:', error)
      toast.showError('Failed to download file')
    }
  }

  const handleDelete = async (documentId: string) => {
    if (!employeeId) return

    toast.showConfirm(
      'Are you sure you want to delete this document?',
      async () => {
        try {
          const res = await fetchWithCsrf(`/api/employees/${employeeId}/documents/${documentId}`, {
            method: 'DELETE',
          })

          if (res.ok) {
            toast.showSuccess('Document deleted successfully')
            await refetchDocuments()
            if (onUploadComplete) {
              onUploadComplete()
            }
          } else {
            const error = await res.json()
            toast.showError(error.error || 'Failed to delete document')
          }
        } catch (error) {
          console.error('Failed to delete document:', error)
          toast.showError('Failed to delete document')
        }
      }
    )
  }

  if (!employeeId) {
    return null
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <File className="h-5 w-5 text-muted-foreground" />
        <h3 className="text-lg font-semibold">Documents</h3>
        {documents.length > 0 && (
          <span className="ml-auto text-xs text-muted-foreground">
            {documents.length} {documents.length === 1 ? 'document' : 'documents'}
          </span>
        )}
        <Button size="sm" className="ml-auto" onClick={() => setUploadOpen((current) => !current)}><Upload className="h-4 w-4" />Upload Document</Button>
      </div>

      {uploadOpen ? <><p className="text-xs text-muted-foreground/80">
        Upload documents (PDF, JPG, PNG, ZIP, RAR - Max 20MB per file)
      </p>

      {/* Upload Section */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <Input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.jpg,.jpeg,.png,.zip,.rar"
            onChange={handleFileSelect}
            className="flex-1 !h-auto min-h-[44px] py-2.5 cursor-pointer text-foreground file:mr-4 file:py-2.5 file:px-4 file:rounded-md file:border-0 file:border-r file:border-border file:text-sm file:font-semibold file:bg-primary file:text-primary-foreground hover:file:bg-primary/90 file:cursor-pointer"
          />
        </div>
        {selectedFiles.length > 0 && (
          <>
            <div>
              <Label htmlFor="documentType" className="text-xs text-foreground">Document Type *</Label>
              <Select
                id="documentType"
                value={documentType}
                onChange={(e) => setDocumentType(e.target.value)}
                className="mt-1 bg-background text-foreground border-border"
              >
                {DOCUMENT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </Select>
              {documentType.startsWith('Signed ') ? (
                <p className="mt-1 text-xs text-muted-foreground">The uploaded filename will be standardized with a <code>-signed</code> suffix.</p>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              {selectedFiles.map((file) => (
                <div
                  key={`${file.name}-${file.size}-${file.lastModified}`}
                  className="flex items-center gap-1 px-2 py-1 rounded-md bg-muted text-xs text-foreground"
                >
                  <File className="h-3 w-3 text-foreground" />
                  <span className="truncate max-w-[150px] text-foreground">{file.name}</span>
                  <button type="button"
                    aria-label={`Remove ${file.name}`}
                    onClick={() => setSelectedFiles(prev => prev.filter((selectedFile) =>
                      selectedFile.name !== file.name ||
                      selectedFile.size !== file.size ||
                      selectedFile.lastModified !== file.lastModified
                    ))}
                    className="ml-1 hover:text-destructive text-foreground/70"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
            <Button
              onClick={handleUpload}
              disabled={uploading || !documentType}
              size="sm"
              className="w-full"
            >
              {uploading ? (
                <>
                  <Upload className="h-4 w-4 mr-2 animate-spin" />
                  Uploading...
                </>
              ) : (
                <>
                  <Upload className="h-4 w-4 mr-2" />
                  Upload {selectedFiles.length} file(s)
                </>
              )}
            </Button>
          </>
        )}
      </div>
      </> : null}

      {/* Documents List */}
      {loading ? (
        <p className="text-xs text-muted-foreground">Loading documents...</p>
      ) : documents.length > 0 ? (
        <div className="space-y-2 max-h-[300px] overflow-y-auto border rounded-lg p-2">
          {documents.map((document) => (
            <div
              key={document.id}
              className="flex items-center justify-between p-2 border rounded-md hover:bg-muted/50 transition-colors"
            >
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <span className="text-lg">{getFileIcon(document.mimeType)}</span>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium truncate">{document.fileName}</div>
                  <div className="text-xs text-muted-foreground">
                    {document.documentType} • {formatFileSize(document.fileSize)} • {format(new Date(document.createdAt), 'MMM dd, yyyy')}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1">
                {canViewFile(document.mimeType) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setViewingDocument(document)}
                    className="h-8 w-8 p-0"
                    title="View document"
                  >
                    <Eye className="h-4 w-4" />
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleDownload(document.id, document.fileName)}
                  className="h-8 w-8 p-0"
                  title="Download document"
                >
                  <Download className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleDelete(document.id)}
                  className="h-8 w-8 p-0 text-destructive hover:text-destructive"
                  title="Delete document"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground py-2">No documents uploaded yet</p>
      )}

      <DocumentViewerDialog
        open={viewingDocument !== null}
        onOpenChange={(nextOpen) => { if (!nextOpen) setViewingDocument(null) }}
        fileName={viewingDocument?.fileName || 'Document'}
        mimeType={viewingDocument?.mimeType || 'application/octet-stream'}
        sourceUrl={viewingDocument ? `/api/employees/${employeeId}/documents/${viewingDocument.id}?view=true` : ''}
        onDownload={() => viewingDocument ? handleDownload(viewingDocument.id, viewingDocument.fileName) : undefined}
      />
    </div>
  )
}

export function EmployeeDocuments(props: EmployeeDocumentsProps) {
  return useEmployeeDocuments(props)
}
