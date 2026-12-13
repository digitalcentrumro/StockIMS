'use client'

import { useState, useEffect } from 'react'
import { signIn } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useTheme } from 'next-themes'
import { useQuery } from '@tanstack/react-query'
import Image from 'next/image'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Cpu, Database, Eye, EyeSlash, HardDrive, HardDrives, Network, Pulse, WarningCircle } from '@phosphor-icons/react'
import { cn } from '@/lib/utils'
import {
  DEFAULT_BRANDING_SETTINGS,
  normalizeBrandingSettings,
  type BrandingSettings,
} from '@/lib/branding'
import { getSafeSessionReturnPath } from '@/lib/session-expiry'

const Activity = Pulse
const AlertTriangle = WarningCircle
const EyeOff = EyeSlash
const Server = HardDrives

const animatedMessages = [
  "Let me update some data until you log in...",
  "Loading network equipment...",
  "Syncing inventory data...",
  "Preparing your dashboard...",
  "Loading equipment records...",
  "Counting all the things...",
  "Almost there, just a sec...",
  "Organizing your workspace...",
  "Fetching the latest updates...",
  "Setting up your view...",
  "Just warming up the servers...",
  "Compiling your inventory...",
]

const lightThemes = ['cool-mist', 'light']
const darkThemes = ['charcoal', 'dark', 'system']

type DemoConfig = {
  enabled: boolean
  username?: string
  password?: string
  resetMinutes?: number
  sessionOverlay?: boolean
  sessionTtlMinutes?: number
}

function useLoginPageContent(demoConfig: DemoConfig) {
  const router = useRouter()
  const { theme } = useTheme()
  const { data: brandingSettings = DEFAULT_BRANDING_SETTINGS } = useQuery<BrandingSettings>({
    queryKey: ['branding-settings'],
    queryFn: async () => {
      const response = await fetch('/api/branding', { cache: 'no-store' })
      if (!response.ok) {
        return DEFAULT_BRANDING_SETTINGS
      }
      const data = await response.json()
      return normalizeBrandingSettings(data.settings)
    },
    retry: false,
  })
  const [mounted, setMounted] = useState(false)
  const [username, setUsername] = useState(demoConfig.enabled ? demoConfig.username || 'Demo' : '')
  const [password, setPassword] = useState(demoConfig.enabled ? demoConfig.password || '' : '')
  const [otp, setOtp] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [currentMessage, setCurrentMessage] = useState(0)
  const [showSetupDialog, setShowSetupDialog] = useState(false)
  const [checkingSetup, setCheckingSetup] = useState(false)
  const [returnTo, setReturnTo] = useState('/dashboard')

  // react-doctor-disable-next-line react-doctor/no-cascading-set-state -- This effect consumes an auth error callback once and updates the matching local error/dialog state.
  useEffect(() => {
    setMounted(true)
    
    // Check for error in URL (from Azure AD redirect)
    const newUrl = new URL(window.location.href)
    const urlError = newUrl.searchParams.get('error')
    const logoutReason = newUrl.searchParams.get('reason')
    setReturnTo(getSafeSessionReturnPath(newUrl.searchParams.get('returnTo')))

    if (logoutReason === 'inactive') {
      setError('Your session expired after 30 minutes of inactivity. Please sign in again to continue.')
    } else if (logoutReason === 'expired') {
      setError('Your session ended. Please sign in again to continue securely.')
    }

    if (urlError) {
      // Check if this is a setup-related error
      if (urlError === 'SetupNotComplete' || urlError.includes('setup')) {
        setShowSetupDialog(true)
      } else {
        let errorMessage = 'Login failed'
        
        if (urlError === 'AccessDenied') {
          errorMessage = 'Access denied. This could mean:\n' +
            '• Azure AD app registration is not properly configured\n' +
            '• Redirect URI is not registered in Azure AD\n' +
            '• Your Microsoft account does not have permission to access this app\n' +
            '• Please check your Azure AD environment variables (AZURE_AD_CLIENT_ID, AZURE_AD_CLIENT_SECRET, AZURE_AD_TENANT_ID)'
        } else if (urlError === 'Configuration') {
          errorMessage = 'Azure AD is not properly configured. Please check your environment variables.'
        } else {
          errorMessage = `Login failed: ${urlError}`
        }
        
        setError(errorMessage)
      }
      
      // Clean up URL by removing error parameter
      newUrl.searchParams.delete('error')
    }

    if (logoutReason) newUrl.searchParams.delete('reason')
    if (urlError || logoutReason) {
      // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- This only removes consumed query parameters after rendering the matching message.
      router.replace(newUrl.pathname + newUrl.search)
    }
  }, [router])

  // react-doctor-disable-next-line react-doctor/no-fetch-in-effect react-doctor/nextjs-no-client-fetch-for-server-data -- Direct /login visits need a client-side setup guard because this page is still a client auth surface.
  useEffect(() => {
    if (demoConfig.enabled) return
    const checkSetupStatus = async () => {
      setCheckingSetup(true)
      try {
        const setupRes = await fetch('/api/setup/status', {
          cache: 'no-store',
          headers: {
            'Cache-Control': 'no-cache',
          },
        })
        if (setupRes.ok) {
          const setupData = await setupRes.json()
          if (setupData.setupNeeded === true) {
            // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- Direct /login access is redirected after checking setup status from the existing client login surface.
            router.replace('/setup')
            return
          }
        }
      } catch (error) {
        console.error('Error checking setup status:', error)
      } finally {
        setCheckingSetup(false)
      }
    }

    checkSetupStatus()
  }, [demoConfig.enabled, router])

  // Cycle through messages
  useEffect(() => {
    const interval = setInterval(() => {
      setCurrentMessage((prev) => (prev + 1) % animatedMessages.length)
    }, 3000)
    return () => clearInterval(interval)
  }, [])

  // Get theme immediately to prevent flash - default to charcoal (dark-first app shell)
  const resolvedTheme = theme || 'charcoal'
  
  // Determine if current theme is light or dark (use resolved theme to prevent flash)
  const isLightTheme = lightThemes.includes(resolvedTheme)
  const isDarkTheme = darkThemes.includes(resolvedTheme)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)

    try {
      // Check setup status before attempting login
      // Only show setup dialog if no users with full access exist
      const setupRes = await fetch('/api/setup/status', {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache',
        },
      })
      if (setupRes.ok) {
        const setupData = await setupRes.json()
        // Only show setup dialog if setup is actually needed (no full access users)
        if (setupData.setupNeeded === true) {
          setShowSetupDialog(true)
          setLoading(false)
          return
        }
      }

      const result = await signIn('credentials', {
        username,
        password,
        otp,
        redirect: false,
      })

      if (result?.error) {
        // Check if error is due to setup not being complete
        if (result.error === 'SetupNotComplete' || result.error.includes('setup')) {
          setShowSetupDialog(true)
        } else {
          setError('Invalid username or password')
        }
      } else {
        router.replace(returnTo)
        router.refresh()
      }
    } catch (err) {
      setError('An error occurred. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const handleMicrosoftLogin = async () => {
    // Check setup status before attempting Microsoft login
    // Only show setup dialog if no users with full access exist
    try {
      const setupRes = await fetch('/api/setup/status', {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache',
        },
      })
      if (setupRes.ok) {
        const setupData = await setupRes.json()
        // Only show setup dialog if setup is actually needed (no full access users)
        if (setupData.setupNeeded === true) {
          setShowSetupDialog(true)
          return
        }
      }
    } catch (error) {
      console.error('Error checking setup status:', error)
    }

    // Proceed with Microsoft login
    signIn('azure-ad', { callbackUrl: returnTo })
  }


  if (!mounted || checkingSetup) {
    return (
      <div className="relative min-h-screen flex items-center justify-center p-4 overflow-hidden bg-background">
        <div className="text-center text-muted-foreground">
          <Activity className="h-8 w-8 mx-auto mb-2 animate-pulse" />
          <p className="text-sm">Checking setup status...</p>
        </div>
      </div>
    )
  }

  return (
    <>
      <Dialog open={showSetupDialog} onOpenChange={setShowSetupDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-3 mb-2">
              <div className="p-2 rounded-full bg-destructive/10">
                <AlertTriangle className="h-6 w-6 text-destructive" />
              </div>
              <DialogTitle className="text-xl">Setup Required</DialogTitle>
            </div>
            <DialogDescription className="text-left space-y-3 pt-2">
              <p className="text-sm text-muted-foreground">
                This application has not been configured yet. You must complete the setup wizard before you can log in with either a local account or a Microsoft account.
              </p>
              <p className="text-sm font-medium text-destructive">
                Please complete the setup wizard to continue.
              </p>
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center justify-end gap-3 mt-6">
            <Button
              variant="outline"
              onClick={() => setShowSetupDialog(false)}
            >
              Cancel
            </Button>
            <Button
              onClick={() => {
                setShowSetupDialog(false)
                router.push('/setup')
              }}
            >
              Go to Setup Wizard
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background p-4">
      <div className="surface-grid pointer-events-none absolute inset-0 opacity-50" />
      {/* Animated IT Background Elements */}
      <div className="absolute inset-0 hidden overflow-hidden pointer-events-none">
        {/* Animated Grid Pattern */}
        <div className="absolute inset-0 opacity-[0.03] dark:opacity-[0.05]">
          <div className="absolute inset-0" style={{
            backgroundImage: `
              linear-gradient(rgba(0,0,0,0.1) 1px, transparent 1px),
              linear-gradient(90deg, rgba(0,0,0,0.1) 1px, transparent 1px)
            `,
            backgroundSize: '50px 50px'
          }} />
        </div>

        {/* Floating IT Icons */}
        <Server className="absolute top-20 left-10 w-16 h-16 text-muted-foreground/10 dark:text-muted-foreground/20 animate-float" style={{ animationDelay: '0s' }} />
        <Database className="absolute top-40 right-20 w-12 h-12 text-muted-foreground/10 dark:text-muted-foreground/20 animate-float" style={{ animationDelay: '1s' }} />
        <Network className="absolute bottom-32 left-20 w-14 h-14 text-muted-foreground/10 dark:text-muted-foreground/20 animate-float" style={{ animationDelay: '2s' }} />
        <Cpu className="absolute top-60 right-40 w-10 h-10 text-muted-foreground/10 dark:text-muted-foreground/20 animate-float" style={{ animationDelay: '3s' }} />
        <HardDrive className="absolute bottom-60 right-10 w-12 h-12 text-muted-foreground/10 dark:text-muted-foreground/20 animate-float" style={{ animationDelay: '4s' }} />
        <Activity className="absolute top-80 left-1/4 w-11 h-11 text-muted-foreground/10 dark:text-muted-foreground/20 animate-float" style={{ animationDelay: '5s' }} />

        {/* Data Stream Lines */}
        <div className="absolute top-0 left-0 w-full h-full">
          <div className="absolute top-1/4 left-0 w-px h-32 bg-gradient-to-b from-primary/20 via-primary/40 to-transparent animate-pulse" style={{ animationDelay: '0s' }} />
          <div className="absolute top-1/3 right-0 w-px h-40 bg-gradient-to-b from-primary/20 via-primary/40 to-transparent animate-pulse" style={{ animationDelay: '1.5s' }} />
          <div className="absolute bottom-1/4 left-1/4 w-px h-28 bg-gradient-to-b from-primary/20 via-primary/40 to-transparent animate-pulse" style={{ animationDelay: '3s' }} />
        </div>

        {/* Circuit Nodes */}
        <div className="absolute top-1/3 left-1/3 w-2 h-2 rounded-full bg-primary/30 animate-ping" style={{ animationDelay: '0s' }} />
        <div className="absolute bottom-1/3 right-1/3 w-2 h-2 rounded-full bg-primary/30 animate-ping" style={{ animationDelay: '1.5s' }} />
        <div className="absolute top-2/3 left-2/3 w-2 h-2 rounded-full bg-primary/30 animate-ping" style={{ animationDelay: '3s' }} />
      </div>

      {/* Login Card */}
      <Card className="relative z-10 w-full max-w-5xl overflow-hidden border border-border/80 bg-card/95 shadow-[var(--shadow-lg)] backdrop-blur-sm">
        <div className="grid grid-cols-1 lg:grid-cols-2 relative">
          {/* Left Side - Branding */}
          <div className="relative flex flex-col items-center justify-center overflow-hidden bg-[hsl(var(--surface-subtle))] p-8 lg:p-12">
            {/* Background Pattern */}
            <div className="absolute inset-0 opacity-5">
              <div className="absolute inset-0" style={{
                backgroundImage: `radial-gradient(circle at 2px 2px, currentColor 1px, transparent 0)`,
                backgroundSize: '40px 40px'
              }} />
            </div>

            <div className="relative z-10 flex flex-col items-center space-y-8 flex-1 justify-center w-full">
              {/* Logo */}
              <div className="flex justify-center">
                <div className="relative animate-logo-enter">
                  <Image
                    src={isLightTheme ? '/brand/stockims-mark-black.png' : '/brand/stockims-mark-white.png'}
                    alt="StockIMS Logo"
                    width={128}
                    height={128}
                    className="h-24 w-24 object-contain"
                    priority
                  />
                </div>
              </div>

              {/* Separator */}
              <div className="h-px w-24 bg-border animate-separator-enter" />

              {/* Title */}
              <div className="text-center space-y-3 animate-title-enter">
                <h1 className="text-3xl lg:text-4xl font-bold tracking-tight">
                  IT Management Command Center
                </h1>
                <div className="flex items-center justify-center gap-2 animate-version-enter">
                  <div className="h-2 w-2 rounded-full bg-emerald-500" />
                  <p className="text-sm text-muted-foreground font-medium">
                    All systems operational
                  </p>
                </div>
              </div>

              {/* Animated Message */}
              <div className="w-full max-w-sm mt-4 animate-message-enter">
                <div className="rounded-xl border border-border/70 bg-card/70 p-4">
                  <div className="flex items-start gap-3">
                    <Activity className="h-4 w-4 text-primary mt-0.5 flex-shrink-0 animate-pulse" />
                    <p className="text-sm text-muted-foreground animate-fade-in">
                      {animatedMessages[currentMessage]}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="relative z-10 mt-auto pt-6 text-xs text-muted-foreground font-medium animate-copyright-enter">
              Copyright ©{' '}
              <a
                href={brandingSettings.websiteUrl}
                target="_blank"
                rel="noreferrer"
                className="underline-offset-2 hover:text-foreground hover:underline"
              >
                {brandingSettings.workspaceName}
              </a>
            </div>
          </div>

          {/* Divider */}
          <div className="absolute bottom-0 left-1/2 top-0 hidden w-px -translate-x-1/2 bg-border lg:block" />

          {/* Right Side - Login Form */}
          <div className="w-full p-8 lg:p-12 flex items-center bg-card">
            <div className="w-full max-w-lg mx-auto space-y-6">
              <div className="space-y-2">
                <h2 className="text-3xl font-bold tracking-tight">Welcome back</h2>
                <p className="text-sm text-muted-foreground">{demoConfig.enabled ? 'Use the prepared Demo account to explore StockIMS.' : 'Please sign in to continue'}</p>
              </div>

              {demoConfig.enabled && (
                <div className="rounded-md border border-violet-500/30 bg-violet-500/10 p-3 text-sm text-foreground">
                  {demoConfig.sessionOverlay
                    ? `Your changes stay private to this browser session and expire after ${demoConfig.sessionTtlMinutes || 60} minutes of inactivity. The shared demo dataset is never changed.`
                    : `This public workspace resets to its original dataset every ${demoConfig.resetMinutes || 15} minutes.`}{' '}
                  Credentials are filled in; press Sign In to continue.
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-5">
                <div className="space-y-2">
                  <Label htmlFor="username" className="text-sm font-medium">Username</Label>
                  <Input
                    id="username"
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    readOnly={demoConfig.enabled}
                    required
                    autoFocus
                    className="h-11"
                    placeholder="Enter your username"
                    autoComplete="username"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="password" className="text-sm font-medium">Password</Label>
                  <div className="relative">
                    <Input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      readOnly={demoConfig.enabled}
                      required
                      className="h-11 pr-11"
                      placeholder="Enter your password"
                      autoComplete="current-password"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="absolute right-1 top-1/2 h-9 w-9 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      onClick={() => setShowPassword((value) => !value)}
                      aria-label={showPassword ? 'Hide password' : 'Reveal password'}
                      aria-pressed={showPassword}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </Button>
                  </div>
                </div>
                {!demoConfig.enabled && <div className="space-y-2">
                  <Label htmlFor="otp" className="text-sm font-medium">Authenticator code</Label>
                  <Input
                    id="otp"
                    type="text"
                    inputMode="numeric"
                    value={otp}
                    onChange={(event) => setOtp(event.target.value.replace(/\D/g, ''))}
                    maxLength={6}
                    className="h-11"
                    placeholder="Required only when MFA is enabled"
                    autoComplete="one-time-code"
                  />
                </div>}
                {error && (
                  <div className="text-sm text-destructive font-medium bg-destructive/10 border border-destructive/20 rounded-md p-3 whitespace-pre-line">
                    {error}
                  </div>
                )}
                <Button type="submit" className="w-full h-11 text-base font-semibold" disabled={loading}>
                  {loading ? 'Signing in...' : 'Sign In'}
                </Button>
              </form>
              
              {!demoConfig.enabled && <>
              <div className="relative">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t border-border" />
                </div>
                <div className="relative flex justify-center text-xs uppercase">
                  <span className="bg-card px-3 text-muted-foreground font-medium">Or continue with</span>
                </div>
              </div>
              
              <Button
                type="button"
                variant="outline"
                className="w-full h-11 text-base font-semibold border-border hover:bg-accent"
                onClick={handleMicrosoftLogin}
              >
                <svg className="mr-2 h-5 w-5" viewBox="0 0 23 23" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M11.5 11.5H22.5V22.5H11.5V11.5Z" fill="#F25022"/>
                  <path d="M0.5 11.5H11.5V22.5H0.5V11.5Z" fill="#7FBA00"/>
                  <path d="M0.5 0.5H11.5V11.5H0.5V0.5Z" fill="#00A4EF"/>
                  <path d="M11.5 0.5H22.5V11.5H11.5V0.5Z" fill="#FFB900"/>
                </svg>
                Sign in with Microsoft
              </Button>
              </>}
            </div>
          </div>
        </div>
      </Card>

      </div>
    </>
  )
}

function LoginPageContent({ demoConfig }: { demoConfig: DemoConfig }) {
  return useLoginPageContent(demoConfig)
}


export default function LoginPage() {
  const demoConfigQuery = useQuery<DemoConfig>({
    queryKey: ['demo-config'],
    queryFn: async () => {
      const response = await fetch('/api/demo/config', { cache: 'no-store' })
      if (!response.ok) return { enabled: false }
      return response.json() as Promise<DemoConfig>
    },
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  })

  if (demoConfigQuery.isPending) return null
  return <LoginPageContent demoConfig={demoConfigQuery.data || { enabled: false }} />
}
