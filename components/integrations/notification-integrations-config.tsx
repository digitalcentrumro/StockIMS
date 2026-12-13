'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/components/providers/toast-context'
import { getApiErrorMessage, getNetworkErrorMessage } from '@/lib/client-api-error'
import { NotificationRoutingConfig } from '@/components/integrations/notification-routing-config'

interface Integration {
  id: string
  name: string
  enabled: boolean
  config: string
}

interface ChannelConfig {
  enabled: boolean
  [key: string]: any
}

const DEFAULT_CONFIGS: Record<string, ChannelConfig> = {
  email_smtp: {
    enabled: false,
    host: '',
    port: 587,
    secure: false,
    username: '',
    password: '',
    from: '',
    replyTo: '',
  },
  slack: {
    enabled: false,
    webhookUrl: '',
    titlePrefix: '[StockIMS]',
  },
  teams: {
    enabled: false,
    webhookUrl: '',
    titlePrefix: '[StockIMS]',
  },
  mdm_entra: {
    enabled: false,
    tenantId: '',
    clientId: '',
    clientSecret: '',
    mapping: '{\n  "userPrincipalName": "username",\n  "displayName": "name",\n  "officeLocation": "office"\n}',
    samplePayload: '',
  },
  mdm_intune: {
    enabled: false,
    tenantId: '',
    clientId: '',
    clientSecret: '',
    mapping: '{\n  "serialNumber": "serialNumber",\n  "imei": "imei",\n  "primaryUser": "employee"\n}',
    samplePayload: '',
  },
  mdm_jamf: {
    enabled: false,
    baseUrl: '',
    clientId: '',
    clientSecret: '',
    apiToken: '',
    mapping: '{\n  "serialNumber": "serialNumber",\n  "assetTag": "assetTag",\n  "assignedUser": "employee"\n}',
    samplePayload: '',
  },
}

const NOTIFICATION_PROVIDERS = [
  { name: 'email_smtp', label: 'Email / SMTP', testLabel: 'Send Test Email' },
  { name: 'slack', label: 'Slack', testLabel: 'Send Test Message' },
  { name: 'teams', label: 'Microsoft Teams', testLabel: 'Send Test Message' },
] as const

const MDM_PROVIDERS = [
  { name: 'mdm_entra', label: 'Microsoft Entra ID', description: 'Users, offices, and directory attributes.' },
  { name: 'mdm_intune', label: 'Microsoft Intune', description: 'Managed devices and primary user relationships.' },
  { name: 'mdm_jamf', label: 'Jamf', description: 'Apple device inventory and assignment context.' },
] as const

function parseConfig(integration: Integration | undefined, fallback: ChannelConfig) {
  if (!integration?.config) return fallback

  try {
    return {
      ...fallback,
      ...JSON.parse(integration.config),
      enabled: integration.enabled,
    }
  } catch {
    return fallback
  }
}

function parseMapping(mapping: string) {
  try {
    return JSON.parse(mapping || '{}')
  } catch {
    return {}
  }
}

type IntegrationConfigScope = 'notifications' | 'mdm'

interface IntegrationChannelsConfigProps {
  onSaved?: () => void
  scope: IntegrationConfigScope
  providerNames?: readonly string[]
}

function NotificationChannelsPanel({
  configs,
  testEmail,
  testingProvider,
  savingProvider,
  updateConfig,
  setTestEmail,
  testProvider,
  saveProvider,
  providerNames,
  testFeedback,
  saveFeedback,
}: {
  configs: Record<string, ChannelConfig>
  testEmail: string
  testingProvider: string | null
  savingProvider: string | null
  updateConfig: (provider: string, key: string, value: any) => void
  setTestEmail: (value: string) => void
  testProvider: (provider: string) => void
  saveProvider: (provider: string) => void
  providerNames?: readonly string[]
  testFeedback: Record<string, { success: boolean; message: string }>
  saveFeedback: Record<string, { success: boolean; message: string }>
}) {
  const providers = providerNames?.length
    ? NOTIFICATION_PROVIDERS.filter((provider) => providerNames.includes(provider.name))
    : NOTIFICATION_PROVIDERS

  return (
    <div className={providerNames?.length === 1 ? 'grid grid-cols-1 gap-4' : 'grid grid-cols-1 gap-4 xl:grid-cols-3'}>
      {providers.map((provider) => {
        const config = configs[provider.name]
        return (
          <Card key={provider.name} className="border-border/80 shadow-sm">
            <CardHeader>
              <CardTitle className="text-sm">{provider.label}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center justify-between">
                <Label htmlFor={`${provider.name}-enabled`}>Enabled</Label>
                <Switch id={`${provider.name}-enabled`} checked={Boolean(config.enabled)} onCheckedChange={(checked) => updateConfig(provider.name, 'enabled', checked)} />
              </div>
              {provider.name === 'email_smtp' ? (
                <SmtpFields config={config} testEmail={testEmail} updateConfig={(key, value) => updateConfig(provider.name, key, value)} setTestEmail={setTestEmail} />
              ) : (
                <WebhookFields provider={provider.name} config={config} updateConfig={(key, value) => updateConfig(provider.name, key, value)} />
              )}
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" size="sm" onClick={() => testProvider(provider.name)} disabled={testingProvider === provider.name}>
                  {testingProvider === provider.name ? 'Testing...' : provider.testLabel}
                </Button>
                <Button size="sm" onClick={() => saveProvider(provider.name)} disabled={savingProvider === provider.name}>
                  {savingProvider === provider.name ? 'Saving...' : 'Save'}
                </Button>
              </div>
              {testFeedback[provider.name] ? (
                <div className={testFeedback[provider.name].success
                  ? 'rounded-md border border-emerald-500/25 bg-emerald-500/10 p-3 text-xs leading-5 text-emerald-700 dark:text-emerald-300'
                  : 'rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-xs leading-5 text-amber-800 dark:text-amber-200'}>
                  {testFeedback[provider.name].message}
                </div>
              ) : null}
              {saveFeedback[provider.name] ? (
                <div className={saveFeedback[provider.name].success
                  ? 'rounded-md border border-emerald-500/25 bg-emerald-500/10 p-3 text-xs leading-5 text-emerald-700 dark:text-emerald-300'
                  : 'rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-xs leading-5 text-amber-800 dark:text-amber-200'}>
                  {saveFeedback[provider.name].message}
                </div>
              ) : null}
              <NotificationRoutingConfig channel={provider.name === 'email_smtp' ? 'email' : provider.name} />
            </CardContent>
          </Card>
        )
      })}
    </div>
  )
}

function SmtpFields({
  config,
  testEmail,
  updateConfig,
  setTestEmail,
}: {
  config: ChannelConfig
  testEmail: string
  updateConfig: (key: string, value: any) => void
  setTestEmail: (value: string) => void
}) {
  return (
    <>
      <div className="grid grid-cols-3 gap-2">
        <div className="col-span-2 space-y-1">
          <Label htmlFor="smtp-host">Host</Label>
          <Input id="smtp-host" value={config.host || ''} onChange={(event) => updateConfig('host', event.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="smtp-port">Port</Label>
          <Input id="smtp-port" type="number" value={config.port || 587} onChange={(event) => updateConfig('port', Number(event.target.value))} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label htmlFor="smtp-username">Username</Label>
          <Input id="smtp-username" value={config.username || ''} onChange={(event) => updateConfig('username', event.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="smtp-password">Password</Label>
          <Input id="smtp-password" type="password" value={config.password || ''} onChange={(event) => updateConfig('password', event.target.value)} placeholder="Re-enter to change" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label htmlFor="smtp-from">From</Label>
          <Input id="smtp-from" value={config.from || ''} onChange={(event) => updateConfig('from', event.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="smtp-reply-to">Reply-To</Label>
          <Input id="smtp-reply-to" value={config.replyTo || ''} onChange={(event) => updateConfig('replyTo', event.target.value)} />
        </div>
      </div>
      <div className="flex items-center justify-between">
        <Label htmlFor="smtp-secure">TLS/SSL</Label>
        <Switch id="smtp-secure" checked={Boolean(config.secure)} onCheckedChange={(checked) => updateConfig('secure', checked)} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="smtp-test-email">Test recipient</Label>
        <Input id="smtp-test-email" value={testEmail} onChange={(event) => setTestEmail(event.target.value)} placeholder="it@example.com" />
      </div>
      <p className="text-xs leading-5 text-muted-foreground">
        If the test times out, the hosting provider may block outbound SMTP ports. Try the email provider&apos;s alternative port, request SMTP access from the host, or use a transactional email service that sends through an HTTPS API.
      </p>
    </>
  )
}

function WebhookFields({
  provider,
  config,
  updateConfig,
}: {
  provider: string
  config: ChannelConfig
  updateConfig: (key: string, value: any) => void
}) {
  return (
    <>
      <div className="space-y-1">
        <Label htmlFor={`${provider}-webhook`}>Webhook URL</Label>
        <Input id={`${provider}-webhook`} type="password" value={config.webhookUrl || ''} onChange={(event) => updateConfig('webhookUrl', event.target.value)} placeholder="Re-enter to change" />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${provider}-prefix`}>Message Prefix</Label>
        <Input id={`${provider}-prefix`} value={config.titlePrefix || ''} onChange={(event) => updateConfig('titlePrefix', event.target.value)} />
      </div>
    </>
  )
}

function NotificationEventsPanel({
  testingProvider,
  eventScanResult,
  runNotificationEvents,
}: {
  testingProvider: string | null
  eventScanResult: string
  runNotificationEvents: () => void
}) {
  return (
    <>
      <Card className="border-border/80 shadow-sm">
        <CardHeader>
          <CardTitle className="text-sm">Notification Events</CardTitle>
          <p className="text-xs text-muted-foreground">
            Scan for license expirations, lifecycle reviews, offboarded assets/licenses, and send configured channels.
          </p>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm text-muted-foreground">
            Events are deduplicated so the same record is not repeatedly notified.
          </div>
          <Button type="button" variant="outline" onClick={runNotificationEvents} disabled={testingProvider === 'notification-events'}>
            {testingProvider === 'notification-events' ? 'Scanning...' : 'Run Event Scan'}
          </Button>
        </CardContent>
      </Card>
      {eventScanResult ? (
        <div className="rounded-md border border-border/80 bg-muted/40 p-3 text-sm text-muted-foreground">
          {eventScanResult}
        </div>
      ) : null}
    </>
  )
}

function MdmDirectorySyncPanel({
  configs,
  testingProvider,
  savingProvider,
  syncResult,
  updateConfig,
  previewSync,
  runSync,
  saveProvider,
  providerNames,
}: {
  configs: Record<string, ChannelConfig>
  testingProvider: string | null
  savingProvider: string | null
  syncResult: string
  updateConfig: (provider: string, key: string, value: any) => void
  previewSync: (provider: string) => void
  runSync: (provider: string) => void
  saveProvider: (provider: string) => void
  providerNames?: readonly string[]
}) {
  const providers = providerNames?.length
    ? MDM_PROVIDERS.filter((provider) => providerNames.includes(provider.name))
    : MDM_PROVIDERS

  return (
    <>
      <div className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold">MDM / Directory Sync</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Preview-first connectors. Commit Create Missing writes only records that do not already exist.
          </p>
        </div>
        <div className={providerNames?.length === 1 ? 'grid grid-cols-1 gap-4' : 'grid grid-cols-1 gap-4 xl:grid-cols-3'}>
          {providers.map((provider) => (
            <MdmProviderCard
              key={provider.name}
              provider={provider}
              config={configs[provider.name]}
              testingProvider={testingProvider}
              savingProvider={savingProvider}
              updateConfig={(key, value) => updateConfig(provider.name, key, value)}
              previewSync={() => previewSync(provider.name)}
              runSync={() => runSync(provider.name)}
              saveProvider={() => saveProvider(provider.name)}
            />
          ))}
        </div>
      </div>
      {syncResult ? (
        <div className="rounded-md border border-border/80 bg-muted/40 p-3 text-sm text-muted-foreground">
          {syncResult}
        </div>
      ) : null}
    </>
  )
}

function MdmProviderCard({
  provider,
  config,
  testingProvider,
  savingProvider,
  updateConfig,
  previewSync,
  runSync,
  saveProvider,
}: {
  provider: (typeof MDM_PROVIDERS)[number]
  config: ChannelConfig
  testingProvider: string | null
  savingProvider: string | null
  updateConfig: (key: string, value: any) => void
  previewSync: () => void
  runSync: () => void
  saveProvider: () => void
}) {
  return (
    <Card className="border-border/80 shadow-sm">
      <CardHeader>
        <CardTitle className="text-sm">{provider.label}</CardTitle>
        <p className="text-xs text-muted-foreground">{provider.description}</p>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center justify-between">
          <Label htmlFor={`${provider.name}-enabled`}>Enabled</Label>
          <Switch id={`${provider.name}-enabled`} checked={Boolean(config.enabled)} onCheckedChange={(checked) => updateConfig('enabled', checked)} />
        </div>
        {provider.name === 'mdm_jamf' ? (
          <div className="space-y-1">
            <Label htmlFor="jamf-base-url">Base URL</Label>
            <Input id="jamf-base-url" value={config.baseUrl || ''} onChange={(event) => updateConfig('baseUrl', event.target.value)} placeholder="https://company.jamfcloud.com" />
          </div>
        ) : (
          <div className="space-y-1">
            <Label htmlFor={`${provider.name}-tenant`}>Tenant ID</Label>
            <Input id={`${provider.name}-tenant`} value={config.tenantId || ''} onChange={(event) => updateConfig('tenantId', event.target.value)} />
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label htmlFor={`${provider.name}-client-id`}>Client ID</Label>
            <Input id={`${provider.name}-client-id`} value={config.clientId || ''} onChange={(event) => updateConfig('clientId', event.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${provider.name}-secret`}>Secret / Token</Label>
            <Input id={`${provider.name}-secret`} type="password" value={config.clientSecret || config.apiToken || ''} onChange={(event) => updateConfig(provider.name === 'mdm_jamf' ? 'apiToken' : 'clientSecret', event.target.value)} placeholder="Re-enter to change" />
          </div>
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${provider.name}-mapping`}>Mapping Profile JSON</Label>
          <Textarea id={`${provider.name}-mapping`} value={String(config.mapping || '{}')} onChange={(event) => updateConfig('mapping', event.target.value)} className="min-h-[120px] font-mono text-xs" />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${provider.name}-sample`}>Sample / Export JSON</Label>
          <Textarea id={`${provider.name}-sample`} value={String(config.samplePayload || '')} onChange={(event) => updateConfig('samplePayload', event.target.value)} className="min-h-[140px] font-mono text-xs" />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" size="sm" onClick={previewSync} disabled={testingProvider === provider.name}>
            {testingProvider === provider.name ? 'Previewing...' : 'Preview Sync'}
          </Button>
          <Button variant="outline" size="sm" onClick={runSync} disabled={testingProvider === provider.name}>
            Commit Create Missing
          </Button>
          <Button size="sm" onClick={saveProvider} disabled={savingProvider === provider.name}>
            {savingProvider === provider.name ? 'Saving...' : 'Save'}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function IntegrationChannelsConfig({ onSaved, scope, providerNames }: IntegrationChannelsConfigProps) {
  const toast = useToast()
  const [loading, setLoading] = useState(true)
  const [savingProvider, setSavingProvider] = useState<string | null>(null)
  const [testingProvider, setTestingProvider] = useState<string | null>(null)
  const integrationsRef = useRef<Integration[]>([])
  const [configs, setConfigs] = useState<Record<string, ChannelConfig>>(DEFAULT_CONFIGS)
  const [testEmail, setTestEmail] = useState('')
  const [syncResult, setSyncResult] = useState('')
  const [eventScanResult, setEventScanResult] = useState('')
  const [testFeedback, setTestFeedback] = useState<Record<string, { success: boolean; message: string }>>({})
  const [saveFeedback, setSaveFeedback] = useState<Record<string, { success: boolean; message: string }>>({})

  const fetchIntegrations = useCallback(async () => {
    setLoading(true)
    try {
      const response = await fetch('/api/integrations', { cache: 'no-store' })
      if (!response.ok) throw new Error(await getApiErrorMessage(response, 'Could not load integration settings.'))
      const data = (await response.json()) as Integration[]
      integrationsRef.current = data
      setConfigs({
        email_smtp: parseConfig(data.find((item) => item.name === 'email_smtp'), DEFAULT_CONFIGS.email_smtp),
        slack: parseConfig(data.find((item) => item.name === 'slack'), DEFAULT_CONFIGS.slack),
        teams: parseConfig(data.find((item) => item.name === 'teams'), DEFAULT_CONFIGS.teams),
        mdm_entra: parseConfig(data.find((item) => item.name === 'mdm_entra'), DEFAULT_CONFIGS.mdm_entra),
        mdm_intune: parseConfig(data.find((item) => item.name === 'mdm_intune'), DEFAULT_CONFIGS.mdm_intune),
        mdm_jamf: parseConfig(data.find((item) => item.name === 'mdm_jamf'), DEFAULT_CONFIGS.mdm_jamf),
      })
    } catch (error) {
      console.error('Failed to load notification integrations:', error)
      toast.showError(getNetworkErrorMessage(error, 'Could not load integration settings.'))
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    fetchIntegrations()
  }, [fetchIntegrations])

  const updateConfig = (provider: string, key: string, value: any) => {
    setConfigs((current) => ({
      ...current,
      [provider]: {
        ...current[provider],
        [key]: value,
      },
    }))
  }

  const saveProvider = async (provider: string) => {
    setSavingProvider(provider)
    setSaveFeedback((current) => ({ ...current, [provider]: { success: false, message: 'Saving and encrypting the integration configuration...' } }))
    try {
      const integration = integrationsRef.current.find((item) => item.name === provider)
      const config = configs[provider]
      if ((provider === 'slack' || provider === 'teams') && config.webhookUrl && !/^\*{4,}$/.test(String(config.webhookUrl))) {
        let webhookUrl: URL
        try {
          webhookUrl = new URL(String(config.webhookUrl).trim())
        } catch {
          throw new Error('The webhook URL is invalid. Copy the complete HTTPS URL generated by the provider.')
        }
        if (webhookUrl.protocol !== 'https:') throw new Error('The webhook URL must use HTTPS.')
        if (provider === 'slack' && !['hooks.slack.com', 'hooks.slack-gov.com'].includes(webhookUrl.hostname)) {
          throw new Error('The Slack webhook must be copied from Slack App settings > Incoming Webhooks.')
        }
      }
      const { enabled, ...configToSave } = config
      const response = await fetch(integration ? `/api/integrations/${integration.id}` : '/api/integrations', {
        method: integration ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(!integration ? { name: provider } : {}),
          enabled,
          config: configToSave,
        }),
      })

      if (!response.ok) {
        throw new Error(await getApiErrorMessage(response, 'Could not save the integration.'))
      }

      setSaveFeedback((current) => ({ ...current, [provider]: { success: true, message: 'Configuration saved securely. Run the connection test to verify delivery.' } }))
      toast.showSuccess('Integration saved')
      await fetchIntegrations()
      onSaved?.()
    } catch (error) {
      const message = getNetworkErrorMessage(error, 'Could not save the integration.')
      setSaveFeedback((current) => ({ ...current, [provider]: { success: false, message } }))
      toast.showError(message)
    } finally {
      setSavingProvider(null)
    }
  }

  const testProvider = async (provider: string) => {
    setTestingProvider(provider)
    setTestFeedback((current) => ({ ...current, [provider]: { success: false, message: 'Testing the connection. This can take up to 20 seconds.' } }))
    try {
      const response = await fetch(`/api/integrations/${provider}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(provider === 'email_smtp' ? { to: testEmail } : {}),
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok || result.success === false) {
        const message = result.error && result.error !== 'An error occurred. Please try again later.'
          ? result.error
          : await getApiErrorMessage(new Response(JSON.stringify(result), { status: response.status, headers: { 'Content-Type': 'application/json' } }), 'Integration test failed.')
        throw new Error(message)
      }
      setTestFeedback((current) => ({ ...current, [provider]: { success: true, message: 'Connection test succeeded and the test message was accepted for delivery.' } }))
      toast.showSuccess('Integration test succeeded')
    } catch (error) {
      const message = getNetworkErrorMessage(error, 'Integration test failed.')
      setTestFeedback((current) => ({ ...current, [provider]: { success: false, message } }))
      toast.showError(message)
    } finally {
      setTestingProvider(null)
    }
  }

  const previewSync = async (provider: string) => {
    setTestingProvider(provider)
    setSyncResult('')
    try {
      const response = await fetch(`/api/integrations/${provider}/preview-sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mapping: parseMapping(String(configs[provider].mapping || '{}')),
          samplePayload: configs[provider].samplePayload || '',
        }),
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(result.summary?.message || await getApiErrorMessage(
          new Response(JSON.stringify(result), { status: response.status, headers: { 'Content-Type': 'application/json' } }),
          'Preview sync failed.',
        ))
      }
      setSyncResult(result.summary?.message || 'Preview sync completed')
      toast.showSuccess('Preview sync completed')
    } catch (error) {
      const message = getNetworkErrorMessage(error, 'Preview sync failed.')
      setSyncResult(message)
      toast.showError(message)
    } finally {
      setTestingProvider(null)
    }
  }

  const runSync = async (provider: string) => {
    setTestingProvider(provider)
    setSyncResult('')
    try {
      const response = await fetch(`/api/integrations/${provider}/run-sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'CREATE_MISSING',
          confirmed: true,
          mapping: parseMapping(String(configs[provider].mapping || '{}')),
          samplePayload: configs[provider].samplePayload || '',
        }),
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(result.summary?.message || await getApiErrorMessage(
          new Response(JSON.stringify(result), { status: response.status, headers: { 'Content-Type': 'application/json' } }),
          'Sync failed.',
        ))
      }
      setSyncResult(result.summary?.message || 'Sync completed')
      toast.showSuccess('Sync completed')
    } catch (error) {
      const message = getNetworkErrorMessage(error, 'Sync failed.')
      setSyncResult(message)
      toast.showError(message)
    } finally {
      setTestingProvider(null)
    }
  }

  const runNotificationEvents = async () => {
    setTestingProvider('notification-events')
    setEventScanResult('')
    try {
      const response = await fetch('/api/notifications/events/run', { method: 'POST' })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(await getApiErrorMessage(
          new Response(JSON.stringify(result), { status: response.status, headers: { 'Content-Type': 'application/json' } }),
          'Notification event scan failed.',
        ))
      }
      setEventScanResult(`Scanned ${result.summary?.total || 0} actionable records.`)
      toast.showSuccess('Notification events scanned')
    } catch (error) {
      const message = getNetworkErrorMessage(error, 'Notification event scan failed.')
      setEventScanResult(message)
      toast.showError(message)
    } finally {
      setTestingProvider(null)
    }
  }

  if (loading) {
    return <div className="py-8 text-center text-sm text-muted-foreground">Loading integration settings...</div>
  }

  return (
    <div className="space-y-5">
      {scope === 'notifications' ? (
        <>
          <NotificationChannelsPanel
            configs={configs}
            testEmail={testEmail}
            testingProvider={testingProvider}
            savingProvider={savingProvider}
            updateConfig={updateConfig}
            setTestEmail={setTestEmail}
            testProvider={testProvider}
            saveProvider={saveProvider}
            providerNames={providerNames}
            testFeedback={testFeedback}
            saveFeedback={saveFeedback}
          />
          {!providerNames?.length ? (
            <NotificationEventsPanel
              testingProvider={testingProvider}
              eventScanResult={eventScanResult}
              runNotificationEvents={runNotificationEvents}
            />
          ) : null}
        </>
      ) : null}

      {scope === 'mdm' ? (
        <MdmDirectorySyncPanel
          configs={configs}
          testingProvider={testingProvider}
          savingProvider={savingProvider}
          syncResult={syncResult}
          updateConfig={updateConfig}
          previewSync={previewSync}
          runSync={runSync}
          saveProvider={saveProvider}
          providerNames={providerNames}
        />
      ) : null}
    </div>
  )
}

export function NotificationIntegrationsConfig({
  onSaved,
  providerNames,
}: {
  onSaved?: () => void
  providerNames?: readonly string[]
}) {
  return <IntegrationChannelsConfig onSaved={onSaved} scope="notifications" providerNames={providerNames} />
}

export function MdmDirectorySyncConfig({
  onSaved,
  providerNames,
}: {
  onSaved?: () => void
  providerNames?: readonly string[]
}) {
  return <IntegrationChannelsConfig onSaved={onSaved} scope="mdm" providerNames={providerNames} />
}
