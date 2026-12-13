'use client'

import { useState, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { Select } from '@/components/ui/select'
import { Input } from '@/components/ui/input'
import {
  Buildings,
  Database,
  DownloadSimple,
  Users,
  UserMinus,
  Package,
  Network,
  Key,
  FileText,
  ClipboardText,
} from '@phosphor-icons/react'
import { useToast } from '@/components/providers/toast-context'
import { SmartEmployeeLookup } from '@/components/ui/smart-employee-lookup'

const Building2 = Buildings
const ClipboardList = ClipboardText
const Download = DownloadSimple

interface ExportOffice {
  id: string
  name: string
}

interface LicenseCategory {
  id: string
  name: string
}

type ExportCategory = 'custom' | 'reports' | 'audit'

const categories = [
  { id: 'custom' as ExportCategory, label: 'Inventory Data Exports', icon: Database },
  { id: 'reports' as ExportCategory, label: 'Operational History Exports', icon: FileText },
  { id: 'audit' as ExportCategory, label: 'Audit & Compliance Exports', icon: ClipboardList },
]

function useExportPage() {
  const toast = useToast()
  const [loading, setLoading] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<ExportCategory>('custom')
  const [exportStartDate, setExportStartDate] = useState('')
  const [exportEndDate, setExportEndDate] = useState('')
  
  // Custom Export for selected offices
  const [customOfficeOfficeIds, setCustomOfficeOfficeIds] = useState<string[]>([])
  const [customOfficePickerOpen, setCustomOfficePickerOpen] = useState(false)
  const [customOfficeSearch, setCustomOfficeSearch] = useState('')
  const [customOfficeActiveEmployees, setCustomOfficeActiveEmployees] = useState(true)
  const [customOfficeInactiveEmployees, setCustomOfficeInactiveEmployees] = useState(true)
  const [customOfficeEquipment, setCustomOfficeEquipment] = useState(true)
  const [customOfficeNetwork, setCustomOfficeNetwork] = useState(true)
  const [customOfficeLicenses, setCustomOfficeLicenses] = useState(true)
  const [customOfficeAccessories, setCustomOfficeAccessories] = useState(true)
  const [customOfficeConsumables, setCustomOfficeConsumables] = useState(true)
  const [customOfficeComponents, setCustomOfficeComponents] = useState(true)
  const [customOfficeHistory, setCustomOfficeHistory] = useState(false)
  
  // Custom Export All Offices
  const [customAllActiveEmployees, setCustomAllActiveEmployees] = useState(true)
  const [customAllInactiveEmployees, setCustomAllInactiveEmployees] = useState(true)
  const [customAllEquipment, setCustomAllEquipment] = useState(true)
  const [customAllNetwork, setCustomAllNetwork] = useState(true)
  const [customAllLicenses, setCustomAllLicenses] = useState(true)
  const [customAllAccessories, setCustomAllAccessories] = useState(true)
  const [customAllConsumables, setCustomAllConsumables] = useState(true)
  const [customAllComponents, setCustomAllComponents] = useState(true)
  const [customAllHistory, setCustomAllHistory] = useState(false)
  
  // Equipment Per Office
  const [equipmentOfficeId, setEquipmentOfficeId] = useState<string>('')
  
  // Network Per Office
  const [networkOfficeId, setNetworkOfficeId] = useState<string>('')
  
  // Licenses Filters
  const [licenseCategoryId, setLicenseCategoryId] = useState<string>('')
  const [licenseStatus, setLicenseStatus] = useState<string>('')
  const [licenseAssignedEmployeeId, setLicenseAssignedEmployeeId] = useState<string>('')
  const [licenseAssignmentStatus, setLicenseAssignmentStatus] = useState<string>('both')
  
  // Reports Selection
  const [reportsAssignments, setReportsAssignments] = useState(true)
  const [reportsInventoryChanges, setReportsInventoryChanges] = useState(true)
  const [reportsTransfers, setReportsTransfers] = useState(true)
  const [reportsRecoveries, setReportsRecoveries] = useState(true)
  const [reportsOnboards, setReportsOnboards] = useState(true)
  const [reportsOffboards, setReportsOffboards] = useState(true)

  const [auditAction, setAuditAction] = useState('')
  const [auditEntity, setAuditEntity] = useState('')
  const [auditActorOrTarget, setAuditActorOrTarget] = useState('')

  const {
    data: exportData = {
      offices: [] as ExportOffice[],
      licenseCategories: [] as LicenseCategory[],
      exportConfig: { enabled: true, availableExports: {} as Record<string, boolean> },
    },
  } = useQuery({
    queryKey: ['export-page-data'],
    queryFn: async () => {
      const [officesRes, categoriesRes, integrationsRes] = await Promise.all([
        fetch('/api/offices'),
        fetch('/api/license-categories'),
        fetch('/api/integrations'),
      ])

      let exportConfig = { enabled: true, availableExports: {} as Record<string, boolean> }
      if (integrationsRes.ok) {
        const integrations = await integrationsRes.json()
        const exportIntegration = integrations.find((i: any) => i.name === 'export')
        if (exportIntegration) {
          try {
            const config = JSON.parse(exportIntegration.config)
            exportConfig = {
              enabled: exportIntegration.enabled,
              availableExports: config.availableExports || {},
            }
          } catch {
            exportConfig = { enabled: true, availableExports: {} }
          }
        }
      }

      return {
        offices: officesRes.ok ? await officesRes.json().then((data) => Array.isArray(data) ? data : []) : [],
        licenseCategories: categoriesRes.ok ? await categoriesRes.json().then((data) => Array.isArray(data) ? data : []) : [],
        exportConfig,
      }
    },
  })

  const { offices, licenseCategories, exportConfig } = exportData
  const customOfficeIdSet = useMemo(() => new Set(customOfficeOfficeIds), [customOfficeOfficeIds])
  const selectedCustomOffices = offices.filter((office) => customOfficeIdSet.has(office.id))
  const filteredCustomOffices = offices.filter((office) =>
    office.name.toLowerCase().includes(customOfficeSearch.trim().toLowerCase()),
  )
  
  const handleExport = async (
    exportType: string,
    params: URLSearchParams,
    filename: string
  ) => {
    setLoading(exportType)
    try {
      if (exportStartDate) params.set('startDate', exportStartDate)
      if (exportEndDate) params.set('endDate', exportEndDate)
      const url = `/api/export/${exportType}?${params.toString()}`
      const res = await fetch(url)
      
      if (!res.ok) {
        const error = await res.json()
        throw new Error(error.error || 'Export failed')
      }

      const blob = await res.blob()
      const urlObj = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = urlObj
      a.download = filename
      document.body.appendChild(a)
      a.click()
      window.URL.revokeObjectURL(urlObj)
      document.body.removeChild(a)
      toast.showSuccess('Export downloaded successfully')
    } catch (error: any) {
      console.error('Failed to export:', error)
      toast.showError(error.message || 'Failed to export data')
    } finally {
      setLoading(null)
    }
  }

  const exportOptions = [
    {
      id: 'custom-office',
      category: 'custom' as ExportCategory,
      title: 'Export Selected Offices',
      description: 'Create one workbook for one or more selected offices',
      icon: Building2,
      config: (
        <div className="space-y-3">
          <div>
            <Label className="text-xs font-medium mb-2 block">Select Offices</Label>
            <div className="relative">
              <button
                type="button"
                onClick={() => setCustomOfficePickerOpen((open) => !open)}
                className="flex h-9 w-full items-center justify-between rounded-md border border-input bg-background px-3 text-left text-xs"
                aria-expanded={customOfficePickerOpen}
              >
                <span className={selectedCustomOffices.length ? 'text-foreground' : 'text-muted-foreground'}>
                  {selectedCustomOffices.length === 0
                    ? 'Select one or more offices'
                    : `${selectedCustomOffices.length} office${selectedCustomOffices.length === 1 ? '' : 's'} selected`}
                </span>
                <span aria-hidden="true">▾</span>
              </button>
              {customOfficePickerOpen && (
                <div className="absolute z-50 mt-1 w-full rounded-md border border-border bg-popover p-2 shadow-lg">
                  <Input
                    value={customOfficeSearch}
                    onChange={(event) => setCustomOfficeSearch(event.target.value)}
                    placeholder="Search offices..."
                    className="mb-2 h-8 text-xs"
                  />
                  <div className="max-h-48 space-y-1 overflow-y-auto">
                    {filteredCustomOffices.map((office) => {
                      const checked = customOfficeIdSet.has(office.id)
                      return (
                        <label key={office.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 hover:bg-accent">
                          <Checkbox
                            checked={checked}
                            onCheckedChange={() => {
                              setCustomOfficeOfficeIds((current) =>
                                checked ? current.filter((id) => id !== office.id) : [...current, office.id],
                              )
                            }}
                          />
                          <span className="text-xs">{office.name}</span>
                        </label>
                      )
                    })}
                    {filteredCustomOffices.length === 0 && (
                      <p className="px-2 py-3 text-center text-xs text-muted-foreground">No offices found</p>
                    )}
                  </div>
                </div>
              )}
            </div>
            {selectedCustomOffices.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {selectedCustomOffices.map((office) => (
                  <span key={office.id} className="rounded bg-primary/10 px-2 py-0.5 text-[11px] text-primary">
                    {office.name}
                  </span>
                ))}
              </div>
            )}
          </div>
          <div>
            <Label className="text-xs font-medium mb-2 block">Data Types</Label>
            <div className="space-y-2">
              <label htmlFor="export-custom-office-active-employees" className="flex items-center space-x-2">
                <Checkbox
                  id="export-custom-office-active-employees"
                  checked={customOfficeActiveEmployees}
                  onCheckedChange={(checked) => setCustomOfficeActiveEmployees(checked === true)}
                />
                <span className="text-xs">Active Employees</span>
              </label>
              <label htmlFor="export-custom-office-inactive-employees" className="flex items-center space-x-2">
                <Checkbox
                  id="export-custom-office-inactive-employees"
                  checked={customOfficeInactiveEmployees}
                  onCheckedChange={(checked) => setCustomOfficeInactiveEmployees(checked === true)}
                />
                <span className="text-xs">Inactive Employees</span>
              </label>
              <label htmlFor="export-custom-office-equipment" className="flex items-center space-x-2">
                <Checkbox
                  id="export-custom-office-equipment"
                  checked={customOfficeEquipment}
                  onCheckedChange={(checked) => setCustomOfficeEquipment(checked === true)}
                />
                <span className="text-xs">Equipment Inventory</span>
              </label>
              <label htmlFor="export-custom-office-network" className="flex items-center space-x-2">
                <Checkbox
                  id="export-custom-office-network"
                  checked={customOfficeNetwork}
                  onCheckedChange={(checked) => setCustomOfficeNetwork(checked === true)}
                />
                <span className="text-xs">Network Inventory</span>
              </label>
              <label htmlFor="export-custom-office-licenses" className="flex items-center space-x-2">
                <Checkbox
                  id="export-custom-office-licenses"
                  checked={customOfficeLicenses}
                  onCheckedChange={(checked) => setCustomOfficeLicenses(checked === true)}
                />
                <span className="text-xs">Licenses</span>
              </label>
              <label htmlFor="export-custom-office-accessories" className="flex items-center space-x-2">
                <Checkbox
                  id="export-custom-office-accessories"
                  checked={customOfficeAccessories}
                  onCheckedChange={(checked) => setCustomOfficeAccessories(checked === true)}
                />
                <span className="text-xs">Accessories</span>
              </label>
              <label htmlFor="export-custom-office-consumables" className="flex items-center space-x-2">
                <Checkbox
                  id="export-custom-office-consumables"
                  checked={customOfficeConsumables}
                  onCheckedChange={(checked) => setCustomOfficeConsumables(checked === true)}
                />
                <span className="text-xs">Consumables</span>
              </label>
              <label htmlFor="export-custom-office-components" className="flex items-center space-x-2">
                <Checkbox
                  id="export-custom-office-components"
                  checked={customOfficeComponents}
                  onCheckedChange={(checked) => setCustomOfficeComponents(checked === true)}
                />
                <span className="text-xs">Components</span>
              </label>
              <label htmlFor="export-custom-office-history" className="flex items-center space-x-2">
                <Checkbox
                  id="export-custom-office-history"
                  checked={customOfficeHistory}
                  onCheckedChange={(checked) => setCustomOfficeHistory(checked === true)}
                />
                <span className="text-xs">History Data</span>
              </label>
            </div>
          </div>
        </div>
      ),
      action: () => {
        if (customOfficeOfficeIds.length === 0) {
          toast.showError('Please select at least one office')
          return
        }
        const params = new URLSearchParams()
        customOfficeOfficeIds.forEach((officeId) => params.append('officeIds', officeId))
        if (customOfficeActiveEmployees) params.append('activeEmployees', 'true')
        if (customOfficeInactiveEmployees) params.append('inactiveEmployees', 'true')
        if (customOfficeEquipment) params.append('equipment', 'true')
        if (customOfficeNetwork) params.append('network', 'true')
        if (customOfficeLicenses) params.append('licenses', 'true')
        if (customOfficeAccessories) params.append('accessories', 'true')
        if (customOfficeConsumables) params.append('consumables', 'true')
        if (customOfficeComponents) params.append('components', 'true')
        if (customOfficeHistory) params.append('history', 'true')
        handleExport('custom-office', params, 'inventory-export-selected-offices.xlsx')
      },
    },
    {
      id: 'custom-all',
      category: 'custom' as ExportCategory,
      title: 'Export All Offices',
      description: 'Create one workbook containing selected data from every office',
      icon: Database,
      config: (
        <div className="space-y-3">
          <div>
            <Label className="text-xs font-medium mb-2 block">Data Types</Label>
            <div className="space-y-2">
              <label htmlFor="export-custom-all-active-employees" className="flex items-center space-x-2">
                <Checkbox
                  id="export-custom-all-active-employees"
                  checked={customAllActiveEmployees}
                  onCheckedChange={(checked) => setCustomAllActiveEmployees(checked === true)}
                />
                <span className="text-xs">Active Employees</span>
              </label>
              <label htmlFor="export-custom-all-inactive-employees" className="flex items-center space-x-2">
                <Checkbox
                  id="export-custom-all-inactive-employees"
                  checked={customAllInactiveEmployees}
                  onCheckedChange={(checked) => setCustomAllInactiveEmployees(checked === true)}
                />
                <span className="text-xs">Inactive Employees</span>
              </label>
              <label htmlFor="export-custom-all-equipment" className="flex items-center space-x-2">
                <Checkbox
                  id="export-custom-all-equipment"
                  checked={customAllEquipment}
                  onCheckedChange={(checked) => setCustomAllEquipment(checked === true)}
                />
                <span className="text-xs">Equipment Inventory</span>
              </label>
              <label htmlFor="export-custom-all-network" className="flex items-center space-x-2">
                <Checkbox
                  id="export-custom-all-network"
                  checked={customAllNetwork}
                  onCheckedChange={(checked) => setCustomAllNetwork(checked === true)}
                />
                <span className="text-xs">Network Inventory</span>
              </label>
              <label htmlFor="export-custom-all-licenses" className="flex items-center space-x-2">
                <Checkbox
                  id="export-custom-all-licenses"
                  checked={customAllLicenses}
                  onCheckedChange={(checked) => setCustomAllLicenses(checked === true)}
                />
                <span className="text-xs">Licenses</span>
              </label>
              <label htmlFor="export-custom-all-accessories" className="flex items-center space-x-2">
                <Checkbox
                  id="export-custom-all-accessories"
                  checked={customAllAccessories}
                  onCheckedChange={(checked) => setCustomAllAccessories(checked === true)}
                />
                <span className="text-xs">Accessories</span>
              </label>
              <label htmlFor="export-custom-all-consumables" className="flex items-center space-x-2">
                <Checkbox
                  id="export-custom-all-consumables"
                  checked={customAllConsumables}
                  onCheckedChange={(checked) => setCustomAllConsumables(checked === true)}
                />
                <span className="text-xs">Consumables</span>
              </label>
              <label htmlFor="export-custom-all-components" className="flex items-center space-x-2">
                <Checkbox
                  id="export-custom-all-components"
                  checked={customAllComponents}
                  onCheckedChange={(checked) => setCustomAllComponents(checked === true)}
                />
                <span className="text-xs">Components</span>
              </label>
              <label htmlFor="export-custom-all-history" className="flex items-center space-x-2">
                <Checkbox
                  id="export-custom-all-history"
                  checked={customAllHistory}
                  onCheckedChange={(checked) => setCustomAllHistory(checked === true)}
                />
                <span className="text-xs">History Data</span>
              </label>
            </div>
          </div>
        </div>
      ),
      action: () => {
        const params = new URLSearchParams()
        if (customAllActiveEmployees) params.append('activeEmployees', 'true')
        if (customAllInactiveEmployees) params.append('inactiveEmployees', 'true')
        if (customAllEquipment) params.append('equipment', 'true')
        if (customAllNetwork) params.append('network', 'true')
        if (customAllLicenses) params.append('licenses', 'true')
        if (customAllAccessories) params.append('accessories', 'true')
        if (customAllConsumables) params.append('consumables', 'true')
        if (customAllComponents) params.append('components', 'true')
        if (customAllHistory) params.append('history', 'true')
        handleExport('custom-all', params, 'custom-export-all-offices.xlsx')
      },
    },
    {
      id: 'active-employees',
      category: 'employees' as ExportCategory,
      title: 'Export Active Employees',
      description: 'Export all active employees and their data',
      icon: Users,
      action: () => {
        handleExport('active-employees', new URLSearchParams(), 'active-employees.xlsx')
      },
    },
    {
      id: 'inactive-employees',
      category: 'employees' as ExportCategory,
      title: 'Export Inactive Employees',
      description: 'Export all inactive employees and their data',
      icon: UserMinus,
      action: () => {
        handleExport('inactive-employees', new URLSearchParams(), 'inactive-employees.xlsx')
      },
    },
    {
      id: 'equipment-office',
      category: 'equipment' as ExportCategory,
      title: 'Export Equipment Inventory per Office',
      description: 'Export equipment inventory for a specific office',
      icon: Package,
      config: (
        <div>
          <Label className="text-xs font-medium mb-2 block">Select Office</Label>
          <Select
            value={equipmentOfficeId}
            onChange={(e) => setEquipmentOfficeId(e.target.value)}
          >
            <option value="">Select an office</option>
            {offices.map((office) => (
              <option key={office.id} value={office.id}>
                {office.name}
              </option>
            ))}
          </Select>
        </div>
      ),
      action: () => {
        if (!equipmentOfficeId) {
          toast.showError('Please select an office')
          return
        }
        const params = new URLSearchParams()
        params.append('officeId', equipmentOfficeId)
        handleExport('equipment-office', params, 'equipment-inventory-office.xlsx')
      },
    },
    {
      id: 'equipment-all',
      category: 'equipment' as ExportCategory,
      title: 'Export Equipment Inventory for All Offices',
      description: 'Export equipment inventory for all offices',
      icon: Package,
      action: () => {
        handleExport('equipment-all', new URLSearchParams(), 'equipment-inventory-all.xlsx')
      },
    },
    {
      id: 'network-office',
      category: 'network' as ExportCategory,
      title: 'Export Network Equipment per Office',
      description: 'Export network equipment for a specific office',
      icon: Network,
      config: (
        <div>
          <Label className="text-xs font-medium mb-2 block">Select Office</Label>
          <Select
            value={networkOfficeId}
            onChange={(e) => setNetworkOfficeId(e.target.value)}
          >
            <option value="">Select an office</option>
            {offices.map((office) => (
              <option key={office.id} value={office.id}>
                {office.name}
              </option>
            ))}
          </Select>
        </div>
      ),
      action: () => {
        if (!networkOfficeId) {
          toast.showError('Please select an office')
          return
        }
        const params = new URLSearchParams()
        params.append('officeId', networkOfficeId)
        handleExport('network-office', params, 'network-equipment-office.xlsx')
      },
    },
    {
      id: 'network-all',
      category: 'network' as ExportCategory,
      title: 'Export Network Equipment for All Offices',
      description: 'Export network equipment for all offices',
      icon: Network,
      action: () => {
        handleExport('network-all', new URLSearchParams(), 'network-equipment-all.xlsx')
      },
    },
    {
      id: 'licenses',
      category: 'licenses' as ExportCategory,
      title: 'Export Licenses Inventory',
      description: 'Export licenses with optional filters',
      icon: Key,
      config: (
        <div className="space-y-3">
          <div>
            <Label className="text-xs font-medium mb-2 block">Category</Label>
            <Select
              value={licenseCategoryId}
              onChange={(e) => setLicenseCategoryId(e.target.value)}
            >
              <option value="">All Categories</option>
              {licenseCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label className="text-xs font-medium mb-2 block">Status</Label>
            <Select
              value={licenseStatus}
              onChange={(e) => setLicenseStatus(e.target.value)}
            >
              <option value="">All Statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="EXPIRED">Expired</option>
              <option value="RENEWAL_NEEDED">Renewal Needed</option>
            </Select>
          </div>
          <div>
            <Label className="text-xs font-medium mb-2 block">Assigned Employee</Label>
            <SmartEmployeeLookup
              value={licenseAssignedEmployeeId}
              onChange={(employeeId) => setLicenseAssignedEmployeeId(employeeId)}
              context="export-license-assignee"
              type="all"
              clearable
              placeholder="All employees"
              className="text-xs"
            />
          </div>
          <div>
            <Label className="text-xs font-medium mb-2 block">Assignment Status</Label>
            <Select
              value={licenseAssignmentStatus}
              onChange={(e) => setLicenseAssignmentStatus(e.target.value)}
            >
              <option value="both">Both (Assigned & In Stock)</option>
              <option value="assigned">Assigned Only</option>
              <option value="inStock">In Stock Only</option>
            </Select>
          </div>
        </div>
      ),
      action: () => {
        const params = new URLSearchParams()
        if (licenseCategoryId) params.append('categoryId', licenseCategoryId)
        if (licenseStatus) params.append('status', licenseStatus)
        if (licenseAssignedEmployeeId) params.append('assignedEmployeeId', licenseAssignedEmployeeId)
        if (licenseAssignmentStatus && licenseAssignmentStatus !== 'both') {
          params.append('assignmentStatus', licenseAssignmentStatus)
        }
        handleExport('licenses', params, 'licenses-inventory.xlsx')
      },
    },
    {
      id: 'reports',
      category: 'reports' as ExportCategory,
      title: 'Export Reports Data',
      description: 'Export selected report types',
      icon: FileText,
      config: (
        <div>
          <Label className="text-xs font-medium mb-2 block">Report Types</Label>
          <div className="space-y-2">
            <label htmlFor="export-reports-assignments" className="flex items-center space-x-2">
              <Checkbox
                id="export-reports-assignments"
                checked={reportsAssignments}
                onCheckedChange={(checked) => setReportsAssignments(checked === true)}
              />
              <span className="text-xs">Assignments History</span>
            </label>
            <label htmlFor="export-reports-inventory-changes" className="flex items-center space-x-2">
              <Checkbox
                id="export-reports-inventory-changes"
                checked={reportsInventoryChanges}
                onCheckedChange={(checked) => setReportsInventoryChanges(checked === true)}
              />
              <span className="text-xs">Inventory Changes</span>
            </label>
            <label htmlFor="export-reports-transfers" className="flex items-center space-x-2">
              <Checkbox
                id="export-reports-transfers"
                checked={reportsTransfers}
                onCheckedChange={(checked) => setReportsTransfers(checked === true)}
              />
              <span className="text-xs">Transfer History</span>
            </label>
            <label htmlFor="export-reports-recoveries" className="flex items-center space-x-2">
              <Checkbox
                id="export-reports-recoveries"
                checked={reportsRecoveries}
                onCheckedChange={(checked) => setReportsRecoveries(checked === true)}
              />
              <span className="text-xs">Recovery History</span>
            </label>
            <label htmlFor="export-reports-onboards" className="flex items-center space-x-2">
              <Checkbox
                id="export-reports-onboards"
                checked={reportsOnboards}
                onCheckedChange={(checked) => setReportsOnboards(checked === true)}
              />
              <span className="text-xs">Onboards History</span>
            </label>
            <label htmlFor="export-reports-offboards" className="flex items-center space-x-2">
              <Checkbox
                id="export-reports-offboards"
                checked={reportsOffboards}
                onCheckedChange={(checked) => setReportsOffboards(checked === true)}
              />
              <span className="text-xs">Offboards History</span>
            </label>
          </div>
        </div>
      ),
      action: () => {
        if (!reportsAssignments && !reportsInventoryChanges && !reportsTransfers && !reportsRecoveries && !reportsOnboards && !reportsOffboards) {
          toast.showError('Please select at least one report type')
          return
        }
        const params = new URLSearchParams()
        if (reportsAssignments) params.append('assignments', 'true')
        if (reportsInventoryChanges) params.append('inventoryChanges', 'true')
        if (reportsTransfers) params.append('transfers', 'true')
        if (reportsRecoveries) params.append('recoveries', 'true')
        if (reportsOnboards) params.append('onboards', 'true')
        if (reportsOffboards) params.append('offboards', 'true')
        handleExport('reports', params, 'reports-data.xlsx')
      },
    },
    {
      id: 'audit-log',
      category: 'audit' as ExportCategory,
      title: 'Export Audit Log',
      description: 'Export audit log with action, entity, actor, target, and date filters',
      icon: ClipboardList,
      config: (
        <div className="space-y-3">
          <div>
            <Label htmlFor="audit-export-action" className="text-xs font-medium mb-2 block">Action</Label>
            <Select id="audit-export-action" aria-label="Audit action" value={auditAction} onChange={(event) => setAuditAction(event.target.value)}>
              <option value="">All Actions</option>
              <option value="CREATE">Create</option>
              <option value="UPDATE">Update</option>
              <option value="DELETE">Delete</option>
              <option value="ASSIGN">Assign</option>
              <option value="TRANSFER">Transfer</option>
              <option value="RECOVER">Recover</option>
              <option value="LOGIN">Login</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="audit-export-entity" className="text-xs font-medium mb-2 block">Entity</Label>
            <Select id="audit-export-entity" aria-label="Audit entity" value={auditEntity} onChange={(event) => setAuditEntity(event.target.value)}>
              <option value="">All Entities</option>
              <option value="User">User</option>
              <option value="Role">Role</option>
              <option value="Employee">Employee</option>
              <option value="Equipment">Equipment</option>
              <option value="Assignment">Assignment</option>
              <option value="Transfer">Transfer</option>
              <option value="License">License</option>
              <option value="Office">Office</option>
              <option value="Networking">Networking</option>
            </Select>
          </div>
          <div>
            <Label className="text-xs font-medium mb-2 block">Actor / Target / Details</Label>
            <input
              type="search"
              value={auditActorOrTarget}
              onChange={(event) => setAuditActorOrTarget(event.target.value)}
              placeholder="Name, username, entity id, serial..."
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs text-foreground"
            />
          </div>
        </div>
      ),
      action: () => {
        const params = new URLSearchParams()
        if (auditAction) params.append('action', auditAction)
        if (auditEntity) params.append('entity', auditEntity)
        if (auditActorOrTarget) params.append('actorOrTarget', auditActorOrTarget)
        handleExport('audit-log', params, 'audit-log.xlsx')
      },
    },
  ]

  // Filter options based on category and export configuration
  const filteredOptions = exportOptions.filter(option => {
    // Filter by category
    if (option.category !== activeTab) {
      return false
    }

    // If export config is not loaded yet, show all options
    if (!exportConfig) {
      return true
    }

    // If export is disabled, hide all options
    if (!exportConfig.enabled) {
      return false
    }

    // Check if this specific export option is enabled
    // If availableExports is empty or doesn't have the key, default to enabled
    const availableExports = exportConfig.availableExports
    if (!availableExports || Object.keys(availableExports).length === 0) {
      return true // Default: all enabled
    }

    return availableExports[option.id] !== false
  })

  // Check if all exports for the current category are disabled
  const isCategoryDisabled = useMemo(() => {
    if (!exportConfig) {
      return false
    }

    // If export feature is completely disabled
    if (!exportConfig.enabled) {
      return true
    }

    // Get all options for the current category
    const categoryOptions = exportOptions.filter(opt => opt.category === activeTab)
    
    // If no options exist for this category, it's not disabled (just empty)
    if (categoryOptions.length === 0) {
      return false
    }

    // Check if all options for this category are disabled
    const availableExports = exportConfig.availableExports || {}
    const allDisabled = categoryOptions.every(option => {
      // If availableExports is empty, default to enabled
      if (!availableExports || Object.keys(availableExports).length === 0) {
        return false
      }
      // If the option is explicitly set to false, it's disabled
      return availableExports[option.id] === false
    })

    return allDisabled
    // eslint-disable-next-line react-doctor/exhaustive-deps
  }, [exportConfig, activeTab])

  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Export Data</h1>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Export comprehensive inventory data in various formats
        </p>
      </div>

      {/* Category Tabs */}
      <div className="border-b border-border">
        <div className="flex gap-1 flex-wrap">
          {categories.map((category) => {
            const Icon = category.icon
            const isActive = activeTab === category.id
            return (
              <button type="button"
                key={category.id}
                onClick={() => setActiveTab(category.id)}
                className={`
                  flex items-center gap-2 px-3 py-2.5 text-xs font-medium transition-colors
                  border-b-2 -mb-px whitespace-nowrap
                  ${isActive 
                    ? 'border-primary text-primary' 
                    : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border'
                  }
                `}
              >
                <Icon className="h-4 w-4" />
                {category.label}
              </button>
            )
          })}
        </div>
      </div>

      <div className="rounded-lg border border-border/80 bg-muted/20 p-3">
        <div className="mb-2 text-xs font-semibold text-foreground">Date range</div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[220px_220px_minmax(0,1fr)]">
          <label className="space-y-1.5">
            <span className="text-[11px] font-medium text-muted-foreground">Start date</span>
            <input
              type="date"
              value={exportStartDate}
              onChange={(event) => setExportStartDate(event.target.value)}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs text-foreground"
            />
          </label>
          <label className="space-y-1.5">
            <span className="text-[11px] font-medium text-muted-foreground">End date</span>
            <input
              type="date"
              value={exportEndDate}
              onChange={(event) => setExportEndDate(event.target.value)}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs text-foreground"
            />
          </label>
          <div className="flex items-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setExportStartDate('')
                setExportEndDate('')
              }}
            >
              Clear date range
            </Button>
          </div>
        </div>
      </div>

      {/* Export Options Cards */}
      {isCategoryDisabled ? (
        <div className="text-center py-12">
          <p className="text-muted-foreground">
            Exports are disabled for {categories.find(c => c.id === activeTab)?.label || 'this category'} at the moment.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredOptions.map((option) => {
          const Icon = option.icon
          const isLoading = loading === option.id

          return (
            <Card key={option.id} className="flex flex-col">
              <CardHeader className="pb-3">
                <div className="flex items-start gap-2">
                  <div className="p-1.5 rounded-md bg-primary/10 flex-shrink-0">
                    <Icon className="h-4 w-4 text-primary" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <CardTitle className="text-base leading-tight">{option.title}</CardTitle>
                    <CardDescription className="mt-1 text-xs line-clamp-2">
                      {option.description}
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="flex-1 flex flex-col pt-0">
                <div className="space-y-3 flex-1">
                  {option.config && (
                    <div className="border rounded-md p-3 bg-muted/20">
                      {option.config}
                    </div>
                  )}

                  <Button
                    onClick={option.action}
                    disabled={isLoading}
                    aria-label={`${isLoading ? 'Exporting' : 'Download'} ${option.title}`}
                    title={`${isLoading ? 'Exporting' : 'Download'} ${option.title}`}
                    className="w-full mt-auto h-8 text-sm"
                    size="sm"
                  >
                    <Download className="h-3.5 w-3.5 mr-1.5" />
                    {isLoading ? 'Exporting...' : 'Download'}
                  </Button>
                </div>
              </CardContent>
            </Card>
          )
        })}
        </div>
      )}
    </div>
  )
}

export default function ExportPage() {
  return useExportPage()
}
