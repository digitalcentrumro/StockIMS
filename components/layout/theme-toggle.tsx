'use client'

import { useTheme } from 'next-themes'
import { Button } from '@/components/ui/button'
import { Moon, Sun } from '@phosphor-icons/react'
import { cn } from '@/lib/utils'
import { useIsClient } from '@/lib/hooks/use-is-client'

interface ThemeToggleProps {
  className?: string
  isInDarkSidebar?: boolean
  showLabels?: boolean
}

const DARK_THEME_VALUES = new Set(['charcoal', 'dark', 'system'])

export function ThemeToggle({ className, isInDarkSidebar = false, showLabels = false }: ThemeToggleProps) {
  const mounted = useIsClient()
  const { theme, setTheme } = useTheme()

  if (!mounted && showLabels) {
    return (
      <div
        className={cn(
        'inline-flex h-8 items-center gap-2 rounded-[4px] px-1.5 text-sm text-[hsl(var(--shell-muted))]',
          className
        )}
      >
        <span>Light</span>
        <span className="h-5 w-9 rounded-full border border-[hsl(var(--shell-border))] bg-[hsl(var(--shell-hover))]" />
        <span>Dark</span>
      </div>
    )
  }

  if (!mounted) {
    return (
      <Button 
        variant="ghost" 
        size="icon" 
        className={cn(
          'h-9 w-9', 
          className,
          isInDarkSidebar &&
            'text-[hsl(var(--shell-muted))] hover:bg-transparent hover:text-[hsl(var(--shell-foreground))]'
        )} 
        disabled
      >
        <Sun className="h-5 w-5" />
      </Button>
    )
  }

  const isDark = DARK_THEME_VALUES.has(theme || 'charcoal')

  const toggleTheme = () => {
    setTheme(isDark ? 'light' : 'dark')
  }

  if (showLabels || isInDarkSidebar) {
    return (
      <button
        type="button"
        role="switch"
        aria-checked={isDark}
        onClick={toggleTheme}
        className={cn(
          'inline-flex h-8 items-center justify-center gap-2 rounded-[4px] px-1.5 text-sm font-medium transition-colors',
          isInDarkSidebar
            ? 'text-[hsl(var(--shell-muted))] hover:bg-transparent hover:text-[hsl(var(--shell-foreground))]'
            : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground',
          className
        )}
        title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
      >
        {showLabels && <span className={cn(!isDark && 'text-[hsl(var(--shell-foreground))]')}>Light</span>}
        <span
          aria-hidden="true"
          className={cn(
            'inline-flex h-[1.25rem] w-[2.25rem] shrink-0 items-center rounded-full border p-[0.125rem] transition-colors duration-200',
            isInDarkSidebar
              ? 'border-[hsl(var(--shell-border))] bg-[hsl(var(--shell-input))]'
              : 'border-border bg-muted',
            isDark && (isInDarkSidebar ? 'bg-[hsl(var(--shell-hover))]' : 'bg-primary/15')
          )}
        >
          <span
            className={cn(
              'block h-[0.875rem] w-[0.875rem] rounded-full shadow-sm transition-transform duration-200 ease-out',
              isInDarkSidebar
                ? 'bg-[hsl(var(--shell-foreground))]'
                : 'bg-foreground',
              isDark && 'translate-x-[1rem]'
            )}
          />
        </span>
        {showLabels && <span className={cn(isDark && 'text-[hsl(var(--shell-foreground))]')}>Dark</span>}
        <span className="sr-only">Toggle theme</span>
      </button>
    )
  }

  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={toggleTheme}
      className={cn(
        'h-9 w-9',
        className,
        isInDarkSidebar &&
          'text-[hsl(var(--shell-muted))] hover:bg-transparent hover:text-[hsl(var(--shell-foreground))]'
      )}
      title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
    >
      {isDark ? (
        <Moon className="h-5 w-5" weight="fill" />
      ) : (
        <Sun className="h-5 w-5" />
      )}
      <span className="sr-only">Toggle theme</span>
    </Button>
  )
}
