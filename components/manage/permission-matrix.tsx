'use client'

import { Checkbox } from '@/components/ui/checkbox'
import {
  PERMISSION_DEPENDENCIES,
  PERMISSION_GROUPS,
  getPermissionDependencyIssues,
  getPermissionLabel,
  type PermissionKey,
} from '@/lib/access-control'
import { cn } from '@/lib/utils'

type PermissionSelection = Partial<Record<PermissionKey, boolean>>

export function PermissionMatrix({
  value,
  onChange,
  disabled = false,
  mode = 'permissions',
}: {
  value: PermissionSelection
  onChange: (next: PermissionSelection) => void
  disabled?: boolean
  mode?: 'permissions' | 'overrides'
}) {
  const dependencyIssues = getPermissionDependencyIssues(value)

  const updatePermission = (key: PermissionKey, checked: boolean) => {
    onChange({
      ...value,
      [key]: checked,
    })
  }

  return (
    <div className="space-y-2">
      {PERMISSION_GROUPS.map((group) => (
        <div key={group.id} className="rounded-md border border-border/70 bg-muted/15 p-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-foreground">{group.label}</div>
              <div className="mt-0.5 text-[11px] leading-4 text-muted-foreground">{group.description}</div>
            </div>
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                const next = { ...value }
                const allEnabled = group.permissions.every((permission) => next[permission.key])
                group.permissions.forEach((permission) => {
                  next[permission.key] = !allEnabled
                })
                onChange(next)
              }}
              className={cn(
                'shrink-0 rounded border border-border/70 px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground',
                disabled && 'cursor-not-allowed opacity-50 hover:bg-transparent hover:text-muted-foreground',
              )}
            >
              Toggle group
            </button>
          </div>
          <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {group.permissions.map((permission) => {
              const checked = value[permission.key] === true
              const requirements = PERMISSION_DEPENDENCIES[permission.key] || []
              return (
                <label
                  key={permission.key}
                  htmlFor={`${mode}-${permission.key}`}
                  className={cn(
                    'flex min-h-8 items-center gap-2 rounded-[4px] px-2 py-1.5 text-xs transition-colors hover:bg-muted/50',
                    disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
                  )}
                >
                  <Checkbox
                    id={`${mode}-${permission.key}`}
                    checked={checked}
                    disabled={disabled}
                    onCheckedChange={(nextChecked) => updatePermission(permission.key, nextChecked === true)}
                  />
                  <span className="min-w-0 leading-4">
                    <span>{permission.label}</span>
                    {requirements.length > 0 ? (
                      <span className="block text-[10px] text-muted-foreground">
                        Requires {requirements.map(getPermissionLabel).join(', ')}
                      </span>
                    ) : null}
                  </span>
                </label>
              )
            })}
          </div>
        </div>
      ))}
      {dependencyIssues.length > 0 ? (
        <div role="alert" className="rounded-md border border-amber-500/50 bg-amber-500/10 p-2.5 text-xs text-amber-900 dark:text-amber-100">
          <div className="font-semibold">Permission conflict detected</div>
          <ul className="mt-1 list-disc space-y-1 pl-4">
            {dependencyIssues.map((issue) => (
              <li key={issue.permission}>{issue.message}</li>
            ))}
          </ul>
          <p className="mt-1.5 text-[11px] opacity-80">Enable the required permissions or disable the dependent action before saving.</p>
        </div>
      ) : null}
    </div>
  )
}
