'use client'

import { useState, useMemo, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { CheckCircle, Circle, Info } from '@phosphor-icons/react'
import { WelcomeStep } from './steps/welcome-step'
import { JiraStep } from './steps/jira-step'
import { QRProtectionStep } from './steps/qr-protection-step'
import { OwnerAccountStep } from './steps/owner-account-step'
import { BrandingStep } from './steps/branding-step'
import { RolesStep } from './steps/roles-step'
import { BackupsStep } from './steps/backups-step'
import { ReviewStep } from './steps/review-step'
import { FinishStep } from './steps/finish-step'
import { cn } from '@/lib/utils'
import { DEFAULT_TICKET_SETTINGS, TicketSettingsConfig } from '@/lib/ticket-settings'
import { DEFAULT_BRANDING_SETTINGS, type BrandingSettings } from '@/lib/branding'
import { DEFAULT_BACKUP_CONFIG, type BackupDestinationType, type BackupTriggerMode } from '@/lib/backup-config'

const CheckCircle2 = CheckCircle

export interface SetupData {
  setupPath: 'quick' | 'advanced'
  ticketing: TicketSettingsConfig & {
    configured: boolean
  }
  qrProtection: {
    enabled: boolean
    pin: string
    configured: boolean
  }
  ownerAccount: {
    type: 'local' | 'microsoft' | null
    username: string
    password: string
    name: string
    microsoftEmail: string | null
    configured: boolean
  }
  branding: BrandingSettings
  offices: {
    offices: Array<{ name: string; country: string }>
    configured: boolean
  }
  equipmentTypes: {
    selected: string[]
    configured: boolean
  }
  licenseCategories: {
    selected: string[]
    configured: boolean
  }
  networkingTypes: {
    selected: string[]
    configured: boolean
  }
  roles: {
    configured: boolean
  }
  backups: {
    enabled: boolean
    frequency: number
    frequencyType: 'preset' | 'custom'
    frequencyUnit: 'hours' | 'days'
    retentionDays: number
    retentionUnit: 'days' | 'weeks' | 'months'
    folderLocation: string
    triggerMode: BackupTriggerMode
    destinationType: BackupDestinationType
    configured: boolean
  }
}

type SetupSectionKey = Exclude<keyof SetupData, 'setupPath'>

// Step definitions with tooltips
const STEP_DEFINITIONS = {
  welcome: { title: 'Welcome', description: 'Introduction to setup wizard' },
  ownerAccount: { title: 'Owner Account', description: 'Create the administrator account' },
  branding: { title: 'Branding', description: 'Add optional organization branding' },
  ticketing: { title: 'Ticketing', description: 'Configure optional IT ticket formats' },
  qrProtection: { title: 'QR Protection', description: 'Set up QR code security' },
  backups: { title: 'Backups', description: 'Configure automatic backups' },
  roles: { title: 'Roles', description: 'Set up user roles and permissions' },
  review: { title: 'Review', description: 'Review your configuration' },
  finish: { title: 'Complete', description: 'Setup complete' },
}

interface SetupWizardProps {
  onStepChange?: (step: number) => void
}

interface SetupStep {
  id: string
  step: number
}

function SetupStepContent({
  currentStep,
  steps,
  setupData,
  updateSetupData,
  setSetupPath,
  onNext,
  onBack,
  onStepChange,
  onComplete,
}: {
  currentStep: number
  steps: SetupStep[]
  setupData: SetupData
  updateSetupData: (key: SetupSectionKey, data: any) => void
  setSetupPath: (path: SetupData['setupPath']) => void
  onNext: () => void
  onBack: () => void
  onStepChange: (step: number) => void
  onComplete: () => void
}) {
  const stepId = steps.find(s => s.step === currentStep)?.id

  switch (stepId) {
    case 'welcome':
      return (
        <WelcomeStep
          selectedPath={setupData.setupPath}
          onSelectPath={(path) => {
            setSetupPath(path)
            onNext()
          }}
        />
      )
    case 'ownerAccount':
      return (
        <OwnerAccountStep
          data={setupData.ownerAccount}
          onUpdate={(data) => updateSetupData('ownerAccount', data)}
          onNext={onNext}
          onBack={onBack}
        />
      )
    case 'branding':
      return (
        <BrandingStep
          data={setupData.branding}
          onUpdate={(data) => updateSetupData('branding', data)}
          onNext={onNext}
          onBack={onBack}
        />
      )
    case 'ticketing':
      return (
        <JiraStep
          data={setupData.ticketing}
          onUpdate={(data) => updateSetupData('ticketing', data)}
          onNext={onNext}
          onBack={onBack}
        />
      )
    case 'qrProtection':
      return (
        <QRProtectionStep
          data={setupData.qrProtection}
          onUpdate={(data) => updateSetupData('qrProtection', data)}
          onNext={onNext}
          onBack={onBack}
        />
      )
    case 'backups':
      return (
        <BackupsStep
          data={setupData.backups}
          onUpdate={(data) => updateSetupData('backups', data)}
          onNext={onNext}
          onBack={onBack}
        />
      )
    case 'roles':
      return (
        <RolesStep
          data={setupData.roles}
          onUpdate={(data) => updateSetupData('roles', data)}
          onNext={onNext}
          onBack={onBack}
        />
      )
    case 'review':
      return (
        <ReviewStep
          setupData={setupData}
          onStepChange={onStepChange}
          onNext={onNext}
          onBack={onBack}
        />
      )
    case 'finish':
      return (
        <FinishStep
          setupData={setupData}
          onComplete={onComplete}
        />
      )
    default:
      return null
  }
}

// react-doctor-disable-next-line react-doctor/no-giant-component -- SetupWizard is an existing orchestrator; this pass keeps behavior changes scoped to licensing and setup flow.
export function SetupWizard({ onStepChange }: SetupWizardProps = {}) {
  const router = useRouter()
  const [currentStep, setCurrentStep] = useState(1)
  const [setupData, setSetupData] = useState<SetupData>({
    setupPath: 'quick',
    ticketing: {
      ...DEFAULT_TICKET_SETTINGS,
      configured: false,
    },
    qrProtection: {
      enabled: true,
      pin: '',
      configured: false,
    },
    ownerAccount: {
      type: null,
      username: '',
      password: '',
      name: '',
      microsoftEmail: null,
      configured: false,
    },
    branding: DEFAULT_BRANDING_SETTINGS,
    offices: {
      offices: [],
      configured: false,
    },
    equipmentTypes: {
      selected: [],
      configured: false,
    },
    licenseCategories: {
      selected: [],
      configured: false,
    },
    networkingTypes: {
      selected: [],
      configured: false,
    },
    roles: {
      configured: false,
    },
    backups: {
      ...DEFAULT_BACKUP_CONFIG,
      configured: false,
    },
  })

  const updateSetupData = <K extends SetupSectionKey>(key: K, data: Partial<SetupData[K]>) => {
    setSetupData(prev => ({
      ...prev,
      [key]: { ...prev[key], ...data },
    }))
  }

  const setSetupPath = (path: SetupData['setupPath']) => {
    setSetupData(prev => ({
      ...prev,
      setupPath: path,
    }))
  }

  // Calculate steps
  const steps = useMemo(() => {
    const advancedSetup = setupData.setupPath === 'advanced'
    const stepIds = [
      'welcome',
      'ownerAccount',
      'branding',
      ...(advancedSetup ? ['ticketing'] : []),
      ...(advancedSetup ? ['qrProtection', 'backups'] : []),
      'roles',
      'review',
      'finish',
    ]

    return stepIds.map((id, index) => ({ id, step: index + 1 }))
  }, [setupData.setupPath])

  const totalSteps = steps.length
  const currentStepIndex = steps.findIndex(s => s.step === currentStep)
  const progressPercentage = ((currentStepIndex + 1) / totalSteps) * 100

  // Notify parent of step changes
  useEffect(() => {
    // react-doctor-disable-next-line react-doctor/no-prop-callback-in-effect react-doctor/no-pass-live-state-to-parent -- Setup shell owns the progress indicator while this component owns step transitions.
    onStepChange?.(currentStep)
  }, [currentStep, onStepChange])

  const handleNext = () => {
    if (currentStep < totalSteps) {
      setCurrentStep(prev => prev + 1)
    }
  }

  const handleBack = () => {
    if (currentStep > 1) {
      setCurrentStep(prev => prev - 1)
    }
  }

  const handleStepChange = (step: number) => {
    setCurrentStep(step)
  }


  const getStepStatus = (stepNumber: number): 'completed' | 'current' | 'upcoming' => {
    if (stepNumber < currentStep) return 'completed'
    if (stepNumber === currentStep) return 'current'
    return 'upcoming'
  }

  const canGoNext = () => {
    const stepId = steps.find(s => s.step === currentStep)?.id
    switch (stepId) {
      case 'ownerAccount':
        return setupData.ownerAccount.configured
      default:
        return true
    }
  }

  // Always show progress
  const showProgress = true

  return (
    <div className="w-full space-y-6 min-w-0">
      {/* Enterprise Minimalist Progress Indicator */}
      {showProgress && (
        <div className="space-y-3">
          {/* Progress Header */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-foreground tracking-wide uppercase">
                Progress
              </span>
              <span className="text-xs text-muted-foreground font-medium">
                {currentStepIndex + 1} / {totalSteps}
              </span>
            </div>
            <div className="text-xs font-medium text-muted-foreground tabular-nums">
              {Math.round(progressPercentage)}%
            </div>
          </div>
          
          {/* Minimalist Progress Bar */}
          <div className="relative h-1 bg-muted/50 rounded-full overflow-hidden">
            <div 
              className="absolute top-0 left-0 h-full bg-gradient-to-r from-primary via-primary to-primary/80 transition-all duration-700 ease-out rounded-full"
              style={{ width: `${progressPercentage}%` }}
            >
              <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/20 to-transparent animate-shimmer" />
            </div>
          </div>
          
          {/* Step Indicators - Minimalist Design */}
          <div className="flex items-start justify-between relative pt-2 gap-1">
            {/* Subtle connecting line */}
            <div className="absolute top-5 left-0 right-0 h-[1px] bg-border/50" />
            <div 
              className="absolute top-5 left-0 h-[1px] bg-primary/40 transition-all duration-700 ease-out"
              style={{ width: `${progressPercentage}%` }}
            />
            
            {/* Step Indicators */}
            {steps.map((step, index) => {
              const status = getStepStatus(step.step)
              const stepDef = STEP_DEFINITIONS[step.id as keyof typeof STEP_DEFINITIONS]
              const isLast = index === steps.length - 1
              
              return (
                <TooltipProvider key={step.step} delayDuration={300}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        className="relative z-10 flex flex-col items-center gap-2.5 group focus:outline-none focus:ring-0 flex-1 min-w-0"
                        onClick={() => {
                          // Allow clicking on completed steps
                          if (status === 'completed') {
                            handleStepChange(step.step)
                          }
                        }}
                        disabled={status !== 'completed'}
                      >
                        {/* Step Circle */}
                        <div
                          className={cn(
                            "relative w-6 h-6 rounded-full border transition-all duration-300 ease-out flex-shrink-0",
                            "flex items-center justify-center",
                            status === 'completed' && [
                              "bg-primary border-primary text-primary-foreground",
                              "shadow-sm shadow-primary/20",
                              "group-hover:scale-110 group-hover:shadow-md group-hover:shadow-primary/30"
                            ],
                            status === 'current' && [
                              "bg-primary border-primary text-primary-foreground",
                              "shadow-md shadow-primary/30 scale-110",
                              "ring-2 ring-primary/20 ring-offset-2 ring-offset-background"
                            ],
                            status === 'upcoming' && [
                              "bg-background border-border/60 text-muted-foreground",
                              "group-hover:border-border"
                            ]
                          )}
                        >
                          {/* Step Number/Icon */}
                          {status === 'completed' ? (
                            <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2.5} />
                          ) : status === 'current' ? (
                            <div className="w-2 h-2 rounded-full bg-primary-foreground animate-pulse" />
                          ) : (
                            <div className="w-1.5 h-1.5 rounded-full bg-muted-foreground/40" />
                          )}
                          
                          {/* Pulse animation for current step */}
                          {status === 'current' && (
                            <div className="absolute inset-0 rounded-full bg-primary/20 animate-ping" />
                          )}
                        </div>
                        
                        {/* Step Label */}
                        <span className={cn(
                          "text-[10px] font-medium tracking-wide transition-all duration-300",
                          "text-center break-words leading-tight",
                          status === 'completed' && [
                            "text-primary/90",
                            "group-hover:text-primary"
                          ],
                          status === 'current' && [
                            "text-primary font-semibold"
                          ],
                          status === 'upcoming' && [
                            "text-muted-foreground/70"
                          ]
                        )}>
                          {stepDef.title}
                        </span>
                      </button>
                    </TooltipTrigger>
                    <TooltipContent 
                      side="top" 
                      className="max-w-xs bg-popover border-border shadow-lg"
                      sideOffset={8}
                    >
                      <div className="space-y-1.5">
                        <p className="font-semibold text-sm">{stepDef.title}</p>
                        <p className="text-xs text-muted-foreground leading-relaxed">
                          {stepDef.description}
                        </p>
                      </div>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              )
            })}
          </div>
        </div>
      )}

      {/* Step Content */}
      <div className="min-h-[400px]">
        <SetupStepContent
          currentStep={currentStep}
          steps={steps}
          setupData={setupData}
          updateSetupData={updateSetupData}
          setSetupPath={setSetupPath}
          onNext={handleNext}
          onBack={handleBack}
          onStepChange={handleStepChange}
          onComplete={() => router.push('/login')}
        />
      </div>
    </div>
  )
}
