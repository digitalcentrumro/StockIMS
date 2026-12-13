'use client'

import { ChangeEvent, useMemo, useReducer } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle, FloppyDisk, UploadSimple, WarningCircle } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useToast } from '@/components/providers/toast-context'

type ImportType = 'employees' | 'equipment' | 'licenses' | 'networking' | 'accessories' | 'consumables' | 'components'

interface ImportField {
  key: string
  label: string
  required?: boolean
}

interface PreviewIssue {
  row: number
  severity: 'error' | 'warning'
  message: string
  duplicateKey?: string
}

interface PreviewResult {
  totalRows: number
  validRows: number
  duplicateRows: number
  proposedActions: {
    create: number
    update: number
    skip: number
    error: number
  }
  issues: PreviewIssue[]
  mappedRows: Array<Record<string, string>>
  reportRows: Array<{
    row: number
    action: 'create' | 'update' | 'skip' | 'error'
    duplicateKey: string
    existingId: string | null
    message: string
  }>
}

interface CommitReport {
  created: number
  updated: number
  skipped: number
  failed: number
  jobId: string
}

type ImportMode = 'CREATE_ONLY' | 'CREATE_MISSING' | 'UPDATE_SELECTED'

interface ImportCenterState {
  importType: ImportType
  headers: string[]
  rows: Array<Record<string, string>>
  mapping: Record<string, string>
  preview: PreviewResult | null
  commitReport: CommitReport | null
  mappingName: string
  importMode: ImportMode
  busy: boolean
}

type ImportCenterAction =
  | { type: 'selectType'; importType: ImportType }
  | { type: 'fileParsed'; headers: string[]; rows: Array<Record<string, string>>; mapping: Record<string, string> }
  | { type: 'mappingChanged'; field: string; column: string }
  | { type: 'mappingNameChanged'; name: string }
  | { type: 'modeChanged'; mode: ImportMode }
  | { type: 'previewStarted' }
  | { type: 'previewSucceeded'; preview: PreviewResult }
  | { type: 'commitStarted' }
  | { type: 'commitSucceeded'; preview: PreviewResult; commitReport: CommitReport }
  | { type: 'busyFinished' }

const initialImportCenterState: ImportCenterState = {
  importType: 'equipment',
  headers: [],
  rows: [],
  mapping: {},
  preview: null,
  commitReport: null,
  mappingName: 'Default',
  importMode: 'CREATE_MISSING',
  busy: false,
}

function importCenterReducer(state: ImportCenterState, action: ImportCenterAction): ImportCenterState {
  switch (action.type) {
    case 'selectType':
      return { ...state, importType: action.importType, preview: null, commitReport: null, mapping: {} }
    case 'fileParsed':
      return { ...state, headers: action.headers, rows: action.rows, mapping: action.mapping, preview: null, commitReport: null }
    case 'mappingChanged':
      return { ...state, mapping: { ...state.mapping, [action.field]: action.column } }
    case 'mappingNameChanged':
      return { ...state, mappingName: action.name }
    case 'modeChanged':
      return { ...state, importMode: action.mode, preview: null, commitReport: null }
    case 'previewStarted':
    case 'commitStarted':
      return { ...state, busy: true }
    case 'previewSucceeded':
      return { ...state, preview: action.preview, busy: false }
    case 'commitSucceeded':
      return { ...state, preview: action.preview, commitReport: action.commitReport, busy: false }
    case 'busyFinished':
      return { ...state, busy: false }
    default:
      return state
  }
}

const IMPORT_TYPE_LABELS: Record<ImportType, string> = {
  employees: 'Employees',
  equipment: 'Equipment',
  licenses: 'Licenses',
  networking: 'Networking',
  accessories: 'Accessories',
  consumables: 'Consumables',
  components: 'Components',
}

function parseCsv(text: string) {
  const rows: string[][] = []
  let cell = ''
  let row: string[] = []
  let insideQuotes = false

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    const next = text[index + 1]

    if (char === '"' && insideQuotes && next === '"') {
      cell += '"'
      index += 1
      continue
    }

    if (char === '"') {
      insideQuotes = !insideQuotes
      continue
    }

    if (char === ',' && !insideQuotes) {
      row.push(cell.trim())
      cell = ''
      continue
    }

    if ((char === '\n' || char === '\r') && !insideQuotes) {
      if (char === '\r' && next === '\n') index += 1
      row.push(cell.trim())
      if (row.some(Boolean)) rows.push(row)
      row = []
      cell = ''
      continue
    }

    cell += char
  }

  row.push(cell.trim())
  if (row.some(Boolean)) rows.push(row)

  const headers = rows[0] || []
  const dataRows = rows.slice(1).map((values) => {
    const record: Record<string, string> = {}
    headers.forEach((header, index) => {
      record[header] = values[index] || ''
    })
    return record
  })

  return { headers, rows: dataRows }
}

async function parseSpreadsheet(file: File) {
  if (file.name.toLowerCase().endsWith('.xlsx')) {
    const ExcelJS = await import('exceljs')
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(await file.arrayBuffer() as any)
    const worksheet = workbook.worksheets[0]
    if (!worksheet) return { headers: [], rows: [] }

    const headers: string[] = []
    worksheet.getRow(1).eachCell((cell, columnNumber) => {
      headers[columnNumber - 1] = String(cell.text || cell.value || '').trim()
    })

    const rows: Array<Record<string, string>> = []
    worksheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return
      const record: Record<string, string> = {}
      headers.forEach((header, index) => {
        const cell = row.getCell(index + 1)
        record[header] = String(cell.text || cell.value || '').trim()
      })
      if (Object.values(record).some(Boolean)) rows.push(record)
    })

    return { headers, rows }
  }

  return parseCsv(await file.text())
}

function csvEscape(value: string) {
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`
  return value
}

export default function ImportCenterPage() {
  const toast = useToast()
  const [state, dispatch] = useReducer(importCenterReducer, initialImportCenterState)
  const { importType, headers, rows, mapping, preview, commitReport, mappingName, importMode, busy } = state

  const { data: fieldPayload, isError: fieldsError } = useQuery<{ fields: Record<ImportType, ImportField[]> }>({
    queryKey: ['import-fields'],
    queryFn: async () => {
      const response = await fetch('/api/import/fields')
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error || 'Failed to load import fields')
      return payload
    },
    staleTime: 5 * 60 * 1000,
  })

  const activeFields = useMemo(() => fieldPayload?.fields?.[importType] || [], [fieldPayload, importType])

  const previewRows = useMemo(() => {
    if (!preview) return []
    return preview.mappedRows.slice(0, 20).map((row, rowIndex) => ({
      row,
      report: preview.reportRows[rowIndex],
    }))
  }, [preview])

  const templateCsv = useMemo(() => {
    const header = activeFields.map((field) => field.label)
    return `${header.map(csvEscape).join(',')}\n`
  }, [activeFields])

  const downloadTemplate = () => {
    const blob = new Blob([templateCsv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `stockims-${importType}-template.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    const parsed = await parseSpreadsheet(file)
    const nextMapping: Record<string, string> = {}
    for (const field of activeFields) {
      const exact = parsed.headers.find((header) => header.toLowerCase() === field.key.toLowerCase() || header.toLowerCase() === field.label.toLowerCase())
      if (exact) nextMapping[field.key] = exact
    }
    dispatch({ type: 'fileParsed', headers: parsed.headers, rows: parsed.rows, mapping: nextMapping })
  }

  const runPreview = async () => {
    dispatch({ type: 'previewStarted' })
    try {
      const response = await fetch('/api/import/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ importType, rows, mapping, mode: importMode }),
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error || 'Preview failed')
      dispatch({ type: 'previewSucceeded', preview: payload })
    } catch (error) {
      toast.showError(error instanceof Error ? error.message : 'Preview failed')
      dispatch({ type: 'busyFinished' })
    }
  }

  const commitImport = async () => {
    dispatch({ type: 'commitStarted' })
    try {
      const response = await fetch('/api/import/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ importType, rows, mapping, mode: importMode }),
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error || 'Import failed')
      dispatch({
        type: 'commitSucceeded',
        preview: payload.preview,
        commitReport: {
        created: payload.created || 0,
        updated: payload.updated || 0,
        skipped: payload.skipped || 0,
        failed: payload.failed || 0,
        jobId: payload.jobId,
        },
      })
      toast.showSuccess(`Import complete: ${payload.created || 0} created, ${payload.updated || 0} updated, ${payload.skipped || 0} skipped`)
    } catch (error) {
      toast.showError(error instanceof Error ? error.message : 'Import failed')
      dispatch({ type: 'busyFinished' })
    }
  }

  const saveMapping = async () => {
    dispatch({ type: 'previewStarted' })
    try {
      const response = await fetch('/api/import/mappings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ importType, name: mappingName, mappings: mapping }),
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error || 'Failed to save mapping')
      toast.showSuccess('Mapping profile saved')
    } catch (error) {
      toast.showError(error instanceof Error ? error.message : 'Failed to save mapping')
    } finally {
      dispatch({ type: 'busyFinished' })
    }
  }

  const blockingErrors = preview?.issues.filter((issue) => issue.severity === 'error').length || 0

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Import Center</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Upload Excel/CSV exports from client spreadsheets, map columns, preview duplicates, then commit clean data.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Import setup</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 lg:grid-cols-[220px_280px_1fr]">
          {fieldsError ? (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive lg:col-span-3">
              Failed to load import fields.
            </div>
          ) : null}
          <div className="space-y-2">
            <Label htmlFor="import-type">Import type</Label>
            <Select id="import-type" value={importType} onChange={(event) => dispatch({ type: 'selectType', importType: event.target.value as ImportType })}>
              {Object.entries(IMPORT_TYPE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="import-mode">Commit strategy</Label>
            <Select
              id="import-mode"
              value={importMode}
              onChange={(event) => dispatch({ type: 'modeChanged', mode: event.target.value as ImportMode })}
            >
              <option value="CREATE_MISSING">Create missing, skip existing</option>
              <option value="UPDATE_SELECTED">Create missing, update existing</option>
              <option value="CREATE_ONLY">Create only, report duplicates</option>
            </Select>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[260px] flex-1 space-y-2">
              <Label htmlFor="import-file">Excel or CSV file</Label>
              <Input id="import-file" type="file" accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={handleFile} />
            </div>
            <Button type="button" variant="outline" onClick={downloadTemplate}>
              <UploadSimple className="h-4 w-4" />
              Download template
            </Button>
          </div>
        </CardContent>
      </Card>

      {rows.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Column mapping</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {activeFields.map((field) => (
                <div key={field.key} className="space-y-2">
                  <Label htmlFor={`mapping-${field.key}`}>
                    {field.label}{field.required ? ' *' : ''}
                  </Label>
                  <Select
                    id={`mapping-${field.key}`}
                    value={mapping[field.key] || ''}
                    onChange={(event) => dispatch({ type: 'mappingChanged', field: field.key, column: event.target.value })}
                  >
                    <option value="">Not mapped</option>
                    {headers.map((header) => (
                      <option key={header} value={header}>{header}</option>
                    ))}
                  </Select>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-end gap-2 border-t border-border/70 pt-4">
              <div className="w-64 space-y-2">
                <Label htmlFor="mapping-name">Mapping profile name</Label>
                <Input id="mapping-name" value={mappingName} onChange={(event) => dispatch({ type: 'mappingNameChanged', name: event.target.value })} />
              </div>
              <Button type="button" variant="outline" onClick={saveMapping} disabled={busy}>
                <FloppyDisk className="h-4 w-4" />
                Save mapping
              </Button>
              <Button type="button" onClick={runPreview} disabled={busy || rows.length === 0}>
                Preview import
              </Button>
              <Button type="button" disabled={busy || !preview || blockingErrors > 0} onClick={commitImport}>
                Commit import
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {preview ? (
        <Card>
          <CardHeader>
            <CardTitle>Preview result</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 md:grid-cols-4">
              <SummaryCard label="Rows" value={preview.totalRows} />
              <SummaryCard label="Valid" value={preview.validRows} />
              <SummaryCard label="Create" value={preview.proposedActions?.create || 0} />
              <SummaryCard label="Update" value={preview.proposedActions?.update || 0} />
              <SummaryCard label="Skip" value={preview.proposedActions?.skip || 0} />
              <SummaryCard label="Issues" value={preview.issues.length} />
            </div>

            {commitReport ? (
              <div className="rounded-lg border border-border/80 bg-muted/40 p-3 text-sm">
                Import job {commitReport.jobId}: {commitReport.created} created, {commitReport.updated} updated, {commitReport.skipped} skipped, {commitReport.failed} failed.
              </div>
            ) : null}

            {preview.issues.length > 0 ? (
              <div className="space-y-2">
                {preview.issues.map((issue) => (
                  <div
                    key={`${issue.row}-${issue.severity}-${issue.duplicateKey || issue.message}`}
                    className="flex items-center gap-2 rounded-lg border border-border/80 bg-card px-3 py-2 text-sm"
                  >
                    {issue.severity === 'error' ? (
                      <WarningCircle className="h-4 w-4 text-destructive" />
                    ) : (
                      <CheckCircle className="h-4 w-4 text-amber-600" />
                    )}
                    <span className="font-medium">Row {issue.row}</span>
                    <span className="text-muted-foreground">{issue.message}</span>
                  </div>
                ))}
              </div>
            ) : null}

            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Action</TableHead>
                  {activeFields.slice(0, 6).map((field) => (
                    <TableHead key={field.key}>{field.label}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {previewRows.map(({ row, report }) => (
                  <TableRow key={`${report?.row || 'preview'}-${report?.action || 'row'}-${report?.existingId || report?.duplicateKey || Object.values(row).join('|')}`}>
                    <TableCell className="font-medium capitalize">{report?.action || '-'}</TableCell>
                    {activeFields.slice(0, 6).map((field) => (
                      <TableCell key={field.key}>{row[field.key] || '-'}</TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  )
}

function SummaryCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-border/80 bg-card p-4">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div className="metric-number mt-2 text-2xl font-semibold text-foreground">{value}</div>
    </div>
  )
}
