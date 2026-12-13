interface LicenseExpiryInput {
  status?: string | null
  expirationDate?: string | Date | null
}

interface LicenseStockInput extends LicenseExpiryInput {
  assignedEmployees?: Array<unknown> | null
}

export function isLicenseExpired(
  license: LicenseExpiryInput,
  currentTime = Date.now()
) {
  if (license.status === 'EXPIRED') {
    return true
  }

  if (!license.expirationDate) {
    return false
  }

  const expirationTime = new Date(license.expirationDate).getTime()
  return Number.isFinite(expirationTime) && expirationTime < currentTime
}

export function isLicenseInStock(
  license: LicenseStockInput,
  currentTime = Date.now()
) {
  return (license.assignedEmployees?.length || 0) === 0 && !isLicenseExpired(license, currentTime)
}

export function isLicenseAssignable(
  license: LicenseStockInput,
  currentTime = Date.now()
) {
  return isLicenseInStock(license, currentTime)
}
