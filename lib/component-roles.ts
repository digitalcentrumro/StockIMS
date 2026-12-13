export const COMPONENT_ROLES = [
  'CPU',
  'MOTHERBOARD',
  'RAM',
  'STORAGE',
  'GPU',
  'PSU',
  'COOLER',
  'CASE',
] as const

export type ComponentRole = (typeof COMPONENT_ROLES)[number]

export const COMPONENT_ROLE_LABELS: Record<ComponentRole, string> = {
  CPU: 'CPU',
  MOTHERBOARD: 'Motherboard',
  RAM: 'RAM',
  STORAGE: 'Storage',
  GPU: 'GPU',
  PSU: 'Power Supply',
  COOLER: 'Cooler',
  CASE: 'Case',
}

export const REQUIRED_PC_BUILD_ROLES: ComponentRole[] = ['CPU', 'MOTHERBOARD', 'RAM', 'STORAGE', 'PSU']
export const MULTI_COMPONENT_ROLES = new Set<ComponentRole>(['RAM', 'STORAGE'])

export function isComponentRole(value: string | null | undefined): value is ComponentRole {
  return Boolean(value && COMPONENT_ROLES.includes(value as ComponentRole))
}

export function inferComponentRole(...values: Array<string | null | undefined>): ComponentRole | null {
  const value = values.filter(Boolean).join(' ').toLowerCase()
  if (/motherboard|mainboard|\bboard\b|\bb[0-9]{3}\b|\bz[0-9]{3}\b|\bx[0-9]{3}\b/.test(value)) return 'MOTHERBOARD'
  if (/processor|\bcpu\b|\bcore i[3579]\b|\bryzen\b|\bxeon\b/.test(value)) return 'CPU'
  if (/memory|\bram\b|\bddr[345]\b|dimm/.test(value)) return 'RAM'
  if (/storage|\bssd\b|\bnvme\b|hard drive|\bhdd\b/.test(value)) return 'STORAGE'
  if (/graphics|\bgpu\b|geforce|radeon|quadro|arc graphics/.test(value)) return 'GPU'
  if (/power supply|\bpsu\b|supernova|toughpower|straight power|focus gx|rm[0-9]{3}|sf750|[0-9]{3,4}\s*w\b|80 plus|fully modular/.test(value)) return 'PSU'
  if (/\bfan\b|nf-a[0-9]/.test(value)) return null
  if (/cooler|heatsink|aio|noctua|kraken|dark rock|liquid freezer/.test(value)) return 'COOLER'
  if (/\bcase\b|chassis|tower enclosure/.test(value)) return 'CASE'
  return null
}

export function componentRoleLabel(role: string | null | undefined) {
  return isComponentRole(role) ? COMPONENT_ROLE_LABELS[role] : 'Unclassified'
}
