/**
 * Environment variable validation
 * Validates all required environment variables at startup
 */

export function validateEnvironmentVariables() {
  const errors: string[] = []
  const warnings: string[] = []
  const placeholderPattern = /(replace[-_ ]?with|change[-_ ]?me|your[-_ ]?(secret|password|token)|example[-_ ]?(secret|password|token))/i

  // Required environment variables
  const required: Record<string, { name: string; minLength?: number; pattern?: RegExp }> = {
    NEXTAUTH_SECRET: {
      name: 'NEXTAUTH_SECRET',
      minLength: 32,
    },
    DATABASE_URL: {
      name: 'DATABASE_URL',
      pattern: /^postgres(?:ql)?:\/\//,
    },
    STOCKIMS_BOOTSTRAP_TOKEN: {
      name: 'STOCKIMS_BOOTSTRAP_TOKEN',
      minLength: 32,
    },
    STOCKIMS_INTEGRATION_SECRET: {
      name: 'STOCKIMS_INTEGRATION_SECRET',
      minLength: 32,
    },
  }

  // Check required variables
  for (const [key, config] of Object.entries(required)) {
    const value = process.env[key]

    if (!value) {
      errors.push(`${config.name} is required but not set`)
      continue
    }

    if (config.minLength && value.length < config.minLength) {
      errors.push(
        `${config.name} must be at least ${config.minLength} characters long (currently ${value.length})`
      )
    }

    if (config.pattern && !config.pattern.test(value)) {
      errors.push(`${config.name} does not match required pattern`)
    }

    if (placeholderPattern.test(value)) {
      errors.push(`${config.name} still contains a placeholder value`)
    }
  }

  const primarySecrets = [
    process.env.NEXTAUTH_SECRET,
    process.env.STOCKIMS_BOOTSTRAP_TOKEN,
    process.env.STOCKIMS_INTEGRATION_SECRET,
  ].filter((value): value is string => Boolean(value))
  if (new Set(primarySecrets).size !== primarySecrets.length) {
    errors.push('NEXTAUTH_SECRET, STOCKIMS_BOOTSTRAP_TOKEN, and STOCKIMS_INTEGRATION_SECRET must be distinct')
  }

  for (const key of ['NEXTAUTH_URL', 'STOCKIMS_APP_URL'] as const) {
    const value = process.env[key]
    if (!value) continue
    try {
      const url = new URL(value)
      const loopback = ['localhost', '127.0.0.1', '::1'].includes(url.hostname)
      if (process.env.NODE_ENV === 'production' && url.protocol !== 'https:' && !loopback) {
        errors.push(`${key} must use HTTPS in production`)
      }
    } catch {
      errors.push(`${key} must be a valid absolute URL`)
    }
  }

  // Warnings for production
  if (process.env.NODE_ENV === 'production') {
    if (!process.env.NEXTAUTH_SECRET || process.env.NEXTAUTH_SECRET.length < 32) {
      warnings.push('NEXTAUTH_SECRET should be at least 32 characters in production')
    }

    if (process.env.DATABASE_URL && !process.env.DATABASE_URL.startsWith('postgres')) {
      warnings.push('StockIMS supports PostgreSQL only. DATABASE_URL must start with postgresql:// or postgres://')
    }

  }

  if (process.env.STOCKIMS_INTEGRATION_SECRET && process.env.STOCKIMS_INTEGRATION_SECRET.length < 32) {
    errors.push('STOCKIMS_INTEGRATION_SECRET must be at least 32 characters long when set')
  }

  if (process.env.STOCKIMS_ENCRYPTION_KEY && process.env.STOCKIMS_ENCRYPTION_KEY.length < 32) {
    errors.push('STOCKIMS_ENCRYPTION_KEY must be at least 32 characters long when set')
  }

  if (process.env.BACKUP_ENCRYPTION_KEY && !/^[a-fA-F0-9]{64}$/.test(process.env.BACKUP_ENCRYPTION_KEY)) {
    errors.push('BACKUP_ENCRYPTION_KEY must be exactly 64 hexadecimal characters when set')
  }

  if (process.env.STOCKIMS_BACKUP_TOKEN && process.env.STOCKIMS_BACKUP_TOKEN.length < 32) {
    errors.push('STOCKIMS_BACKUP_TOKEN must be at least 32 characters long when set')
  }

  if (process.env.STOCKIMS_STORAGE_DRIVER !== 'local' && !process.env.STOCKIMS_STORAGE_BUCKET && !process.env.AWS_S3_BUCKET && !process.env.RAILWAY_BUCKET_NAME && !process.env.BUCKET) {
    warnings.push('S3-compatible storage is not configured. Set STOCKIMS_STORAGE_BUCKET or a supported bucket alias before using uploads.')
  }

  if (process.env.AZURE_AD_CLIENT_ID || process.env.AZURE_AD_CLIENT_SECRET || process.env.AZURE_AD_TENANT_ID) {
    if (!process.env.AZURE_AD_CLIENT_ID || !process.env.AZURE_AD_CLIENT_SECRET || !process.env.AZURE_AD_TENANT_ID) {
      errors.push('AZURE_AD_CLIENT_ID, AZURE_AD_CLIENT_SECRET, and AZURE_AD_TENANT_ID must all be configured when Microsoft SSO is enabled')
    }
  }

  if (process.env.AZURE_AD_CLIENT_ID && process.env.AZURE_AD_ALLOW_JIT_PROVISIONING !== 'false') {
    warnings.push('Azure AD JIT provisioning is enabled by default. Restrict access through Entra Enterprise Application assignments when required.')
  }

  if (process.env.STOCKIMS_DEMO_MODE === 'true') {
    const demoUsername = process.env.STOCKIMS_DEMO_USERNAME
    const demoPassword = process.env.STOCKIMS_DEMO_PASSWORD
    if (!demoUsername) errors.push('STOCKIMS_DEMO_USERNAME is required when STOCKIMS_DEMO_MODE=true')
    if (!demoPassword || demoPassword.length < 14) errors.push('STOCKIMS_DEMO_PASSWORD must be at least 14 characters when STOCKIMS_DEMO_MODE=true')
    if (process.env.ENTERPRISE_QA_TARGET !== 'isolated-demo') errors.push('ENTERPRISE_QA_TARGET must be isolated-demo when STOCKIMS_DEMO_MODE=true')
    if (process.env.ENTERPRISE_QA_ACCOUNT_PASSWORD && demoPassword !== process.env.ENTERPRISE_QA_ACCOUNT_PASSWORD) {
      errors.push('STOCKIMS_DEMO_PASSWORD and ENTERPRISE_QA_ACCOUNT_PASSWORD must match in demo mode')
    }
    if (process.env.STOCKIMS_DEMO_SESSION_OVERLAY === 'true') {
      const ttl = Number.parseInt(process.env.STOCKIMS_DEMO_SESSION_TTL_MINUTES || '60', 10)
      if (!Number.isFinite(ttl) || ttl < 15 || ttl > 1440) {
        errors.push('STOCKIMS_DEMO_SESSION_TTL_MINUTES must be between 15 and 1440 when session overlays are enabled')
      }
    }
  }

  // Throw if there are errors
  if (errors.length > 0) {
    throw new Error(
      `Environment validation failed:\n${errors.map((e) => `  - ${e}`).join('\n')}`
    )
  }

  // Log warnings
  if (warnings.length > 0) {
    console.warn('Environment validation warnings:')
    warnings.forEach((w) => console.warn(`  - ${w}`))
  }

  console.log('✓ Environment variables validated successfully')
}
