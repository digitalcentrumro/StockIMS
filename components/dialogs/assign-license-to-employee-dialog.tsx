'use client'

import { useDeferredValue, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DetailSidePanel } from '@/components/history/detail-side-panel'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { Key, MagnifyingGlass } from '@phosphor-icons/react'
import { useToast } from '@/components/providers/toast-context'
import { useSession } from 'next-auth/react'
import { useTicketSettings } from '@/lib/hooks/use-jira-config'
import { isTicketFieldEnabled } from '@/lib/ticket-settings'
import { formatTicketInputWithFormat } from '@/lib/utils/validation'
import { useClientTime } from '@/lib/hooks/use-client-time'
import { useQuery } from '@tanstack/react-query'
import { isLicenseAssignable, isLicenseExpired } from '@/lib/license-availability'
import { DetailPill, type DetailPillVariant } from '@/components/ui/detail-pill'
import { useLicenseInventorySettings } from '@/lib/hooks/use-license-inventory-settings'

const Search = MagnifyingGlass

const getLicenseStatusPillVariant = (status: string): DetailPillVariant => {
  if (status === 'ACTIVE') return 'success'
  if (status === 'EXPIRED') return 'danger'
  return 'warning'
}

interface License {
  id: string
  name: string
  licenseKey: string | null
  status: string
  expirationDate: string | null
  assignedEmployees?: Array<{ id: string }>
  product?: { id: string; name: string } | null
  productId?: string | null
  category: {
    id: string
    name: string
  }
}

interface AssignLicenseToEmployeeDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  employeeId: string
  assignedLicenseIds: string[] // IDs of licenses already assigned to this employee
  onSuccess?: () => void
}

function useAssignLicenseToEmployeeDialog({
  open,
  onOpenChange,
  employeeId,
  assignedLicenseIds,
  onSuccess,}: AssignLicenseToEmployeeDialogProps) {
  const toast = useToast()
  const licenseInventorySettings = useLicenseInventorySettings()
  const { data: session } = useSession()
  const [searchQuery, setSearchQuery] = useState('')
  const deferredSearch = useDeferredValue(searchQuery)
  const [selectedLicenseId, setSelectedLicenseId] = useState('')
  const [requestTicket, setRequestTicket] = useState('')
  const [notes, setNotes] = useState('')
  const [assigning, setAssigning] = useState(false)
  const [categoryFilter, setCategoryFilter] = useState('')
  const { data: allLicenses = [], isLoading: loading } = useQuery<License[]>({
    queryKey: ['licenses', 'assignable', deferredSearch, categoryFilter],
    queryFn: async () => {
      const params = new URLSearchParams({ page: '1', pageSize: '20', status: 'IN_STOCK' })
      if (deferredSearch.trim()) params.set('search', deferredSearch.trim())
      if (categoryFilter) params.set('category', categoryFilter)
      const res = await fetch(`/api/licenses/inventory?${params}`)
      if (!res.ok) {
        throw new Error('Failed to fetch licenses')
      }
      const data = await res.json()
      return Array.isArray(data.licenses) ? data.licenses : []
    },
    enabled: open,
  })
  const currentTime = useClientTime()
  const { settings: ticketSettings } = useTicketSettings()
  const showRequestTicket = isTicketFieldEnabled(ticketSettings, 'request.assignLicense')

  const assignedLicenseIdSet = useMemo(() => new Set(assignedLicenseIds), [assignedLicenseIds])
  const licenses = useMemo(() => {
    const assignedProductIds = allLicenses.reduce((ids, license) => { if (assignedLicenseIdSet.has(license.id)) ids.add(license.productId || license.name); return ids }, new Set<string>())
    const available = allLicenses.filter((license) => (
      !assignedLicenseIdSet.has(license.id) &&
      (licenseInventorySettings.mode !== 'INFORMATIVE' || !assignedProductIds.has(license.productId || license.name)) &&
      (licenseInventorySettings.mode === 'INFORMATIVE' ? license.status !== 'EXPIRED' : currentTime === null
        ? (license.assignedEmployees?.length || 0) === 0 && license.status !== 'EXPIRED'
        : isLicenseAssignable(license, currentTime))
    ))
    if (licenseInventorySettings.mode !== 'INFORMATIVE') return available
    return Array.from(new Map(available.map((license) => [license.productId || license.name, license])).values())
  }, [allLicenses, assignedLicenseIdSet, currentTime, licenseInventorySettings.mode])

  const categories = useMemo(
    () => Array.from(new Set(licenses.map((lic) => lic.category.name))).sort(),
    [licenses]
  )

  const filteredLicenses = useMemo(() => licenses.filter((lic) => {
    const query = searchQuery.toLowerCase()
    const matchesSearch =
      lic.name.toLowerCase().includes(query) ||
      lic.category.name.toLowerCase().includes(query) ||
      lic.licenseKey?.toLowerCase().includes(query)
    const matchesCategory = !categoryFilter || lic.category.name === categoryFilter
    return matchesSearch && matchesCategory
  }), [categoryFilter, licenses, searchQuery])

  const handleAssign = async () => {
    if (!selectedLicenseId) {
      toast.showWarning('Please select a license')
      return
    }

    setAssigning(true)
    try {
      const res = await fetch('/api/license-assignments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          licenseId: selectedLicenseId,
          employeeId,
          requestTicket: showRequestTicket ? requestTicket || null : null,
          notes: notes || null,
        }),
      })

      if (res.ok) {
        toast.showSuccess('License assigned successfully')
        onOpenChange(false)
        resetForm()
        if (onSuccess) {
          onSuccess()
        }
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to assign license')
      }
    } catch (error) {
      console.error('Failed to assign license:', error)
      toast.showError('Failed to assign license')
    } finally {
      setAssigning(false)
    }
  }

  const resetForm = () => {
    setSelectedLicenseId('')
    setSearchQuery('')
    setCategoryFilter('')
    setRequestTicket('')
    setNotes('')
  }

  const handleDialogOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      resetForm()
    }
    onOpenChange(nextOpen)
  }

  return (
    <DetailSidePanel open={open} onOpenChange={handleDialogOpenChange} title="Assign License" description="Select a license from company stock to assign to this employee." size="standard" contentClassName="px-3 py-3 sm:px-4 sm:py-4">
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Search</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search by name, category, or key..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10"
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Category</Label>
              <Select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
              >
                <option value="">All Categories</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <Label>Select License</Label>
            {loading ? (
              <div className="text-sm text-muted-foreground py-4">Loading licenses...</div>
            ) : filteredLicenses.length === 0 ? (
              <div className="text-sm text-muted-foreground py-4">
                {searchQuery || categoryFilter
                  ? 'No licenses found matching your filters'
                  : 'No licenses available in stock'}
              </div>
            ) : (
              <div className="border rounded-lg max-h-60 overflow-y-auto">
                {filteredLicenses.map((lic) => {
                  const expirationDate = lic.expirationDate
                    ? new Date(lic.expirationDate).toLocaleDateString('en-US', { timeZone: 'UTC' })
                    : 'No expiration'
                  const isExpired = currentTime === null
                    ? lic.status === 'EXPIRED'
                    : isLicenseExpired(lic, currentTime)
                  const displayStatus = isExpired ? 'EXPIRED' : lic.status

                  return (
                    <button type="button"
                      key={lic.id}
                      onClick={() => setSelectedLicenseId(lic.id)}
                      className={`w-full text-left p-3 border-b last:border-0 hover:bg-muted transition-colors ${
                        selectedLicenseId === lic.id ? 'bg-muted border-primary' : ''
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <Key className="h-5 w-5 text-muted-foreground mt-0.5 flex-shrink-0" />
                        <div className="flex-1 min-w-0">
                          <div className="font-medium text-sm">{lic.name}</div>
                          <div className="text-xs text-muted-foreground mt-1">
                            <span>Category: {lic.category.name}</span>
                            {licenseInventorySettings.mode === 'DIGITAL' && lic.licenseKey && (
                              <span className="ml-2">Key: {lic.licenseKey.substring(0, 20)}...</span>
                            )}
                          </div>
                          {licenseInventorySettings.mode === 'DIGITAL' ? <div className="text-xs text-muted-foreground mt-1">
                            <DetailPill variant={getLicenseStatusPillVariant(displayStatus)}>
                              {displayStatus.replace(/_/g, ' ')}
                            </DetailPill>
                            <span className="ml-2">Expires: {expirationDate}</span>
                          </div> : null}
                        </div>
                        {selectedLicenseId === lic.id && (
                          <div className="text-primary">✓</div>
                        )}
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {showRequestTicket && (
            <div className="space-y-2">
              <Label>Request Ticket</Label>
              <Input
                value={requestTicket}
                onChange={(e) => setRequestTicket(formatTicketInputWithFormat(e.target.value, ticketSettings?.requestFormat || 'REQ-XXXX'))}
                placeholder={ticketSettings?.requestFormat || 'REQ-XXXX'}
              />
            </div>
          )}

          <div className="space-y-2">
            <Label>Notes</Label>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional notes..."
              rows={3}
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => {
                onOpenChange(false)
                resetForm()
              }}
            >
              Cancel
            </Button>
            <Button onClick={handleAssign} disabled={assigning || !selectedLicenseId}>
              {assigning ? 'Assigning...' : 'Assign License'}
            </Button>
          </div>
        </div>
    </DetailSidePanel>
  )
}

export function AssignLicenseToEmployeeDialog(props: AssignLicenseToEmployeeDialogProps) {
  return useAssignLicenseToEmployeeDialog(props)
}
