'use client'

import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useToast } from '@/components/providers/toast-context'
import { getApiErrorMessage, getNetworkErrorMessage } from '@/lib/client-api-error'

type Channel = 'inApp' | 'email' | 'slack' | 'teams'
type Category = 'critical' | 'licenses' | 'equipment' | 'employees' | 'inventory'

interface EventDefinition {
  key: string
  category: Category
  label: string
  description: string
  severity: 'CRITICAL' | 'WARNING' | 'INFO'
  defaultSettings?: Record<string, number | string | boolean>
}

interface RouteValue {
  eventKey: string
  inApp: boolean
  email: boolean
  slack: boolean
  teams: boolean
  settings: Record<string, number | string | boolean>
}

const CATEGORY_LABELS: Record<Category, string> = {
  critical: 'Critical System Events',
  licenses: 'Licenses',
  equipment: 'Equipment Lifecycle',
  employees: 'Employee Operations',
  inventory: 'Inventory',
}

const CHANNEL_LABELS: Record<Channel, string> = {
  inApp: 'In-app', email: 'Email', slack: 'Slack', teams: 'Microsoft Teams',
}

const EMPTY_CATALOG: EventDefinition[] = []
const EMPTY_ROUTES: RouteValue[] = []

export function NotificationRoutingConfig({ channel }: { channel: Channel }) {
  const toast = useToast()
  const [editedRoutes, setEditedRoutes] = useState<RouteValue[] | null>(null)
  const [saving, setSaving] = useState(false)

  const routingQuery = useQuery<{ catalog: EventDefinition[]; routes: RouteValue[] }>({
    queryKey: ['notification-routing'],
    queryFn: async () => {
      const response = await fetch('/api/notification-routing', { cache: 'no-store' })
      if (!response.ok) throw new Error(await getApiErrorMessage(response, 'Could not load notification routing.'))
      return response.json()
    },
  })
  const catalog = routingQuery.data?.catalog || EMPTY_CATALOG
  const routes = editedRoutes || routingQuery.data?.routes || EMPTY_ROUTES

  const grouped = useMemo(() => catalog.reduce<Record<Category, EventDefinition[]>>((result, event) => {
    result[event.category].push(event)
    return result
  }, { critical: [], licenses: [], equipment: [], employees: [], inventory: [] }), [catalog])

  const updateRoute = (eventKey: string, patch: Partial<RouteValue>) => {
    setEditedRoutes(routes.map((route) => route.eventKey === eventKey ? { ...route, ...patch } : route))
  }

  const updateSetting = (eventKey: string, key: string, value: string, numeric: boolean) => {
    setEditedRoutes(routes.map((route) => route.eventKey === eventKey
      ? { ...route, settings: { ...route.settings, [key]: numeric ? Number(value) : value } }
      : route))
  }

  const save = async () => {
    setSaving(true)
    try {
      const response = await fetch('/api/notification-routing', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ routes }),
      })
      if (!response.ok) throw new Error(await getApiErrorMessage(response, 'Could not save notification routing.'))
      const data = await response.json()
      setEditedRoutes(data.routes || routes)
      toast.showSuccess(`${CHANNEL_LABELS[channel]} notification routing saved`)
    } catch (error) {
      toast.showError(getNetworkErrorMessage(error, 'Could not save notification routing.'))
    } finally {
      setSaving(false)
    }
  }

  if (routingQuery.isLoading) return <div className="py-4 text-sm text-muted-foreground">Loading notification routing...</div>
  if (routingQuery.isError) {
    return (
      <div className="py-4 text-sm text-destructive">
        {getNetworkErrorMessage(routingQuery.error, 'Could not load notification routing.')}
      </div>
    )
  }

  return (
    <div className="space-y-4 border-t pt-4">
      <div>
        <div className="text-sm font-semibold">Notification Routing</div>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Choose which organization events are delivered through {CHANNEL_LABELS[channel]}. Personal user preferences remain separate.
        </p>
      </div>
      {(Object.keys(grouped) as Category[]).map((category) => (
        <section key={category} className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{CATEGORY_LABELS[category]}</div>
          <div className="divide-y rounded-md border">
            {grouped[category].map((event) => {
              const route = routes.find((item) => item.eventKey === event.key)
              if (!route) return null
              return (
                <div key={event.key} className="space-y-3 p-3">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <Label htmlFor={`${channel}-${event.key}`} className="text-sm">{event.label}</Label>
                      <p className="mt-1 text-xs leading-5 text-muted-foreground">{event.description}</p>
                    </div>
                    <Switch id={`${channel}-${event.key}`} checked={route[channel]} onCheckedChange={(checked) => updateRoute(event.key, { [channel]: checked })} />
                  </div>
                  {Object.entries(event.defaultSettings || {}).length > 0 ? (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {Object.entries(event.defaultSettings || {}).map(([key, defaultValue]) => (
                        <div key={key} className="space-y-1">
                          <Label htmlFor={`${channel}-${event.key}-${key}`} className="text-xs">{key.replace(/([A-Z])/g, ' $1').replace(/^./, (value) => value.toUpperCase())}</Label>
                          <Input
                            id={`${channel}-${event.key}-${key}`}
                            type={typeof defaultValue === 'number' ? 'number' : 'text'}
                            min={typeof defaultValue === 'number' ? 0 : undefined}
                            value={String(route.settings?.[key] ?? defaultValue)}
                            onChange={(eventInput) => updateSetting(event.key, key, eventInput.target.value, typeof defaultValue === 'number')}
                          />
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>
        </section>
      ))}
      <div className="flex justify-end">
        <Button size="sm" onClick={save} disabled={saving}>{saving ? 'Saving routing...' : 'Save Notification Routing'}</Button>
      </div>
    </div>
  )
}
