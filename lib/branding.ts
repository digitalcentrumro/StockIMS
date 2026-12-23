export const BRANDING_INTEGRATION_NAME = 'workspace_branding'

export interface BrandingSettings {
  workspaceName: string
  websiteUrl: string
  applicationDescription: string
  logoUrl: string
  configured: boolean
}

export const DEFAULT_BRANDING_SETTINGS: BrandingSettings = {
  workspaceName: 'StockIMS',
  websiteUrl: 'https://github.com/digitalcentrumro/StockIMS',
  applicationDescription: 'IT Operations Management Software',
  logoUrl: '',
  configured: false,
}

export function normalizeBrandingSettings(input: Partial<BrandingSettings> | null | undefined): BrandingSettings {
  const settings = input || {}
  const workspaceName = normalizeText(settings.workspaceName) || DEFAULT_BRANDING_SETTINGS.workspaceName
  const websiteUrl = normalizeUrl(settings.websiteUrl) || DEFAULT_BRANDING_SETTINGS.websiteUrl
  const applicationDescription = normalizeText(settings.applicationDescription) || DEFAULT_BRANDING_SETTINGS.applicationDescription
  const logoUrl = normalizeUrl(settings.logoUrl)

  return {
    workspaceName,
    websiteUrl,
    applicationDescription,
    logoUrl,
    configured: Boolean(settings.configured || workspaceName || websiteUrl || logoUrl),
  }
}

function normalizeText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function normalizeUrl(value: unknown): string {
  const text = normalizeText(value)
  if (!text) {
    return ''
  }
  if (
    text.startsWith('https://') ||
    text.startsWith('http://') ||
    text.startsWith('/') ||
    /^data:image\/(?:png|jpe?g|gif|webp|svg\+xml);base64,/i.test(text)
  ) {
    return text
  }
  return ''
}
