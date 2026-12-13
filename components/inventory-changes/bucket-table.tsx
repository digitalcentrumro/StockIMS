'use client'

import type { ReactNode } from 'react'
import { Package } from '@phosphor-icons/react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'

interface BucketTableProps {
  title: string
  columns: Array<{ label: string; className?: string }>
  rows: ReactNode[][]
}

export function BucketTable({ title, columns, rows }: BucketTableProps) {
  if (rows.length === 0) return null

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <Package className="h-4 w-4" />
          {title} ({rows.length})
        </h3>
      </div>
      <div className="border rounded-lg overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50">
              {columns.map((col) => (
                <TableHead key={col.label} className={cn('font-semibold', col.className)}>
                  {col.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((cells, rowIndex) => (
              <TableRow key={rowIndex} className="hover:bg-muted/50">
                {cells.map((cell, cellIndex) => (
                  <TableCell key={cellIndex} className="text-sm">
                    {cell}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
