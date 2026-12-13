'use client'

import React from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { ArrowSquareOut, CheckCircle, WarningCircle } from '@phosphor-icons/react'

const AlertCircle = WarningCircle
const CheckCircle2 = CheckCircle
const ExternalLink = ArrowSquareOut

interface AzureMonitorConfigProps {
  integrationId?: string
  onClose?: () => void
}

export function AzureMonitorConfig({ integrationId, onClose }: AzureMonitorConfigProps) {
  return (
    <div className="min-w-0 space-y-4">
      <Card className="min-w-0">
        <CardHeader>
          <CardTitle className="flex min-w-0 items-center gap-2 text-base sm:text-lg">
            <AlertCircle className="h-5 w-5 shrink-0" />
            Azure Monitor Integration
          </CardTitle>
          <CardDescription className="break-words">
            Configure Azure Monitor for security event monitoring and alerting
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="min-w-0 rounded-lg border border-border bg-muted/30 p-3 sm:p-4">
            <h4 className="mb-2 font-semibold">
              Setup Instructions
            </h4>
            <p className="mb-4 break-words text-sm text-muted-foreground">
              Azure Monitor integration is configured in Azure Portal. The application is prepared to send
              security events and logs to Azure Monitor when properly configured.
            </p>
            
            <div className="space-y-3 text-sm">
              <div className="flex min-w-0 items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-primary" />
                <div className="min-w-0 break-words">
                  <strong>Step 1:</strong> Enable Application Insights in Azure App Service
                  <ul className="ml-5 mt-1 list-disc space-y-1 break-words text-muted-foreground">
                    <li>Azure Portal → App Service → Application Insights</li>
                    <li>Enable Application Insights if not already enabled</li>
                    <li>Note the Instrumentation Key or Connection String</li>
                  </ul>
                </div>
              </div>
              
              <div className="flex min-w-0 items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-primary" />
                <div className="min-w-0 break-words">
                  <strong>Step 2:</strong> Configure Environment Variables (if using Connection String)
                  <ul className="ml-5 mt-1 list-disc space-y-1 break-words text-muted-foreground">
                    <li>Add <span className="break-all font-mono">APPLICATIONINSIGHTS_CONNECTION_STRING</span> to App Service Configuration</li>
                    <li>Or use Azure Key Vault reference for secure storage</li>
                  </ul>
                </div>
              </div>
              
              <div className="flex min-w-0 items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-primary" />
                <div className="min-w-0 break-words">
                  <strong>Step 3:</strong> Configure Security Alerts in Azure Monitor
                  <ul className="ml-5 mt-1 list-disc space-y-1 break-words text-muted-foreground">
                    <li>Azure Portal → Application Insights → Alerts</li>
                    <li>Create alerts for failed login attempts (query: traces | where message contains &quot;Failed login&quot;)</li>
                    <li>Create alerts for multiple failed logins from same IP</li>
                    <li>Create alerts for privilege escalation attempts</li>
                    <li>Create alerts for unusual access patterns</li>
                  </ul>
                </div>
              </div>
              
              <div className="flex min-w-0 items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-primary" />
                <div className="min-w-0 break-words">
                  <strong>Step 4:</strong> Review Security Events
                  <ul className="ml-5 mt-1 list-disc space-y-1 break-words text-muted-foreground">
                    <li>Azure Portal → Application Insights → Logs</li>
                    <li>Query security events: traces | where message contains &quot;AUTH&quot; or message contains &quot;AUDIT&quot;</li>
                    <li>Set up workbooks for security monitoring dashboards</li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
          
          <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
            <h4 className="mb-2 flex items-center gap-2 font-semibold">
              <CheckCircle2 className="h-4 w-4 text-primary" />
              Application Readiness
            </h4>
            <p className="break-words text-sm text-muted-foreground">
              The application is configured to send security events to Azure Monitor. All authentication
              failures, authorization denials, and critical security events are logged and will be
              automatically sent to Azure Monitor when Application Insights is enabled.
            </p>
            <ul className="ml-5 mt-2 list-disc space-y-1 break-words text-sm text-muted-foreground">
              <li>Failed login attempts are logged with IP addresses and user agents</li>
              <li>Account lockouts are logged</li>
              <li>All audit log entries are available for monitoring</li>
              <li>Security-relevant errors are logged</li>
            </ul>
          </div>
          
          <div className="border-t pt-2 text-xs text-muted-foreground">
            <p className="break-words">
              <strong>Note:</strong> For on-premises deployments (Windows VM), you can use Azure Monitor Agent
              or configure log forwarding to send application logs to Azure Monitor. Refer to Azure Monitor
              documentation for on-premises log collection.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
