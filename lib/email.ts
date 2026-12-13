import nodemailer from 'nodemailer'
import { prisma } from '@/lib/prisma'
import { decryptSecret } from '@/lib/integration-secrets'

export interface SmtpConfig {
  host: string
  port: number
  secure: boolean
  username?: string
  password?: string
  from: string
  replyTo?: string
}

export interface TransactionalEmailInput {
  to: string
  subject: string
  html: string
  text: string
  tags?: Array<{ name: string; value: string }>
}

export interface TransactionalEmailResult {
  configured: boolean
  success: boolean
  provider: 'smtp'
  id?: string
  actionRequired?: string
  error?: string
  errorCode?: 'CONNECTION_TIMEOUT' | 'DNS' | 'AUTHENTICATION' | 'TLS' | 'CONNECTION' | 'DELIVERY'
}

function describeSmtpError(error: unknown, config: SmtpConfig) {
  const smtpError = error as Error & { code?: string; responseCode?: number; command?: string }
  const code = String(smtpError?.code || '').toUpperCase()
  const message = String(smtpError?.message || '')
  const normalized = message.toLowerCase()

  if (code === 'ETIMEDOUT' || normalized.includes('timeout')) {
    return {
      errorCode: 'CONNECTION_TIMEOUT' as const,
      error: `Could not reach the SMTP server on ${config.host}:${config.port} before the connection timed out. Your hosting provider or network firewall may block outbound SMTP ports. Try the provider's alternative SMTP port, ask the host to enable outbound SMTP, upgrade the hosting plan if SMTP is restricted, or use a transactional email service with an HTTPS API such as Resend, SendGrid, Mailgun, or Postmark.`,
    }
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
    return {
      errorCode: 'DNS' as const,
      error: `The SMTP hostname ${config.host} could not be resolved. Verify the host name with the email provider and check the hosting environment's DNS access.`,
    }
  }
  if (code === 'EAUTH' || smtpError?.responseCode === 535 || normalized.includes('authentication')) {
    return {
      errorCode: 'AUTHENTICATION' as const,
      error: 'The SMTP server rejected authentication. Verify the full mailbox username, password or app password, and confirm that SMTP access is enabled for this mailbox.',
    }
  }
  if (code === 'ESOCKET' && (normalized.includes('certificate') || normalized.includes('ssl') || normalized.includes('tls'))) {
    return {
      errorCode: 'TLS' as const,
      error: `The secure SMTP connection could not be established. Confirm that port ${config.port} matches the TLS/SSL setting: port 465 normally uses direct SSL, while port 587 normally uses STARTTLS. Also verify the provider's certificate requirements.`,
    }
  }
  if (code === 'ECONNREFUSED' || code === 'ECONNRESET' || code === 'ECONNECTION' || code === 'ESOCKET') {
    return {
      errorCode: 'CONNECTION' as const,
      error: `The SMTP connection to ${config.host}:${config.port} was refused or interrupted. Check the host and port, then confirm that the hosting provider permits outbound SMTP traffic. You can also try the email provider's alternative port or an HTTPS transactional email service.`,
    }
  }
  return {
    errorCode: 'DELIVERY' as const,
    error: message || 'SMTP delivery failed. Check the SMTP provider logs and mailbox sending permissions.',
  }
}

const HEADER_LINE_BREAK_PATTERN = /[\r\n]/

function assertNoHeaderInjection(label: string, value: string | null | undefined) {
  if (value && HEADER_LINE_BREAK_PATTERN.test(value)) {
    throw new Error(`${label} cannot contain line breaks.`)
  }
}

function assertSafeSmtpConfig(config: SmtpConfig) {
  assertNoHeaderInjection('SMTP host', config.host)
  assertNoHeaderInjection('SMTP username', config.username)
  assertNoHeaderInjection('Email from address', config.from)
  assertNoHeaderInjection('Email reply-to address', config.replyTo)
}

function buildSafeTagHeader(tags: TransactionalEmailInput['tags']) {
  if (!tags?.length) return undefined
  for (const tag of tags) {
    assertNoHeaderInjection('Email tag name', tag.name)
    assertNoHeaderInjection('Email tag value', tag.value)
  }
  return tags.map((tag) => `${tag.name}:${tag.value}`).join(',')
}

function parseConfig(raw: string | null | undefined): SmtpConfig | null {
  if (!raw) return null
  let parsed: Partial<SmtpConfig>
  try {
    parsed = JSON.parse(raw) as Partial<SmtpConfig>
  } catch {
    return null
  }

  if (!parsed.host || !parsed.port || !parsed.from) return null
  return {
    host: parsed.host,
    port: Number(parsed.port),
    secure: Boolean(parsed.secure),
    username: parsed.username || undefined,
    password: parsed.password ? decryptSecret(parsed.password) : undefined,
    from: parsed.from,
    replyTo: parsed.replyTo || undefined,
  }
}

export async function getSmtpConfig(): Promise<SmtpConfig | null> {
  const integration = await prisma.integration.findUnique({
    where: { name: 'email_smtp' },
  })

  if (integration?.enabled) {
    return parseConfig(integration.config)
  }

  if (process.env.STOCKIMS_SMTP_HOST && process.env.STOCKIMS_EMAIL_FROM) {
    return {
      host: process.env.STOCKIMS_SMTP_HOST,
      port: Number(process.env.STOCKIMS_SMTP_PORT || '587'),
      secure: process.env.STOCKIMS_SMTP_SECURE === 'true',
      username: process.env.STOCKIMS_SMTP_USERNAME || undefined,
      password: process.env.STOCKIMS_SMTP_PASSWORD || undefined,
      from: process.env.STOCKIMS_EMAIL_FROM,
      replyTo: process.env.STOCKIMS_EMAIL_REPLY_TO || undefined,
    }
  }

  return null
}

export async function sendTransactionalEmail(input: TransactionalEmailInput): Promise<TransactionalEmailResult> {
  const config = await getSmtpConfig()

  if (!config) {
    return {
      configured: false,
      success: false,
      provider: 'smtp',
      actionRequired: 'Configure SMTP in Manage > Integrations > Email / SMTP before transactional email can be delivered.',
    }
  }

  try {
    assertSafeSmtpConfig(config)
    assertNoHeaderInjection('Email recipient', input.to)
    assertNoHeaderInjection('Email subject', input.subject)
    const tagHeader = buildSafeTagHeader(input.tags)

    const transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: config.username
        ? {
            user: config.username,
            pass: config.password || '',
          }
        : undefined,
      // Timeouts are transport options; nodemailer ignores them on sendMail().
      connectionTimeout: 12_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    })

    const result = await transporter.sendMail({
      from: config.from,
      to: input.to,
      subject: input.subject,
      html: input.html,
      text: input.text,
      replyTo: config.replyTo,
      disableFileAccess: true,
      disableUrlAccess: true,
      headers: tagHeader
        ? {
            'X-StockIMS-Tags': tagHeader,
          }
        : undefined,
    })

    return {
      configured: true,
      success: true,
      provider: 'smtp',
      id: String(result.messageId || ''),
    }
  } catch (error) {
    const failure = describeSmtpError(error, config)
    return {
      configured: true,
      success: false,
      provider: 'smtp',
      ...failure,
    }
  }
}

export function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

