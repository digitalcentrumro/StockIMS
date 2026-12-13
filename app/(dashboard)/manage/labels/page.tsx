'use client'

import Link from 'next/link'
import { useDeferredValue, useState } from 'react'
import { Eye, QrCode, Trash } from '@phosphor-icons/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { EquipmentQrViewer } from '@/components/equipment/equipment-qr-viewer'
import { useToast } from '@/components/providers/toast-context'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Pagination } from '@/components/ui/page-patterns'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { keepPreviousPageDataForSameContext } from '@/lib/pagination-query'

const PAGE_SIZE = 15
type AssetTab = 'equipment' | 'accessory' | 'groups'

interface PageInfo {
  page: number
  pageSize: number
  totalItems: number
  totalPages: number
}

interface EquipmentRow {
  id: string
  assetTag: string | null
  serialNumber: string | null
  imei: string | null
  status: string
  lifecycleStage: string
  qrGeneratedAt: string | null
  equipmentType: { name: string; category: string }
  office: { id: string; name: string }
  assignments: Array<{ employee: { id: string; name: string } }>
  qrGroup: { id: string; name: string; token: string } | null
}

interface AccessoryRow {
  id: string
  name: string
  assetTag: string | null
  serialNumber: string | null
  status: string
  qrGeneratedAt: string
  office: { id: string; name: string }
  accessoryCategory: { name: string } | null
  assignments: Array<{ employee: { id: string; name: string } }>
}

interface QrGroup {
  id: string
  name: string
  token: string
  createdAt: string
  _count: { equipment: number }
}

interface PageResponse<T> {
  items: T[]
  pageInfo: PageInfo
}

function absoluteAppUrl(path: string) {
  return typeof window === 'undefined' ? path : `${window.location.origin}${path}`
}

function qrUrlForEquipment(item: EquipmentRow) {
  return absoluteAppUrl(`/inventory/equipment/${encodeURIComponent(item.id)}/history`)
}

function qrUrlForAccessory(item: AccessoryRow) {
  return absoluteAppUrl(`/inventory/accessories?accessoryId=${encodeURIComponent(item.id)}&panel=history`)
}

function qrUrlForGroup(group: QrGroup) {
  return absoluteAppUrl(`/equipment-qr/${encodeURIComponent(group.token)}`)
}

function EmployeeLink({ employee }: { employee?: { id: string; name: string } }) {
  return employee
    ? <Link className="text-primary hover:underline" href={`/employees?selected=${encodeURIComponent(employee.id)}`}>{employee.name}</Link>
    : '-'
}

function QrViewButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button variant="ghost" size="sm" aria-label={`View QR for ${label}`} title={`View QR for ${label}`} onClick={onClick}>
      <span className="mr-1.5 h-2.5 w-2.5 rounded-full bg-purple-500" />
      <Eye className="mr-1 h-4 w-4" />View
    </Button>
  )
}

function EquipmentTable({ rows, selected, onSelect, onView }: {
  rows: EquipmentRow[]
  selected: Set<string>
  onSelect: (id: string, checked: boolean) => void
  onView: (row: EquipmentRow) => void
}) {
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader><TableRow>
          <TableHead className="w-10"><span className="sr-only">Select for shared QR</span></TableHead>
          <TableHead>Asset tag</TableHead><TableHead>Equipment</TableHead><TableHead>Serial number</TableHead>
          <TableHead>IMEI</TableHead><TableHead>Office</TableHead><TableHead>Assigned to</TableHead><TableHead>Status</TableHead><TableHead>QR</TableHead>
        </TableRow></TableHeader>
        <TableBody>
          {rows.map((item) => (
            <TableRow key={item.id}>
              <TableCell><Checkbox aria-label={`Select ${item.assetTag || item.equipmentType.name} for shared QR`} checked={selected.has(item.id)} onCheckedChange={(value) => onSelect(item.id, value === true)} /></TableCell>
              <TableCell className="font-medium">{item.assetTag || '-'}</TableCell>
              <TableCell>{item.equipmentType.name}</TableCell>
              <TableCell>{item.serialNumber || '-'}</TableCell>
              <TableCell>{item.imei || '-'}</TableCell>
              <TableCell>{item.office.name}</TableCell>
              <TableCell><EmployeeLink employee={item.assignments[0]?.employee} /></TableCell>
              <TableCell>{(item.lifecycleStage || item.status).replace(/_/g, ' ')}</TableCell>
              <TableCell><QrViewButton label={item.assetTag || item.equipmentType.name} onClick={() => onView(item)} /></TableCell>
            </TableRow>
          ))}
          {!rows.length && <TableRow><TableCell colSpan={9} className="py-10 text-center text-muted-foreground">No equipment matches this search.</TableCell></TableRow>}
        </TableBody>
      </Table>
    </div>
  )
}

function AccessoryTable({ rows, onView }: { rows: AccessoryRow[]; onView: (row: AccessoryRow) => void }) {
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader><TableRow>
          <TableHead>Asset tag</TableHead><TableHead>Accessory</TableHead><TableHead>Category</TableHead>
          <TableHead>Serial number</TableHead><TableHead>Office</TableHead><TableHead>Assigned to</TableHead><TableHead>Status</TableHead><TableHead>QR</TableHead>
        </TableRow></TableHeader>
        <TableBody>
          {rows.map((item) => (
            <TableRow key={item.id}>
              <TableCell className="font-medium">{item.assetTag || '-'}</TableCell>
              <TableCell>{item.name}</TableCell>
              <TableCell>{item.accessoryCategory?.name || 'Uncategorized'}</TableCell>
              <TableCell>{item.serialNumber || '-'}</TableCell>
              <TableCell>{item.office.name}</TableCell>
              <TableCell><EmployeeLink employee={item.assignments[0]?.employee} /></TableCell>
              <TableCell>{item.status.replace(/_/g, ' ')}</TableCell>
              <TableCell><QrViewButton label={item.assetTag || item.name} onClick={() => onView(item)} /></TableCell>
            </TableRow>
          ))}
          {!rows.length && <TableRow><TableCell colSpan={8} className="py-10 text-center text-muted-foreground">No accessories match this search.</TableCell></TableRow>}
        </TableBody>
      </Table>
    </div>
  )
}

function GroupList({ groups, onView, onRevoke }: { groups: QrGroup[]; onView: (group: QrGroup) => void; onRevoke: (group: QrGroup) => void }) {
  if (!groups.length) return <div className="py-10 text-center text-muted-foreground">No shared QR groups match this search.</div>
  return <div className="divide-y rounded-md border">{groups.map((group) => (
    <div key={group.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div><p className="font-medium">{group.name}</p><p className="text-sm text-muted-foreground">{group._count.equipment} equipment records share this QR.</p></div>
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => onView(group)}><Eye className="mr-2 h-4 w-4" />View QR</Button>
        <Button variant="outline" className="text-destructive hover:text-destructive" onClick={() => onRevoke(group)}><Trash className="mr-2 h-4 w-4" />Revoke</Button>
      </div>
    </div>
  ))}</div>
}

export default function EquipmentQrPage() {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<AssetTab>('equipment')
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const deferredSearch = useDeferredValue(search)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [groupName, setGroupName] = useState('')
  const [viewer, setViewer] = useState<{ value: string; filename: string } | null>(null)

  const assetQrQueryKey = ['asset-qr', tab, page, deferredSearch] as const
  const query = useQuery({
    queryKey: assetQrQueryKey,
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ type: tab, page: String(page), pageSize: String(PAGE_SIZE) })
      if (deferredSearch.trim()) params.set('search', deferredSearch.trim())
      const response = await fetch(`/api/equipment-qr?${params}`, { cache: 'no-store', signal })
      if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || 'Failed to load asset QR records')
      return response.json() as Promise<PageResponse<EquipmentRow | AccessoryRow | QrGroup>>
    },
    placeholderData: (previous, previousQuery) => keepPreviousPageDataForSameContext(
      previous,
      previousQuery,
      assetQrQueryKey,
      2,
    ),
  })

  const items = query.data?.items || []
  const pageInfo = query.data?.pageInfo || { page, pageSize: PAGE_SIZE, totalItems: 0, totalPages: 1 }
  const equipment = tab === 'equipment' ? items as EquipmentRow[] : []
  const accessories = tab === 'accessory' ? items as AccessoryRow[] : []
  const groups = tab === 'groups' ? items as QrGroup[] : []

  const toggle = (id: string, checked: boolean) => setSelected((current) => {
    const next = new Set(current)
    if (checked) next.add(id)
    else next.delete(id)
    return next
  })

  const createGroup = async () => {
    const equipmentIds = Array.from(selected)
    if (equipmentIds.length < 2) return toast.showWarning('Select at least two equipment records')
    if (!groupName.trim()) return toast.showWarning('Enter a group name')
    const response = await fetch('/api/equipment-qr', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'group', equipmentIds, name: groupName.trim() }),
    })
    if (!response.ok) return toast.showError((await response.json().catch(() => ({}))).error || 'Shared QR creation failed')
    setSelected(new Set())
    setGroupName('')
    toast.showSuccess('Shared equipment QR created')
    await queryClient.invalidateQueries({ queryKey: ['asset-qr'] })
  }

  const revokeGroup = (group: QrGroup) => {
    toast.showConfirm(`Revoke QR group ${group.name}? Each equipment record will keep its own automatic QR.`, async () => {
      const response = await fetch('/api/equipment-qr', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'group', groupId: group.id }),
      })
      if (!response.ok) return toast.showError((await response.json().catch(() => ({}))).error || 'QR group revocation failed')
      setViewer(null)
      toast.showSuccess('Shared equipment QR revoked')
      await queryClient.invalidateQueries({ queryKey: ['asset-qr'] })
    })
  }

  const changeTab = (value: string) => {
    setTab(value as AssetTab)
    setPage(1)
    setSearch('')
  }

  return <div className="space-y-5">
    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
      <div><h1 className="flex items-center gap-2 text-xl font-semibold"><QrCode className="h-5 w-5" />Asset QR</h1><p className="text-sm text-muted-foreground">View, download, and print the QR automatically assigned to every equipment and accessory record.</p></div>
      <Input className="md:max-w-sm" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1) }} placeholder={tab === 'groups' ? 'Search shared QR groups' : 'Search asset tag, name, serial number, or assignee'} />
    </div>

    <Tabs value={tab} onValueChange={changeTab}>
      <TabsList><TabsTrigger value="equipment">Equipment</TabsTrigger><TabsTrigger value="accessory">Accessories</TabsTrigger><TabsTrigger value="groups">Shared groups</TabsTrigger></TabsList>
      <TabsContent value="equipment">
        <Card>
          <CardHeader><CardTitle className="text-base">Equipment QR codes</CardTitle><p className="text-sm text-muted-foreground">Individual QRs are permanent. Select equipment only when you also need an optional shared group QR.</p></CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Input value={groupName} onChange={(event) => setGroupName(event.target.value)} placeholder="Shared group name" className="sm:max-w-xs" />
              <Button variant="outline" onClick={createGroup} disabled={selected.size < 2}>Create shared QR ({selected.size})</Button>
              {selected.size > 0 && <Button variant="ghost" onClick={() => setSelected(new Set())}>Clear selection</Button>}
            </div>
            <EquipmentTable rows={equipment} selected={selected} onSelect={toggle} onView={(item) => setViewer({ value: qrUrlForEquipment(item), filename: `equipment-qr-${item.assetTag || item.id}` })} />
          </CardContent>
        </Card>
      </TabsContent>
      <TabsContent value="accessory"><Card><CardHeader><CardTitle className="text-base">Accessory QR codes</CardTitle><p className="text-sm text-muted-foreground">Each assignable accessory receives its own QR when it is added to inventory.</p></CardHeader><CardContent><AccessoryTable rows={accessories} onView={(item) => setViewer({ value: qrUrlForAccessory(item), filename: `accessory-qr-${item.assetTag || item.id}` })} /></CardContent></Card></TabsContent>
      <TabsContent value="groups"><Card><CardHeader><CardTitle className="text-base">Shared equipment QR groups</CardTitle></CardHeader><CardContent><GroupList groups={groups} onView={(group) => setViewer({ value: qrUrlForGroup(group), filename: `equipment-group-qr-${group.name.replace(/\s+/g, '-')}` })} onRevoke={revokeGroup} /></CardContent></Card></TabsContent>
    </Tabs>

    {query.isLoading && <p className="text-sm text-muted-foreground">Loading QR records…</p>}
    {query.isError && <p className="text-sm text-destructive">{query.error.message}</p>}
    {!query.isLoading && !query.isError && <Pagination page={pageInfo.page} pageCount={pageInfo.totalPages} pageSize={pageInfo.pageSize} totalItems={pageInfo.totalItems} itemLabel={tab === 'groups' ? 'groups' : tab === 'accessory' ? 'accessories' : 'equipment records'} onPageChange={setPage} disabled={query.isFetching && query.isPlaceholderData} />}
    {viewer && <EquipmentQrViewer open onOpenChange={(open) => !open && setViewer(null)} value={viewer.value} filename={viewer.filename} />}
  </div>
}
