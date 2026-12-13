'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Check, Checks, Gear, Plus, Trash, X } from '@phosphor-icons/react'
import { BellIcon } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { ButtonGroup } from '@/components/ui/button-group'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { DetailSidePanel } from '@/components/history/detail-side-panel'
import { cn } from '@/lib/utils'
import {
  ASSET_ALERT_EVENTS,
  INVENTORY_ALERT_EVENTS,
  LICENSE_ALERT_EVENTS,
  NETWORKING_ALERT_EVENTS,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CATEGORY_LABELS,
  OFFICE_ALERT_EVENTS,
  type NotificationCategory,
  type NotificationSettingsV2,
  type WatchedAsset,
} from '@/lib/notification-preferences'

const CheckCheck = Checks
const Settings = Gear

interface Notification {
  id: string
  type: string
  title: string
  message: string
  entity: string | null
  entityId: string | null
  actorName?: string | null
  isRead: boolean
  createdAt: string
  employeeId?: string | null
}

interface OfficeOption {
  id: string
  name: string
}

interface AssetSearchResult extends WatchedAsset {
  officeName?: string
  subtitle?: string
}

interface NotificationSettingsPanelData {
  settings: NotificationSettingsV2
  offices: OfficeOption[]
}

const notificationSettingsPanelQueryKey = ['notifications', 'settings-panel'] as const

async function fetchNotificationSettingsPanel(): Promise<NotificationSettingsPanelData> {
  const response = await fetch('/api/notifications/settings-panel')
  if (!response.ok) throw new Error('Failed to fetch notification settings')
  return response.json()
}

const ADVANCED_CATEGORIES = new Set<NotificationCategory>([
  'NEW_ONBOARDS',
  'NEW_OFFBOARDS',
  'ASSETS_ALERTS',
  'INVENTORY_ALERTS',
  'LICENSES_ALERTS',
  'NETWORKING_ALERTS',
  'OFFICE_ALERTS',
])

function categoryDescription(category: NotificationCategory) {
  switch (category) {
    case 'TRACKED_EMPLOYEES':
      return 'Changes for employees you already track.'
    case 'NEW_ONBOARDS':
      return 'New onboarded employees, globally or by office.'
    case 'NEW_OFFBOARDS':
      return 'New offboarded employees, globally or by office.'
    case 'ASSETS_ALERTS':
      return 'Specific equipment, accessories, and components.'
    case 'INVENTORY_ALERTS':
      return 'Low-stock alerts for consumables, accessories, and components.'
    case 'LICENSES_ALERTS':
      return 'Expiry, expired, and assignment events.'
    case 'NETWORKING_ALERTS':
      return 'Network status, connections, IP, MAC, and office changes.'
    case 'OFFICE_ALERTS':
      return 'Onboards, offboards, inventory, and networking by office.'
  }
}

function useNotificationsDropdown() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [activeCategory, setActiveCategory] = useState<NotificationCategory | null>(null)
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(false)
  const [assetQuery, setAssetQuery] = useState('')
  const [assetResults, setAssetResults] = useState<AssetSearchResult[]>([])
  const dropdownRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const settingsQuery = useQuery({
    queryKey: notificationSettingsPanelQueryKey,
    queryFn: fetchNotificationSettingsPanel,
    enabled: settingsOpen,
    staleTime: 5 * 60 * 1000,
  })
  const notificationSettings = settingsQuery.data?.settings ?? null
  const offices = settingsQuery.data?.offices ?? []
  const loadingSettings = settingsQuery.isLoading

  // react-doctor-disable-next-line react-doctor/no-fetch-in-effect -- The header bell owns lightweight polling for the live unread badge.
  useEffect(() => {
    void fetchNotifications()
    const interval = setInterval(fetchNotifications, 30000)
    return () => clearInterval(interval)
  }, [])

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(target) &&
        buttonRef.current &&
        !buttonRef.current.contains(target)
      ) {
        setOpen(false)
        setSettingsOpen(false)
        setActiveCategory(null)
      }
    }

    if (open) document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [open])

  useEffect(() => {
    if (!settingsOpen || assetQuery.trim().length < 2) {
      setAssetResults([])
      return
    }

    const controller = new AbortController()
    const timeout = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/notifications/watchlist-search?q=${encodeURIComponent(assetQuery.trim())}`, {
          signal: controller.signal,
        })
        if (response.ok) {
          const data = await response.json()
          setAssetResults(data.results || [])
        }
      } catch (error) {
        if (!controller.signal.aborted) console.error('Failed to search watchlist assets:', error)
      }
    }, 250)

    return () => {
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [assetQuery, settingsOpen])

  const activeSetting = activeCategory && notificationSettings
    ? notificationSettings.categories[activeCategory]
    : null

  async function fetchNotifications() {
    try {
      setLoading(true)
      const res = await fetch('/api/notifications?limit=100')
      if (!res.ok) return
      const data = await res.json()
      const fetchedNotifications: Notification[] = data.notifications || []
      const enrichableIds = fetchedNotifications.reduce<string[]>((ids, n) => {
        if (['Employee', 'EmployeeNote', 'Assignment', 'Transfer'].includes(String(n.entity))) ids.push(n.id)
        return ids
      }, [])

      if (enrichableIds.length > 0) {
        try {
          const enrichRes = await fetch(`/api/notifications/enrich?ids=${enrichableIds.join(',')}`)
          if (enrichRes.ok) {
            const enrichData = await enrichRes.json()
            const employeeIdMap = new Map<string, string | null>(
              enrichData.enriched.map((entry: any) => [entry.notificationId, entry.employeeId ?? null]),
            )
            setNotifications(fetchedNotifications.map((notification) => ({
              ...notification,
              employeeId: employeeIdMap.get(notification.id) || null,
            })))
          } else {
            setNotifications(fetchedNotifications)
          }
        } catch {
          setNotifications(fetchedNotifications)
        }
      } else {
        setNotifications(fetchedNotifications)
      }

      setUnreadCount(data.unreadCount || 0)
    } catch (error) {
      console.error('Failed to fetch notifications:', error)
    } finally {
      setLoading(false)
    }
  }

  async function saveCategory(category: NotificationCategory, patch: Record<string, any>) {
    if (!notificationSettings) return
    const currentCategory = notificationSettings.categories[category]
    const optimistic: NotificationSettingsV2 = {
      ...notificationSettings,
      categories: {
        ...notificationSettings.categories,
        [category]: {
          ...currentCategory,
          ...patch,
          events: patch.events ? { ...(currentCategory.events || {}), ...patch.events } : currentCategory.events,
        },
      },
    }
    queryClient.setQueryData<NotificationSettingsPanelData>(notificationSettingsPanelQueryKey, (current) => (
      current ? { ...current, settings: optimistic } : { settings: optimistic, offices }
    ))

    try {
      const response = await fetch('/api/notifications/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category, ...patch }),
      })
      const data = await response.json().catch(() => ({}))
      if (response.ok) {
        queryClient.setQueryData<NotificationSettingsPanelData>(notificationSettingsPanelQueryKey, (current) => ({
          settings: data.settings || optimistic,
          offices: current?.offices || offices,
        }))
      }
    } catch (error) {
      console.error('Failed to update notification setting:', error)
    }
  }

  async function markAsRead(notificationId: string) {
    try {
      const res = await fetch(`/api/notifications/${notificationId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isRead: true }),
      })
      if (res.ok) {
        setNotifications((prev) => prev.map((n) => (n.id === notificationId ? { ...n, isRead: true } : n)))
        setUnreadCount((prev) => Math.max(0, prev - 1))
      }
    } catch (error) {
      console.error('Failed to mark notification as read:', error)
    }
  }

  async function markAllAsRead() {
    try {
      const res = await fetch('/api/notifications/mark-all-read', { method: 'POST' })
      if (res.ok) {
        setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })))
        setUnreadCount(0)
      }
    } catch (error) {
      console.error('Failed to mark all as read:', error)
    }
  }

  async function deleteNotification(notificationId: string) {
    const notification = notifications.find((n) => n.id === notificationId)
    try {
      const res = await fetch(`/api/notifications/${notificationId}`, { method: 'DELETE' })
      if (res.ok) {
        setNotifications((prev) => prev.filter((n) => n.id !== notificationId))
        if (notification && !notification.isRead) setUnreadCount((prev) => Math.max(0, prev - 1))
      }
    } catch (error) {
      console.error('Failed to delete notification:', error)
    }
  }

  async function clearAllNotifications() {
    try {
      const res = await fetch('/api/notifications/clear-all', { method: 'DELETE' })
      if (res.ok) {
        setNotifications([])
        setUnreadCount(0)
      }
    } catch (error) {
      console.error('Failed to clear all notifications:', error)
    }
  }

  function handleSettingsToggle() {
    setOpen(false)
    setSettingsOpen(true)
  }

  function toggleOffice(category: NotificationCategory, officeId: string) {
    const currentIds = activeSetting?.officeIds || []
    const nextIds = currentIds.includes(officeId)
      ? currentIds.filter((id) => id !== officeId)
      : [...currentIds, officeId]
    void saveCategory(category, { officeIds: nextIds })
  }

  function addWatchedAsset(asset: AssetSearchResult) {
    const current = notificationSettings?.categories.ASSETS_ALERTS.watchedAssets || []
    if (current.some((item) => item.entity === asset.entity && item.entityId === asset.entityId)) return
    void saveCategory('ASSETS_ALERTS', { watchedAssets: [...current, asset] })
    setAssetQuery('')
    setAssetResults([])
  }

  function removeWatchedAsset(asset: WatchedAsset) {
    const current = notificationSettings?.categories.ASSETS_ALERTS.watchedAssets || []
    void saveCategory('ASSETS_ALERTS', {
      watchedAssets: current.filter((item) => !(item.entity === asset.entity && item.entityId === asset.entityId)),
    })
  }

  function renderTextWithEmployeeLinks(text: string, employeeId: string | null | undefined) {
    if (!employeeId || !text) return <span>{text}</span>
    const namePattern = /([A-Z][a-z]+(?:\s+[A-Z][a-z]+)+)/g
    const matches = Array.from(text.matchAll(namePattern))
    const match = matches[0]
    if (!match || match.index === undefined) return <span>{text}</span>
    const employeeName = match[0]
    const nameStart = match.index
    const nameEnd = nameStart + employeeName.length
    const employeeHref = `/employees?selected=${encodeURIComponent(employeeId)}`

    return (
      <>
        {text.slice(0, nameStart)}
        <Link
          href={employeeHref}
          onClick={(event) => {
            event.preventDefault()
            setOpen(false)
            router.push(employeeHref)
          }}
          className="cursor-pointer font-medium text-primary hover:underline"
        >
          {employeeName}
        </Link>
        {text.slice(nameEnd)}
      </>
    )
  }

  function renderCategoryRows() {
    if (!notificationSettings) return null
    return (
      <div className="space-y-1.5">
        {NOTIFICATION_CATEGORIES.map((category) => {
          const setting = notificationSettings.categories[category]
          const isAdvanced = ADVANCED_CATEGORIES.has(category)
          return (
            <div
              key={category}
              className={cn(
                'rounded-md border border-border/80 px-2 py-1.5 transition-colors',
                activeCategory === category ? 'bg-accent/60' : 'bg-card hover:bg-accent/30',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  className="min-w-0 flex-1 text-left"
                  onClick={() => isAdvanced && setActiveCategory(category)}
                >
                  <div className="truncate text-[0.8125rem] font-medium">{NOTIFICATION_CATEGORY_LABELS[category]}</div>
              <div className="truncate text-xs text-muted-foreground">{categoryDescription(category)}</div>
                </button>
                <div className="flex shrink-0 items-center gap-1.5">
                  {isAdvanced ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                  className="h-8 px-2 text-sm"
                      onClick={() => setActiveCategory(category)}
                      aria-label={`Configure ${NOTIFICATION_CATEGORY_LABELS[category]}`}
                    >
                      Configure
                    </Button>
                  ) : null}
                  <Switch
                    id={`notification-${category}`}
                    checked={setting.enabled}
                    onCheckedChange={(enabled) => void saveCategory(category, { enabled })}
                    aria-label={`${setting.enabled ? 'Disable' : 'Enable'} ${NOTIFICATION_CATEGORY_LABELS[category]}`}
                  />
                </div>
              </div>
            </div>
          )
        })}
      </div>
    )
  }

  function renderScopeControls(category: 'NEW_ONBOARDS' | 'NEW_OFFBOARDS') {
    const setting = notificationSettings?.categories[category]
    if (!setting) return null
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            variant={setting.scope === 'ALL' ? 'default' : 'outline'}
            size="sm"
            onClick={() => void saveCategory(category, { scope: 'ALL' })}
          >
            All offices
          </Button>
          <Button
            type="button"
            variant={setting.scope !== 'ALL' ? 'default' : 'outline'}
            size="sm"
            onClick={() => void saveCategory(category, { scope: 'SELECTED' })}
          >
            Selected offices
          </Button>
        </div>
        {setting.scope !== 'ALL' ? renderOfficeList(category) : null}
      </div>
    )
  }

  function renderOfficeList(category: NotificationCategory) {
    const selected = activeSetting?.officeIds || []
    const selectedSet = new Set(selected)
    return (
      <div className="space-y-2">
        <div className="text-xs font-medium text-muted-foreground">Offices</div>
        <div className="max-h-52 space-y-1 overflow-y-auto pr-1">
          {offices.map((office) => (
            <label key={office.id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent/50">
              <input
                type="checkbox"
                checked={selectedSet.has(office.id)}
                onChange={() => toggleOffice(category, office.id)}
                className="h-4 w-4 rounded border-border"
              />
              <span className="truncate">{office.name}</span>
            </label>
          ))}
        </div>
      </div>
    )
  }

  function renderEventToggles(category: NotificationCategory, events: Record<string, string>) {
    const currentEvents = notificationSettings?.categories[category].events || {}
    return (
      <div className="space-y-2">
        <div className="text-xs font-medium text-muted-foreground">Notify me about</div>
        {Object.entries(events).map(([eventKey, label]) => (
          <div key={eventKey} className="flex items-center justify-between gap-3 rounded-md border border-border/70 px-3 py-2">
            <Label htmlFor={`${category}-${eventKey}`} className="text-sm font-normal">{label}</Label>
            <Switch
              id={`${category}-${eventKey}`}
              checked={currentEvents[eventKey] !== false}
              onCheckedChange={(enabled) => void saveCategory(category, { events: { [eventKey]: enabled } })}
            />
          </div>
        ))}
      </div>
    )
  }

  function renderAdvancedPanel() {
    if (!activeCategory || !notificationSettings || !activeSetting) return null

    return (
      <div className="space-y-4 p-3 sm:p-4">
          {activeCategory === 'NEW_ONBOARDS' ? renderScopeControls('NEW_ONBOARDS') : null}
          {activeCategory === 'NEW_OFFBOARDS' ? renderScopeControls('NEW_OFFBOARDS') : null}
          {activeCategory === 'ASSETS_ALERTS' ? (
            <>
              {renderEventToggles('ASSETS_ALERTS', ASSET_ALERT_EVENTS)}
              <div className="space-y-2">
                <Label htmlFor="asset-watch-search" className="text-xs font-medium text-muted-foreground">Search asset</Label>
                <Input
                  id="asset-watch-search"
                  value={assetQuery}
                  onChange={(event) => setAssetQuery(event.target.value)}
                  placeholder="Asset tag, serial, IMEI, name"
                />
                {assetResults.length > 0 ? (
                  <div className="space-y-1 rounded-md border border-border/80 p-1">
                    {assetResults.map((asset) => (
                      <button
                        key={`${asset.entity}-${asset.entityId}`}
                        type="button"
                        className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-xs hover:bg-accent"
                        onClick={() => addWatchedAsset(asset)}
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{asset.label}</span>
                          <span className="block truncate text-muted-foreground">{asset.subtitle || asset.officeName}</span>
                        </span>
                        <Plus className="h-3.5 w-3.5 flex-shrink-0" />
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
              <div className="space-y-2">
                <div className="text-xs font-medium text-muted-foreground">Watched assets</div>
                {(notificationSettings.categories.ASSETS_ALERTS.watchedAssets || []).length === 0 ? (
                  <div className="rounded-md border border-dashed border-border p-3 text-xs text-muted-foreground">No watched assets.</div>
                ) : (
                  notificationSettings.categories.ASSETS_ALERTS.watchedAssets?.map((asset) => (
                    <div key={`${asset.entity}-${asset.entityId}`} className="flex items-center justify-between gap-2 rounded-md border border-border/70 px-3 py-2 text-xs">
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{asset.label}</span>
                        <span className="block truncate text-muted-foreground">{asset.identifier || asset.entity}</span>
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        onClick={() => removeWatchedAsset(asset)}
                        title={`Remove watched asset ${asset.label}`}
                      >
                        <Trash className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : null}
          {activeCategory === 'INVENTORY_ALERTS' ? renderEventToggles('INVENTORY_ALERTS', INVENTORY_ALERT_EVENTS) : null}
          {activeCategory === 'LICENSES_ALERTS' ? renderEventToggles('LICENSES_ALERTS', LICENSE_ALERT_EVENTS) : null}
          {activeCategory === 'NETWORKING_ALERTS' ? renderEventToggles('NETWORKING_ALERTS', NETWORKING_ALERT_EVENTS) : null}
          {activeCategory === 'OFFICE_ALERTS' ? (
            <>
              {renderOfficeList('OFFICE_ALERTS')}
              {renderEventToggles('OFFICE_ALERTS', OFFICE_ALERT_EVENTS)}
            </>
          ) : null}
      </div>
    )
  }

  const notificationList = (() => {
    if (loading && notifications.length === 0) {
      return <div className="p-12 text-center text-sm text-muted-foreground">Loading...</div>
    }
    if (notifications.length === 0) {
      return <div className="p-12 text-center text-sm text-muted-foreground">No notifications</div>
    }
    return (
      <div className="divide-y divide-border">
        {notifications.map((notification, index) => (
          <div
            key={notification.id}
            className={cn(
              'group relative px-4 py-3.5 transition-colors duration-150 hover:bg-accent/50',
              !notification.isRead && 'bg-accent/20',
            )}
            style={{ animation: `slide-in-from-right 0.3s ease-out ${index * 30}ms both` }}
          >
            {!notification.isRead ? <div className="absolute bottom-0 left-0 top-0 w-1 rounded-r-full bg-primary" /> : null}
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1 space-y-1.5">
                <h4 className="pr-1 text-sm font-medium leading-snug">
                  {notification.employeeId ? renderTextWithEmployeeLinks(notification.title, notification.employeeId) : notification.title}
                </h4>
                {notification.message ? (
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {notification.employeeId ? renderTextWithEmployeeLinks(notification.message, notification.employeeId) : notification.message}
                  </p>
                ) : null}
                {notification.actorName ? (
          <p className="text-xs text-muted-foreground/90">Changed by {notification.actorName}</p>
                ) : null}
          <p className="pt-0.5 text-xs text-muted-foreground/80">
                  {formatDistanceToNow(new Date(notification.createdAt), { addSuffix: true })}
                </p>
              </div>
              <div className="flex flex-shrink-0 items-start gap-0.5 pt-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                {!notification.isRead ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={() => markAsRead(notification.id)}
                    title={`Mark as read: ${notification.title} — ${notification.message}`}
                  >
                    <Check className="h-3.5 w-3.5" />
                  </Button>
                ) : null}
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground hover:text-destructive"
                  onClick={() => deleteNotification(notification.id)}
                  title={`Delete notification: ${notification.title} — ${notification.message}`}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          </div>
        ))}
      </div>
    )
  })()

  return (
    <div className="relative">
      <ButtonGroup>
        <Button
          ref={buttonRef}
          variant="outline"
          size="sm"
          aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
          onClick={() => {
            setOpen(!open)
            if (!open) void fetchNotifications()
          }}
          className={cn(
            'h-8 gap-1.5 px-2',
            unreadCount === 0 && 'w-8 px-0',
          )}
        >
          <BellIcon className="h-4 w-4 shrink-0" />
          {unreadCount > 0 ? (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-foreground px-1 text-xs font-semibold leading-none text-background shadow-sm">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          ) : null}
        </Button>
      </ButtonGroup>

      {open ? (
        <div
          ref={dropdownRef}
          className="fixed inset-x-2 top-14 z-[9999] h-fit min-h-[12.5rem] max-h-[min(45rem,calc(100dvh-4rem))] overflow-hidden rounded-lg border border-border bg-background shadow-lg duration-200 animate-in fade-in slide-in-from-top-2 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[min(24rem,calc(100dvw-1rem))] sm:max-h-[min(45rem,calc(100dvh-6rem))]"
        >
          <div className="flex h-full">
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="flex-shrink-0 border-b border-border px-4 py-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <h3 className="text-sm font-semibold">Notifications</h3>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={handleSettingsToggle}
                      onMouseEnter={() => void queryClient.prefetchQuery({
                        queryKey: notificationSettingsPanelQueryKey,
                        queryFn: fetchNotificationSettingsPanel,
                        staleTime: 5 * 60 * 1000,
                      })}
                      onFocus={() => void queryClient.prefetchQuery({
                        queryKey: notificationSettingsPanelQueryKey,
                        queryFn: fetchNotificationSettingsPanel,
                        staleTime: 5 * 60 * 1000,
                      })}
                      className="h-8 w-8"
                      title="Notification settings"
                    >
                      <Settings className="h-4 w-4" />
                    </Button>
                    {unreadCount > 0 ? (
                      <Button variant="ghost" size="icon" onClick={markAllAsRead} className="h-8 w-8" title="Mark all read">
                        <CheckCheck className="h-4 w-4" />
                      </Button>
                    ) : null}
                    {notifications.length > 0 ? (
                      <Button variant="ghost" size="sm" onClick={clearAllNotifications} className="h-8 px-2.5 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive">
                        Clear all
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto">{notificationList}</div>
            </div>
          </div>
        </div>
      ) : null}

      <DetailSidePanel
        open={settingsOpen}
        onOpenChange={(nextOpen) => {
          setSettingsOpen(nextOpen)
          if (!nextOpen) {
            setActiveCategory(null)
            window.requestAnimationFrame(() => buttonRef.current?.focus())
          }
        }}
        title={activeCategory ? NOTIFICATION_CATEGORY_LABELS[activeCategory] : 'Notification Settings'}
        description={activeCategory ? 'Detailed notification rules' : 'Choose the in-app alerts you want to receive.'}
        size={activeCategory ? 'standard' : 'compact'}
        contentClassName="p-0"
        actions={activeCategory ? (
          <Button type="button" variant="outline" size="sm" onClick={() => setActiveCategory(null)}>
            Back
          </Button>
        ) : undefined}
      >
        {loadingSettings ? (
          <div className="px-4 py-10 text-center text-sm text-muted-foreground">Loading settings...</div>
        ) : settingsQuery.isError ? (
          <div className="space-y-3 px-4 py-10 text-center">
            <p className="text-sm text-muted-foreground">Notification settings could not be loaded.</p>
            <Button type="button" variant="outline" size="sm" onClick={() => void settingsQuery.refetch()}>
              Retry
            </Button>
          </div>
        ) : activeCategory ? renderAdvancedPanel() : (
          <div className="p-3 sm:p-4">{renderCategoryRows()}</div>
        )}
      </DetailSidePanel>
    </div>
  )
}

export function NotificationsDropdown() {
  return useNotificationsDropdown()
}
