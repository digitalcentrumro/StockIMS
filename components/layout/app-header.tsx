'use client'

import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useSession } from 'next-auth/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CaretDown, Circle, GearSix, List, SignOut, UserCircle } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { StockyAssistant } from '@/components/stocky/stocky-assistant'
import { Breadcrumbs } from './breadcrumbs'
import { NotificationsDropdown } from './notifications-dropdown'
import { cn } from '@/lib/utils'
import { useDeploymentEnvironment } from '@/lib/deployment-environment'
import { signOutToLogin } from '@/lib/client-sign-out'

interface AppHeaderProps {
  mobileMenuOpen: boolean
  onMenuClick: () => void
}

async function handleHeaderSignOut() {
  try {
    await fetch('/api/auth/logout', { method: 'POST' })
  } catch (error) {
    console.error('Failed to log logout:', error)
  }
  await signOutToLogin()
}

export function AppHeader({ mobileMenuOpen, onMenuClick }: AppHeaderProps) {
  const { data: session } = useSession()
  const queryClient = useQueryClient()
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const userMenuRef = useRef<HTMLDivElement>(null)
  const deployment = useDeploymentEnvironment()

  const { data: userAvatar = null, dataUpdatedAt: avatarUpdatedAt } = useQuery<string | null>({
    queryKey: ['current-user-avatar', session?.user?.id],
    enabled: Boolean(session?.user?.id),
    queryFn: async () => {
      const res = await fetch('/api/users/me')
      if (!res.ok) return null
      const data = await res.json()
      return data.avatar || null
    },
  })

  useEffect(() => {
    if (!session?.user?.id) {
      return
    }

    const handleAvatarUpdate = () => {
      void queryClient.invalidateQueries({ queryKey: ['current-user-avatar', session.user.id] })
    }

    window.addEventListener('avatar-updated', handleAvatarUpdate)
    return () => window.removeEventListener('avatar-updated', handleAvatarUpdate)
  }, [queryClient, session?.user?.id])

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setUserMenuOpen(false)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const displayName = (session?.user as any)?.name || session?.user?.username || 'Account'
  const role = session?.user?.role || 'User'
  return (
    <header data-app-shell className="sticky top-0 z-[9998] shrink-0 overflow-visible border-b border-[hsl(var(--shell-border))] bg-[hsl(var(--shell-background))] text-[hsl(var(--shell-foreground))] shadow-[var(--shadow-sm)]">
      <div className="grid h-14 grid-cols-[2.5rem_minmax(2.5rem,1fr)_auto] items-center gap-2 px-2 sm:px-3 lg:grid-cols-[minmax(44px,1fr)_auto_minmax(44px,1fr)] lg:gap-3 lg:px-4 2xl:px-5">
        <div className="flex min-w-0 items-center gap-2 lg:gap-3">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0 text-[hsl(var(--shell-muted))] hover:bg-[hsl(var(--shell-hover))] hover:text-[hsl(var(--shell-foreground))] lg:hidden"
            onClick={onMenuClick}
            aria-expanded={mobileMenuOpen}
            aria-label={mobileMenuOpen ? 'Close navigation' : 'Open navigation'}
          >
            <List className="h-5 w-5" />
          </Button>
          <div className="hidden min-w-[9.375rem] overflow-hidden lg:block xl:min-w-[11.25rem]">
            <Breadcrumbs />
          </div>
        </div>

        <div className="pointer-events-none flex min-w-0 justify-center lg:fixed lg:left-1/2 lg:top-0 lg:z-[9996] lg:h-14 lg:-translate-x-1/2 lg:items-center">
          <div className="pointer-events-auto hidden lg:block">
            <StockyAssistant />
          </div>
        </div>

        <div className="relative z-[9998] flex h-8 min-w-0 items-center justify-end gap-1.5 sm:gap-2 xl:fixed xl:right-[var(--ui-main-padding)] xl:top-0 xl:z-[9999] xl:h-14 xl:gap-3">
          <div
            className="relative hidden h-8 items-center gap-2 rounded-md border border-[hsl(var(--shell-border))] bg-[hsl(var(--shell-active))] px-2.5 text-xs font-semibold text-[hsl(var(--shell-foreground))] shadow-[inset_0_1px_0_hsl(var(--surface-highlight)/0.08)] xl:flex 2xl:px-3"
            title={deployment.detail}
          >
            <Circle className={`h-2.5 w-2.5 ${deployment.tone}`} weight="fill" />
            {deployment.label}
          </div>
          <NotificationsDropdown />

          <div className="block h-8 w-px bg-[hsl(var(--shell-border))]" aria-hidden="true" />

          <div className="relative" ref={userMenuRef}>
            <button
              type="button"
              onClick={() => setUserMenuOpen((open) => !open)}
              className={cn(
                'flex h-9 w-[7.5rem] min-w-0 items-center gap-2 rounded-[5px] border border-border/70 bg-card/70 px-1.5 py-0 shadow-sm sm:w-[9.5rem] sm:px-2',
                'border-[hsl(var(--shell-border))] bg-[hsl(var(--shell-active))] text-[hsl(var(--shell-foreground))] transition-[background-color,border-color,box-shadow] hover:bg-[hsl(var(--shell-hover))]'
              )}
              aria-expanded={userMenuOpen}
              aria-haspopup="menu"
              aria-label={`${userMenuOpen ? 'Close' : 'Open'} account menu for ${displayName}`}
            >
              {userAvatar ? (
                <Image
                  src={userAvatar.startsWith('http') ? userAvatar : `${userAvatar}?t=${avatarUpdatedAt}`}
                  alt="Avatar"
                  width={36}
                  height={36}
                  unoptimized
                  className="h-7 w-7 aspect-square rounded-[5px] border border-border object-cover"
                />
              ) : (
                <div className="flex h-7 w-7 aspect-square items-center justify-center rounded-[5px] border border-[hsl(var(--shell-border))] bg-[hsl(var(--shell-hover))] text-[hsl(var(--shell-foreground))]">
                  <UserCircle className="h-4 w-4" weight="regular" />
                </div>
              )}
              <div className="flex min-w-0 flex-1 flex-col items-start justify-center text-left">
                <span className="w-full truncate text-xs font-semibold leading-4 text-foreground">
                  {displayName}
                </span>
                <span className="w-full truncate text-xs leading-4 text-muted-foreground">
                  {role}
                </span>
              </div>
              <CaretDown className="hidden h-3.5 w-3.5 text-muted-foreground 2xl:block" />
            </button>

            {userMenuOpen && (
              <div role="menu" className="absolute right-0 z-[9999] mt-2 w-64 rounded-lg border border-border/80 bg-popover p-1.5 shadow-[var(--shadow-lg)]">
                <div className="border-b border-border/70 px-3 py-2.5">
                  <div className="truncate text-sm font-semibold">{displayName}</div>
                  <div className="truncate text-xs text-muted-foreground">{role}</div>
                </div>
                <Link
                  href="/profile"
                  role="menuitem"
                  onClick={() => setUserMenuOpen(false)}
                  className="mt-1 flex w-full items-center gap-2 rounded-[4px] px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent/70 hover:text-foreground"
                >
                  <GearSix className="h-4 w-4" />
                  Profile settings
                </Link>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handleHeaderSignOut()}
                  className="mt-1 flex w-full items-center gap-2 rounded-[4px] border-t border-border/70 px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent/70 hover:text-destructive"
                >
                  <SignOut className="h-4 w-4" />
                  Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  )
}
