export type CategoryIconType = 'POOL' | 'CUSTOM_SVG'

export type CategoryIconPayload = {
  iconType?: CategoryIconType | string | null
  iconKey?: string | null
  iconSvg?: string | null
}

export type CategoryIconOption = {
  key: string
  label: string
}

export const CATEGORY_ICON_OPTIONS: CategoryIconOption[] = [
  { key: 'package', label: 'Package' },
  { key: 'laptop', label: 'Laptop' },
  { key: 'monitor', label: 'Monitor' },
  { key: 'phone', label: 'Mobile device' },
  { key: 'tablet', label: 'Tablet' },
  { key: 'desktop', label: 'Desktop workstation' },
  { key: 'keyboard', label: 'Keyboard' },
  { key: 'headset', label: 'Headset' },
  { key: 'webcam', label: 'Webcam' },
  { key: 'shield', label: 'Security' },
  { key: 'bag', label: 'Bag' },
  { key: 'battery', label: 'Battery' },
  { key: 'cable', label: 'Cable' },
  { key: 'tag', label: 'Label' },
  { key: 'printer', label: 'Printer' },
  { key: 'scanner', label: 'Scanner' },
  { key: 'camera', label: 'Camera' },
  { key: 'microphone', label: 'Microphone' },
  { key: 'speaker', label: 'Speaker / audio' },
  { key: 'mouse', label: 'Mouse' },
  { key: 'usb', label: 'USB device' },
  { key: 'router', label: 'Router' },
  { key: 'network', label: 'Network equipment' },
  { key: 'server', label: 'Server' },
  { key: 'wifi', label: 'Wireless' },
  { key: 'watch', label: 'Wearable' },
  { key: 'tool', label: 'Tools / maintenance' },
  { key: 'memory', label: 'Memory' },
  { key: 'cpu', label: 'CPU' },
  { key: 'storage', label: 'Storage' },
  { key: 'gpu', label: 'GPU' },
  { key: 'key', label: 'License key' },
  { key: 'users', label: 'Users' },
  { key: 'code', label: 'Development' },
  { key: 'paint', label: 'Design' },
  { key: 'cloud', label: 'Cloud' },
  { key: 'sparkle', label: 'AI' },
  { key: 'building', label: 'Office' },
  { key: 'power', label: 'Power' },
]

export const DEFAULT_CATEGORY_ICON_KEY = 'package'

const DEFAULT_CATEGORY_ICON_MAP: Record<string, string> = {
  laptops: 'laptop',
  laptop: 'laptop',
  workstations: 'cpu',
  workstation: 'cpu',
  monitors: 'monitor',
  monitor: 'monitor',
  phones: 'phone',
  phone: 'phone',
  tablets: 'tablet',
  tablet: 'tablet',
  'mobile devices': 'phone',
  mobile: 'phone',
  accessories: 'keyboard',
  accessory: 'keyboard',
  'meeting & print': 'printer',
  'scanners & printers': 'printer',
  'printers & scanners': 'printer',
  'audio / video': 'speaker',
  'audio/video': 'speaker',
  print: 'printer',
  printer: 'printer',
  'power & infrastructure': 'power',
  productivity: 'users',
  'productivity & office': 'users',
  'identity & security': 'shield',
  security: 'shield',
  development: 'code',
  'design & collaboration': 'paint',
  'ai & cloud': 'sparkle',
  cloud: 'cloud',
  'docking station': 'cable',
  dock: 'cable',
  headset: 'headset',
  webcam: 'webcam',
  'security key': 'shield',
  'laptop bag': 'bag',
  cables: 'cable',
  cable: 'cable',
  batteries: 'battery',
  battery: 'battery',
  'printer toner': 'printer',
  toner: 'printer',
  labels: 'tag',
  label: 'tag',
  peripherals: 'keyboard',
  ram: 'memory',
  memory: 'memory',
  storage: 'storage',
  gpu: 'gpu',
  psu: 'power',
}

export function defaultCategoryIconKey(name: string | null | undefined) {
  const normalized = (name || '').trim().toLowerCase()
  if (!normalized) return DEFAULT_CATEGORY_ICON_KEY
  return DEFAULT_CATEGORY_ICON_MAP[normalized] || DEFAULT_CATEGORY_ICON_KEY
}

export function normalizeCategoryIconPayload(input: CategoryIconPayload | null | undefined, fallbackName?: string | null) {
  const iconType = input?.iconType === 'CUSTOM_SVG' ? 'CUSTOM_SVG' : 'POOL'
  return {
    iconType,
    iconKey: iconType === 'POOL' ? (input?.iconKey || defaultCategoryIconKey(fallbackName)) : null,
    iconSvg: iconType === 'CUSTOM_SVG' ? (input?.iconSvg || null) : null,
  }
}
