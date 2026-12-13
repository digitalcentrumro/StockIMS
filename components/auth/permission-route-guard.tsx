'use client'

import { WarningCircle } from '@phosphor-icons/react'
import { usePathname } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { getPermissionLabel } from '@/lib/access-control'
import { canAccessRoute, getRoutePermissionRequirement } from '@/lib/route-permissions'

export function PermissionRouteGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const { data: session } = useSession()
  const permissions = (session?.user as any)?.permissions
  const hasFullAccess = (session?.user as any)?.hasFullAccess === true
  const role = (session?.user as any)?.role as string | undefined
  const assignedOffices = ((session?.user as any)?.offices || []) as string[]
  const requirement = getRoutePermissionRequirement(pathname)
  const hasPermission = canAccessRoute(pathname, permissions, hasFullAccess)
  const lacksOfficeScope = Boolean(
    requirement?.officeScoped &&
    !hasFullAccess &&
    role !== 'Auditor' &&
    assignedOffices.length === 0,
  )

  if (!requirement || (hasPermission && !lacksOfficeScope)) {
    return children
  }

  const permissionNames = requirement.anyOf.map(getPermissionLabel)

  return (
    <section className="flex min-h-[360px] items-center justify-center" aria-labelledby="access-denied-title">
      <div className="w-full max-w-xl rounded-lg border border-amber-500/40 bg-card p-6 text-center shadow-sm">
        <WarningCircle className="mx-auto h-9 w-9 text-amber-500" weight="duotone" />
        <h1 id="access-denied-title" className="mt-3 text-lg font-semibold">
          {lacksOfficeScope ? 'Office assignment required' : 'Access required'}
        </h1>
        {lacksOfficeScope ? (
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Your role permits {requirement.label}, but your account has no Assigned Offices. Without an office scope, this page cannot return records.
          </p>
        ) : (
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Your account cannot open {requirement.label}. You need {permissionNames.length > 1 ? 'one of ' : ''}
            {permissionNames.map((label) => `\"${label}\"`).join(' or ')}.
          </p>
        )}
        <p className="mt-2 text-xs text-muted-foreground">
          Ask an administrator to update your role, individual Access Overrides, or Assigned Offices. If access was just changed, sign out and back in to refresh the session.
        </p>
      </div>
    </section>
  )
}
