'use client'

import { Suspense, useCallback, useEffect, useState } from 'react'
import NextImage from 'next/image'
import { useRouter, useSearchParams } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { BellRinging, Database, FileText, Gear, Image as ImageIcon, Info, Key, PlugsConnected, Pulse, QrCode, ShieldCheck } from '@phosphor-icons/react'
import { EnterprisePanel, EnterpriseStatusChip } from '@/components/enterprise/enterprise-panel'
import { useToast } from '@/components/providers/toast-context'
import { DetailSidePanel, DetailSidePanelSections } from '@/components/history/detail-side-panel'
import { QRProtectionConfig } from '@/components/integrations/qr-protection-config'
import { BackupConfig } from '@/components/integrations/backup-config'
import { ExportConfig } from '@/components/integrations/export-config'
import { AzureMonitorConfig } from '@/components/integrations/azure-monitor-config'
import { StockyConfig } from '@/components/integrations/stocky-config'
import { CostSettingsConfig } from '@/components/integrations/cost-settings-config'
import { AssetTagSettingsConfig } from '@/components/integrations/asset-tag-settings-config'
import { LicenseInventorySettingsConfig } from '@/components/integrations/license-inventory-settings-config'
import { MdmDirectorySyncConfig, NotificationIntegrationsConfig } from '@/components/integrations/notification-integrations-config'
import { WorkflowFieldSettingsConfig } from '@/components/settings/workflow-field-settings-config'
import { WorkflowDocumentsConfig } from '@/components/integrations/workflow-documents-config'
import AuditReportSettings from '@/components/settings/audit-report-settings'
import { fetchWithCsrf } from '@/lib/utils'
import {
  DEFAULT_BRANDING_SETTINGS,
  normalizeBrandingSettings,
  type BrandingSettings,
} from '@/lib/branding'
import {
  DEFAULT_TICKET_SETTINGS,
  MAX_TICKET_NUMBER_LENGTH,
  MIN_TICKET_NUMBER_LENGTH,
  TICKET_SETTINGS_INTEGRATION_NAME,
  TICKET_PLATFORM_OPTIONS,
  TICKET_USAGE_LABELS,
  applyTicketNumberLength,
  getPlatformUrlTemplate,
  normalizeTicketSettingsConfig,
  type TicketField,
  type TicketSettingsConfig,
  type TicketUsageKey,
} from '@/lib/ticket-settings'
import { cn } from '@/lib/utils'
import { DEFAULT_NETWORKING_FIELD_SETTINGS, type NetworkingFieldKey, type NetworkingFieldSettings } from '@/lib/networking-fields'

interface Integration {
  id: string
  name: string
  enabled: boolean
  config: string
}

interface AzureSSOConfig {
  clientId: string
  clientSecret: string
  tenantId: string
}

interface StockyRuntimeStatus {
  enabled: boolean
  configured: boolean
  allowed: boolean
}

type JiraConfig = TicketSettingsConfig

type IntegrationSection = 'integrations' | 'settings'

const INTEGRATION_SECTION_ORDER = ['smtp', 'azure-sso', 'azure-monitor', 'intune', 'entra', 'jamf', 'slack', 'teams']
const SETTINGS_SECTION_ORDER = [
  'branding',
  'workflow-documents',
  'stocky',
  'audit-reports',
  'license-inventory-settings',
  'qr-protection',
  'costs-currency',
  'asset-tag-format',
  'ticket-settings',
  'workflow-fields',
  'networking-fields',
  'export',
  'backup-settings',
]

const Activity = Pulse
const Settings = Gear

const MAX_BRANDING_LOGO_SIZE_BYTES = 512 * 1024
interface IntegrationInstructions {
  title: string
  summary: string
  steps: string[]
  notes?: string[]
  links?: Array<{ label: string; url: string }>
}

const INTEGRATION_INSTRUCTIONS: Record<string, IntegrationInstructions> = {
  smtp: {
    title: 'SMTP Email',
    summary: 'Connect your organization mailbox and send selected StockIMS events by email.',
    steps: [
      'Create or choose a dedicated mailbox, such as inventory-alerts@company.com. Get its SMTP host, port, encryption type, username, and password or app password from your email provider.',
      'Open Configure and enter the SMTP host and port exactly as provided. Port 465 normally uses implicit TLS; port 587 normally uses STARTTLS.',
      'Enter the full mailbox address as Username and add its password or app password. Use an authorized sender address in From and a monitored address in Reply-To.',
      'Enable TLS/SSL when required by your provider. Add an address you can access under Test recipient, enable the integration, and select Save.',
      'Select Send Test Email, then check Inbox and Spam. For SPF or DKIM failures, add the DNS records supplied by your email provider. For connection timeouts, try an approved alternative port or an HTTPS email service.',
      'Open Notification Routing, choose which events should use email, and save the routing settings.',
    ],
    notes: [
      'Use a dedicated organization mailbox, not a personal account. Rotate its credentials when administrators change.',
      'Your email provider and DNS configuration control SPF, DKIM, DMARC, sender authorization, and final delivery.',
    ],
  },
  slack: {
    title: 'Slack Webhook',
    summary: 'Create one Slack incoming webhook for the channel that should receive selected StockIMS events.',
    steps: [
      'Sign in to Slack in the correct workspace and create a private or public channel for alerts, for example #stockims-alerts.',
      'Open api.slack.com/apps and select Create New App > From scratch. Name it StockIMS Notifications and select your workspace.',
      'Open Incoming Webhooks in the app menu and turn Activate Incoming Webhooks on.',
      'Select Add New Webhook to Workspace, choose the target channel, then select Allow. A workspace administrator may need to approve this action.',
      'Copy the complete URL shown under Webhook URLs for Your Workspace. It normally starts with https://hooks.slack.com/services/. Treat it as a secret.',
      'In StockIMS, open Configure, paste the URL into Webhook URL, choose an optional Message Prefix, turn Enabled on, and select Save.',
      'Select Send Test Message and confirm the message appears in the chosen channel. If it fails, re-copy the entire URL and confirm the Slack app still has access to the channel.',
      'Under Notification Routing, choose which event families go to Slack and save the routing settings.',
    ],
    notes: ['Create a separate webhook for each destination channel. Revoke and replace the webhook immediately if its URL is exposed.'],
    links: [{ label: 'Open Slack app management', url: 'https://api.slack.com/apps' }, { label: 'Official Slack incoming webhook guide', url: 'https://api.slack.com/messaging/webhooks' }],
  },
  teams: {
    title: 'Teams Webhook',
    summary: 'Create a Microsoft Teams Workflow that receives StockIMS webhook messages and posts them to a channel or chat.',
    steps: [
      'Open Microsoft Teams with the account that is allowed to create workflows in the destination Team and channel.',
      'Next to the target channel, select More options (...) > Workflows. Choose Send webhook alerts to a channel. If it is not shown, open Apps > Workflows and search for that template.',
      'Confirm the Microsoft account used by the workflow, select Next, then select the destination Team and Channel. Select Add workflow.',
      'Copy the generated workflow URL. To recover it later, open Workflows > the created workflow > Edit and expand When a Teams webhook request is received.',
      'In StockIMS, open Configure, paste the complete HTTPS URL into Webhook URL, choose an optional Message Prefix, turn Enabled on, and select Save.',
      'Select Send Test Message and confirm it appears in Teams. If it fails, confirm that the workflow is enabled, the owner still has channel access, and the entire URL was copied.',
      'Under Notification Routing, choose which event families go to Teams and save the routing settings.',
    ],
    notes: ['Use a service-owned workflow where possible. A workflow tied only to an employee account can stop when that account is disabled or loses access.'],
    links: [{ label: 'Official Microsoft Teams webhook workflow guide', url: 'https://support.microsoft.com/en-US/teams/apps-service/create-incoming-webhooks-with-workflows-for-microsoft-teams' }],
  },
  entra: {
    title: 'Entra Directory',
    summary: 'Preview and import an Entra directory JSON export into StockIMS.',
    steps: [
      'Export your directory users as a JSON array. Include stable fields such as userPrincipalName, displayName, jobTitle, officeLocation, and accountEnabled.',
      'Open Configure and leave the default Mapping Profile JSON unless the export uses different source property names. Each left-hand value is the source JSON property and each right-hand value is the StockIMS target field.',
      'Paste the complete JSON array into Sample / Export JSON and select Preview Sync. Correct invalid JSON, missing required values, or mappings before continuing.',
      'Review all matched and missing records, then select Commit Create Missing only when the preview is correct.',
      'Verify the created employees, offices, and assignments. Repeat the export/import process whenever you need an updated directory snapshot.',
    ],
    notes: ['This workflow imports JSON snapshots; it does not continuously synchronize Microsoft Entra.'],
    links: [{ label: 'Microsoft Entra admin center', url: 'https://entra.microsoft.com/' }],
  },
  intune: {
    title: 'Intune MDM',
    summary: 'Preview and import an Intune managed-device JSON export into StockIMS.',
    steps: [
      'Export your Intune managed devices as JSON. Include deviceName, serialNumber, IMEI where available, manufacturer, model, ownership, primaryUser, and office or scope tags.',
      'Open Configure. Update Mapping Profile JSON only when the export property names differ from the default mapping.',
      'Paste the JSON array into Sample / Export JSON and select Preview Sync. Resolve duplicate serial numbers, missing identifiers, and unmatched employees before importing.',
      'Review the preview, select Commit Create Missing, and verify the imported models and physical units under Inventory > Equipment.',
      'Repeat the export/import process whenever you need an updated Intune snapshot.',
    ],
    notes: ['This workflow imports JSON snapshots; it does not continuously poll Intune.'],
    links: [{ label: 'Microsoft Intune admin center', url: 'https://intune.microsoft.com/' }],
  },
  jamf: {
    title: 'Jamf',
    summary: 'Preview and import a Jamf device JSON export into StockIMS.',
    steps: [
      'Export your Jamf devices as JSON. Include device name, serial number, asset tag, model, site or office, and assigned user where available.',
      'Open Configure and adjust Mapping Profile JSON only if the export property names differ from the StockIMS target mapping.',
      'Paste the JSON array into Sample / Export JSON and select Preview Sync. Resolve invalid JSON, duplicate identifiers, and unmatched employees before continuing.',
      'Select Commit Create Missing only after the preview is correct, then verify the imported products and units in Inventory > Equipment.',
      'Repeat the export/import process whenever you need an updated Jamf snapshot.',
    ],
    notes: ['This workflow imports JSON snapshots; it does not continuously poll Jamf.'],
    links: [{ label: 'Open Jamf Account', url: 'https://account.jamf.com/' }],
  },
  'azure-sso': {
    title: 'Microsoft Entra SSO deployment setup',
    summary: 'Microsoft sign-in is a startup authentication provider. Configure it through deployment environment variables, then restart or redeploy StockIMS.',
    steps: [
      'Open entra.microsoft.com and sign in with your Microsoft 365 or Azure administrator account. Check the tenant name in the upper-right account menu and use your existing organization tenant.',
      'Only if no organizational tenant exists, open Entra ID > Overview > Manage tenants > Create. Choose Microsoft Entra ID (workforce), enter the organization name, a unique initial onmicrosoft.com domain, and Country/Region, then select Review + create > Create. Free/trial accounts or restricted users may require a Tenant Creator/administrator or a paid account. Do not create a second tenant merely because StockIMS needs an app registration.',
      'Switch into the tenant whose employees will sign in. Go to Entra ID > App registrations > New registration.',
      'Name the application StockIMS and select Accounts in this organizational directory only (single tenant). Register the application.',
      'Open Authentication > Add a platform > Web. Add the redirect URI https://YOUR-STOCKIMS-DOMAIN/api/auth/callback/azure-ad. Replace YOUR-STOCKIMS-DOMAIN with the final HTTPS application domain; the path must match exactly.',
      'Open Overview. Copy Application (client) ID and Directory (tenant) ID.',
      'Open Certificates & secrets > Client secrets > New client secret. Choose a description and expiry, create it, then immediately copy the secret VALUE. Do not copy the Secret ID; the value is shown only once.',
      'In your StockIMS hosting service, create AZURE_AD_CLIENT_ID with Application (client) ID, AZURE_AD_TENANT_ID with Directory (tenant) ID, and AZURE_AD_CLIENT_SECRET with the client secret VALUE.',
      'StockIMS enables just-in-time provisioning by default. On the first successful Microsoft sign-in, a new StockIMS account is created automatically with the standard User role. Set AZURE_AD_ALLOW_JIT_PROVISIONING=false only when every Microsoft account must be created manually first in Manage > Users.',
      'To keep automatic provisioning but restrict access, open Entra ID > Enterprise applications > StockIMS > Properties, set Assignment required? to Yes, and select Save. Then open Users and groups > Add user/group and assign only the approved company users or security groups. Test with one assigned and one unassigned account.',
      'Confirm NEXTAUTH_URL is the same final HTTPS StockIMS origin used by the redirect URI, without the callback path.',
      'Restart or redeploy the StockIMS application. Authentication providers are created at process startup, so changing database settings or refreshing the page cannot activate SSO.',
      'Return to the login page and verify that Continue with Microsoft is available. Test with an approved tenant account before rollout.',
    ],
    notes: [
      'These credentials cannot be saved from Manage > Integrations because runtime authentication is initialized before application pages and the database are available.',
      'Keep the client secret in the hosting provider secret store. Never place it in source control, screenshots, audit logs, or support messages.',
      'Record the secret expiry date and rotate it before expiration. After rotation, update AZURE_AD_CLIENT_SECRET and restart/redeploy again.',
      'Microsoft SSO does not require Intune/MDM application permissions. Directory and device synchronization are separate integrations.',
      'JIT-created accounts receive the standard User role and no elevated administrator role. An Owner can change role and office access later in Manage > Users.',
      'When Assignment required? is No, any user allowed by the selected tenant can attempt sign-in and will be provisioned automatically. Use Entra assignments when you need a strict allowlist.',
    ],
    links: [
      { label: 'Open Microsoft Entra admin center', url: 'https://entra.microsoft.com/' },
      { label: 'Official tenant creation guide', url: 'https://learn.microsoft.com/en-us/entra/fundamentals/create-new-tenant' },
      { label: 'Official app registration guide', url: 'https://learn.microsoft.com/en-us/entra/identity-platform/howto-create-service-principal-portal' },
    ],
  },
  'azure-monitor': {
    title: 'Azure Monitor',
    summary: 'Centralize StockIMS host logs in Azure, search operational events, and create alerts.',
    steps: [
      'Open portal.azure.com and create or select a Log Analytics workspace under Monitor > Log Analytics workspaces.',
      'Open your StockIMS hosting resource and use Diagnostic settings to forward container and application logs to that workspace.',
      'Open Monitor > Logs and confirm that new StockIMS host events arrive.',
      'Create alert rules for the events and severity levels you want to monitor, then test each rule with a controlled event.',
      'Use Reports > Audit Log inside StockIMS when you need the historical record of inventory and user actions.',
    ],
    links: [{ label: 'Open Azure portal', url: 'https://portal.azure.com/' }, { label: 'Azure Monitor documentation', url: 'https://learn.microsoft.com/en-us/azure/azure-monitor/' }],
  },
  stocky: {
    title: 'Stocky AI',
    summary: 'Configure the read-only AI assistant and who can use it.',
    steps: [
      'Create an account with your selected AI provider and generate a dedicated API token with the smallest available scope. Do not reuse a personal token.',
      'Open Configure, select OpenAI, OpenRouter, OpenCode, or Custom, and confirm the provider Base URL. For a custom OpenAI-compatible endpoint, use the full API base address supplied by that provider.',
      'Enter the exact model identifier supported by the provider, paste the API Token, and add optional workspace guidance. Turn Enable Stocky on and select Save.',
      'Grant access only to approved roles. Stocky is designed as a read-only assistant, but its answers can contain inventory and employee information visible to the requesting user.',
      'Test broad totals, exact record lookups, permission-restricted accounts, follow-up questions, and provider failure handling before production rollout.',
      'After changing the configuration, repeat your core inventory questions and permission tests before production use.',
    ],
    notes: ['You control the provider account, API costs, data-processing terms, retention settings, and token rotation. Never place the API token in source control.'],
  },
  'audit-reports': {
    title: 'Audit Reports',
    summary: 'Choose which event families StockIMS records in its audit trail.',
    steps: [
      'Open Configure and review every audit event family. Keep authentication, account security, authorization, user administration, equipment movement, backup, restore, import, and integration failures enabled unless you have a documented reason to exclude them.',
      'Disable only operational families you do not need, such as selected Board activity. The change affects new events only.',
      'Select Save, perform one controlled action from an enabled family, and confirm it appears in Reports > Audit Log with actor, time, action, and details.',
      'Perform one controlled action from a disabled non-security family and confirm it is excluded. Re-enable the setting after the test if it is required operationally.',
      'Document your final configuration in the security and retention policy. Turning a family off does not delete existing audit records.',
    ],
    notes: ['Avoid disabling security evidence solely to reduce visual noise. Use Audit Log filters and exports instead.'],
  },
  'networking-fields': {
    title: 'Networking Inventory Fields',
    summary: 'Choose which documentation fields appear when users create or edit network inventory.',
    steps: [
      'Open Configure and review IP address, MAC address, model, serial number, room, rack, management port, status, and notes.',
      'Turn on only the fields your team can maintain accurately. Keep the form minimal when you use networking as a documented inventory rather than live monitoring.',
      'Select Save. Open Inventory > Networking and create or edit a test device to confirm only the selected fields are visible.',
      'Hiding a field does not erase values already stored for existing devices. Re-enable it when those values need to be viewed or edited.',
      'Document that Active, Inactive, and Disconnected are manual inventory states in this release; they are not discovered from the physical network.',
    ],
  },
  'costs-currency': {
    title: 'Costs and Currency',
    summary: 'Choose whether StockIMS tracks inventory costs and select the organization-wide currency.',
    steps: ['Open Configure and turn cost tracking on or off.', 'Search for a currency by its name or three-letter code, then select it.', 'Select Save. Existing cost values remain stored when cost tracking is disabled and return when it is enabled again.'],
  },
  'license-inventory-settings': { title: 'Licenses Tracking Mode', summary: 'Choose a simple informative register or individual digital key and seat tracking.', steps: ['Open Configure and select Informative or Digital mode.', 'Use Informative mode for reusable license definitions without key, cost, or expiry tracking.', 'Use Digital mode when each key or seat must be tracked, assigned, expired, and valued individually.', 'Select Save. Switching modes never deletes existing digital license data or assignment history.'] },
  'qr-protection': {
    title: 'QR Codes',
    summary: 'Control whether employee/equipment QR codes are available to authenticated users.',
    steps: [
      'Open Configure and turn Enable QR Codes on only when the organization will generate employee or equipment labels.',
      'Select Save, generate one test QR under Manage > Equipment QR, and scan it from a device that is not signed in. Confirm StockIMS requires authentication before revealing protected data.',
      'Sign in with a permitted account and scan again to confirm the expected record opens.',
      'When QR codes are disabled, QR widgets and printable labels are hidden; already printed labels should be withdrawn if the feature is no longer permitted.',
      'After changing the public StockIMS domain, regenerate and reprint affected codes because previously generated URLs can point to the old address.',
    ],
  },
  export: {
    title: 'Export Configurator',
    summary: 'Choose which export packages are available to administrators.',
    steps: [
      'Open Configure, turn Enable Export Feature on, and enable only the datasets and formats approved by your data-handling policy.',
      'Select Save, then open Manage > Export. Create a small filtered export first and confirm the file opens correctly.',
      'Use date ranges and report filters for auditor-specific packages instead of exporting the entire workspace unnecessarily.',
      'Review every generated file for employee, license, serial-number, IMEI, or audit data before sharing it outside the IT/security team.',
      'Store exports in an access-controlled location and delete temporary copies according to your retention policy.',
    ],
  },
  'backup-settings': {
    title: 'Backup Configurator',
    summary: 'Configure backup destination, retention, and schedule for the deployment.',
    steps: [
      'Before opening Configure, provision the destination: an S3-compatible private bucket for hosted deployments or a persistent, access-controlled folder/volume for local Docker. Do not store production backups only inside an ephemeral application container.',
      'Turn Enable Backups on. Choose Internal Schedule when the continuously running app should trigger backups, External Scheduler when the hosting platform/cron calls StockIMS, or Manual when an administrator will start each backup.',
      'Choose S3 or Local destination and enter the bucket prefix/folder. S3 credentials and endpoint are deployment secrets; local paths must exist inside the application container and be mounted to persistent storage.',
      'Set frequency and retention according to your recovery objective and available storage. Select Save, then select Verify and require a verified result before relying on the destination.',
      'Create a manual backup from Manage > Backups, verify it, download/check its metadata, and perform a controlled restoration test in a separate non-production environment.',
      'For External Scheduler, configure the scheduler to POST /api/backup/external with the X-StockIMS-Backup-Token header. Store that token as a secret and test the scheduled call.',
      'Monitor backup creation, verification, and restoration failure notifications through the selected email/Slack/Teams routes.',
    ],
    notes: ['A backup is not proven until restoration succeeds. Keep at least one copy outside the application service and restrict bucket/folder access.'],
  },
  branding: {
    title: 'Application Company Branding',
    summary: 'Set your organization name, workspace identity, and logo.',
    steps: [
      'Prepare your organization name and a compact logo under 512 KB. Use a transparent image with enough contrast for the selected workspace theme.',
      'Open Configure, enter the organization display name and optional owner/contact information, then upload the logo.',
      'Select Save and verify the login and setup screens, sidebar, header, and generated pages where branding is used.',
      'Switch between light and dark themes and confirm the mark remains legible. If one raster logo cannot work on both themes, use a neutral high-contrast version.',
      'Keep the approved original logo in your asset repository so you can restore it after an accidental replacement.',
    ],
  },
  'ticket-settings': {
    title: 'Custom Ticketing Format',
    summary: 'Turn ticket IDs into links and choose which workflow fields are visible.',
    steps: [
      'Open Configure and select your ticket platform. If it is not listed, choose Custom and copy the URL used to open one ticket in your system.',
      'Create the URL template by replacing the real ticket key with {ticket}. Example: https://support.company.com/tickets/{ticket}. Keep https:// and the complete path.',
      'Configure ticket normalization rules and enable the workflow uses that require ticket IDs: onboarding, offboarding, assignment, recovery, transfer, or purchase.',
      'Select Save, enter a known non-sensitive ticket key in a test workflow, and confirm the generated link opens the correct ticket in a new tab.',
      'Only mark a ticket field mandatory when every user completing that workflow can obtain a valid ticket first.',
    ],
  },
  'workflow-fields': {
    title: 'Onboarding / Offboarding Workflow Fields',
    summary: 'Control optional and required fields in onboarding/offboarding workflows.',
    steps: [
      'Open Configure and review every onboarding and offboarding field, including office, remote work, line manager, equipment, licenses, and ticket references.',
      'For each field choose Hidden, Optional, or Required according to your process. Hidden removes the field; Optional permits completion without a value; Required blocks completion until it is supplied.',
      'Select Save and run one controlled onboarding dry run with an IT administrator. Confirm the order, labels, required validation, and resulting employee record.',
      'Run one controlled offboarding dry run and confirm equipment/license recovery and ticket fields behave as expected.',
      'Adjust rules before rollout and provide the final workflow decision to HR/IT operators. Existing employee data is not deleted when a field becomes hidden.',
    ],
  },
  'workflow-documents': {
    title: 'Onboarding and Offboarding Documents Settings',
    summary: 'Create branded PDF records for completed employee onboarding and offboarding workflows.',
    steps: [
      'Application Company Branding supplies the company name and website shown on generated workflow documents.',
      'Choose whether license details, remote status, entity, and line manager information should be included.',
      'Select Save. StockIMS will generate a PDF when an onboarding or offboarding workflow is completed.',
      'Use View Document or Download Document after completion. The PDF also remains available in the employee Documents section.',
    ],
  },
  'setup-password': {
    title: 'Setup Wizard Password',
    summary: 'Protect setup reset/re-entry with a dedicated admin password.',
    steps: [
      'Generate a unique setup-administration password in your password manager. Do not reuse the StockIMS Owner password.',
      'Enter and confirm it in Configure, then select Save. Store it in a restricted vault entry named StockIMS Setup Wizard Password.',
      'Test access to the protected setup/reset operation without completing a destructive reset.',
      'Share it only with administrators authorized to re-enter or reset setup. Rotate it after delivery, administrator departure, or suspected exposure.',
    ],
  },
}

const readFileAsDataUrl = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result)
        return
      }
      reject(new Error('Failed to read image'))
    }
    reader.onerror = () => reject(new Error('Failed to read image'))
    reader.readAsDataURL(file)
  })
}

const ticketFieldUsageGroups: Array<{ field: TicketField; title: string; keys: TicketUsageKey[] }> = [
  { field: 'onboarding', title: 'Onboarding Ticket', keys: ['onboarding.employee'] },
  { field: 'offboarding', title: 'Offboarding Ticket', keys: ['offboarding.employee'] },
  {
    field: 'request',
    title: 'Request Ticket',
    keys: ['request.assignEquipment', 'request.assignLicense', 'request.recoverEquipment', 'request.transferEquipment'],
  },
  { field: 'purchase', title: 'Purchase Ticket', keys: ['purchase.addEquipment', 'purchase.assignEquipment'] },
]

const getStatus = (integration: Integration): 'Enabled' | 'Disabled' | 'Not Configured' => {
  if (!integration.config) return 'Not Configured'
  try {
    const config = JSON.parse(integration.config)
    if (Object.keys(config).length === 0) return 'Not Configured'
    if (integration.enabled) return 'Enabled'
    return 'Disabled'
  } catch {
    return 'Not Configured'
  }
}

const getEnterpriseStatusTone = (status: string): 'neutral' | 'success' | 'warning' | 'danger' | 'info' => {
  if (status === 'Enabled' || status === 'Connected' || status === 'Configured') return 'success'
  if (status === 'Disabled') return 'warning'
  if (status === 'Not Configured') return 'neutral'
  return 'info'
}

const isMaskedValue = (value: string): boolean => {
  return value.startsWith('*') && value.length > 4
}

function useIntegrationsPage() {
  const { data: session } = useSession()
  const router = useRouter()
  const searchParams = useSearchParams()
  const toast = useToast()
  const [integrations, setIntegrations] = useState<Integration[]>([])
  const [section, setSection] = useState<IntegrationSection>(() => searchParams.get('section') === 'settings' ? 'settings' : 'integrations')
  const [loading, setLoading] = useState(true)
  const [selectedIntegrationId, setSelectedIntegrationId] = useState(() => searchParams.get('integration') || 'smtp')
  const [azureDialogOpen, setAzureDialogOpen] = useState(false)
  const [jiraDialogOpen, setJiraDialogOpen] = useState(false)
  const [azureConfig, setAzureConfig] = useState<AzureSSOConfig>({ clientId: '', clientSecret: '', tenantId: '' })
  const [azureEnabled, setAzureEnabled] = useState(false)

  const [jiraConfig, setJiraConfig] = useState<JiraConfig>(DEFAULT_TICKET_SETTINGS)
  const [jiraEnabled, setJiraEnabled] = useState(false)
  const [azureSaving, setAzureSaving] = useState(false)
  const [azureRuntimeConfigured, setAzureRuntimeConfigured] = useState(false)
  const [qrProtectionDialogOpen, setQrProtectionDialogOpen] = useState(false)
  const [qrProtectionConfig, setQrProtectionConfig] = useState({
    enabled: true,
  })
  const [qrProtectionConfigured, setQrProtectionConfigured] = useState(false)
  const [backupDialogOpen, setBackupDialogOpen] = useState(false)
  const [exportDialogOpen, setExportDialogOpen] = useState(false)
  const [stockyDialogOpen, setStockyDialogOpen] = useState(false)
  const [auditReportsDialogOpen, setAuditReportsDialogOpen] = useState(false)
  const [notificationIntegrationsDialogOpen, setNotificationIntegrationsDialogOpen] = useState(false)
  const [notificationProviderName, setNotificationProviderName] = useState('email_smtp')
  const [mdmDirectorySyncDialogOpen, setMdmDirectorySyncDialogOpen] = useState(false)
  const [mdmProviderName, setMdmProviderName] = useState('mdm_entra')
  const [stockyRuntimeStatus, setStockyRuntimeStatus] = useState<StockyRuntimeStatus | null>(null)
  const [azureMonitorDialogOpen, setAzureMonitorDialogOpen] = useState(false)
  const [workflowFieldSettingsDialogOpen, setWorkflowFieldSettingsDialogOpen] = useState(false)
  const [workflowDocumentsDialogOpen, setWorkflowDocumentsDialogOpen] = useState(false)
  const [networkingFieldsDialogOpen, setNetworkingFieldsDialogOpen] = useState(false)
  const [costSettingsDialogOpen, setCostSettingsDialogOpen] = useState(false)
  const [assetTagSettingsOpen, setAssetTagSettingsOpen] = useState(false)
  const [licenseInventorySettingsOpen, setLicenseInventorySettingsOpen] = useState(false)
  const [networkingFieldSettings, setNetworkingFieldSettings] = useState<NetworkingFieldSettings>(DEFAULT_NETWORKING_FIELD_SETTINGS)
  const [networkingFieldsSaving, setNetworkingFieldsSaving] = useState(false)
  const [brandingDialogOpen, setBrandingDialogOpen] = useState(false)
  const [brandingSettings, setBrandingSettings] = useState<BrandingSettings>(DEFAULT_BRANDING_SETTINGS)
  const [brandingDraft, setBrandingDraft] = useState<BrandingSettings>(DEFAULT_BRANDING_SETTINGS)
  const [brandingSaving, setBrandingSaving] = useState(false)
  const [instructionIntegrationId, setInstructionIntegrationId] = useState<string | null>(null)

  const canManageUsers = (session?.user as any)?.canManageUsers === true
  const canManage = canManageUsers
  const canMutateSettings = canManage
  const canView = true // All authenticated users can view integrations (manage operations require permissions)

  const fetchIntegrations = useCallback(async () => {
    try {
      const response = await fetch('/api/integrations')
      if (!response.ok) throw new Error('Failed to fetch integrations')
      const data = await response.json()
      setIntegrations(data)

      const networkingFieldsResponse = await fetch('/api/settings/networking-fields', { cache: 'no-store' })
      if (networkingFieldsResponse.ok) {
        const networkingFieldsData = await networkingFieldsResponse.json()
        setNetworkingFieldSettings(networkingFieldsData.settings || DEFAULT_NETWORKING_FIELD_SETTINGS)
      }

      try {
        const stockyResponse = await fetch('/api/stocky/status', { cache: 'no-store' })
        if (stockyResponse.ok) {
          setStockyRuntimeStatus(await stockyResponse.json())
        }
      } catch (e) {
        setStockyRuntimeStatus(null)
      }
      
      const azureStatusResponse = await fetch('/api/auth/check-azure-ad', { cache: 'no-store' })
      if (azureStatusResponse.ok) {
        const azureStatus = await azureStatusResponse.json()
        setAzureRuntimeConfigured(azureStatus.configured === true)
      } else {
        setAzureRuntimeConfigured(false)
      }
      
      const jiraIntegration = data.find((i: Integration) => i.name === TICKET_SETTINGS_INTEGRATION_NAME)
      if (jiraIntegration) {
        try {
          const config = normalizeTicketSettingsConfig(JSON.parse(jiraIntegration.config))
          setJiraConfig(config)
          setJiraEnabled(jiraIntegration.enabled)
        } catch (e) {
          // Config parsing failed
        }
      }
      
      const qrProtectionIntegration = data.find((i: Integration) => i.name === 'qr_protection')
      if (qrProtectionIntegration) {
        setQrProtectionConfig({
          enabled: qrProtectionIntegration.enabled,
        })
        setQrProtectionConfigured(true)
      } else {
        setQrProtectionConfig({ enabled: true })
        setQrProtectionConfigured(false)
      }

      try {
        const brandingResponse = await fetch('/api/branding', { cache: 'no-store' })
        if (brandingResponse.ok) {
          const brandingData = await brandingResponse.json()
          const normalizedBranding = normalizeBrandingSettings(brandingData.settings)
          setBrandingSettings(normalizedBranding)
          setBrandingDraft(normalizedBranding)
        } else {
          setBrandingSettings(DEFAULT_BRANDING_SETTINGS)
          setBrandingDraft(DEFAULT_BRANDING_SETTINGS)
        }
      } catch (e) {
        setBrandingSettings(DEFAULT_BRANDING_SETTINGS)
        setBrandingDraft(DEFAULT_BRANDING_SETTINGS)
      }
    } catch (error) {
      console.error('Error fetching integrations:', error)
      toast.showError('Failed to load integrations')
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    fetchIntegrations()
  }, [fetchIntegrations])

  useEffect(() => {
    setSection(searchParams.get('section') === 'settings' ? 'settings' : 'integrations')
  }, [searchParams])

  useEffect(() => {
    const requestedIntegration = searchParams.get('integration')
    if (requestedIntegration) {
      setSelectedIntegrationId(requestedIntegration)
    }
  }, [searchParams])

  const getBackupStatus = (): 'Enabled' | 'Disabled' | 'Not Configured' => {
    const backupIntegration = integrations.find(i => i.name === 'backups')
    if (!backupIntegration) return 'Not Configured'
    if (!backupIntegration.config) return 'Not Configured'
    try {
      const config = JSON.parse(backupIntegration.config)
      if (Object.keys(config).length === 0) return 'Not Configured'
      return backupIntegration.enabled ? 'Enabled' : 'Disabled'
    } catch {
      return 'Not Configured'
    }
  }

  const getExportStatus = (): 'Enabled' | 'Disabled' | 'Not Configured' => {
    const exportIntegration = integrations.find(i => i.name === 'export')
    if (!exportIntegration) return 'Not Configured'
    if (!exportIntegration.config) return 'Not Configured'
    try {
      const config = JSON.parse(exportIntegration.config)
      if (Object.keys(config).length === 0) return 'Not Configured'
      return exportIntegration.enabled ? 'Enabled' : 'Disabled'
    } catch {
      return 'Not Configured'
    }
  }

  const getStockyStatus = (): 'Enabled' | 'Disabled' | 'Not Configured' => {
    if (stockyRuntimeStatus?.enabled && stockyRuntimeStatus.configured) return 'Enabled'
    if (stockyRuntimeStatus?.enabled && !stockyRuntimeStatus.configured) return 'Not Configured'

    const stockyIntegration = integrations.find(i => i.name === 'stocky_ai')
    if (!stockyIntegration) return 'Not Configured'
    if (!stockyIntegration.config) return 'Not Configured'
    try {
      const config = JSON.parse(stockyIntegration.config)
      if (!config.configured && !config.apiKey) return 'Not Configured'
      return stockyIntegration.enabled ? 'Enabled' : 'Disabled'
    } catch {
      return 'Not Configured'
    }
  }

  const handleAzureSave = async () => {
    if (!canManage) {
      toast.showError('You do not have permission to manage integrations')
      return
    }
    // Get existing config to check if we have all required values
    let azureIntegration = integrations.find(i => i.name === 'azure_sso')
    let integrationId: string
    
    // If integration doesn't exist, create it first
    if (!azureIntegration) {
      try {
        const createResponse = await fetch('/api/integrations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'azure_sso',
            enabled: false,
            config: {
              clientId: '',
              clientSecret: '',
              tenantId: '',
            },
          }),
        })

        if (!createResponse.ok) {
          const errorData = await createResponse.json().catch(() => ({ error: 'Failed to create Azure SSO integration' }))
          throw new Error(errorData.error || 'Failed to create Azure SSO integration')
        }

        const createdIntegration = await createResponse.json()
        integrationId = createdIntegration.id
        
        // Refresh integrations list for next time
        fetchIntegrations()
      } catch (error: any) {
        console.error('Error creating Azure SSO integration:', error)
        toast.showError(error.message || 'Failed to create Azure SSO integration. Please refresh the page.')
        return
      }
    } else {
      integrationId = azureIntegration.id
    }

    // Build config object - only include fields that are not masked and have values
    const configToSave: Partial<AzureSSOConfig> = {}
    
    // Check each field - if it's not masked and has a value, include it
    if (azureConfig.clientId && !isMaskedValue(azureConfig.clientId) && azureConfig.clientId.trim()) {
      configToSave.clientId = azureConfig.clientId.trim()
    }
    if (azureConfig.clientSecret && !isMaskedValue(azureConfig.clientSecret) && azureConfig.clientSecret.trim()) {
      configToSave.clientSecret = azureConfig.clientSecret.trim()
    }
    if (azureConfig.tenantId && !isMaskedValue(azureConfig.tenantId) && azureConfig.tenantId.trim()) {
      configToSave.tenantId = azureConfig.tenantId.trim()
    }

    // Get existing config to validate we have all required values
    let existingConfig: AzureSSOConfig = { clientId: '', clientSecret: '', tenantId: '' }
    try {
      if (azureIntegration?.config) {
        existingConfig = JSON.parse(azureIntegration.config)
      }
    } catch (e) {
      // If parsing fails, use empty
    }

    // Validate: we need either new values or existing values for all fields
    const hasClientId = configToSave.clientId || (existingConfig.clientId && !isMaskedValue(existingConfig.clientId))
    const hasClientSecret = configToSave.clientSecret || (existingConfig.clientSecret && !isMaskedValue(existingConfig.clientSecret))
    const hasTenantId = configToSave.tenantId || (existingConfig.tenantId && !isMaskedValue(existingConfig.tenantId))

    if (!hasClientId || !hasClientSecret || !hasTenantId) {
      toast.showError('Please fill in all required fields')
      return
    }

    setAzureSaving(true)
    try {
      console.log('[Azure SSO] Saving config:', { enabled: azureEnabled, configKeys: Object.keys(configToSave) })

      const response = await fetch(`/api/integrations/${integrationId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: azureEnabled,
          config: configToSave,
        }),
      })

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({ error: 'Failed to save configuration' }))
        console.error('[Azure SSO] Save failed:', errorData)
        throw new Error(errorData.error || 'Failed to save configuration')
      }

      const result = await response.json()
      console.log('[Azure SSO] Save successful')

      toast.showSuccess('Azure SSO configuration saved. Please restart the server for changes to take effect.')
      setAzureDialogOpen(false)
      fetchIntegrations()
      // Dispatch event to notify other components
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('integrationsChanged'))
      }
    } catch (error: any) {
      console.error('Error saving Azure SSO config:', error)
      toast.showError(error.message || 'Failed to save configuration')
    } finally {
      setAzureSaving(false)
    }
  }

  const handleJiraSave = async () => {
    if (!canManage) return
    try {
      const jiraIntegration = integrations.find(i => i.name === TICKET_SETTINGS_INTEGRATION_NAME)
      const response = await fetch(jiraIntegration ? `/api/integrations/${jiraIntegration.id}` : '/api/integrations', {
        method: jiraIntegration ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(!jiraIntegration && { name: TICKET_SETTINGS_INTEGRATION_NAME }),
          enabled: jiraEnabled,
          config: normalizeTicketSettingsConfig(jiraConfig),
        }),
      })

      if (!response.ok) throw new Error('Failed to save configuration')

      toast.showSuccess('Custom ticket settings saved successfully.')
      setJiraDialogOpen(false)
      fetchIntegrations()
      // Dispatch event to notify other components
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('integrationsChanged'))
      }
    } catch (error) {
      console.error('Error saving ticket settings:', error)
      toast.showError('Failed to save configuration')
    }
  }

  const handleTicketPlatformChange = (platform: string) => {
    const selectedPlatform = platform as JiraConfig['platform']
    setJiraConfig({
      ...jiraConfig,
      platform: selectedPlatform,
      urlTemplate: getPlatformUrlTemplate(selectedPlatform),
    })
  }

  const handleTicketUsageChange = (key: TicketUsageKey, enabled: boolean) => {
    setJiraConfig({
      ...jiraConfig,
      fieldUsage: {
        ...jiraConfig.fieldUsage,
        [key]: enabled,
      },
    })
  }

  const handleBrandingLogoUpload = async (file: File | null) => {
    if (!file) {
      return
    }
    if (!file.type.startsWith('image/')) {
      toast.showError('Please upload an image file')
      return
    }

    if (file.size > MAX_BRANDING_LOGO_SIZE_BYTES) {
      toast.showError('Logo image must be 512 KB or smaller')
      return
    }

    try {
      const dataUrl = await readFileAsDataUrl(file)
      setBrandingDraft((current) => ({
        ...current,
        logoUrl: dataUrl,
        configured: true,
      }))
    } catch (error) {
      console.error('Error reading branding logo:', error)
      toast.showError('Failed to read logo image')
    }
  }

  const handleBrandingSave = async () => {
    if (!canManage) {
      toast.showError('You do not have permission to manage integrations')
      return
    }
    const normalizedBranding = normalizeBrandingSettings(brandingDraft)
    if (brandingDraft.logoUrl.trim() && !normalizedBranding.logoUrl) {
      toast.showError('Logo must be a valid HTTP(S), relative, or supported image data URL')
      return
    }

    if (brandingDraft.websiteUrl.trim() && !normalizedBranding.websiteUrl) {
      toast.showError('Website must be a valid HTTP(S) or relative URL')
      return
    }

    setBrandingSaving(true)
    try {
      const response = await fetchWithCsrf('/api/branding', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(normalizedBranding),
      })

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({ error: 'Failed to save branding settings' }))
        throw new Error(errorData.error || 'Failed to save branding settings')
      }

      const result = await response.json()
      const savedSettings = normalizeBrandingSettings(result.settings)
      setBrandingSettings(savedSettings)
      setBrandingDraft(savedSettings)
      setBrandingDialogOpen(false)
      toast.showSuccess('Application company branding updated successfully')

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('branding-settings-changed', { detail: { settings: savedSettings } }))
      }
    } catch (error: any) {
      console.error('Error saving branding settings:', error)
      toast.showError(error.message || 'Failed to save branding settings')
    } finally {
      setBrandingSaving(false)
    }
  }

  const handleAzureFieldChange = (field: keyof AzureSSOConfig, value: string) => {
    // If user clears a masked value, keep it masked (don't update)
    if (isMaskedValue(azureConfig[field]) && !value) {
      return
    }
    setAzureConfig({ ...azureConfig, [field]: value })
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-[1440px] px-4 py-4 md:px-6 md:py-6">
        <div className="rounded-lg border border-border/80 bg-card p-8 text-center text-sm text-muted-foreground shadow-sm">
          Loading integrations...
        </div>
      </div>
    )
  }

  const azureIntegration = integrations.find(i => i.name === 'azure_sso')
  const jiraIntegration = integrations.find(i => i.name === TICKET_SETTINGS_INTEGRATION_NAME)
  const backupIntegration = integrations.find(i => i.name === 'backups')
  const exportIntegration = integrations.find(i => i.name === 'export')
  const stockyStatus = getStockyStatus()
  const notificationIntegrationNames = ['email_smtp', 'slack', 'teams']
  const notificationIntegrations = integrations.filter((integration) => notificationIntegrationNames.includes(integration.name))
  const notificationIntegrationsStatus =
    notificationIntegrations.some((integration) => getStatus(integration) === 'Enabled')
      ? 'Enabled'
      : notificationIntegrations.some((integration) => getStatus(integration) !== 'Not Configured')
        ? 'Configured'
        : 'Not Configured'
  const mdmIntegrationNames = ['mdm_entra', 'mdm_intune', 'mdm_jamf']
  const mdmIntegrations = integrations.filter((integration) => mdmIntegrationNames.includes(integration.name))
  const mdmDirectorySyncStatus =
    mdmIntegrations.some((integration) => getStatus(integration) === 'Enabled')
      ? 'Enabled'
      : mdmIntegrations.some((integration) => getStatus(integration) !== 'Not Configured')
        ? 'Configured'
        : 'Not Configured'
  const getNamedIntegrationStatus = (name: string) => {
    const integration = integrations.find((item) => item.name === name)
    return integration ? getStatus(integration) : 'Not Configured'
  }

  const handleNetworkingFieldsSave = async () => {
    if (!canManage) return
    setNetworkingFieldsSaving(true)
    try {
      const response = await fetch('/api/settings/networking-fields', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(networkingFieldSettings),
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error || 'Failed to save networking fields')
      setNetworkingFieldSettings(payload.settings)
      setNetworkingFieldsDialogOpen(false)
      toast.showSuccess('Networking fields saved')
      window.dispatchEvent(new CustomEvent('networkingFieldsChanged'))
    } catch (error) {
      toast.showError(error instanceof Error ? error.message : 'Failed to save networking fields')
    } finally {
      setNetworkingFieldsSaving(false)
    }
  }
  const brandingLogoPreview = brandingDraft.logoUrl.trim()
  const environmentLabel = 'Production'
  const integrationRows = [
    {
      id: 'smtp',
      name: 'SMTP Email',
      description: 'Outgoing email notifications',
      status: getNamedIntegrationStatus('email_smtp'),
      owner: 'Admin',
      environment: environmentLabel,
      category: 'Connections',
      configKey: 'email_smtp',
      icon: BellRinging,
      onConfigure: () => {
        setNotificationProviderName('email_smtp')
        setNotificationIntegrationsDialogOpen(true)
      },
    },
    {
      id: 'slack',
      name: 'Slack Webhook',
      description: 'Slack notifications',
      status: getNamedIntegrationStatus('slack'),
      owner: 'Admin',
      environment: environmentLabel,
      category: 'Connections',
      configKey: 'slack',
      icon: BellRinging,
      onConfigure: () => {
        setNotificationProviderName('slack')
        setNotificationIntegrationsDialogOpen(true)
      },
    },
    {
      id: 'teams',
      name: 'Teams Webhook',
      description: 'Microsoft Teams notifications',
      status: getNamedIntegrationStatus('teams'),
      owner: 'Admin',
      environment: environmentLabel,
      category: 'Connections',
      configKey: 'teams',
      icon: BellRinging,
      onConfigure: () => {
        setNotificationProviderName('teams')
        setNotificationIntegrationsDialogOpen(true)
      },
    },
    {
      id: 'entra',
      name: 'Entra Directory',
      description: 'Directory and identity sync',
      status: getNamedIntegrationStatus('mdm_entra'),
      owner: 'IT Admin',
      environment: environmentLabel,
      category: 'Connections',
      configKey: 'mdm_entra',
      icon: ShieldCheck,
      onConfigure: () => {
        setMdmProviderName('mdm_entra')
        setMdmDirectorySyncDialogOpen(true)
      },
    },
    {
      id: 'intune',
      name: 'Intune MDM',
      description: 'Microsoft Intune device import',
      status: getNamedIntegrationStatus('mdm_intune'),
      owner: 'IT Admin',
      environment: environmentLabel,
      category: 'Connections',
      configKey: 'mdm_intune',
      icon: Database,
      onConfigure: () => {
        setMdmProviderName('mdm_intune')
        setMdmDirectorySyncDialogOpen(true)
      },
    },
    {
      id: 'jamf',
      name: 'Jamf',
      description: 'Apple device management',
      status: getNamedIntegrationStatus('mdm_jamf'),
      owner: 'IT Admin',
      environment: environmentLabel,
      category: 'Connections',
      configKey: 'mdm_jamf',
      icon: Database,
      onConfigure: () => {
        setMdmProviderName('mdm_jamf')
        setMdmDirectorySyncDialogOpen(true)
      },
    },
    {
      id: 'stocky',
      name: 'Stocky AI',
      description: 'Read-only AI data provider',
      status: stockyStatus,
      owner: 'Admin',
      environment: environmentLabel,
      category: 'Platform Settings',
      configKey: 'stocky_ai',
      icon: Pulse,
      onConfigure: () => setStockyDialogOpen(true),
    },
    {
      id: 'audit-reports',
      name: 'Audit Reports',
      description: 'Audit trail event coverage and retention controls',
      status: 'Configured',
      owner: 'Security',
      environment: environmentLabel,
      category: 'Platform Settings',
      configKey: 'audit_reports',
      icon: ShieldCheck,
      onConfigure: () => setAuditReportsDialogOpen(true),
    },
    {
      id: 'networking-fields',
      name: 'Networking Inventory Fields',
      description: 'Choose the details collected for network equipment',
      status: 'Configured',
      owner: 'Admin',
      environment: environmentLabel,
      category: 'Platform Settings',
      configKey: 'networking_fields',
      icon: PlugsConnected,
      onConfigure: () => setNetworkingFieldsDialogOpen(true),
    },
    {
      id: 'costs-currency',
      name: 'Costs and Currency',
      description: 'Organization-wide cost visibility and currency',
      status: 'Configured',
      owner: 'Admin',
      environment: environmentLabel,
      category: 'Platform Settings',
      configKey: 'costs_currency',
      icon: Database,
      onConfigure: () => setCostSettingsDialogOpen(true),
    },
    {
      id: 'license-inventory-settings', name: 'Licenses Tracking Mode', description: 'Informative or digital license tracking mode', status: 'Configured', owner: 'Admin', environment: environmentLabel, category: 'Platform Settings', configKey: 'license_inventory_settings', icon: Key, onConfigure: () => setLicenseInventorySettingsOpen(true),
    },
    {
      id: 'asset-tag-format',
      name: 'Asset Tag Format',
      description: 'Prefixes and permanent identity numbering for every inventory type',
      status: 'Configured',
      owner: 'Admin',
      environment: environmentLabel,
      category: 'Platform Settings',
      configKey: 'asset_tag_format',
      icon: QrCode,
      onConfigure: () => setAssetTagSettingsOpen(true),
    },
    {
      id: 'qr-protection',
      name: 'QR Codes',
      description: 'QR code access protection',
      status: qrProtectionConfigured ? (qrProtectionConfig.enabled ? 'Enabled' : 'Disabled') : 'Not Configured',
      owner: 'Security',
      environment: environmentLabel,
      category: 'Platform Settings',
      configKey: 'qr_protection',
      icon: QrCode,
      onConfigure: () => setQrProtectionDialogOpen(true),
    },
    {
      id: 'export',
      name: 'Export Configurator',
      description: 'Available export formats and controls',
      status: getExportStatus(),
      owner: 'Admin',
      environment: environmentLabel,
      category: 'Platform Settings',
      configKey: 'export',
      icon: Database,
      onConfigure: () => setExportDialogOpen(true),
    },
    {
      id: 'backup-settings',
      name: 'Backup Configurator',
      description: 'Storage destination, retention, and schedule',
      status: getBackupStatus(),
      owner: 'Admin',
      environment: environmentLabel,
      category: 'Platform Settings',
      configKey: 'backups',
      icon: Database,
      onConfigure: () => setBackupDialogOpen(true),
    },
    {
      id: 'branding',
      name: 'Application Company Branding',
      description: 'Company name, logo, and workspace identity',
      status: brandingSettings.configured ? 'Configured' : 'Not Configured',
      owner: 'Admin',
      environment: environmentLabel,
      category: 'Platform Settings',
      configKey: 'branding',
      icon: ImageIcon,
      onConfigure: () => {
        setBrandingDraft(brandingSettings)
        setBrandingDialogOpen(true)
      },
    },
    {
      id: 'azure-sso',
      name: 'Azure SSO',
      description: 'Microsoft Entra login — configured in deployment environment',
      status: azureRuntimeConfigured ? 'Configured' : 'Not Configured',
      owner: 'Admin',
      environment: environmentLabel,
      category: 'Connections',
      configKey: 'azure_sso',
      icon: ShieldCheck,
      hideConfigure: true,
      onConfigure: () => undefined,
    },
    {
      id: 'ticket-settings',
      name: 'Custom Ticketing Format',
      description: 'Ticket linking, formats, and field visibility',
      status: jiraIntegration ? getStatus(jiraIntegration) : 'Not Configured',
      owner: 'Admin',
      environment: environmentLabel,
      category: 'Platform Settings',
      configKey: TICKET_SETTINGS_INTEGRATION_NAME,
      icon: PlugsConnected,
      onConfigure: () => {
        if (jiraIntegration) {
          try {
            const config = normalizeTicketSettingsConfig(JSON.parse(jiraIntegration.config))
            setJiraConfig(config)
            setJiraEnabled(jiraIntegration.enabled)
          } catch (e) {
            setJiraConfig(DEFAULT_TICKET_SETTINGS)
            setJiraEnabled(false)
          }
        } else {
          setJiraConfig(DEFAULT_TICKET_SETTINGS)
          setJiraEnabled(false)
        }
        setJiraDialogOpen(true)
      },
    },
    {
      id: 'workflow-fields',
      name: 'Onboarding / Offboarding Workflow Fields',
      description: 'Quick onboarding and offboarding fields',
      status: 'Configured',
      owner: 'Admin',
      environment: environmentLabel,
      category: 'Platform Settings',
      configKey: 'workflow_fields',
      icon: PlugsConnected,
      onConfigure: () => setWorkflowFieldSettingsDialogOpen(true),
    },
    {
      id: 'workflow-documents',
      name: 'Onboarding and Offboarding Documents Settings',
      description: 'Choose the content included in branded employee handover and recovery PDFs',
      status: getNamedIntegrationStatus('onboarding_offboarding_documents'),
      owner: 'Admin',
      environment: environmentLabel,
      category: 'Platform Settings',
      configKey: 'onboarding_offboarding_documents',
      icon: FileText,
      onConfigure: () => setWorkflowDocumentsDialogOpen(true),
    },
    {
      id: 'azure-monitor',
      name: 'Azure Monitor',
      description: 'Optional host-log monitoring configured at deployment',
      status: 'Deployment Required',
      owner: 'Security',
      environment: environmentLabel,
      category: 'Connections',
      configKey: 'azure_monitor',
      icon: Activity,
      hideConfigure: true,
      onConfigure: () => undefined,
    },
  ]
  const sectionOrder = section === 'integrations' ? INTEGRATION_SECTION_ORDER : SETTINGS_SECTION_ORDER
  const visibleIntegrationRows = integrationRows
    .filter((integration) => section === 'integrations' ? integration.category === 'Connections' : integration.category === 'Platform Settings')
    .toSorted((left, right) => sectionOrder.indexOf(left.id) - sectionOrder.indexOf(right.id))
  const selectedInstructions = instructionIntegrationId ? INTEGRATION_INSTRUCTIONS[instructionIntegrationId] : null

  const selectIntegration = (integrationId: string) => {
    setSelectedIntegrationId(integrationId)
    const params = new URLSearchParams(searchParams.toString())
    params.set('tab', 'integrations-settings')
    params.set('integration', integrationId)
    router.replace(`/manage?${params.toString()}`, { scroll: false })
  }

  const handleTicketNumberLengthChange = (value: string) => {
    const parsedLength = Number.parseInt(value, 10)
    if (!Number.isInteger(parsedLength)) return

    const ticketNumberLength = Math.min(
      MAX_TICKET_NUMBER_LENGTH,
      Math.max(MIN_TICKET_NUMBER_LENGTH, parsedLength),
    )
    setJiraConfig((current) => ({
      ...current,
      ticketNumberLength,
      onboardingFormat: applyTicketNumberLength(current.onboardingFormat, ticketNumberLength),
      offboardingFormat: applyTicketNumberLength(current.offboardingFormat, ticketNumberLength),
      requestFormat: applyTicketNumberLength(current.requestFormat, ticketNumberLength),
      purchaseFormat: applyTicketNumberLength(current.purchaseFormat, ticketNumberLength),
    }))
  }
  const selectSection = (nextSection: IntegrationSection) => {
    setSection(nextSection)
    setInstructionIntegrationId(null)
    const params = new URLSearchParams(searchParams.toString())
    params.set('tab', 'integrations-settings')
    params.set('section', nextSection)
    params.delete('integration')
    router.replace(`/manage?${params.toString()}`, { scroll: false })
  }
  const openIntegrationPanel = (integration: (typeof integrationRows)[number]) => {
    selectIntegration(integration.id)
    if (integration.hideConfigure) {
      setInstructionIntegrationId(integration.id)
      return
    }
    integration.onConfigure()
  }
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Integrations &amp; Settings</h1>
          <p className="mt-0.5 text-xs text-muted-foreground">System integrations, exports, backups, and workspace configuration.</p>
        </div>
      </div>

       <div className="flex gap-1 rounded-lg border border-border/80 bg-muted/30 p-1">
         {([
           ['integrations', 'Integrations'],
           ['settings', 'Settings'],
         ] as const).map(([value, label]) => (
           <button
             key={value}
             type="button"
             onClick={() => selectSection(value)}
             className={cn(
               'inline-flex h-9 items-center rounded-[4px] px-4 text-sm font-medium transition-colors',
               section === value ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground',
             )}
           >
             {label}
           </button>
         ))}
       </div>

       <div className="min-h-[620px]">
        <EnterprisePanel
           title={section === 'integrations' ? 'Integrations' : 'Settings'}
          icon={PlugsConnected}
           action={<EnterpriseStatusChip tone="info">{visibleIntegrationRows.length} {section === 'integrations' ? 'integrations' : 'settings'}</EnterpriseStatusChip>}
          contentClassName="p-0"
        >
          <div className="space-y-3 p-3 md:hidden">
            {visibleIntegrationRows.map((integration) => {
                  const Icon = integration.icon
                  return (
                    <button
                      key={`${integration.id}-card`}
                      type="button"
                      className={cn(
                        'w-full rounded-lg border border-border/80 bg-card p-3 text-left transition-[border-color,background-color] hover:border-primary/30 hover:bg-muted/25',
                      )}
                      onClick={() => openIntegrationPanel(integration)}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-start gap-3">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border/70 bg-muted/35 text-muted-foreground">
                            <Icon className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold">{integration.name}</div>
                            <div className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{integration.description}</div>
                          </div>
                        </div>
                        <EnterpriseStatusChip tone={getEnterpriseStatusTone(integration.status)}>{integration.status}</EnterpriseStatusChip>
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border/70 pt-3 text-xs">
                        <div>
                          <div className="text-[11px] text-muted-foreground">Owner</div>
                          <div className="mt-0.5 truncate font-medium">{integration.owner}</div>
                        </div>
                        <div>
                          <div className="text-[11px] text-muted-foreground">Environment</div>
                          <div className="mt-0.5">
                            <EnterpriseStatusChip tone="success">{integration.environment}</EnterpriseStatusChip>
                          </div>
                        </div>
                      </div>
                      <div className="mt-3 flex flex-wrap justify-end gap-2">
                        {INTEGRATION_INSTRUCTIONS[integration.id] ? <Button
                          variant="ghost"
                          size="sm"
                          className="h-8"
                          onClick={(event) => {
                            event.stopPropagation()
                            setInstructionIntegrationId(integration.id)
                          }}
                          aria-label={`Instructions for ${integration.name}`}
                          title={`Instructions for ${integration.name}`}
                        >
                          <Info className="mr-1.5 h-3.5 w-3.5" />
                          Instructions
                        </Button> : null}
                        {!integration.hideConfigure ? <Button
                          variant="outline"
                          size="sm"
                          className="h-8"
                          onClick={(event) => {
                            event.stopPropagation()
                            integration.onConfigure()
                          }}
                          disabled={!canView}
                          aria-label={`Configure ${integration.name}`}
                          title={`Configure ${integration.name}`}
                        >
                          <Gear className="mr-1.5 h-3.5 w-3.5" />
                          Configure
                        </Button> : null}
                      </div>
                    </button>
                  )
                })}
          </div>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border/80 bg-muted/35 text-[11px] uppercase tracking-[0.06em] text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-semibold">Integration</th>
                  <th className="px-3 py-2 font-semibold">Status</th>
                  <th className="px-3 py-2 font-semibold">Last Sync</th>
                  <th className="px-3 py-2 font-semibold">Owner</th>
                  <th className="px-3 py-2 font-semibold">Environment</th>
                  <th className="px-3 py-2 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleIntegrationRows.map((integration) => {
                      const Icon = integration.icon
                      return (
                        <tr
                          key={integration.id}
                          className={cn(
                            'border-b border-border/60 last:border-0 hover:bg-muted/30',
                          )}
                        >
                          <td className="px-3 py-3">
                            <div className="flex min-w-0 items-center gap-3">
                              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border/70 bg-muted/35 text-muted-foreground">
                                <Icon className="h-4 w-4" />
                              </span>
                              <div className="min-w-0">
                                <button
                                  type="button"
                                  className="block max-w-full truncate text-left text-sm font-semibold hover:underline"
                                  onClick={() => openIntegrationPanel(integration)}
                                >
                                  {integration.name}
                                </button>
                                <div className="truncate text-xs text-muted-foreground">{integration.description}</div>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <EnterpriseStatusChip tone={getEnterpriseStatusTone(integration.status)}>{integration.status}</EnterpriseStatusChip>
                          </td>
                          <td className="px-3 py-3 text-muted-foreground">Managed in app</td>
                          <td className="px-3 py-3 text-muted-foreground">{integration.owner}</td>
                          <td className="px-3 py-3">
                            <EnterpriseStatusChip tone="success">{integration.environment}</EnterpriseStatusChip>
                          </td>
                          <td className="px-3 py-3 text-right">
                            <div className="flex justify-end gap-2">
                              {INTEGRATION_INSTRUCTIONS[integration.id] ? <Button
                                variant="ghost"
                                size="sm"
                                className="h-8"
                                onClick={(event) => {
                                  event.stopPropagation()
                                  setInstructionIntegrationId(integration.id)
                                }}
                                aria-label={`Instructions for ${integration.name}`}
                                title={`Instructions for ${integration.name}`}
                              >
                                <Info className="mr-1.5 h-3.5 w-3.5" />
                                Instructions
                              </Button> : null}
                              {!integration.hideConfigure ? <Button
                                variant="outline"
                                size="sm"
                                className="h-8"
                                onClick={(event) => {
                                  event.stopPropagation()
                                  integration.onConfigure()
                                }}
                                disabled={!canView}
                                aria-label={`Configure ${integration.name}`}
                                title={`Configure ${integration.name}`}
                              >
                                <Gear className="mr-1.5 h-3.5 w-3.5" />
                                Configure
                              </Button> : null}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
              </tbody>
            </table>
          </div>
        </EnterprisePanel>
      </div>

      <DetailSidePanel
        open={Boolean(selectedInstructions)}
        onOpenChange={(open) => {
          if (!open) setInstructionIntegrationId(null)
        }}
        title={selectedInstructions?.title || 'Instructions'}
        description={selectedInstructions?.summary}
        size="compact"
        contentClassName="px-4 py-4"
      >
        {selectedInstructions ? (
          <DetailSidePanelSections>
            <section className="space-y-2">
              <h3 className="text-sm font-semibold">Setup Steps</h3>
              <ol className="space-y-2">
                {selectedInstructions.steps.map((step, index) => (
                  <li key={`${selectedInstructions.title}-step-${index}`} className="flex gap-3 text-sm leading-6">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border/80 bg-muted text-[11px] font-semibold">
                      {index + 1}
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            </section>
            {selectedInstructions.notes?.length ? (
              <section className="space-y-2 rounded-lg border border-border/80 bg-muted/20 p-3">
                <h3 className="text-sm font-semibold">Notes</h3>
                <ul className="space-y-1.5 text-sm leading-6 text-muted-foreground">
                  {selectedInstructions.notes.map((note, index) => (
                    <li key={`${selectedInstructions.title}-note-${index}`}>{note}</li>
                  ))}
                </ul>
              </section>
            ) : null}
            {selectedInstructions.links?.length ? (
              <section className="space-y-2">
                <h3 className="text-sm font-semibold">Official resources</h3>
                <div className="flex flex-col items-start gap-2">
                  {selectedInstructions.links.map((link) => (
                    <a
                      key={link.url}
                      href={link.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-sm font-medium text-foreground underline decoration-border underline-offset-4 transition-colors hover:decoration-foreground"
                    >
                      {link.label}
                    </a>
                  ))}
                </div>
              </section>
            ) : null}
          </DetailSidePanelSections>
        ) : null}
      </DetailSidePanel>

      <DetailSidePanel open={costSettingsDialogOpen} onOpenChange={setCostSettingsDialogOpen} title="Costs and Currency" description="Control cost tracking and the currency used everywhere in StockIMS." size="compact">
        <CostSettingsConfig onClose={() => setCostSettingsDialogOpen(false)} />
      </DetailSidePanel>
      <DetailSidePanel open={licenseInventorySettingsOpen} onOpenChange={setLicenseInventorySettingsOpen} title="Licenses Tracking Mode" description="Choose the license workflow that matches your organization. Existing data remains stored when modes change." size="compact"><LicenseInventorySettingsConfig onClose={() => setLicenseInventorySettingsOpen(false)} /></DetailSidePanel>
      <DetailSidePanel open={assetTagSettingsOpen} onOpenChange={setAssetTagSettingsOpen} title="Asset Tag Format" description="Configure prefixes for newly generated inventory tags. Stable type, category, and sequence codes are managed automatically." size="standard">
        <AssetTagSettingsConfig onClose={() => setAssetTagSettingsOpen(false)} />
      </DetailSidePanel>

      <DetailSidePanel open={networkingFieldsDialogOpen} onOpenChange={setNetworkingFieldsDialogOpen} title="Networking Inventory Fields" description="Keep networking inventory minimal or collect additional documentation when needed. Existing values remain stored when fields are hidden." size="compact">
        <div className="space-y-3">
          {([
            ['ipAddress', 'IP address', 'Network address used by the device.'],
            ['macAddress', 'MAC address', 'Hardware network address.'],
            ['model', 'Model', 'Manufacturer model or product family.'],
            ['serialNumber', 'Serial number', 'Manufacturer serial number.'],
            ['room', 'Room', 'Physical room or technical area.'],
            ['rack', 'Rack', 'Rack, cabinet, or enclosure.'],
            ['port', 'Management port', 'Primary documented management or uplink port.'],
            ['status', 'Status', 'Manual Active or Inactive documentation status.'],
            ['notes', 'Notes', 'Free-form operational documentation.'],
          ] as Array<[NetworkingFieldKey, string, string]>).map(([key, label, fieldDescription]) => (
            <div key={key} className="flex items-start justify-between gap-4 rounded-lg border border-border/80 bg-muted/20 p-3">
              <div><Label htmlFor={`networking-field-${key}`}>{label}</Label><p className="mt-1 text-xs text-muted-foreground">{fieldDescription}</p></div>
              <Switch id={`networking-field-${key}`} checked={networkingFieldSettings[key]} onCheckedChange={(checked) => setNetworkingFieldSettings((current) => ({ ...current, [key]: checked }))} disabled={!canMutateSettings} />
            </div>
          ))}
          <div className="flex justify-end gap-2 border-t border-border/70 pt-4"><Button variant="outline" onClick={() => setNetworkingFieldsDialogOpen(false)}>Cancel</Button><Button onClick={() => void handleNetworkingFieldsSave()} disabled={!canMutateSettings || networkingFieldsSaving}>{networkingFieldsSaving ? 'Saving…' : 'Save'}</Button></div>
        </div>
      </DetailSidePanel>

      {false ? (
      <div className="hidden">
        {/* Workspace Branding */}
        <Card className="flex flex-col border-border/80 bg-card shadow-sm">
          <CardHeader>
            <div className="space-y-3">
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                <ImageIcon className="h-4 w-4" />
                Workspace Branding
              </CardTitle>
              <div className="flex items-center justify-between">
                <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                  brandingSettings.configured
                    ? 'bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200'
                    : 'bg-gray-100 text-gray-800 dark:bg-gray-900/50 dark:text-gray-300'
                }`}>
                  {brandingSettings.configured ? 'Configured' : 'Default'}
                </span>
                {canManage && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setBrandingDraft(brandingSettings)
                      setBrandingDialogOpen(true)
                    }}
                  >
                    <Settings className="h-3.5 w-3.5 mr-1.5" />
                    {brandingSettings.configured ? 'Reconfigure' : 'Configure'}
                  </Button>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent className="flex-1">
            <p className="text-sm text-muted-foreground">
              Configure the company name and logo shown in the StockIMS workspace.
            </p>
          </CardContent>
        </Card>

        {/* Stocky AI Assistant */}
        <Card className="flex flex-col border-border/80 bg-card shadow-sm">
          <CardHeader>
            <div className="space-y-3">
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                <span className="relative h-5 w-5 bg-transparent">
                  <NextImage src="/stocky-avatar.png" alt="" fill className="object-contain" />
                </span>
                Stocky AI Assistant
              </CardTitle>
              <div className="flex items-center justify-between">
                <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                  stockyStatus === 'Enabled'
                    ? 'bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200'
                    : stockyStatus === 'Disabled'
                    ? 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'
                    : 'bg-gray-100 text-gray-800 dark:bg-gray-900/50 dark:text-gray-300'
                }`}>
                  {stockyStatus}
                </span>
                {canManage && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setStockyDialogOpen(true)}
                  >
                    <Settings className="h-3.5 w-3.5 mr-1.5" />
                    {stockyStatus !== 'Not Configured' ? 'Reconfigure' : 'Configure'}
                  </Button>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent className="flex-1">
            <p className="text-sm text-muted-foreground">
              Configure Stocky, the read-only AI assistant for inventory, employees, licenses, networking, and activity history.
            </p>
          </CardContent>
        </Card>

        {/* Notifications and Connectors */}
        <Card className="flex flex-col border-border/80 bg-card shadow-sm">
          <CardHeader>
            <div className="space-y-3">
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                <BellRinging className="h-4 w-4" />
                Notifications & Connectors
              </CardTitle>
              <div className="flex items-center justify-between">
                <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                  notificationIntegrationsStatus === 'Enabled'
                    ? 'bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200'
                    : notificationIntegrationsStatus === 'Configured'
                    ? 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'
                    : 'bg-gray-100 text-gray-800 dark:bg-gray-900/50 dark:text-gray-300'
                }`}>
                  {notificationIntegrationsStatus}
                </span>
                {canManage && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setNotificationIntegrationsDialogOpen(true)}
                  >
                    <Settings className="h-3.5 w-3.5 mr-1.5" />
                    Configure
                  </Button>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent className="flex-1">
            <p className="text-sm text-muted-foreground">
              Configure SMTP email, Slack, and Microsoft Teams notification channels.
            </p>
          </CardContent>
        </Card>

        {/* MDM / Directory Sync */}
        <Card className="flex flex-col border-border/80 bg-card shadow-sm">
          <CardHeader>
            <div className="space-y-3">
              <CardTitle className="text-base font-semibold">MDM / Directory Sync</CardTitle>
              <div className="flex items-center justify-between">
                <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                  mdmDirectorySyncStatus === 'Enabled'
                    ? 'bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200'
                    : mdmDirectorySyncStatus === 'Configured'
                    ? 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'
                    : 'bg-gray-100 text-gray-800 dark:bg-gray-900/50 dark:text-gray-300'
                }`}>
                  {mdmDirectorySyncStatus}
                </span>
                {canManage && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setMdmDirectorySyncDialogOpen(true)}
                  >
                    <Settings className="h-3.5 w-3.5 mr-1.5" />
                    Configure
                  </Button>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent className="flex-1">
            <p className="text-sm text-muted-foreground">
              Configure Entra ID, Intune, and Jamf preview-first import/sync connectors.
            </p>
          </CardContent>
        </Card>

        {/* Azure SSO Integration */}
        <Card className="flex flex-col border-border/80 bg-card shadow-sm">
          <CardHeader>
            <div className="space-y-3">
              <CardTitle className="text-base font-semibold">Microsoft Azure SSO Login</CardTitle>
              <div className="flex items-center justify-between">
                <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                  azureIntegration ? (
                    getStatus(azureIntegration!) === 'Enabled'
                      ? 'bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200'
                      : getStatus(azureIntegration!) === 'Disabled'
                      ? 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'
                      : 'bg-gray-100 text-gray-800 dark:bg-gray-900/50 dark:text-gray-300'
                  ) : 'bg-gray-100 text-gray-800 dark:bg-gray-900/50 dark:text-gray-300'
                }`}>
                  {azureIntegration ? getStatus(azureIntegration!) : 'Not Configured'}
                </span>
                {canManage && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      if (azureIntegration) {
                        try {
                          const config = JSON.parse(azureIntegration.config) as AzureSSOConfig
                          setAzureConfig(config)
                          setAzureEnabled(azureIntegration.enabled)
                        } catch (e) {
                          setAzureConfig({ clientId: '', clientSecret: '', tenantId: '' })
                          setAzureEnabled(false)
                        }
                      }
                      setAzureDialogOpen(true)
                    }}
                  >
                    <Settings className="h-3.5 w-3.5 mr-1.5" />
                    {azureIntegration && getStatus(azureIntegration!) !== 'Not Configured' ? 'Reconfigure' : 'Configure'}
                  </Button>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent className="flex-1">
            <p className="text-sm text-muted-foreground">
              Configure Microsoft Azure Active Directory single sign-on authentication.
            </p>
          </CardContent>
        </Card>

        {/* Custom Ticket Settings */}
        <Card className="flex flex-col border-border/80 bg-card shadow-sm">
          <CardHeader>
            <div className="space-y-3">
              <CardTitle className="text-base font-semibold">Custom Ticket Settings</CardTitle>
              <div className="flex items-center justify-between">
                <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                  jiraIntegration ? (
                    getStatus(jiraIntegration!) === 'Enabled'
                      ? 'bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200'
                      : getStatus(jiraIntegration!) === 'Disabled'
                      ? 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'
                      : 'bg-gray-100 text-gray-800 dark:bg-gray-900/50 dark:text-gray-300'
                  ) : 'bg-gray-100 text-gray-800 dark:bg-gray-900/50 dark:text-gray-300'
                }`}>
                  {jiraIntegration ? getStatus(jiraIntegration!) : 'Not Configured'}
                </span>
                {canManage && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      if (jiraIntegration) {
                        try {
                          const config = normalizeTicketSettingsConfig(JSON.parse(jiraIntegration.config))
                          setJiraConfig(config)
                          setJiraEnabled(jiraIntegration.enabled)
                        } catch (e) {
                          setJiraConfig(DEFAULT_TICKET_SETTINGS)
                          setJiraEnabled(false)
                        }
                      } else {
                        setJiraConfig(DEFAULT_TICKET_SETTINGS)
                        setJiraEnabled(false)
                      }
                      setJiraDialogOpen(true)
                    }}
                  >
                    <Settings className="h-3.5 w-3.5 mr-1.5" />
                    {jiraIntegration && getStatus(jiraIntegration!) !== 'Not Configured' ? 'Reconfigure' : 'Configure'}
                  </Button>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent className="flex-1">
            <p className="text-sm text-muted-foreground">
              Configure external ticket references, URL linking, prefixes, and where ticket fields appear.
            </p>
          </CardContent>
        </Card>

        {/* QR Protection Integration */}
        <Card className="flex flex-col border-border/80 bg-card shadow-sm">
          <CardHeader>
            <div className="space-y-3">
              <CardTitle className="text-base font-semibold">QR Protection</CardTitle>
              <div className="flex items-center justify-between">
                <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                  qrProtectionConfigured ? (
                    qrProtectionConfig.enabled
                      ? 'bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200'
                      : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'
                  ) : 'bg-gray-100 text-gray-800 dark:bg-gray-900/50 dark:text-gray-300'
                }`}>
                  {qrProtectionConfigured ? (qrProtectionConfig.enabled ? 'Enabled' : 'Disabled') : 'Not Configured'}
                </span>
                {canManage && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setQrProtectionDialogOpen(true)
                    }}
                  >
                    <Settings className="h-3.5 w-3.5 mr-1.5" />
                    {qrProtectionConfigured ? 'Reconfigure' : 'Configure'}
                  </Button>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent className="flex-1">
            <p className="text-sm text-muted-foreground">
              Configure PIN protection for employee QR code access.
            </p>
          </CardContent>
        </Card>

        {/* Workflow Field Settings */}
        <Card className="flex flex-col border-border/80 bg-card shadow-sm">
          <CardHeader>
            <div className="space-y-3">
              <CardTitle className="text-base font-semibold">Workflow Field Settings</CardTitle>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200">
                  Configurable
                </span>
                {canManage && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setWorkflowFieldSettingsDialogOpen(true)
                    }}
                  >
                    <Settings className="h-3.5 w-3.5 mr-1.5" />
                    Configure
                  </Button>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent className="flex-1">
            <p className="text-sm text-muted-foreground">
              Rename, hide, or require fields in Quick Onboarding and Quick Offboarding workflows.
            </p>
          </CardContent>
        </Card>

        {/* Backup Configuration */}
        <Card className="flex flex-col border-border/80 bg-card shadow-sm">
          <CardHeader>
            <div className="space-y-3">
              <CardTitle className="text-base font-semibold">Backups</CardTitle>
              <div className="flex items-center justify-between">
                <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                  getBackupStatus() === 'Enabled'
                    ? 'bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200'
                    : getBackupStatus() === 'Disabled'
                    ? 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'
                    : 'bg-gray-100 text-gray-800 dark:bg-gray-900/50 dark:text-gray-300'
                }`}>
                  {getBackupStatus()}
                </span>
                {canManage && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setBackupDialogOpen(true)
                    }}
                  >
                    <Settings className="h-3.5 w-3.5 mr-1.5" />
                    {getBackupStatus() !== 'Not Configured' ? 'Reconfigure' : 'Configure'}
                  </Button>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent className="flex-1">
            <p className="text-sm text-muted-foreground">
              Configure automatic database backups frequency, retention, and storage location.
            </p>
          </CardContent>
        </Card>

        {/* Export Configuration */}
        <Card className="flex flex-col border-border/80 bg-card shadow-sm">
          <CardHeader>
            <div className="space-y-3">
              <CardTitle className="text-base font-semibold">Export Options</CardTitle>
              <div className="flex items-center justify-between">
                <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                  getExportStatus() === 'Enabled'
                    ? 'bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200'
                    : getExportStatus() === 'Disabled'
                    ? 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'
                    : 'bg-gray-100 text-gray-800 dark:bg-gray-900/50 dark:text-gray-300'
                }`}>
                  {getExportStatus()}
                </span>
                {canManage && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setExportDialogOpen(true)
                    }}
                  >
                    <Settings className="h-3.5 w-3.5 mr-1.5" />
                    {getExportStatus() !== 'Not Configured' ? 'Reconfigure' : 'Configure'}
                  </Button>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent className="flex-1">
            <p className="text-sm text-muted-foreground">
              Configure which export options are available to users.
            </p>
          </CardContent>
        </Card>

        {/* Azure Monitor Integration */}
        {(
        <Card className="flex flex-col border-border/80 bg-card shadow-sm">
          <CardHeader>
            <div className="space-y-3">
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                <Activity className="h-4 w-4" />
                Azure Monitor
              </CardTitle>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-300">
                  Ready
                </span>
                {canView && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setAzureMonitorDialogOpen(true)
                    }}
                  >
                    <Settings className="h-3.5 w-3.5 mr-1.5" />
                    View Setup
                  </Button>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent className="flex-1">
            <p className="text-sm text-muted-foreground">
              Configure Azure Monitor for security event monitoring and alerting. Application is ready to send security events.
            </p>
          </CardContent>
        </Card>
        )}

      </div>
      ) : null}

      {/* Stocky AI Configuration Dialog */}
      <Dialog open={stockyDialogOpen} onOpenChange={setStockyDialogOpen}>
        <DialogContent className="!fixed !bottom-4 !left-auto !right-4 !top-4 !w-[calc(100vw-2rem)] !max-w-[760px] !translate-x-0 !translate-y-0 overflow-y-auto rounded-xl sm:!w-[min(calc(100vw-2rem),760px)]">
          <DialogHeader>
            <DialogTitle>Configure Stocky AI</DialogTitle>
            <DialogDescription>
              Connect an OpenAI-compatible provider and define read-only assistant rules.
            </DialogDescription>
          </DialogHeader>
          <StockyConfig
            onClose={() => setStockyDialogOpen(false)}
            onSaved={() => {
              fetchIntegrations()
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('integrationsChanged'))
              }
            }}
          />
        </DialogContent>
      </Dialog>

      {/* Notification and connector integrations */}
      <Dialog open={notificationIntegrationsDialogOpen} onOpenChange={setNotificationIntegrationsDialogOpen}>
        <DialogContent className="!fixed !bottom-4 !left-auto !right-4 !top-4 !w-[calc(100vw-2rem)] !max-w-[760px] !translate-x-0 !translate-y-0 overflow-y-auto rounded-xl sm:!w-[min(calc(100vw-2rem),760px)]">
          <DialogHeader>
            <DialogTitle>{integrationRows.find((row) => row.configKey === notificationProviderName)?.name || 'Notification Integration'}</DialogTitle>
            <DialogDescription>
              Configure only this notification channel.
            </DialogDescription>
          </DialogHeader>
          <NotificationIntegrationsConfig
            providerNames={[notificationProviderName]}
            onSaved={() => {
              fetchIntegrations()
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('integrationsChanged'))
              }
            }}
          />
        </DialogContent>
      </Dialog>

      {/* MDM and directory sync integrations */}
      <Dialog open={mdmDirectorySyncDialogOpen} onOpenChange={setMdmDirectorySyncDialogOpen}>
        <DialogContent className="!fixed !bottom-4 !left-auto !right-4 !top-4 !w-[calc(100vw-2rem)] !max-w-[760px] !translate-x-0 !translate-y-0 overflow-y-auto rounded-xl sm:!w-[min(calc(100vw-2rem),760px)]">
          <DialogHeader>
            <DialogTitle>{integrationRows.find((row) => row.configKey === mdmProviderName)?.name || 'Directory Sync'}</DialogTitle>
            <DialogDescription>
              Configure only this preview-first import/sync connector.
            </DialogDescription>
          </DialogHeader>
          <MdmDirectorySyncConfig
            providerNames={[mdmProviderName]}
            onSaved={() => {
              fetchIntegrations()
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('integrationsChanged'))
              }
            }}
          />
        </DialogContent>
      </Dialog>

      <AuditReportSettings showCard={false} open={auditReportsDialogOpen} onOpenChange={setAuditReportsDialogOpen} />

      {/* QR Protection Configuration Dialog */}
      <Dialog open={qrProtectionDialogOpen} onOpenChange={setQrProtectionDialogOpen}>
        <DialogContent className="!fixed !bottom-4 !left-auto !right-4 !top-4 !w-[calc(100vw-2rem)] !max-w-[760px] !translate-x-0 !translate-y-0 overflow-y-auto rounded-xl sm:!w-[min(calc(100vw-2rem),760px)]">
          <DialogHeader>
            <DialogTitle>Configure QR Codes</DialogTitle>
            <DialogDescription>
              Control authenticated QR code access in StockIMS.
            </DialogDescription>
          </DialogHeader>
          <QRProtectionConfig onClose={() => {
            setQrProtectionDialogOpen(false)
            fetchIntegrations()
            // Dispatch event to notify other components
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('integrationsChanged'))
            }
          }} />
        </DialogContent>
      </Dialog>

      {/* Workflow Field Settings Dialog */}
      <Dialog open={workflowFieldSettingsDialogOpen} onOpenChange={setWorkflowFieldSettingsDialogOpen}>
        <DialogContent className="!fixed !bottom-4 !left-auto !right-4 !top-4 !w-[calc(100vw-2rem)] !max-w-[760px] !translate-x-0 !translate-y-0 overflow-y-auto rounded-xl sm:!w-[min(calc(100vw-2rem),760px)]">
          <DialogHeader>
            <DialogTitle>Onboarding / Offboarding Workflow Fields</DialogTitle>
            <DialogDescription>
              Customize workflow labels, field visibility, and required fields for your organization.
            </DialogDescription>
          </DialogHeader>
          <WorkflowFieldSettingsConfig
            canManage={canMutateSettings}
            onClose={() => setWorkflowFieldSettingsDialogOpen(false)}
            onSaved={() => {
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('integrationsChanged'))
              }
            }}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={workflowDocumentsDialogOpen} onOpenChange={setWorkflowDocumentsDialogOpen}>
        <DialogContent className="!fixed !bottom-4 !left-auto !right-4 !top-4 !w-[calc(100vw-2rem)] !max-w-[760px] !translate-x-0 !translate-y-0 overflow-y-auto rounded-xl sm:!w-[min(calc(100vw-2rem),760px)]">
          <DialogHeader>
            <DialogTitle>Onboarding and Offboarding Documents Settings</DialogTitle>
            <DialogDescription>
              Configure the branded PDF records generated when employee workflows are completed.
            </DialogDescription>
          </DialogHeader>
          <WorkflowDocumentsConfig
            canManage={canMutateSettings}
            demoMode={false}
            onClose={() => setWorkflowDocumentsDialogOpen(false)}
            onSaved={() => {
              fetchIntegrations()
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('integrationsChanged'))
              }
            }}
          />
        </DialogContent>
      </Dialog>

      {/* Application Company Branding Dialog */}
      <Dialog open={brandingDialogOpen} onOpenChange={(open) => {
        setBrandingDialogOpen(open)
        if (!open) {
          setBrandingDraft(brandingSettings)
        }
      }}>
        <DialogContent className="!fixed !bottom-4 !left-auto !right-4 !top-4 !w-[calc(100vw-2rem)] !max-w-[760px] !translate-x-0 !translate-y-0 overflow-y-auto rounded-xl sm:!w-[min(calc(100vw-2rem),760px)]">
          <DialogHeader>
            <DialogTitle>Application Company Branding</DialogTitle>
            <DialogDescription>
              Update the company identity and description shown throughout the application.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="branding-company-name">Company Name</Label>
                <Input
                  id="branding-company-name"
                  value={brandingDraft.workspaceName}
                  onChange={(event) => setBrandingDraft((current) => ({
                    ...current,
                    workspaceName: event.target.value,
                  }))}
                  placeholder="Acme Logistics"
                  disabled={!canMutateSettings || brandingSaving}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="branding-website-url">Website URL</Label>
                <Input
                  id="branding-website-url"
                  value={brandingDraft.websiteUrl}
                  onChange={(event) => setBrandingDraft((current) => ({
                    ...current,
                    websiteUrl: event.target.value,
                  }))}
                  placeholder="https://example.com"
                  disabled={!canMutateSettings || brandingSaving}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="branding-application-description">Application Description</Label>
              <Input
                id="branding-application-description"
                value={brandingDraft.applicationDescription}
                onChange={(event) => setBrandingDraft((current) => ({
                  ...current,
                  applicationDescription: event.target.value,
                }))}
                placeholder="IT Operations Management Software"
                disabled={!canMutateSettings || brandingSaving}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-4 items-end">
              <div className="space-y-2">
                <Label htmlFor="branding-logo-url">Logo URL</Label>
                <Input
                  id="branding-logo-url"
                  value={brandingDraft.logoUrl}
                  onChange={(event) => setBrandingDraft((current) => ({
                    ...current,
                    logoUrl: event.target.value,
                  }))}
                  placeholder="https://example.com/logo.png"
                  disabled={!canMutateSettings || brandingSaving}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="branding-logo-upload">Upload Logo</Label>
                <Input
                  id="branding-logo-upload"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                  onChange={(event) => {
                    handleBrandingLogoUpload(event.target.files?.[0] ?? null)
                    event.currentTarget.value = ''
                  }}
                  disabled={!canMutateSettings || brandingSaving}
                  className="md:w-52"
                />
              </div>
            </div>

            <div className="rounded-md border bg-muted/20 p-4">
              <div className="flex items-center gap-4">
                <div className="flex h-16 w-28 items-center justify-center rounded-md border bg-background p-2">
                  {brandingLogoPreview ? (
                    <div
                      aria-label="Logo preview"
                      className="h-full w-full bg-contain bg-center bg-no-repeat"
                      style={{ backgroundImage: `url("${brandingLogoPreview.replace(/"/g, '\\"')}")` }}
                    />
                  ) : (
                    <ImageIcon className="h-5 w-5 text-muted-foreground" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">
                    {brandingDraft.workspaceName.trim() || 'StockIMS default branding'}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    {brandingDraft.websiteUrl.trim() || 'No website configured'}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    {brandingDraft.applicationDescription.trim() || 'No application description configured'}
                  </div>
                </div>
                {brandingLogoPreview && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setBrandingDraft((current) => ({ ...current, logoUrl: '' }))}
                    disabled={!canMutateSettings || brandingSaving}
                  >
                    Clear Logo
                  </Button>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setBrandingDraft(brandingSettings)
                  setBrandingDialogOpen(false)
                }}
                disabled={brandingSaving}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleBrandingSave}
                disabled={!canMutateSettings || brandingSaving}
              >
                {brandingSaving ? 'Saving...' : 'Save'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Backup Configuration Dialog */}
      {(
      <Dialog open={backupDialogOpen} onOpenChange={setBackupDialogOpen}>
        <DialogContent className="!fixed !bottom-4 !left-auto !right-4 !top-4 !w-[calc(100vw-2rem)] !max-w-[760px] !translate-x-0 !translate-y-0 overflow-y-auto rounded-xl sm:!w-[min(calc(100vw-2rem),760px)]">
          <DialogHeader>
            <DialogTitle>Configure Backup Configurator</DialogTitle>
            <DialogDescription>
              Set up automatic database backup configuration
            </DialogDescription>
          </DialogHeader>
          <BackupConfig 
            integrationId={backupIntegration?.id} 
            onConfigChanged={() => {
              fetchIntegrations()
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('integrationsChanged'))
              }
            }}
            onClose={() => {
              setBackupDialogOpen(false)
              fetchIntegrations()
              // Dispatch event to notify other components
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('integrationsChanged'))
              }
            }} 
          />
        </DialogContent>
      </Dialog>
      )}

      {/* Export Configuration Dialog */}
      <Dialog open={exportDialogOpen} onOpenChange={setExportDialogOpen}>
        <DialogContent className="!fixed !bottom-4 !left-auto !right-4 !top-4 !w-[calc(100vw-2rem)] !max-w-[760px] !translate-x-0 !translate-y-0 overflow-y-auto rounded-xl sm:!w-[min(calc(100vw-2rem),760px)]">
          <DialogHeader>
            <DialogTitle>Configure Export Configurator</DialogTitle>
            <DialogDescription>
              Configure which export options are available to users
            </DialogDescription>
          </DialogHeader>
          <ExportConfig 
            integrationId={exportIntegration?.id} 
            onClose={() => {
              setExportDialogOpen(false)
              fetchIntegrations()
              // Dispatch event to notify other components
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('integrationsChanged'))
              }
            }} 
          />
        </DialogContent>
      </Dialog>

      {/* Azure Monitor Configuration Dialog */}
      {(
      <Dialog open={azureMonitorDialogOpen} onOpenChange={setAzureMonitorDialogOpen}>
        <DialogContent className="!fixed !bottom-4 !left-auto !right-4 !top-4 !w-[calc(100vw-2rem)] !max-w-[760px] !translate-x-0 !translate-y-0 overflow-y-auto rounded-xl sm:!w-[min(calc(100vw-2rem),760px)]">
          <DialogHeader className="pr-8">
            <DialogTitle className="text-base sm:text-lg">Azure Monitor Integration</DialogTitle>
            <DialogDescription className="break-words text-sm">
              Configure Azure Monitor for security event monitoring and alerting
            </DialogDescription>
          </DialogHeader>
          <AzureMonitorConfig onClose={() => {
            setAzureMonitorDialogOpen(false)
          }} />
        </DialogContent>
      </Dialog>
      )}

      {/* Azure SSO Configuration Dialog */}
      {(
      <Dialog open={azureDialogOpen} onOpenChange={setAzureDialogOpen}>
        <DialogContent className="!fixed !bottom-4 !left-auto !right-4 !top-4 !w-[calc(100vw-2rem)] !max-w-[760px] !translate-x-0 !translate-y-0 overflow-y-auto rounded-xl sm:!w-[min(calc(100vw-2rem),760px)]">
          <DialogHeader>
            <DialogTitle>Configure Microsoft Azure SSO</DialogTitle>
            <DialogDescription>
              Set up Azure Active Directory single sign-on credentials
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="azure-client-id">Azure AD Client ID</Label>
              <Input
                id="azure-client-id"
                type="text"
                value={azureConfig.clientId}
                onChange={(e) => handleAzureFieldChange('clientId', e.target.value)}
                placeholder={isMaskedValue(azureConfig.clientId) ? 'Re-enter to change' : 'Enter Client ID'}
                disabled={!canMutateSettings}
              />
              {isMaskedValue(azureConfig.clientId) && (
                <p className="text-xs text-muted-foreground">
                  Current value is masked. Enter a new value to change it.
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="azure-client-secret">Azure AD Client Secret</Label>
              <Input
                id="azure-client-secret"
                type="password"
                value={azureConfig.clientSecret}
                onChange={(e) => handleAzureFieldChange('clientSecret', e.target.value)}
                placeholder={isMaskedValue(azureConfig.clientSecret) ? 'Re-enter to change' : 'Enter Client Secret'}
                disabled={!canMutateSettings}
              />
              {isMaskedValue(azureConfig.clientSecret) && (
                <p className="text-xs text-muted-foreground">
                  Current value is masked. Enter a new value to change it.
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="azure-tenant-id">Azure AD Tenant ID</Label>
              <Input
                id="azure-tenant-id"
                type="text"
                value={azureConfig.tenantId}
                onChange={(e) => handleAzureFieldChange('tenantId', e.target.value)}
                placeholder={isMaskedValue(azureConfig.tenantId) ? 'Re-enter to change' : 'Enter Tenant ID'}
                disabled={!canMutateSettings}
              />
              {isMaskedValue(azureConfig.tenantId) && (
                <p className="text-xs text-muted-foreground">
                  Current value is masked. Enter a new value to change it.
                </p>
              )}
            </div>
            <div className="flex items-center justify-between pt-2 border-t">
              <div className="flex items-center gap-2">
                <Switch
                  id="azure-enabled"
                  checked={azureEnabled}
                  onCheckedChange={setAzureEnabled}
                  disabled={!canMutateSettings}
                />
                <Label htmlFor="azure-enabled" className={canMutateSettings ? "cursor-pointer" : "cursor-not-allowed opacity-50"}>
                  Enable Integration
                </Label>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button 
                type="button" 
                variant="outline" 
                size="sm" 
                onClick={() => setAzureDialogOpen(false)}
                disabled={azureSaving}
              >
                Cancel
              </Button>
              <Button 
                type="button" 
                size="sm" 
                onClick={handleAzureSave} 
                disabled={!canMutateSettings || azureSaving}
              >
                {azureSaving ? 'Saving...' : 'Save'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      )}

      {/* Custom Ticket Settings Dialog */}
      <Dialog open={jiraDialogOpen} onOpenChange={setJiraDialogOpen}>
        <DialogContent className="!fixed !bottom-4 !left-auto !right-4 !top-4 !w-[calc(100vw-2rem)] !max-w-[760px] !translate-x-0 !translate-y-0 overflow-y-auto rounded-xl sm:!w-[min(calc(100vw-2rem),760px)]">
          <DialogHeader>
            <DialogTitle>Custom Ticketing Format</DialogTitle>
            <DialogDescription>
              Configure external ticket references, URL linking, and field visibility across StockIMS.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="ticket-platform">Ticket Platform</Label>
                <Select
                  id="ticket-platform"
                  value={jiraConfig.platform}
                  onChange={(e) => handleTicketPlatformChange(e.target.value)}
                  disabled={!canMutateSettings}
                >
                  {TICKET_PLATFORM_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="ticket-url-template">URL Structure</Label>
                <Input
                  id="ticket-url-template"
                  type="text"
                  value={jiraConfig.urlTemplate}
                  onChange={(e) => setJiraConfig({ ...jiraConfig, urlTemplate: e.target.value })}
                  placeholder="https://example.com/tickets/{ticket}"
                  disabled={!canMutateSettings}
                />
                <p className="text-xs text-muted-foreground">Use {'{ticket}'} where the ticket ID should be inserted.</p>
              </div>
            </div>

            <div className="rounded-md border bg-muted/20 p-3">
              <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_140px]">
                <div>
                  <Label htmlFor="ticket-number-length">Ticket Number Length</Label>
                  <p id="ticket-number-length-help" className="mt-1 text-xs text-muted-foreground">
                    Sets the exact number of digits accepted after every ticket prefix. Ticket formats update automatically.
                  </p>
                </div>
                <Input
                  id="ticket-number-length"
                  type="number"
                  inputMode="numeric"
                  min={MIN_TICKET_NUMBER_LENGTH}
                  max={MAX_TICKET_NUMBER_LENGTH}
                  step={1}
                  value={jiraConfig.ticketNumberLength}
                  onChange={(event) => handleTicketNumberLengthChange(event.target.value)}
                  aria-describedby="ticket-number-length-help"
                  disabled={!canMutateSettings}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="ticket-onboarding-format">Onboarding Ticket Format</Label>
                <Input
                  id="ticket-onboarding-format"
                  type="text"
                  value={jiraConfig.onboardingFormat}
                  onChange={(e) => setJiraConfig({ ...jiraConfig, onboardingFormat: e.target.value })}
                  placeholder="REQ-XXXX"
                  disabled={!canMutateSettings}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ticket-offboarding-format">Offboarding Ticket Format</Label>
                <Input
                  id="ticket-offboarding-format"
                  type="text"
                  value={jiraConfig.offboardingFormat}
                  onChange={(e) => setJiraConfig({ ...jiraConfig, offboardingFormat: e.target.value })}
                  placeholder="REQ-XXXX"
                  disabled={!canMutateSettings}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ticket-request-format">Request Ticket Format</Label>
                <Input
                  id="ticket-request-format"
                  type="text"
                  value={jiraConfig.requestFormat}
                  onChange={(e) => setJiraConfig({ ...jiraConfig, requestFormat: e.target.value })}
                  placeholder="REQ-XXXX"
                  disabled={!canMutateSettings}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ticket-purchase-format">Purchase Ticket Format</Label>
                <Input
                  id="ticket-purchase-format"
                  type="text"
                  value={jiraConfig.purchaseFormat}
                  onChange={(e) => setJiraConfig({ ...jiraConfig, purchaseFormat: e.target.value })}
                  placeholder="PUR-XXXX"
                  disabled={!canMutateSettings}
                />
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t">
              <div>
                <h3 className="text-sm font-medium">Field Usage</h3>
                <p className="text-xs text-muted-foreground mt-1">
                  Choose where each ticket field is visible and collected. Stored history is preserved when a field is disabled.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {ticketFieldUsageGroups.map((group) => (
                  <div key={group.field} className="rounded-md border p-3 space-y-3">
                    <div className="text-sm font-medium">{group.title}</div>
                    <div className="space-y-2">
                      {group.keys.map((key) => (
                        <div key={key} className="flex items-center justify-between gap-3">
                          <Label htmlFor={`usage-${key}`} className="text-sm font-normal">
                            {TICKET_USAGE_LABELS[key]}
                          </Label>
                          <Switch
                            id={`usage-${key}`}
                            checked={jiraConfig.fieldUsage[key] !== false}
                            onCheckedChange={(checked) => handleTicketUsageChange(key, checked)}
                            disabled={!canMutateSettings}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t">
              <div className="flex items-center gap-2">
                <Switch
                  id="ticket-settings-enabled"
                  checked={jiraEnabled}
                  onCheckedChange={setJiraEnabled}
                  disabled={!canMutateSettings}
                />
                <Label htmlFor="ticket-settings-enabled" className={canMutateSettings ? "cursor-pointer" : "cursor-not-allowed opacity-50"}>
                  Enable Ticket Linking
                </Label>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setJiraDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="button" size="sm" onClick={handleJiraSave} disabled={!canMutateSettings}>
                Save
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

    </div>
  )
}

function IntegrationsPageContent() {
  return useIntegrationsPage()
}

export default function IntegrationsPage() {
  return (
    <Suspense fallback={<div className="rounded-lg border border-border/80 bg-card p-6 text-sm text-muted-foreground shadow-sm">Loading integrations...</div>}>
      <IntegrationsPageContent />
    </Suspense>
  )
}
