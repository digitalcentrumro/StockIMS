'use client'

import { LicenseKeyViewButton } from '@/components/history/equipment-identity-tooltip'

export function RevealValue({ value, emptyLabel = 'Seat license', concealedLabel = 'Reveal' }: { value?: string | null; emptyLabel?: string; concealedLabel?: string }) {
  void concealedLabel
  return <LicenseKeyViewButton value={value} emptyLabel={emptyLabel} />
}
