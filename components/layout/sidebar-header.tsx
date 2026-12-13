import Link from 'next/link'
import { SidebarSimple, X } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { DefaultBrandMark } from './default-brand-mark'
import type { BrandingSettings } from '@/lib/branding'

export function SidebarHeader({
  collapsed,
  customLogoUrl,
  onMobileClose,
  onToggleCollapsed,
  branding,
}: {
  collapsed: boolean
  customLogoUrl: string
  onMobileClose: () => void
  onToggleCollapsed: () => void
  branding: BrandingSettings
}) {
  return (
    <div className={cn(
      'relative flex h-14 items-center gap-2 border-b border-[hsl(var(--shell-border))] px-3',
      collapsed ? 'justify-center' : 'justify-between',
    )}>
      {!collapsed && (
        <Link
          href="/dashboard"
          aria-label="Dashboard"
          className="flex h-10 w-[9.625rem] min-w-0 items-center justify-start"
        >
          {customLogoUrl ? (
            <span
              aria-hidden="true"
              className="h-full w-full bg-contain bg-left bg-no-repeat"
              style={{ backgroundImage: `url("${customLogoUrl.replace(/"/g, '\\"')}")` }}
            />
          ) : (
            <span className="flex min-w-0 items-center gap-2.5">
              <DefaultBrandMark className="h-10 w-10" />
              <span className="truncate text-sm font-semibold tracking-tight text-[hsl(var(--shell-foreground))]">{branding.workspaceName || 'StockIMS'}</span>
            </span>
          )}
        </Link>
      )}

      <Button
        variant="ghost"
        size="icon"
        className={cn(
          'hidden h-7 w-7 shrink-0 rounded-md border border-[hsl(var(--shell-border))]/70 bg-[hsl(var(--shell-active))]/70 text-[hsl(var(--shell-muted))] shadow-[0_1px_0_hsl(0_0%_100%/0.06)_inset] hover:bg-[hsl(var(--shell-hover))] hover:text-[hsl(var(--shell-foreground))] lg:inline-flex',
          collapsed && 'h-7 w-7 rounded-[5px]',
        )}
        onClick={onToggleCollapsed}
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
      >
        <SidebarSimple className="h-3.5 w-3.5" />
      </Button>

      <Button
        variant="ghost"
        size="icon"
        className="absolute right-3 h-8 w-8 text-[hsl(var(--shell-muted))] hover:bg-[hsl(var(--shell-hover))] hover:text-[hsl(var(--shell-foreground))] lg:hidden"
        onClick={onMobileClose}
        aria-label="Close navigation"
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
  )
}
