export const NETWORKING_FIELD_KEYS = [
  'ipAddress',
  'macAddress',
  'model',
  'serialNumber',
  'room',
  'rack',
  'port',
  'status',
  'notes',
] as const

export type NetworkingFieldKey = (typeof NETWORKING_FIELD_KEYS)[number]
export type NetworkingFieldSettings = Record<NetworkingFieldKey, boolean>

export const DEFAULT_NETWORKING_FIELD_SETTINGS: NetworkingFieldSettings = {
  ipAddress: true,
  macAddress: true,
  model: true,
  serialNumber: true,
  room: false,
  rack: false,
  port: false,
  status: true,
  notes: true,
}

export function normalizeNetworkingFieldSettings(value: unknown): NetworkingFieldSettings {
  const input = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
  return Object.fromEntries(
    NETWORKING_FIELD_KEYS.map((key) => [
      key,
      typeof input[key] === 'boolean' ? input[key] : DEFAULT_NETWORKING_FIELD_SETTINGS[key],
    ]),
  ) as NetworkingFieldSettings
}
