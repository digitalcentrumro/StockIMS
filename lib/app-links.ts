import { headers } from 'next/headers'

export interface StockIMSReference {
  label: string
  href: string
  entity?: string
  entityId?: string
}

export function equipmentHref(input: { id?: string; assetTag?: string | null }) {
  if (input.assetTag) return `/inventory/equipment?assetTag=${encodeURIComponent(input.assetTag)}&panel=detail`
  return input.id ? `/inventory/equipment?equipmentId=${encodeURIComponent(input.id)}&panel=detail` : '/inventory/equipment'
}

export function employeeHref(employeeId: string) {
  return `/employees/${encodeURIComponent(employeeId)}`
}

export function licenseHref(licenseId?: string) {
  return licenseId ? `/inventory/licenses?licenseId=${encodeURIComponent(licenseId)}` : '/inventory/licenses'
}

export function accessoryHref(input: { assetTag?: string | null; serialNumber?: string | null; name?: string | null }) {
  const search = input.assetTag || input.serialNumber || input.name
  return search ? `/inventory/accessories?search=${encodeURIComponent(search)}` : '/inventory/accessories'
}

export function componentHref(input: { assetTag?: string | null; serialNumber?: string | null; name?: string | null }) {
  const search = input.assetTag || input.serialNumber || input.name
  return search ? `/inventory/components?search=${encodeURIComponent(search)}` : '/inventory/components'
}

export function consumableHref(input: { assetTag?: string | null; name?: string | null }) {
  const search = input.assetTag || input.name
  return search ? `/inventory/consumables?search=${encodeURIComponent(search)}` : '/inventory/consumables'
}

export async function getRequestOrigin() {
  const headerList = await headers()
  const protocol = headerList.get('x-forwarded-proto') || 'http'
  const host = headerList.get('x-forwarded-host') || headerList.get('host')
  return host ? `${protocol}://${host}` : null
}

export async function getAbsoluteAppUrl(path = '/') {
  const configured = process.env.STOCKIMS_APP_URL || process.env.NEXTAUTH_URL
  const origin = configured || await getRequestOrigin() || 'http://localhost:3000'
  return new URL(path, origin).toString()
}

