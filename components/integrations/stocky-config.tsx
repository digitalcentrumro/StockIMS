'use client'

import { useEffect, useMemo, useState } from 'react'
import Image from 'next/image'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/components/providers/toast-context'

type StockyProvider = 'openai' | 'openrouter' | 'opencode' | 'custom'

interface StockyConfigValue {
  provider: StockyProvider
  enabled: boolean
  apiKey: string
  baseUrl: string
  model: string
  rules: string
  assistantSubtitle: string
  headerMessages: string[]
  workingMessages: string[]
  showRelatedLinks: boolean
  configured?: boolean
}

const PROVIDER_DEFAULTS: Record<StockyProvider, { baseUrl: string; model: string }> = {
  openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini' },
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1', model: 'deepseek/deepseek-v4-flash' },
  opencode: { baseUrl: '', model: '' },
  custom: { baseUrl: '', model: '' },
}

const DEFAULT_CONFIG: StockyConfigValue = {
  provider: 'openai',
  enabled: false,
  apiKey: '',
  baseUrl: PROVIDER_DEFAULTS.openai.baseUrl,
  model: PROVIDER_DEFAULTS.openai.model,
  rules: '',
  assistantSubtitle: 'IT Assistant',
  headerMessages: ["Hi, I'm Stocky! Ready to help, what are you looking for?"],
  workingMessages: ['Checking the relevant records…'],
  showRelatedLinks: true,
  configured: false,
}

function isMasked(value: string) {
  return value.startsWith('*') && value.length > 0
}

export function StockyConfig({ onClose, onSaved }: { onClose: () => void; onSaved?: () => void }) {
  const toast = useToast()
  const [config, setConfig] = useState<StockyConfigValue>(DEFAULT_CONFIG)
  const [saving, setSaving] = useState(false)

  const {
    data: loadedConfig,
    error: loadError,
    isLoading,
  } = useQuery<StockyConfigValue>({
    queryKey: ['stocky-config'],
    queryFn: async () => {
      const response = await fetch('/api/stocky/config', { cache: 'no-store' })
      if (!response.ok) {
        throw new Error('Failed to load Stocky configuration')
      }
      return response.json()
    },
  })

  useEffect(() => {
    if (loadedConfig) {
      setConfig({ ...DEFAULT_CONFIG, ...loadedConfig })
    }
  }, [loadedConfig])

  useEffect(() => {
    if (loadError) {
      console.error('Failed to load Stocky config:', loadError)
      toast.showError('Failed to load Stocky configuration')
    }
  }, [loadError, toast])

  const configured = useMemo(() => Boolean(config.configured || isMasked(config.apiKey)), [config.apiKey, config.configured])
  const handleProviderChange = (provider: StockyProvider) => {
    const defaults = PROVIDER_DEFAULTS[provider]
    setConfig((current) => ({
      ...current,
      provider,
      baseUrl: defaults.baseUrl || current.baseUrl,
      model: defaults.model || current.model,
    }))
  }

  const handleSave = async () => {
    const headerMessages = config.headerMessages.flatMap((message) => message.trim() ? [message.trim()] : [])
    const workingMessages = config.workingMessages.flatMap((message) => message.trim() ? [message.trim()] : [])
    if (!config.model.trim()) {
      toast.showError('Model is required')
      return
    }
    if (!config.baseUrl.trim()) {
      toast.showError('Base URL is required')
      return
    }
    if (!configured && !config.apiKey.trim()) {
      toast.showError('API token is required')
      return
    }
    if (headerMessages.length === 0 || workingMessages.length === 0) {
      toast.showError('Add at least one header message and one preparing-answer message')
      return
    }

    setSaving(true)
    try {
      const response = await fetch('/api/stocky/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...config, headerMessages, workingMessages }),
      })

      if (!response.ok) {
        const error = await response.json().catch(() => ({}))
        throw new Error(error.error || 'Failed to save Stocky configuration')
      }

      const saved = await response.json()
      setConfig({ ...DEFAULT_CONFIG, ...saved })
      toast.showSuccess('Stocky configuration saved')
      onSaved?.()
      onClose()
    } catch (error: any) {
      console.error('Failed to save Stocky config:', error)
      toast.showError(error.message || 'Failed to save Stocky configuration')
    } finally {
      setSaving(false)
    }
  }

  if (isLoading) {
    return <div className="py-8 text-center text-sm text-muted-foreground">Loading Stocky configuration...</div>
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3 rounded-md border border-border/70 bg-muted/20 p-3">
        <div className="relative h-10 w-10 shrink-0">
          <Image src="/stocky-avatar.png" alt="Stocky" fill sizes="40px" className="object-contain" />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-semibold">Stocky AI Assistant</div>
          <p className="mt-1 text-xs text-muted-foreground">
            Read-only inventory assistant for employees, equipment, licenses, networking, audit activity, and histories.
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between rounded-md border border-border/70 p-3">
        <div>
          <Label htmlFor="stocky-enabled">Enable Stocky</Label>
          <p className="mt-1 text-xs text-muted-foreground">
            Users still need individual access from User Management.
          </p>
        </div>
        <Switch
          id="stocky-enabled"
          checked={config.enabled}
          onCheckedChange={(enabled) => setConfig((current) => ({ ...current, enabled }))}
          disabled={saving}
        />
      </div>

      <div className="flex items-center justify-between rounded-md border border-border/70 p-3">
        <div className="pr-4">
          <Label htmlFor="stocky-related-links">Show related links</Label>
          <p className="mt-1 text-xs text-muted-foreground">
            Add verified StockIMS navigation links only when they are relevant to the user&apos;s question.
          </p>
        </div>
        <Switch
          id="stocky-related-links"
          checked={config.showRelatedLinks}
          onCheckedChange={(showRelatedLinks) => setConfig((current) => ({ ...current, showRelatedLinks }))}
          disabled={saving}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="stocky-provider">Provider</Label>
          <Select
            id="stocky-provider"
            value={config.provider}
            onChange={(event) => handleProviderChange(event.target.value as StockyProvider)}
            disabled={saving}
          >
            <option value="openai">OpenAI</option>
            <option value="openrouter">OpenRouter</option>
            <option value="opencode">OpenCode / OpenAI-compatible</option>
            <option value="custom">Custom OpenAI-compatible</option>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="stocky-model">Model</Label>
          <Input
            id="stocky-model"
            value={config.model}
            onChange={(event) => setConfig((current) => ({ ...current, model: event.target.value }))}
            placeholder="gpt-4.1-mini"
            disabled={saving}
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="stocky-base-url">Base URL</Label>
        <Input
          id="stocky-base-url"
          value={config.baseUrl}
          onChange={(event) => setConfig((current) => ({ ...current, baseUrl: event.target.value }))}
          placeholder="https://api.openai.com/v1"
          disabled={saving}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="stocky-api-key">API Token</Label>
        <Input
          id="stocky-api-key"
          type="password"
          value={config.apiKey}
          onChange={(event) => setConfig((current) => ({ ...current, apiKey: event.target.value }))}
          placeholder={configured ? 'Re-enter token to change it' : 'Enter provider API token'}
          disabled={saving}
        />
        {configured && (
          <p className="text-xs text-muted-foreground">Current token is stored and masked. Enter a new token only if you want to replace it.</p>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="stocky-subtitle">Assistant subtitle</Label>
        <Input id="stocky-subtitle" maxLength={80} value={config.assistantSubtitle} onChange={(event) => setConfig((current) => ({ ...current, assistantSubtitle: event.target.value }))} placeholder="IT Assistant" disabled={saving} />
        <p className="text-xs text-muted-foreground">Displayed under Stocky AI in the chat panel.</p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="stocky-header-messages">Header messages</Label>
          <Textarea
            id="stocky-header-messages"
            value={config.headerMessages.join('\n')}
            onChange={(event) => setConfig((current) => ({ ...current, headerMessages: event.target.value.split(/\r?\n/).slice(0, 30) }))}
            className="min-h-36"
            placeholder="One rotating header message per line"
            disabled={saving}
          />
          <p className="text-xs text-muted-foreground">One message per line. Stocky rotates these in the application header.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="stocky-working-messages">Preparing-answer messages</Label>
          <Textarea
            id="stocky-working-messages"
            value={config.workingMessages.join('\n')}
            onChange={(event) => setConfig((current) => ({ ...current, workingMessages: event.target.value.split(/\r?\n/).slice(0, 30) }))}
            className="min-h-36"
            placeholder="One chat progress message per line"
            disabled={saving}
          />
          <p className="text-xs text-muted-foreground">One message per line. These appear while Stocky prepares an answer.</p>
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="stocky-rules">Workspace Addendum</Label>
        <Textarea
          id="stocky-rules"
          value={config.rules}
          onChange={(event) => setConfig((current) => ({ ...current, rules: event.target.value }))}
          placeholder="Optional workspace-specific guidance. Example: prefer short answers for office managers."
          className="min-h-28"
          disabled={saving}
        />
        <div className="rounded-md border border-border/70 bg-muted/20 px-3 py-2 text-xs leading-5 text-muted-foreground">
          Core Stocky policy is always enforced: read-only answers, filtered tool data only, permission-aware results, no secrets, and no HR or productivity judgments.
        </div>
        <div className="rounded-md border border-border/70 bg-muted/20 px-3 py-2 text-xs leading-5 text-muted-foreground">
          Client customization: edit workspace guidance above. For source-level changes, core rules/context are in <code>lib/stocky.ts</code>, planner and PostgreSQL tools are in <code>lib/stocky-tools.ts</code>, and chat orchestration is in <code>app/api/stocky/chat/route.ts</code>. Rebuild and regression-test Stocky after changing these files.
        </div>
      </div>

      <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
        <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button type="button" size="sm" onClick={handleSave} disabled={saving}>
          {saving ? 'Saving...' : 'Save'}
        </Button>
      </div>
    </div>
  )
}
