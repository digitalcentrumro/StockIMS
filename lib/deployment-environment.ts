'use client'

import { useSyncExternalStore } from 'react'

export type DeploymentEnvironment = 'production' | 'staging' | 'preview' | 'development' | 'local' | 'demo'

const configuredEnvironment = (
  process.env.NEXT_PUBLIC_DEPLOYMENT_ENV || process.env.NEXT_PUBLIC_APP_ENV || ''
).trim().toLowerCase()

function normalizeEnvironment(value: string): DeploymentEnvironment {
  if (value === 'demo') return 'demo'
  if (value === 'prod' || value === 'production') return 'production'
  if (value === 'stage' || value === 'staging') return 'staging'
  if (value === 'preview' || value === 'test' || value === 'testing') return 'preview'
  if (value === 'local') return 'local'
  return 'development'
}

function getServerEnvironment(): DeploymentEnvironment {
  if (configuredEnvironment) return normalizeEnvironment(configuredEnvironment)
  return process.env.NODE_ENV === 'production' ? 'production' : 'development'
}

function getBrowserEnvironment(): DeploymentEnvironment {
  const serverRenderedEnvironment = document.documentElement.dataset.deploymentEnvironment
  if (serverRenderedEnvironment) return normalizeEnvironment(serverRenderedEnvironment)
  if (configuredEnvironment) return normalizeEnvironment(configuredEnvironment)
  if (['localhost', '127.0.0.1', '::1'].includes(window.location.hostname)) return 'local'
  return getServerEnvironment()
}

const subscribeToStaticEnvironment = () => () => undefined

const deploymentMetadata = {
  demo: {
    label: 'Demo',
    detail: 'Public demo workspace · private sessions expire automatically',
    tone: 'text-violet-600 dark:text-violet-400',
  },
  production: {
    label: 'Production',
    detail: 'Live workspace',
    tone: 'text-emerald-600 dark:text-emerald-400',
  },
  staging: {
    label: 'Staging',
    detail: 'Pre-production workspace',
    tone: 'text-amber-600 dark:text-amber-400',
  },
  preview: {
    label: 'Preview',
    detail: 'Temporary deployment',
    tone: 'text-violet-600 dark:text-violet-400',
  },
  development: {
    label: 'Development',
    detail: 'Development workspace',
    tone: 'text-sky-600 dark:text-sky-400',
  },
  local: {
    label: 'Local',
    detail: 'Local workspace',
    tone: 'text-sky-600 dark:text-sky-400',
  },
} satisfies Record<DeploymentEnvironment, { label: string; detail: string; tone: string }>

export function useDeploymentEnvironment() {
  const environment = useSyncExternalStore(
    subscribeToStaticEnvironment,
    getBrowserEnvironment,
    getServerEnvironment,
  )

  return { environment, ...deploymentMetadata[environment] }
}
