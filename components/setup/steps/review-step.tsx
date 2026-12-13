'use client'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { CheckCircle, XCircle } from '@phosphor-icons/react'
import type { SetupData } from '../setup-wizard'

const CheckCircle2 = CheckCircle

interface ReviewStepProps {
  setupData: SetupData
  onStepChange: (step: number) => void
  onNext: () => void
  onBack: () => void
}

export function ReviewStep({ setupData, onStepChange, onNext, onBack }: ReviewStepProps) {
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-2xl font-bold">Review Configuration</h2>
        <p className="text-sm text-muted-foreground">
          Review your configurations before completing setup.
        </p>
      </div>

      <Card>
        <CardContent className="pt-6">
          <div className="space-y-0">
            {/* Setup Path */}
            <div className="flex items-center justify-between py-2 border-b border-border/50">
              <div className="flex flex-col">
                <span className="text-sm font-medium">Setup Path</span>
                <span className="text-xs text-muted-foreground capitalize">
                  {setupData.setupPath} configure
                </span>
              </div>
              <Badge variant="default" className="text-xs">
                <CheckCircle2 className="h-3 w-3 mr-1" />
                Selected
              </Badge>
            </div>

            {/* Ticketing */}
            {setupData.setupPath === 'advanced' && (
              <div className="flex items-center justify-between py-2 border-b border-border/50">
                <span className="text-sm font-medium">Ticketing Integration</span>
                <Badge variant={setupData.ticketing.configured ? 'default' : 'outline'} className="text-xs">
                  {setupData.ticketing.configured ? (
                    <CheckCircle2 className="h-3 w-3 mr-1" />
                  ) : (
                    <XCircle className="h-3 w-3 mr-1" />
                  )}
                  {setupData.ticketing.configured ? 'Configured' : 'Defaults'}
                </Badge>
              </div>
            )}

            {/* QR Protection */}
            {setupData.setupPath === 'advanced' && (
              <div className="flex items-center justify-between py-2 border-b border-border/50">
                <span className="text-sm font-medium">QR Protection</span>
                {setupData.qrProtection.configured && setupData.qrProtection.enabled ? (
                  <Badge variant="default" className="text-xs">
                    <CheckCircle2 className="h-3 w-3 mr-1" />
                    Enabled
                  </Badge>
                ) : (
                  <Badge variant="outline" className="text-xs">
                    <XCircle className="h-3 w-3 mr-1" />
                    Disabled
                  </Badge>
                )}
              </div>
            )}

            {/* Owner Account */}
            <div className="flex items-center justify-between py-2 border-b border-border/50">
              <div className="flex flex-col">
                <span className="text-sm font-medium">Owner Account</span>
                {setupData.ownerAccount.configured && (
                  <span className="text-xs text-muted-foreground">{setupData.ownerAccount.username}</span>
                )}
              </div>
              {setupData.ownerAccount.configured ? (
                <Badge variant="default" className="text-xs">
                  <CheckCircle2 className="h-3 w-3 mr-1" />
                  Local
                </Badge>
              ) : (
                <Badge variant="destructive" className="text-xs">Not Configured</Badge>
              )}
            </div>

            {/* Branding */}
            <div className="flex items-center justify-between py-2 border-b border-border/50">
              <div className="flex flex-col">
                <span className="text-sm font-medium">Workspace Branding</span>
                <span className="text-xs text-muted-foreground">
                  {setupData.branding.workspaceName || 'StockIMS default branding'}
                </span>
              </div>
              <Badge variant={setupData.branding.configured ? 'default' : 'outline'} className="text-xs">
                {setupData.branding.configured ? (
                  <CheckCircle2 className="h-3 w-3 mr-1" />
                ) : (
                  <XCircle className="h-3 w-3 mr-1" />
                )}
                {setupData.branding.configured ? 'Configured' : 'Default'}
              </Badge>
            </div>

            {/* Roles */}
            <div className="flex items-center justify-between py-2 border-b border-border/50">
              <span className="text-sm font-medium">Roles</span>
              {setupData.roles.configured ? (
                <Badge variant="default" className="text-xs">
                  <CheckCircle2 className="h-3 w-3 mr-1" />
                  Created
                </Badge>
              ) : (
                <Badge variant="outline" className="text-xs">Not Configured</Badge>
              )}
            </div>

            {/* Backups */}
            {setupData.setupPath === 'advanced' && (
              <div className="flex items-center justify-between py-2">
                <span className="text-sm font-medium">Backups</span>
                {setupData.backups.configured ? (
                  <Badge variant="default" className="text-xs">
                    <CheckCircle2 className="h-3 w-3 mr-1" />
                    {setupData.backups.enabled ? 'Enabled' : 'Disabled'}
                  </Badge>
                ) : (
                  <Badge variant="outline" className="text-xs">
                    <XCircle className="h-3 w-3 mr-1" />
                    Defaults
                  </Badge>
                )}
              </div>
            )}

          </div>
        </CardContent>
      </Card>

      <div className="flex items-center justify-between">
        <Button variant="outline" onClick={onBack}>
          Back
        </Button>
        <Button
          onClick={onNext}
          disabled={!setupData.ownerAccount.configured}
        >
          Complete Setup
        </Button>
      </div>
    </div>
  )
}
