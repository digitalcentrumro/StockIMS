'use client'

import Link from 'next/link'
import { useParams } from 'next/navigation'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Pagination } from '@/components/ui/page-patterns'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

interface GroupEquipment { id: string; assetTag: string | null; serialNumber: string | null; imei: string | null; lifecycleStage: string; status: string; equipmentType: { name: string }; office: { name: string }; assignments: Array<{ employee: { id: string; name: string } }> }
interface Group { id: string; name: string; token: string; equipment: GroupEquipment[]; pageInfo: { page: number; pageSize: number; totalItems: number; totalPages: number } }

export default function EquipmentQrGroupPage() {
  const params = useParams<{ token: string }>()
  const [page, setPage] = useState(1)
  const query = useQuery({
    queryKey: ['equipment-qr', params.token, page],
    queryFn: async () => {
      const search = new URLSearchParams({ type: 'group', token: params.token, page: String(page), pageSize: '15' })
      const response = await fetch(`/api/equipment-qr?${search}`, { cache: 'no-store' })
      if (!response.ok) throw new Error('Unable to load this equipment QR group')
      const data = await response.json() as { group: Group }
      return data.group
    },
    placeholderData: (previous) => previous,
  })
  if (query.isLoading) return <div className="py-12 text-center text-muted-foreground">Loading equipment…</div>
  if (!query.data) return <div className="py-12 text-center text-muted-foreground">This equipment QR group was not found or is outside your access.</div>
  return <Card><CardHeader><CardTitle>{query.data.name}</CardTitle><p className="text-sm text-muted-foreground">Equipment sharing this QR code.</p></CardHeader><CardContent className="space-y-4"><div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>ASSET TAG</TableHead><TableHead>EQUIPMENT</TableHead><TableHead>SERIAL NUMBER</TableHead><TableHead>IMEI</TableHead><TableHead>OFFICE</TableHead><TableHead>ASSIGNED TO</TableHead><TableHead>STATUS</TableHead></TableRow></TableHeader><TableBody>{query.data.equipment.map((item) => { const employee = item.assignments[0]?.employee; return <TableRow key={item.id}><TableCell>{item.assetTag || '-'}</TableCell><TableCell>{item.equipmentType.name}</TableCell><TableCell>{item.serialNumber || '-'}</TableCell><TableCell>{item.imei || '-'}</TableCell><TableCell>{item.office.name}</TableCell><TableCell>{employee ? <Link href={`/employees?selected=${encodeURIComponent(employee.id)}`} className="text-primary hover:underline">{employee.name}</Link> : '-'}</TableCell><TableCell>{(item.lifecycleStage || item.status).replace(/_/g, ' ')}</TableCell></TableRow> })}</TableBody></Table></div><Pagination page={query.data.pageInfo.page} pageCount={query.data.pageInfo.totalPages} pageSize={query.data.pageInfo.pageSize} totalItems={query.data.pageInfo.totalItems} itemLabel="equipment records" onPageChange={setPage} disabled={query.isFetching && query.isPlaceholderData} /></CardContent></Card>
}
