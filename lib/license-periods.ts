const LICENSE_TYPES = ['KEY', 'SUBSCRIPTION'] as const
const LICENSE_PERIODS = ['PERMANENT', 'MONTHLY', 'QUARTERLY', 'ANNUAL', 'CUSTOM'] as const

export type LicenseType = (typeof LICENSE_TYPES)[number]
export type LicensePeriod = (typeof LICENSE_PERIODS)[number]

export function parseOptionalDate(value?: string | null): Date | null {
  if (!value || !value.trim()) {
    return null
  }

  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export function calculateExpirationDate(period: LicensePeriod, startDate: Date | null, customDate?: Date | null) {
  if (period === 'PERMANENT') {
    return null
  }

  if (period === 'CUSTOM') {
    return customDate || null
  }

  if (!startDate) {
    return null
  }

  const expirationDate = new Date(startDate)
  if (period === 'MONTHLY') {
    expirationDate.setMonth(expirationDate.getMonth() + 1)
  } else if (period === 'QUARTERLY') {
    expirationDate.setMonth(expirationDate.getMonth() + 3)
  } else if (period === 'ANNUAL') {
    expirationDate.setFullYear(expirationDate.getFullYear() + 1)
  }

  return expirationDate
}

export function deriveLicenseStatus(expirationDate: Date | null, requestedStatus?: string | null) {
  if (requestedStatus === 'EXPIRED' || requestedStatus === 'RENEWAL_NEEDED') {
    return requestedStatus
  }

  if (expirationDate && expirationDate.getTime() < Date.now()) {
    return 'EXPIRED'
  }

  return 'ACTIVE'
}
