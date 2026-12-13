export function normalizeOptionalNullableText(value: unknown) {
  if (value === undefined) return undefined
  if (value === null || value === '') return null
  return value
}
