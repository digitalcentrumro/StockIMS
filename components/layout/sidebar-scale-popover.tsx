import { ArrowCounterClockwise } from '@phosphor-icons/react'
import { UI_SCALE_LIMITS, type UiScaleSettings } from '@/components/providers/ui-scale-settings'
import { cn } from '@/lib/utils'

export function SidebarScalePopover({
  settings,
  onUpdate,
  onReset,
  collapsed,
}: {
  settings: UiScaleSettings
  onUpdate: (settings: Partial<UiScaleSettings>) => void
  onReset: () => void
  collapsed: boolean
}) {
  return (
    <div
      className={cn(
        'absolute z-[10000] w-[14rem] max-w-[calc(100vw-1rem)] rounded-lg border border-[hsl(var(--shell-border))] bg-[hsl(var(--shell-background))] p-3 text-left shadow-[var(--shadow-lg)] scale-[var(--ui-inverse-scale)]',
        collapsed ? 'bottom-0 left-full ml-3 origin-bottom-left' : 'bottom-full right-0 mb-2 origin-bottom-right',
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="text-xs font-semibold text-[hsl(var(--shell-foreground))]">
          Interface scale
        </div>
        <div className="flex items-center gap-1.5">
          <div className="text-xs tabular-nums text-[hsl(var(--shell-muted))]">
            {settings.overallScale.toFixed(2)}x
          </div>
          <button
            type="button"
            onClick={onReset}
            className="inline-flex h-8 w-8 items-center justify-center rounded-[4px] text-[hsl(var(--shell-muted))] transition-colors hover:bg-[hsl(var(--shell-hover))] hover:text-[hsl(var(--shell-foreground))]"
            aria-label="Reset interface scale"
            title="Reset interface scale"
          >
            <ArrowCounterClockwise className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      <input
        type="range"
        aria-label="Overall interface scale"
        min={UI_SCALE_LIMITS.overallScale.min}
        max={UI_SCALE_LIMITS.overallScale.max}
        step={UI_SCALE_LIMITS.overallScale.step}
        value={settings.overallScale}
        onChange={(event) => onUpdate({ overallScale: Number(event.target.value) })}
        className="mt-3 h-2 w-full cursor-pointer appearance-none rounded-full bg-[hsl(var(--shell-hover))] accent-[hsl(var(--shell-foreground))]"
      />
    </div>
  )
}
