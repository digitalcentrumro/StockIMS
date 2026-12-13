'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useToast } from '@/components/providers/toast-context'

const PREDEFINED_ROLES = [
  { name: 'Owner', description: 'Full platform and security administration.' },
  { name: 'Inventory Manager', description: 'Inventory operations without user, role, or platform ownership controls.' },
  { name: 'Help Desk', description: 'Day-to-day assignment, recovery, onboarding, and employee support.' },
  { name: 'Auditor', description: 'Read-only operational, report, audit, and export access.' },
  { name: 'User', description: 'Standard scoped workspace access.' },
]

interface RolesStepProps {
  data: {
    configured: boolean
  }
  onUpdate: (data: Partial<RolesStepProps['data']>) => void
  onNext: () => void
  onBack: () => void
}

export function RolesStep({ data, onUpdate, onNext, onBack }: RolesStepProps) {
  const toast = useToast()
  const [saving, setSaving] = useState(false)

  const handleSave = async () => {
    setSaving(true)
    try {
      const res = await fetch('/api/setup/roles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })

      if (res.ok) {
        onUpdate({ configured: true })
        toast.showSuccess('Successfully created all predefined roles')
        onNext()
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to create roles')
      }
    } catch (error) {
      console.error('Failed to create roles:', error)
      toast.showError('Failed to create roles')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h2 className="text-2xl font-bold">Roles Setup</h2>
        <p className="text-muted-foreground">
          The following predefined roles will be created automatically. These roles can be managed later.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Predefined Roles</CardTitle>
          <CardDescription>
            These roles will be created with default permissions
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {PREDEFINED_ROLES.map((role) => (
            <div key={role.name} className="py-2">
              <div className="font-semibold text-sm">{role.name}</div>
              <div className="text-xs text-muted-foreground">{role.description}</div>
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="flex items-center justify-between">
        <Button variant="outline" onClick={onBack}>
          Back
        </Button>
        <Button onClick={handleSave} disabled={saving}>
          {saving ? 'Creating...' : 'Create Roles & Continue'}
        </Button>
      </div>
    </div>
  )
}
