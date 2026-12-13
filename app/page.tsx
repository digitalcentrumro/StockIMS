import { redirect } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { getSetupRuntimeStatus } from '@/lib/setup-status'

export default async function Home() {
  const session = await getServerSession(authOptions)
  if (session) {
    redirect('/dashboard')
  }

  const setupStatus = await getSetupRuntimeStatus().catch(() => null)

  if (!setupStatus?.setupComplete) {
    redirect('/setup')
  }

  redirect('/login')
}
