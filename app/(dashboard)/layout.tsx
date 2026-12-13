import { redirect } from 'next/navigation'
import { DashboardShell } from './dashboard-shell'
import { getCurrentSession } from '@/lib/server/auth-session'
import { getSetupRuntimeStatus } from '@/lib/setup-status'
import { ServiceUnavailable } from '@/components/errors/service-unavailable'

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  let session: Awaited<ReturnType<typeof getCurrentSession>> = null
  let setup: Awaited<ReturnType<typeof getSetupRuntimeStatus>>
  try {
    ;[session, setup] = await Promise.all([
      getCurrentSession(),
      getSetupRuntimeStatus(),
    ])
  } catch (error) {
    console.warn('Dashboard infrastructure checks temporarily unavailable:', error)
    return <ServiceUnavailable />
  }

  if (!setup.setupComplete) redirect('/setup')
  if (!session?.user) redirect('/login')

  return <DashboardShell>{children}</DashboardShell>
}
