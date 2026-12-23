import { SlidersHorizontal } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import type { UiScaleSettings } from '@/components/providers/ui-scale-settings'
import { cn } from '@/lib/utils'
import { SidebarScalePopover } from './sidebar-scale-popover'
import { ThemeToggle } from './theme-toggle'
import type { BrandingSettings } from '@/lib/branding'

export function SidebarFooter({
  collapsed,
  scaleControlOpen,
  settings,
  onScaleControlToggle,
  onUpdateSettings,
  onResetSettings,
  branding,
}: {
  collapsed: boolean
  scaleControlOpen: boolean
  settings: UiScaleSettings
  onScaleControlToggle: () => void
  onUpdateSettings: (settings: Partial<UiScaleSettings>) => void
  onResetSettings: () => void
  branding: BrandingSettings
}) {
  return (
    <div className={cn('shrink-0 border-t border-[hsl(var(--shell-border))] p-3', collapsed && 'px-2')}>
      {!collapsed ? (
        <div className="space-y-3">
          <div className="text-center">
            <div className="text-[0.75rem] font-medium leading-5 text-[hsl(var(--shell-foreground))]">
              &copy;
              <a
                href={branding.websiteUrl || 'https://github.com/digitalcentrumro/StockIMS'}
                target="_blank"
                rel="noreferrer"
                className="ml-1 underline-offset-4 hover:underline"
              >
                {branding.workspaceName || 'StockIMS'}
              </a>
            </div>
      <div className="text-xs leading-4 text-[hsl(var(--shell-muted))]">
              {branding.applicationDescription || 'IT Operations Management Software'}
            </div>
          </div>
          <div className="relative flex items-center justify-center">
            <ThemeToggle className="min-w-0" isInDarkSidebar showLabels />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="absolute right-0 h-8 w-8 shrink-0 text-[hsl(var(--shell-muted))] hover:bg-[hsl(var(--shell-hover))] hover:text-[hsl(var(--shell-foreground))]"
              onClick={onScaleControlToggle}
              aria-label="Interface scale"
              title="Interface scale"
            >
              <SlidersHorizontal className="h-4 w-4" />
            </Button>
            {scaleControlOpen && (
              <SidebarScalePopover settings={settings} onUpdate={onUpdateSettings} onReset={onResetSettings} collapsed={collapsed} />
            )}
          </div>
        </div>
      ) : (
        <div className="relative flex flex-col items-center gap-2">
          <ThemeToggle className="h-10 w-10" isInDarkSidebar />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-10 w-10 text-[hsl(var(--shell-muted))] hover:bg-[hsl(var(--shell-hover))] hover:text-[hsl(var(--shell-foreground))]"
            onClick={onScaleControlToggle}
            aria-label="Interface scale"
            title="Interface scale"
          >
            <SlidersHorizontal className="h-5 w-5" />
          </Button>
          {scaleControlOpen && (
            <SidebarScalePopover settings={settings} onUpdate={onUpdateSettings} onReset={onResetSettings} collapsed={collapsed} />
          )}
        </div>
      )}
    </div>
  )
}
