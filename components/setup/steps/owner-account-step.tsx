'use client'

import { useReducer } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useToast } from '@/components/providers/toast-context'
import { EnvelopeSimple, Eye, EyeSlash, Info, Lock, User } from '@phosphor-icons/react'
import { validatePassword } from '@/lib/password-policy'

const EyeOff = EyeSlash
const Mail = EnvelopeSimple

interface OwnerAccountStepProps {
  data: {
    type: 'local' | 'microsoft' | null
    username: string
    password: string
    name: string
    microsoftEmail: string | null
    configured: boolean
  }
  onUpdate: (data: Partial<OwnerAccountStepProps['data']>) => void
  onNext: () => void
  onBack: () => void
}

interface OwnerAccountLocalState {
  password: string
  confirmPassword: string
  showPassword: boolean
  showConfirmPassword: boolean
  saving: boolean
}

const initialOwnerAccountLocalState: OwnerAccountLocalState = {
  password: '',
  confirmPassword: '',
  showPassword: false,
  showConfirmPassword: false,
  saving: false,
}

function ownerAccountReducer(
  state: OwnerAccountLocalState,
  patch: Partial<OwnerAccountLocalState>,
): OwnerAccountLocalState {
  return { ...state, ...patch }
}

export function OwnerAccountStep({ data, onUpdate, onNext, onBack }: OwnerAccountStepProps) {
  const toast = useToast()
  const [localState, setLocalState] = useReducer(ownerAccountReducer, initialOwnerAccountLocalState)
  const {
    password,
    confirmPassword,
    showPassword,
    showConfirmPassword,
    saving,
  } = localState
  const { username, name } = data

  const handleLocalAccount = async () => {
    if (!username || !password || !name) {
      toast.showError('Please fill in all fields')
      return
    }

    // Validate password against policy
    const passwordValidation = validatePassword(password)
    if (!passwordValidation.valid) {
      toast.showError(passwordValidation.errors[0] || 'Password does not meet security requirements')
      return
    }

    if (password !== confirmPassword) {
      toast.showError('Passwords do not match')
      return
    }

    setLocalState({ saving: true })
    try {
      const res = await fetch('/api/setup/owner-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'local',
          username,
          password,
          name,
        }),
      })

      if (res.ok) {
        onUpdate({
          type: 'local',
          username,
          password,
          name,
          configured: true,
        })
        toast.showSuccess('Owner account created successfully')
        setLocalState({ password: '', confirmPassword: '' })
        onNext()
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to create owner account')
      }
    } catch (error) {
      console.error('Failed to create owner account:', error)
      toast.showError('Failed to create owner account')
    } finally {
      setLocalState({ saving: false })
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h2 className="text-2xl font-bold">Owner Account</h2>
        <p className="text-muted-foreground">
          Create the owner account with full access to the system. This is a required step.
        </p>
      </div>

      {/* Info about SSO */}
      <Card className="border-primary/20 bg-primary/5">
        <CardContent className="pt-6">
          <div className="flex items-start gap-3">
            <Info className="h-5 w-5 text-primary mt-0.5 flex-shrink-0" />
            <div className="space-y-2">
              <p className="text-sm font-medium">About Microsoft SSO</p>
              <p className="text-sm text-muted-foreground">
                Microsoft SSO (Single Sign-On) can only be configured after the setup wizard is completed. 
                For now, you must create a local owner account. Once setup is complete, you can:
              </p>
              <ul className="text-sm text-muted-foreground list-disc list-inside space-y-1 ml-2">
                <li>Configure Microsoft Entra SSO in the deployment environment, then restart the application</li>
                <li>Log in with Microsoft using your configured account</li>
                <li>Assign the Owner role to a Microsoft account from the Users page</li>
              </ul>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Create Local Owner Account</CardTitle>
          <CardDescription>
            Enter the details for your owner account
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* react-doctor-disable-next-line react-doctor/no-prevent-default -- Setup wizard account creation is controlled by client step state and validation. */}
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault()
              if (!saving) {
                handleLocalAccount()
              }
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="name">Full Name</Label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  id="name"
                  type="text"
                  value={name}
                  onChange={(e) => onUpdate({ name: e.target.value })}
                  placeholder="Enter your full name"
                  className="pl-9"
                  required
                  autoComplete="name"
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="username">Username</Label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  id="username"
                  type="text"
                  value={username}
                  onChange={(e) => onUpdate({ username: e.target.value })}
                  placeholder="Enter username"
                  className="pl-9"
                  required
                  autoComplete="username"
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setLocalState({ password: e.target.value })}
                  placeholder="Enter password (min 8 chars, uppercase, lowercase, number)"
                  className="pl-9 pr-11"
                  required
                  minLength={8}
                  autoComplete="new-password"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute right-1 top-1/2 h-8 w-8 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  onClick={() => setLocalState({ showPassword: !showPassword })}
                  aria-label={showPassword ? 'Hide password' : 'Reveal password'}
                  aria-pressed={showPassword}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirm-password">Confirm Password</Label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  id="confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setLocalState({ confirmPassword: e.target.value })}
                  placeholder="Confirm password"
                  className="pl-9 pr-11"
                  required
                  minLength={8}
                  autoComplete="new-password"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute right-1 top-1/2 h-8 w-8 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  onClick={() => setLocalState({ showConfirmPassword: !showConfirmPassword })}
                  aria-label={showConfirmPassword ? 'Hide password' : 'Reveal password'}
                  aria-pressed={showConfirmPassword}
                >
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
              </div>
            </div>
          </form>
        </CardContent>
      </Card>

      <div className="flex items-center justify-between">
        <Button variant="outline" onClick={onBack}>
          Back
        </Button>
        <Button
          type="button"
          onClick={handleLocalAccount}
          disabled={saving || !username || !password || !name || password !== confirmPassword}
        >
          {saving ? 'Creating...' : 'Create Account & Continue'}
        </Button>
      </div>
    </div>
  )
}
