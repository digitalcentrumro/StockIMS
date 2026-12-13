// Avatar values come from user uploads (storage keys), bundled assets, or the
// identity provider's `picture` claim. Only same-origin paths and HTTPS URLs on
// Microsoft identity hosts are ever redirected to or rendered, so a stored value
// can never send a browser to an arbitrary external site.

const TRUSTED_EXTERNAL_AVATAR_HOST_SUFFIXES = [
  'graph.microsoft.com',
  'microsoft.com',
  'microsoftonline.com',
  'sharepoint.com',
  'office.com',
  'office365.com',
  'live.com',
]

export function getTrustedExternalAvatarUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null

  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return null
  }

  if (url.protocol !== 'https:' || url.username || url.password) return null

  const host = url.hostname.toLowerCase()
  const trusted = TRUSTED_EXTERNAL_AVATAR_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`)
  )
  return trusted ? url.toString() : null
}

/**
 * Returns a root-relative same-origin path for `/...` and `public/...` avatar
 * values, or null when the value could resolve to another origin
 * (for example `//evil.example` or `/\evil.example`).
 */
export function getSafeLocalAvatarPath(value: string): string | null {
  const path = value.startsWith('public/') ? `/${value.slice('public/'.length)}` : value
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\')) return null
  return path
}

export function isExternalAvatarValue(value: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('//')
}
