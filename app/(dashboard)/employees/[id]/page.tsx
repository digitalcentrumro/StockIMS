'use client'

import { useEffect } from 'react'
import { useParams, useRouter } from 'next/navigation'

export default function EmployeeDetailPage() {
  const params = useParams()
  const router = useRouter()
  const employeeId = params.id as string

  useEffect(() => {
    if (employeeId) {
      // Redirect to the main employees page with the selected employee
      // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- Compatibility route forwards legacy employee detail URLs to the list selection state.
      router.replace(`/employees?selected=${employeeId}`)
    }
  }, [employeeId, params.id, router])

  // Show nothing while redirecting
  return null
}
