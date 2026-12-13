'use client'

import { QueryClientProvider } from '@tanstack/react-query'
import { ReactNode, useState } from 'react'
import { createStockimsQueryClient } from '@/lib/query-client'

export function ReactQueryProvider({ children }: { children: ReactNode }) {
  const [queryClient] = useState(createStockimsQueryClient)

  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}
