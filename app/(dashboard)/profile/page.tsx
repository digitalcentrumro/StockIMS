'use client'


import { Suspense, useState, useEffect, useRef } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Pagination as SharedPagination } from '@/components/ui/page-patterns'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { DetailPill, type DetailPillVariant } from '@/components/ui/detail-pill'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { signOutToLogin } from '@/lib/client-sign-out'
import { useQuery } from '@tanstack/react-query'
import { keepPreviousPageDataForSameContext } from '@/lib/pagination-query'
import {
  ArrowCounterClockwise,
  ArrowsLeftRight,
  Briefcase,
  Buildings,
  Calendar,
  Camera,
  CaretDown,
  CaretLeft,
  CaretRight,
  ChartBar,
  Clock,
  Eye,
  FileText,
  FloppyDisk,
  Info,
  Minus,
  Package,
  PencilSimple,
  User,
  X,
  Pulse,
  Plus,
  Trash,
  UserPlus,
  UserMinus,
  SignIn,
  SignOut,
  Users,
  TrendUp,
  TrendDown,
} from '@phosphor-icons/react'
import { useToast } from '@/components/providers/toast-context'
import { MfaSettings } from '@/components/profile/mfa-settings'
import { UserActivityOverview } from '@/components/profile/user-activity-overview'
import { DetailSidePanel } from '@/components/history/detail-side-panel'
import { renderAuditDetailContent } from '@/components/history/audit-detail-content'
import { USER_ACTIVITY_CATEGORIES, USER_ACTIVITY_CATEGORY_LABELS, classifyUserActivity, type UserActivityCategory } from '@/lib/user-activity-taxonomy'
import type { UserActivityRange } from '@/lib/user-activity-contracts'
import { format } from 'date-fns'
import Image from 'next/image'
import { fetchWithCsrf } from '@/lib/utils'

const Activity = Pulse
const ArrowRightLeft = ArrowsLeftRight
const BarChart3 = ChartBar
const Building2 = Buildings
const ChevronLeft = CaretLeft
const ChevronRight = CaretRight
const Edit = PencilSimple
const LogIn = SignIn
const LogOut = SignOut
const RotateCcw = ArrowCounterClockwise
const Save = FloppyDisk
const Trash2 = Trash
const TrendingDown = TrendDown
const TrendingUp = TrendUp

interface ActivityLog {
  id: string
  action: string
  entity: string
  entityId: string | null
  createdAt: string
  details: string | null
  enrichedDetails?: any
  humanReadableDetails?: string
  category?: UserActivityCategory
  categoryLabel?: string
  actorType?: 'USER' | 'SYSTEM'
  user?: { id?: string; name: string | null; username: string } | null
}

function OfficeAccessPill({ item }: { item: { office: { id: string; name: string } } }) {
  return <span className="inline-flex items-center rounded bg-muted px-2 py-0.5 text-xs text-foreground">{item.office.name}</span>
}

function OfficeAccessSummary({ offices, hasAllOffices }: { offices: Array<{ office: { id: string; name: string } }>; hasAllOffices: boolean }) {
  if (hasAllOffices) return <span className="font-semibold text-primary">All Offices</span>
  if (!offices.length) return <span className="text-muted-foreground">No offices assigned</span>
  const visible = offices.slice(0, 5)
  const remaining = offices.slice(5)
  return <div className="mt-1 flex flex-wrap gap-1.5">
    {visible.map((item) => <OfficeAccessPill key={item.office.id} item={item} />)}
    {remaining.length ? <details className="contents"><summary className="cursor-pointer list-none rounded border px-2 py-0.5 text-xs font-medium text-muted-foreground hover:text-foreground">+{remaining.length} more</summary><div className="mt-1 flex w-full flex-wrap gap-1.5">{remaining.map((item) => <OfficeAccessPill key={item.office.id} item={item} />)}</div></details> : null}
  </div>
}

const actionIcons: Record<string, any> = {
  CREATE: Plus,
  UPDATE: Edit,
  DELETE: Trash2,
  ASSIGN: UserPlus,
  UNASSIGN: UserMinus,
  TRANSFER: ArrowRightLeft,
  RECOVER: RotateCcw,
  RETURN: RotateCcw,
  RETIRE: Trash2,
  INSTALL: Plus,
  ADD: Plus,
  CONSUME: UserMinus,
  ADJUST: Edit,
  LOGIN: LogIn,
  LOGIN_FAILED: LogOut,
  LOGOUT: LogOut,
  CONNECT: ArrowRightLeft,
  DISCONNECT: ArrowRightLeft,
}

const actionLabels: Record<string, string> = {
  CREATE: 'Created',
  UPDATE: 'Updated',
  DELETE: 'Deleted',
  ASSIGN: 'Assigned',
  UNASSIGN: 'Unassigned',
  TRANSFER: 'Transferred',
  RECOVER: 'Recovered',
  RETURN: 'Returned',
  RETIRE: 'Retired',
  INSTALL: 'Installed',
  ADD: 'Stock Added',
  CONSUME: 'Consumed',
  ADJUST: 'Adjusted',
  LOGIN: 'Logged In',
  LOGIN_FAILED: 'Login Failed',
  LOGOUT: 'Logged Out',
  VERIFY: 'Verified',
  RESTORE: 'Restored',
  MOVE: 'Moved',
  TRACK: 'Started Tracking',
  UNTRACK: 'Stopped Tracking',
  SECURITY_UPDATE: 'Security Updated',
  BULK_RECLAIM: 'Licenses Reclaim',
  CONNECT: 'Connected',
  DISCONNECT: 'Disconnected',
}

const actionColors: Record<string, string> = {
  CREATE: 'bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200',
  UPDATE: 'bg-gray-300 text-gray-900 dark:bg-gray-600 dark:text-gray-100',
  DELETE: 'bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300',
  ASSIGN: 'bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200',
  UNASSIGN: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400',
  TRANSFER: 'bg-gray-300 text-gray-900 dark:bg-gray-600 dark:text-gray-100',
  RECOVER: 'bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200',
  RETURN: 'bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200',
  RETIRE: 'bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300',
  INSTALL: 'bg-gray-300 text-gray-900 dark:bg-gray-600 dark:text-gray-100',
  ADD: 'bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200',
  CONSUME: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400',
  ADJUST: 'bg-gray-300 text-gray-900 dark:bg-gray-600 dark:text-gray-100',
  LOGIN: 'bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200',
  LOGIN_FAILED: 'bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300',
  LOGOUT: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400',
  CONNECT: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400',
  DISCONNECT: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
}

function getActionPillVariant(action: string): DetailPillVariant {
  if (action === 'CREATE' || action === 'LOGIN' || action === 'CONNECT') return 'success'
  if (action === 'UPDATE' || action === 'TRANSFER') return 'info'
  if (action === 'DELETE' || action === 'LOGIN_FAILED' || action === 'DISCONNECT') return 'danger'
  if (action === 'RECOVER' || action === 'UNASSIGN' || action === 'BULK_RECLAIM') return 'warning'
  if (action === 'ASSIGN') return 'emphasis'
  return 'neutral'
}

const entityIcons: Record<string, any> = {
  User: Users,
  Employee: Users,
  Equipment: Package,
  Assignment: Briefcase,
  Transfer: ArrowRightLeft,
  InventoryAccessory: Package,
  InventoryConsumable: Package,
  InventoryComponent: Package,
  Office: Building2,
}

function parseAuditDetails(details: string | null): any {
  if (!details) return {}
  try {
    return JSON.parse(details)
  } catch {
    return {}
  }
}

function getAuditDetails(log: ActivityLog): any {
  return log.enrichedDetails || parseAuditDetails(log.details)
}

function isFailedLoginLog(log: ActivityLog): boolean {
  const details = getAuditDetails(log)
  return log.action === 'LOGIN_FAILED' || (log.action === 'LOGIN' && details?.success === false)
}

function getDisplayAction(log: ActivityLog): string {
  return isFailedLoginLog(log) ? 'LOGIN_FAILED' : log.action
}

function formatActivityDetails(log: ActivityLog): string {
  const details = getAuditDetails(log)

  if (isFailedLoginLog(log)) {
    return `Failed login for ${details.username || 'unknown user'}${details.reason ? `: ${details.reason}` : ''}`
  }

  // Use human-readable details if available (from API)
  if (log.humanReadableDetails) {
    return log.humanReadableDetails
  }

  if (typeof details.summary === 'string') return details.summary

  if (!details || Object.keys(details).length === 0) return '-'
  
  // Equipment actions
  if (log.entity === 'Equipment') {
    if (log.action === 'CREATE') {
      const officeName = details.officeName || 'Unknown Office'
      if (details.quantity) {
        return `Added ${details.quantity} item${details.quantity > 1 ? 's' : ''} to ${officeName} Inventory`
      }
      return `Added Equipment to ${officeName} Inventory`
    }
    if (log.action === 'DELETE') {
      const officeName = details.officeName || 'Unknown Office'
      return `Removed Equipment from ${officeName} Inventory`
    }
    if (log.action === 'UPDATE') {
      return 'Updated equipment details'
    }
  }
  
  // Assignment actions
  if (log.entity === 'Assignment') {
    if (details.licenseId) {
      const licenseName = details.productName || details.licenseName || details.license?.name || 'Unknown License'
      const employeeName = details.employeeName || details.employee?.name || 'Unknown Employee'
      const fromEmployee = details.fromEmployeeName || details.fromEmployee?.name || 'Unknown Employee'
      const toEmployee = details.toEmployeeName || details.toEmployee?.name || 'Unknown Employee'

      if (log.action === 'TRANSFER') {
        return `Transferred license "${licenseName}" from ${fromEmployee} to ${toEmployee}`
      }
      if (log.action === 'RECOVER') {
        return `Recovered license "${licenseName}" from ${employeeName}`
      }
      if (log.action === 'UNASSIGN' || log.action === 'DELETE') {
        return `Unassigned license "${licenseName}" from ${employeeName}`
      }
      return `Assigned license "${licenseName}" to ${employeeName}`
    }

    if (log.action === 'ASSIGN') {
      const employeeName = details.employeeName || 'Unknown Employee'
      const officeName = details.officeName || 'Unknown Office'
      return `Assigned Equipment to ${employeeName} from ${officeName} Inventory`
    }
    if (log.action === 'UNASSIGN') {
      return 'Unassigned equipment'
    }
  }
  
  // Transfer actions
  if (log.entity === 'Transfer') {
    const fromEmployee = details.fromEmployeeName || 'Unknown Employee'
    const fromOffice = details.fromOfficeName || 'Unknown Office'
    const toEmployee = details.toEmployeeName || 'Unknown Employee'
    const toOffice = details.toOfficeName || 'Unknown Office'
    return `Transferred Equipment from ${fromEmployee} from ${fromOffice} to ${toEmployee} from ${toOffice}`
  }
  
  // Recovery actions
  if (log.action === 'RECOVER' && log.entity === 'Equipment') {
    const employeeName = details.employeeName || 'Unknown Employee'
    const officeName = details.officeName || 'Unknown Office'
    const destination = details.destinationName || 'Unknown Destination'
    return `Recovered Equipment from ${employeeName} from ${officeName}. Equipment has been sent to ${destination}`
  }
  
  // Employee actions
  if (log.entity === 'Employee') {
    if (log.action === 'CREATE') {
      const employeeName = details.employeeName || 'Unknown Employee'
      return `Created a new Employee Entry for ${employeeName}`
    }
    if (log.action === 'UPDATE') {
      const employeeName = details.employeeName || 'Unknown Employee'
      return `Updated Employee Entry for ${employeeName}`
    }
    if (log.action === 'DELETE') {
      return 'Deleted employee'
    }
  }
  
  // User actions
  if (log.entity === 'User') {
    if (log.action === 'CREATE') {
      return 'Created new user'
    }
    if (log.action === 'UPDATE') {
      return 'Updated user information'
    }
  }
  
  // License actions
  if (log.entity === 'License') {
    const categoryName = details.categoryName || 'Unknown Category'
    const licenseName = details.licenseName || details.name || 'Unknown'
    if (log.action === 'CREATE') {
      if (details.bulk && details.count) {
        return `Added ${details.count} license${details.count > 1 ? 's' : ''} to ${categoryName}`
      }
      return `Added license "${licenseName}" to ${categoryName}`
    }
    if (log.action === 'UPDATE') {
      return `Updated license "${licenseName}" in ${categoryName}`
    }
    if (log.action === 'DELETE') {
      return `Deleted license "${licenseName}" from ${categoryName}`
    }
    if (log.action === 'ASSIGN') {
      const employeeName = details.employeeName || 'Unknown Employee'
      return `Assigned license "${licenseName}" to ${employeeName}`
    }
    if (log.action === 'TRANSFER') {
      const fromEmployee = details.fromEmployeeName || 'Unknown Employee'
      const toEmployee = details.toEmployeeName || 'Unknown Employee'
      return `Transferred license "${licenseName}" from ${fromEmployee} to ${toEmployee}`
    }
    if (log.action === 'RECOVER') {
      const employeeName = details.employeeName || 'Unknown Employee'
      return `Recovered license "${licenseName}" from ${employeeName} back in stock`
    }
  }
  
  // NetworkingEquipment actions
  if (log.entity === 'NetworkingEquipment') {
    const equipmentName = details.equipmentName || details.name || 'Unknown'
    const typeName = details.typeName || 'Networking Equipment'
    const officeName = details.officeName || 'Unknown Office'
    if (log.action === 'CREATE') {
      return `Added ${typeName} "${equipmentName}" to ${officeName}`
    }
    if (log.action === 'UPDATE') {
      return `Updated ${typeName} "${equipmentName}" at ${officeName}`
    }
    if (log.action === 'DELETE') {
      return `Removed ${typeName} "${equipmentName}" from ${officeName}`
    }
  }
  
  // Integration actions
  if (log.entity === 'Integration') {
    const integrationName = details.integrationName === 'azure_sso' ? 'Azure SSO' : details.integrationName === 'ticket_settings' ? 'Custom Ticket Settings' : details.integrationName || 'Integration'
    if (log.action === 'CREATE') {
      return `Configured ${integrationName} integration`
    }
    if (log.action === 'UPDATE') {
      const statusText = details.enabled !== undefined ? (details.enabled ? 'enabled' : 'disabled') : 'updated'
      return `${statusText.charAt(0).toUpperCase() + statusText.slice(1)} ${integrationName} integration`
    }
  }
  
  // EquipmentSpec actions
  if (log.entity === 'EquipmentSpec') {
    const specType = details.specType || details.type || 'Specification'
    const specValue = details.specValue || details.value || 'Unknown'
    if (log.action === 'CREATE') {
      return `Added ${specType} specification: ${specValue}`
    }
    if (log.action === 'UPDATE') {
      return `Updated ${specType} specification to: ${specValue}`
    }
    if (log.action === 'DELETE') {
      return `Removed ${specType} specification: ${specValue}`
    }
  }
  
  // NetworkingConnection actions
  if (log.entity === 'NetworkingConnection') {
    const fromName = details.fromEquipmentName || 'Unknown Equipment'
    const toName = details.toEquipmentName || 'Unknown Equipment'
    const connectionType = details.connectionType || 'Ethernet'
    if (log.action === 'CREATE') {
      return `Connected "${fromName}" to "${toName}" via ${connectionType}`
    }
    if (log.action === 'DELETE') {
      return `Disconnected "${fromName}" from "${toName}"`
    }
  }
  
  // EmployeeNote actions
  if (log.entity === 'EmployeeNote') {
    const employeeName = details.employeeName || 'Unknown Employee'
    const notePreview = details.notePreview || (details.note ? (typeof details.note === 'string' ? details.note.substring(0, 50) : String(details.note).substring(0, 50)) : '')
    
    if (log.action === 'CREATE') {
      return `Added note for ${employeeName}${notePreview ? `: "${notePreview}${notePreview.length >= 50 ? '...' : ''}"` : ''}`
    }
    if (log.action === 'UPDATE') {
      return `Updated note for ${employeeName}${notePreview ? `: "${notePreview}${notePreview.length >= 50 ? '...' : ''}"` : ''}`
    }
    if (log.action === 'DELETE') {
      return `Deleted note for ${employeeName}${notePreview ? `: "${notePreview}${notePreview.length >= 50 ? '...' : ''}"` : ''}`
    }
  }
  
  return '-'
}

function useProfilePageContent() {
  const { data: session, update: updateSession } = useSession()
  const router = useRouter()
  const searchParams = useSearchParams()
  const toast = useToast()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const { data: demoMode = false } = useQuery<boolean>({
    queryKey: ['demo-mode'],
    staleTime: Infinity,
    queryFn: async () => {
      const response = await fetch('/api/demo/config', { cache: 'no-store' })
      if (!response.ok) return false
      return Boolean((await response.json()).enabled)
    },
  })
  
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [removingAvatar, setRemovingAvatar] = useState(false)
  const [profileState, setProfileState] = useState({
    loading: true,
    viewingOtherUser: false,
    userData: {
      id: '',
      name: '',
      username: '',
      avatar: null as string | null,
      role: '',
      authProvider: null as string | null,
      isActive: true,
      mfaEnabled: false,
      mfaEnabledAt: null as string | null,
      securityDetailsVisible: true,
      createdAt: null as string | null,
      updatedAt: null as string | null,
      passwordChangedAt: null as string | null,
      assignedOffices: [] as Array<{ office: { id: string; name: string } }>,
    },
    activityLogs: [] as ActivityLog[],
    totalActivities: 0,
    statistics: null as any,
  })
  const { loading, viewingOtherUser, userData, activityLogs, totalActivities, statistics } = profileState
  const [formData, setFormData] = useState({
    name: '',
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  })
  const [selectedActivity, setSelectedActivity] = useState<ActivityLog | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [currentPage, setCurrentPage] = useState(1)
  const [activityRange, setActivityRange] = useState<UserActivityRange>('30d')
  const [activityCategory, setActivityCategory] = useState<UserActivityCategory | 'all'>('all')
  const [activityAction, setActivityAction] = useState('')
  const [activityEntity, setActivityEntity] = useState('')
  const [activitySearch, setActivitySearch] = useState('')
  
  const ITEMS_PER_PAGE = 8
  const profileUsername = searchParams.get('username')
  const profileUserId = searchParams.get('userId')
  const sessionUserId = session?.user?.id
  const viewingAnotherUser = Boolean(profileUsername || profileUserId)
  const profileIdentityQueryKey = ['profile-identity', profileUsername, profileUserId, sessionUserId] as const
  const profileIdentityQuery = useQuery({
    queryKey: profileIdentityQueryKey,
    enabled: viewingAnotherUser || Boolean(sessionUserId),
    retry: false,
    queryFn: async ({ signal }) => {
      const profileUrl = viewingAnotherUser
        ? `/api/users/profile?${profileUsername ? `username=${encodeURIComponent(profileUsername)}` : `userId=${encodeURIComponent(profileUserId || '')}`}`
        : '/api/users/me'
      const profileResponse = await fetch(profileUrl, { signal })
      if (!profileResponse.ok) throw new Error(profileResponse.status === 404 ? 'User not found' : 'Failed to load user profile')
      return profileResponse.json()
    },
    staleTime: 60_000,
  })
  const targetUserId = profileIdentityQuery.data?.id || sessionUserId
  const activityQueryKey = ['profile-activity', targetUserId, currentPage, activityRange, activityCategory, activityAction, activityEntity, activitySearch] as const
  const activityQuery = useQuery({
    queryKey: activityQueryKey,
    enabled: Boolean(targetUserId),
    retry: false,
    queryFn: async ({ signal }) => {
      if (!targetUserId) throw new Error('User not found')

      const activityParams = new URLSearchParams({
        userId: targetUserId,
        limit: String(ITEMS_PER_PAGE),
        offset: String((currentPage - 1) * ITEMS_PER_PAGE),
        enriched: 'true',
      })
      const rangeDays = activityRange === '7d' ? 7 : activityRange === '30d' ? 30 : activityRange === 'quarter' ? 90 : activityRange === 'year' ? 365 : null
      if (rangeDays) activityParams.set('since', new Date(Date.now() - rangeDays * 24 * 60 * 60 * 1000).toISOString())
      if (activityCategory !== 'all') activityParams.set('activityCategory', activityCategory)
      if (activityAction) activityParams.set('action', activityAction)
      if (activityEntity) activityParams.set('entity', activityEntity)
      if (activitySearch.trim()) activityParams.set('search', activitySearch.trim())
      const activityResponse = await fetch(`/api/audit?${activityParams.toString()}`, { signal })
      if (!activityResponse.ok) throw new Error('Failed to load profile activity')
      return { activity: await activityResponse.json(), page: currentPage }
    },
    placeholderData: (previous, previousQuery) => keepPreviousPageDataForSameContext(
      previous,
      previousQuery,
      activityQueryKey,
      2,
    ),
  })
  const statisticsQuery = useQuery({
    queryKey: ['profile-statistics', targetUserId],
    enabled: Boolean(targetUserId),
    retry: false,
    queryFn: async ({ signal }) => {
      const response = await fetch(`/api/users/${encodeURIComponent(targetUserId || '')}/stats`, { signal })
      if (!response.ok) throw new Error('Failed to load profile statistics')
      return response.json()
    },
    staleTime: 60_000,
  })

  useEffect(() => {
    if (!profileIdentityQuery.data) return
    const profile = profileIdentityQuery.data
    setProfileState((previous) => ({
      ...previous,
      loading: false,
      viewingOtherUser: viewingAnotherUser,
      userData: { ...profile, role: profile.role?.name || profile.role || '' },
    }))
  }, [profileIdentityQuery.data, viewingAnotherUser])

  useEffect(() => {
    if (!activityQuery.data) return
    const { activity } = activityQuery.data
    const logs = Array.isArray(activity.logs) ? activity.logs.map((log: ActivityLog) => {
      const classification = classifyUserActivity(log.action, log.entity)
      return { ...log, category: classification.category, categoryLabel: USER_ACTIVITY_CATEGORY_LABELS[classification.category] }
    }) : []
    setProfileState((previous) => ({
      ...previous,
      loading: false,
      activityLogs: logs,
      totalActivities: typeof activity.total === 'number' ? activity.total : logs.length,
    }))
  }, [activityQuery.data])

  useEffect(() => {
    if (!statisticsQuery.data) return
    setProfileState((previous) => ({ ...previous, statistics: statisticsQuery.data }))
  }, [statisticsQuery.data])

  const loadUserData = async () => {
    try {
      const res = await fetch('/api/users/me')
      if (res.ok) {
        const data = await res.json()
        // Normalize role to a string to avoid rendering role objects
        setProfileState((previous) => ({
          ...previous,
          loading: false,
          userData: { ...data, role: data.role?.name || data.role || '' },
        }))
        setFormData(prev => ({ ...prev, name: data.name || '' }))
      }
    } catch (error) {
      console.error('Failed to fetch user data:', error)
    } finally {
      setProfileState((previous) => ({ ...previous, loading: false }))
    }
  }

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    // Validate file type
    if (!file.type.startsWith('image/')) {
      toast.showError('Please upload an image file')
      return
    }

    // Validate file size (max 2MB)
    if (file.size > 2 * 1024 * 1024) {
      toast.showError('Image size must be less than 2MB')
      return
    }

    setUploading(true)
    try {
      const formData = new FormData()
      formData.append('avatar', file)

      const res = await fetchWithCsrf('/api/users/me/avatar', {
        method: 'POST',
        body: formData,
      })

      if (res.ok) {
        const data = await res.json()
        setProfileState((previous) => ({ ...previous, userData: { ...previous.userData, avatar: data.avatar } }))
        // Update session - this triggers the JWT callback which fetches latest data from DB
        await updateSession()
        // Refresh user data to get updated avatar
        await loadUserData()
        // Dispatch custom event to notify header of avatar update
        window.dispatchEvent(new Event('avatar-updated'))
        // Small delay to ensure session is updated before showing success
        setTimeout(() => {
          router.refresh()
        }, 100)
        toast.showSuccess('Avatar updated successfully')
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to upload avatar')
      }
    } catch (error) {
      console.error('Failed to upload avatar:', error)
      toast.showError('Failed to upload avatar')
    } finally {
      setUploading(false)
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
    }
  }

  const handleAvatarRemove = async () => {
    setRemovingAvatar(true)
    try {
      const res = await fetchWithCsrf('/api/users/me/avatar', { method: 'DELETE' })
      if (!res.ok) {
        const error = await res.json().catch(() => ({}))
        throw new Error(error.error || 'Failed to remove avatar')
      }

      setProfileState((previous) => ({ ...previous, userData: { ...previous.userData, avatar: null } }))
      await updateSession()
      await loadUserData()
      window.dispatchEvent(new Event('avatar-updated'))
      router.refresh()
      toast.showSuccess('Avatar removed successfully')
    } catch (error) {
      toast.showError(error instanceof Error ? error.message : 'Failed to remove avatar')
    } finally {
      setRemovingAvatar(false)
    }
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)

    try {
      const normalizedName = formData.name.trim()
      if (!normalizedName) {
        toast.showError('Display name is required')
        setSaving(false)
        return
      }

      // Validate password change if new password is provided (skip for Microsoft users)
      if (formData.newPassword && userData.authProvider !== 'microsoft') {
        if (formData.newPassword.length < 6) {
          toast.showError('Password must be at least 6 characters')
          setSaving(false)
          return
        }
        if (formData.newPassword !== formData.confirmPassword) {
          toast.showError('Passwords do not match')
          setSaving(false)
          return
        }
        if (!formData.currentPassword) {
          toast.showError('Please enter your current password')
          setSaving(false)
          return
        }
      }

      const updateData: any = {
        name: normalizedName,
      }

      if (formData.newPassword) {
        updateData.currentPassword = formData.currentPassword
        updateData.newPassword = formData.newPassword
      }

      const res = await fetch('/api/users/me', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updateData),
      })

      if (res.ok) {
        const data = await res.json()
        setProfileState((previous) => ({ ...previous, userData: { ...previous.userData, name: data.name } }))
        if (data.reauthenticate) {
          toast.showSuccess('Password changed. Sign in again with your new password.')
          await signOutToLogin()
          return
        }
        await updateSession() // Update session
        toast.showSuccess('Profile updated successfully')
        
        // Clear password fields
        setFormData(prev => ({
          ...prev,
          currentPassword: '',
          newPassword: '',
          confirmPassword: '',
        }))
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to update profile')
      }
    } catch (error) {
      console.error('Failed to update profile:', error)
      toast.showError('Failed to update profile')
    } finally {
      setSaving(false)
    }
  }

  // Uploaded avatar paths already carry a version query when their content
  // changes. Keeping this URL stable prevents pagination renders from issuing
  // new image requests and aborting the previous ones.
  const avatarUrl = userData.avatar || null

  if (profileIdentityQuery.isError) {
    const message = profileIdentityQuery.error instanceof Error ? profileIdentityQuery.error.message : 'Failed to load user profile'
    return (
      <div className="flex min-h-[400px] flex-col items-center justify-center gap-3 text-center">
        <div className="text-sm font-medium text-destructive">{message}</div>
        <Button type="button" variant="outline" onClick={() => profileIdentityQuery.refetch()}>
          Try again
        </Button>
      </div>
    )
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="text-muted-foreground">Loading...</div>
      </div>
    )
  }

  return (
    <div className="space-y-3 pb-2">
      <Card>
        <CardContent className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            {avatarUrl ? <Image src={avatarUrl} alt="" width={48} height={48} className="h-12 w-12 shrink-0 rounded-md border object-cover" unoptimized /> : <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md border bg-muted"><User className="h-6 w-6 text-muted-foreground" /></div>}
          <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
          <h1 className="truncate text-2xl font-semibold tracking-tight">
            {viewingOtherUser ? `${userData.name || userData.username}'s Profile` : 'Profile'}
          </h1>
            <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${userData.isActive ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300' : 'border-border bg-muted text-muted-foreground'}`}>
              {userData.isActive ? 'Active' : 'Inactive'}
            </span>
            <span className="rounded-full border border-border bg-muted/40 px-2 py-0.5 text-xs font-medium">{userData.role || 'User'}</span>
            {userData.securityDetailsVisible && <span className="rounded-full border border-border bg-muted/40 px-2 py-0.5 text-xs text-muted-foreground">{userData.authProvider === 'microsoft' ? 'Microsoft SSO' : 'Local account'}</span>}
          </div>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>@{userData.username}</span>
            {userData.securityDetailsVisible && <span>{userData.mfaEnabled ? 'MFA enabled' : 'MFA not enabled'}</span>}
            <span>{userData.assignedOffices.length > 0 ? `${userData.assignedOffices.length} office${userData.assignedOffices.length === 1 ? '' : 's'}` : 'No office scope'}</span>
            {statistics?.lastActivity && <span>Last activity {format(new Date(statistics.lastActivity), 'MMM dd, yyyy HH:mm')}</span>}
          </div>
          </div></div>
        {!viewingOtherUser && (
          <div className="flex gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => { setFormData((previous) => ({ ...previous, name: userData.name || '' })); setSettingsOpen(true) }}><Edit className="mr-1.5 h-3.5 w-3.5" />Account settings</Button>
          <Button
            variant="outline" size="sm"
            onClick={async () => {
              // Log logout action before signing out
              try {
                await fetch('/api/auth/logout', { method: 'POST' })
              } catch (error) {
                // Don't fail logout if audit logging fails
                console.error('Failed to log logout:', error)
              }
              void signOutToLogin()
            }}
            className="flex items-center gap-2"
          >
            <LogOut className="h-4 w-4" />
            Logout
          </Button>
          </div>
        )}
        </CardContent>
      </Card>

      {statistics && (
        <>
          <div className="hidden grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {[
              { label: 'Total actions', value: statistics.totalActions || 0, detail: statistics.firstActivity ? `Since ${format(new Date(statistics.firstActivity), 'MMM yyyy')}` : 'No recorded activity' },
              { label: 'This week', value: statistics.thisWeek || 0, detail: `${statistics.previousWeek || 0} previous week` },
              { label: 'This month', value: statistics.thisMonth || 0, detail: `${statistics.avgPerDay || '0.0'} average / day` },
              { label: 'Most active day', value: statistics.mostActiveDay || '-', detail: statistics.trend === 'up' ? 'Activity trending up' : statistics.trend === 'down' ? 'Activity trending down' : 'Activity stable' },
              { label: 'Account age', value: statistics.accountCreated ? format(new Date(statistics.accountCreated), 'MMM yyyy') : '-', detail: userData.mfaEnabled ? 'MFA protected' : 'MFA not enabled' },
            ].map((metric) => (
              <Card key={metric.label}>
                <CardContent className="p-4">
                  <div className="text-xs text-muted-foreground">{metric.label}</div>
                  <div className="mt-1 truncate text-xl font-semibold tabular-nums">{metric.value}</div>
                  <div className="mt-1 truncate text-[11px] text-muted-foreground">{metric.detail}</div>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card className="hidden">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Operational overview</CardTitle>
              <CardDescription>Recorded work performed by this StockIMS user.</CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: 'Equipment managed', value: statistics.equipmentManaged || 0 },
                { label: 'Employees managed', value: statistics.employeesManaged || 0 },
                { label: 'Transfers handled', value: statistics.transfersHandled || 0 },
                { label: 'Recoveries performed', value: statistics.recoveriesPerformed || 0 },
              ].map((item) => (
                <div key={item.label} className="rounded-md border border-border/70 bg-muted/20 p-3 text-center">
                  <div className="text-xl font-semibold tabular-nums">{item.value}</div>
                  <div className="text-xs text-muted-foreground">{item.label}</div>
                </div>
              ))}
            </CardContent>
          </Card>
        </>
      )}

      {userData.id ? <UserActivityOverview userId={userData.id} range={activityRange} onRangeChange={(nextRange) => { setActivityRange(nextRange); setCurrentPage(1) }} /> : null}

      <div className="grid items-stretch gap-4">
        {/* Profile Information */}
        <Card className="hidden">
          <CardHeader className="p-3 pb-2">
            <CardTitle className="flex items-center gap-2 text-lg">
              <User className="h-4 w-4" />
              Account & Access
            </CardTitle>
          </CardHeader>
          <CardContent>
            {viewingOtherUser ? (
              <div className="space-y-4">
                {/* Avatar, Name, Role */}
                <div className="flex flex-col items-center pb-4 border-b">
                  <div className="relative mb-4">
                    {avatarUrl ? (
                      <div className="relative">
                        <div className="absolute inset-0 rounded-sm bg-gradient-to-br from-primary/20 via-primary/10 to-transparent blur-sm"></div>
                        <Image
                          src={avatarUrl}
                          alt="Avatar"
                          width={112}
                          height={112}
                          className="relative h-28 w-28 aspect-square rounded-sm object-cover border-4 border-background shadow-lg ring-2 ring-primary/20"
                          unoptimized
                        />
                      </div>
                    ) : (
                      <div className="relative">
                        <div className="absolute inset-0 rounded-sm bg-gradient-to-br from-primary/20 via-primary/10 to-transparent blur-sm"></div>
                        <div className="relative w-24 h-24 rounded-sm bg-gradient-to-br from-primary/20 to-primary/5 flex items-center justify-center border-4 border-background shadow-lg ring-2 ring-primary/20">
                          <User className="h-12 w-12 text-primary/60" />
                        </div>
                      </div>
                    )}
                  </div>
                  <p className="text-[15px] font-semibold mb-1">{userData.name || userData.username}</p>
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium">{userData.role}</p>
                </div>

                {/* Access */}
                <div className="space-y-3">
                  <div>
                    <Label className="text-xs text-muted-foreground">Access</Label>
                    <div className="mt-1 text-sm font-medium"><OfficeAccessSummary offices={userData.assignedOffices || []} hasAllOffices={userData.role === 'OWNER' || userData.role === 'Owner'} /></div>
                  </div>
                </div>

                {/* Statistics Section */}
                {statistics && (
                  <div className="hidden space-y-4 border-t pt-4">
                    {/* Activity Statistics */}
                    <div>
                      <Label className="text-xs text-muted-foreground mb-2 flex items-center gap-1.5">
                        <Activity className="h-3.5 w-3.5" />
                        Tasks Activity Statistics
                      </Label>
                      <div className="grid grid-cols-3 gap-2">
                        <div className="p-2 bg-muted/50 rounded text-center">
                          <div className="text-lg font-bold">{statistics.totalActions || 0}</div>
                          <div className="text-xs text-muted-foreground">Total</div>
                        </div>
                        <div className="p-2 bg-muted/50 rounded text-center">
                          <div className="text-lg font-bold">{statistics.thisWeek || 0}</div>
                          <div className="text-xs text-muted-foreground">This Week</div>
                        </div>
                        <div className="p-2 bg-muted/50 rounded text-center">
                          <div className="text-lg font-bold">{statistics.thisMonth || 0}</div>
                          <div className="text-xs text-muted-foreground">This Month</div>
                        </div>
                      </div>
                    </div>

                    {/* Action Breakdown */}
                    {statistics.groupedActionBreakdown && Object.keys(statistics.groupedActionBreakdown).length > 0 && (
                      <div>
                        <Label className="text-xs text-muted-foreground mb-2 flex items-center gap-1.5">
                          <BarChart3 className="h-3.5 w-3.5" />
                          Action Breakdown
                        </Label>
                        <div className="space-y-1.5">
                          {Object.entries(statistics.groupedActionBreakdown)
                            .sort((a, b) => (b[1] as number) - (a[1] as number))
                            .map(([action, count]) => {
                              const totalActions = statistics.totalActions || 0
                              const percent = totalActions > 0 ? Math.round(((count as number) / totalActions) * 100) : 0

                              return (
                                <div key={action} className="flex items-center justify-between text-xs">
                                  <span className="text-muted-foreground">{action}</span>
                            <span className="font-medium">
                                    {count as number}
                                    {totalActions > 0 && <span className="text-muted-foreground"> ({percent}%)</span>}
                            </span>
                          </div>
                              )
                            })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                {/* Avatar, Name, Role */}
                <div className="flex flex-col items-center pb-4 border-b">
                  <div className="relative mb-4">
                    {avatarUrl ? (
                      <div className="relative">
                        <div className="absolute inset-0 rounded-sm bg-gradient-to-br from-primary/20 via-primary/10 to-transparent blur-sm"></div>
                        <Image
                          src={avatarUrl}
                          alt="Avatar"
                          width={112}
                          height={112}
                          className="relative h-28 w-28 aspect-square rounded-sm object-cover border-4 border-background shadow-lg ring-2 ring-primary/20"
                          unoptimized
                        />
                      </div>
                    ) : (
                      <div className="relative">
                        <div className="absolute inset-0 rounded-sm bg-gradient-to-br from-primary/20 via-primary/10 to-transparent blur-sm"></div>
                        <div className="relative w-24 h-24 rounded-sm bg-gradient-to-br from-primary/20 to-primary/5 flex items-center justify-center border-4 border-background shadow-lg ring-2 ring-primary/20">
                          <User className="h-12 w-12 text-primary/60" />
                        </div>
                      </div>
                    )}
                    {!demoMode && <button
                      type="button"
                      aria-label="Upload avatar"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploading}
                      className="absolute bottom-0 right-0 rounded-lg border-2 border-background bg-primary p-2 text-primary-foreground shadow-lg transition-[background-color,box-shadow,transform] hover:scale-110 hover:bg-primary/90 hover:shadow-xl"
                    >
                      <Camera className="h-4 w-4" />
                    </button>}
                    {!demoMode && <input
                      ref={fileInputRef}
                      type="file"
                      aria-label="Upload avatar image"
                      accept="image/*"
                      onChange={handleAvatarUpload}
                      className="hidden"
                    />}
                  </div>
                  <p className="text-[15px] font-semibold mb-1">{userData.name || userData.username}</p>
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium">{userData.role}</p>
                </div>

                {/* Access (read-only) */}
                <div className="space-y-2">
                  <Label className="text-xs text-muted-foreground">Access</Label>
                  <div className="text-sm font-medium"><OfficeAccessSummary offices={userData.assignedOffices || []} hasAllOffices={userData.role === 'OWNER' || userData.role === 'Owner'} /></div>
                </div>

                {/* Statistics Section */}
                {statistics && (
                  <div className="hidden space-y-4 border-t pt-4">
                    {/* Activity Statistics */}
                    <div>
                      <Label className="text-xs text-muted-foreground mb-2 flex items-center gap-1.5">
                        <Activity className="h-3.5 w-3.5" />
                        Tasks Activity Statistics
                      </Label>
                      <div className="grid grid-cols-3 gap-2">
                        <div className="p-2 bg-muted/50 rounded text-center">
                          <div className="text-lg font-bold">{statistics.totalActions || 0}</div>
                          <div className="text-xs text-muted-foreground">Total</div>
                        </div>
                        <div className="p-2 bg-muted/50 rounded text-center">
                          <div className="text-lg font-bold">{statistics.thisWeek || 0}</div>
                          <div className="text-xs text-muted-foreground">This Week</div>
                        </div>
                        <div className="p-2 bg-muted/50 rounded text-center">
                          <div className="text-lg font-bold">{statistics.thisMonth || 0}</div>
                          <div className="text-xs text-muted-foreground">This Month</div>
                        </div>
                      </div>
                    </div>

                    {/* Action Breakdown */}
                    {statistics.groupedActionBreakdown && Object.keys(statistics.groupedActionBreakdown).length > 0 && (
                      <div>
                        <Label className="text-xs text-muted-foreground mb-2 flex items-center gap-1.5">
                          <BarChart3 className="h-3.5 w-3.5" />
                          Action Breakdown
                        </Label>
                        <div className="space-y-1.5">
                          {Object.entries(statistics.groupedActionBreakdown)
                            .sort((a, b) => (b[1] as number) - (a[1] as number))
                            .map(([action, count]) => {
                              const totalActions = statistics.totalActions || 0
                              const percent = totalActions > 0 ? Math.round(((count as number) / totalActions) * 100) : 0

                              return (
                                <div key={action} className="flex items-center justify-between text-xs">
                                  <span className="text-muted-foreground">{action}</span>
                            <span className="font-medium">
                                    {count as number}
                                    {totalActions > 0 && <span className="text-muted-foreground"> ({percent}%)</span>}
                            </span>
                          </div>
                              )
                            })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {demoMode ? (
                  <div className="rounded-md border border-violet-500/30 bg-violet-500/10 p-3 text-xs text-muted-foreground">
                    Account, password, avatar, and MFA changes are disabled in the public demo.
                  </div>
                ) : <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={() => {
                    setFormData((previous) => ({ ...previous, name: userData.name || '' }))
                    setSettingsOpen(true)
                  }}
                >
                  <Edit className="mr-2 h-4 w-4" /> Change settings
                </Button>}

                <DetailSidePanel open={settingsOpen} onOpenChange={setSettingsOpen} title="Change settings" description="Update your name, password, and multi-factor authentication." size="compact" contentClassName="px-3 py-3 sm:px-4 sm:py-4">
                <form onSubmit={handleSave} className="space-y-4">
                {demoMode ? (
                  <div className="rounded-md border border-violet-500/30 bg-violet-500/10 p-3 text-xs text-muted-foreground">
                    This is a read-only preview. Account, password, avatar, and MFA changes are disabled for the shared public Demo account.
                  </div>
                ) : null}
                <div className="space-y-2">
                  <Label className="text-xs">Profile image</Label>
                  <div className="flex items-center gap-3 rounded-md border border-border/70 bg-muted/20 p-3">
                    {avatarUrl ? (
                      <Image src={avatarUrl} alt="Current profile avatar" width={56} height={56} className="h-14 w-14 rounded-md border object-cover" unoptimized />
                    ) : (
                      <div className="flex h-14 w-14 items-center justify-center rounded-md border bg-background"><User className="h-7 w-7 text-muted-foreground" /></div>
                    )}
                    <div className="flex min-w-0 flex-1 flex-wrap gap-2">
                      <Button type="button" variant="outline" size="sm" disabled={demoMode || uploading || removingAvatar} onClick={() => fileInputRef.current?.click()}>
                        <Camera className="mr-2 h-4 w-4" />{avatarUrl ? 'Change avatar' : 'Upload avatar'}
                      </Button>
                      {avatarUrl ? (
                        <Button type="button" variant="outline" size="sm" className="text-destructive hover:text-destructive" disabled={demoMode || uploading || removingAvatar} onClick={() => toast.showConfirm('Remove your profile avatar?', () => { void handleAvatarRemove() })}>
                          <Trash className="mr-2 h-4 w-4" />{removingAvatar ? 'Removing...' : 'Remove'}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </div>
                {/* Name Change Section - Available for all users */}
                <div className="space-y-2">
                  <Label htmlFor="name" className="text-xs">Name</Label>
                  <Input
                    id="name"
                    type="text"
                    value={formData.name}
                    onChange={(e) => setFormData(prev => ({ ...prev, name: e.target.value }))}
                    placeholder="Enter your display name"
                    className="h-9"
                    autoComplete="name"
                    maxLength={100}
                    required
                    disabled={demoMode}
                  />
                  <p className="text-xs text-muted-foreground">
                    This is how your name appears throughout the platform
                  </p>
                </div>

                {/* Password Change Section - Hidden for Microsoft users */}
                {userData.authProvider !== 'microsoft' ? (
                  <>
                    {/* Current Password */}
                    <div className="space-y-2">
                      <Label htmlFor="currentPassword" className="text-xs">Current Password</Label>
                      <Input
                        id="currentPassword"
                        type="password"
                        value={formData.currentPassword}
                        onChange={(e) => setFormData(prev => ({ ...prev, currentPassword: e.target.value }))}
                        placeholder="Enter current password to change"
                        className="h-9"
                        autoComplete="current-password"
                        disabled={demoMode}
                      />
                    </div>

                    {/* New Password */}
                    <div className="space-y-2">
                      <Label htmlFor="newPassword" className="text-xs">New Password</Label>
                      <Input
                        id="newPassword"
                        type="password"
                        value={formData.newPassword}
                        onChange={(e) => setFormData(prev => ({ ...prev, newPassword: e.target.value }))}
                        placeholder="Leave blank to keep current password"
                        minLength={6}
                        className="h-9"
                        autoComplete="new-password"
                        disabled={demoMode}
                      />
                    </div>

                    {/* Confirm Password */}
                    {formData.newPassword && (
                      <div className="space-y-2">
                        <Label htmlFor="confirmPassword" className="text-xs">Confirm New Password</Label>
                        <Input
                          id="confirmPassword"
                          type="password"
                          value={formData.confirmPassword}
                          onChange={(e) => setFormData(prev => ({ ...prev, confirmPassword: e.target.value }))}
                          placeholder="Confirm new password"
                          minLength={6}
                          className="h-9"
                        autoComplete="new-password"
                        disabled={demoMode}
                        />
                      </div>
                    )}
                  </>
                ) : (
                  <div className="space-y-2 p-3 bg-muted/50 rounded-lg border">
                    <Label className="text-xs text-muted-foreground">Password Management</Label>
                    <p className="text-xs text-muted-foreground">
                      Password is managed by your Microsoft account. To change your password, please use your Microsoft account settings.
                    </p>
                  </div>
                )}

                <MfaSettings authProvider={userData.authProvider} readOnly={demoMode} />

                <Button type="submit" disabled={saving || demoMode} className="w-full h-9">
                  {demoMode ? 'Read-only in public demo' : saving ? 'Saving...' : 'Save Changes'}
                </Button>
                </form>
                </DetailSidePanel>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Activity History */}
        <Card className="h-full min-w-0">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Activity className="h-4 w-4" />
                  Activity History
                </CardTitle>
                <CardDescription className="mt-1 text-xs">
                  {viewingOtherUser ? 'Recent actions performed by this user' : 'Your recent actions in the system'}
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-2 p-3 pt-0">
            <div className="grid gap-2 rounded-md border bg-muted/10 p-2 md:grid-cols-[minmax(220px,1fr)_170px_150px_170px]">
              <Input
                value={activitySearch}
                onChange={(event) => { setActivitySearch(event.target.value); setCurrentPage(1) }}
                placeholder="Search action, entity, or details…"
                aria-label="Search user activity"
              />
              <div className="relative">
                <select className="h-9 w-full appearance-none rounded-md border border-input bg-background px-3 pr-9 text-sm" value={activityCategory} onChange={(event) => { setActivityCategory(event.target.value as UserActivityCategory | 'all'); setCurrentPage(1) }} aria-label="Activity category">
                  <option value="all">All categories</option>
                  {USER_ACTIVITY_CATEGORIES.map((category) => <option key={category} value={category}>{USER_ACTIVITY_CATEGORY_LABELS[category]}</option>)}
                </select>
                <CaretDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              </div>
              <div className="relative">
                <select className="h-9 w-full appearance-none rounded-md border border-input bg-background px-3 pr-9 text-sm" value={activityAction} onChange={(event) => { setActivityAction(event.target.value); setCurrentPage(1) }} aria-label="Activity action">
                  <option value="">All actions</option>
                  {Object.keys(actionLabels).sort().map((action) => <option key={action} value={action}>{actionLabels[action]}</option>)}
                </select>
                <CaretDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              </div>
              <div className="relative">
                <select className="h-9 w-full appearance-none rounded-md border border-input bg-background px-3 pr-9 text-sm" value={activityEntity} onChange={(event) => { setActivityEntity(event.target.value); setCurrentPage(1) }} aria-label="Activity entity">
                  <option value="">All entities</option>
                  {['Employee', 'Equipment', 'InventoryAccessory', 'InventoryConsumable', 'InventoryComponent', 'License', 'NetworkingEquipment', 'Assignment', 'Transfer', 'BoardItem', 'User', 'Role', 'Office', 'Backup', 'Settings'].map((entity) => <option key={entity} value={entity}>{entity.replace('Inventory', '')}</option>)}
                </select>
                <CaretDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              </div>
            </div>
            {activityLogs.length === 0 ? (
              <div className="text-center py-12 text-muted-foreground">
                <Clock className="h-12 w-12 mx-auto mb-4 opacity-50" />
                <p className="text-base font-medium">No activity yet</p>
                <p className="text-sm mt-2">Activity will appear here as you use the system</p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[190px]">Activity</TableHead>
                      <TableHead className="w-[150px]">Date & Time</TableHead>
                      <TableHead>Details</TableHead>
                      <TableHead className="w-[100px] text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {activityLogs.map((log) => {
                      const displayAction = getDisplayAction(log)
                      const ActionIcon = actionIcons[displayAction] || Edit
                      
                      return (
                        <TableRow key={log.id} className="hover:bg-muted/50">
                          <TableCell>
                            <DetailPill variant={getActionPillVariant(displayAction)} className="gap-1.5 whitespace-nowrap text-xs font-medium">
                              <ActionIcon className="h-3.5 w-3.5" />
                              {actionLabels[displayAction] || displayAction}
                            </DetailPill>
                            <div className="mt-1 truncate text-[10px] text-muted-foreground">{log.categoryLabel || USER_ACTIVITY_CATEGORY_LABELS.other} · {log.entity.replace('Inventory', '')}</div>
                          </TableCell>
                          <TableCell>
                            <div className="text-sm">
                              <div>{format(new Date(log.createdAt), 'MMM dd, yyyy')}</div>
                              <div className="text-xs text-muted-foreground">{format(new Date(log.createdAt), 'HH:mm:ss')}</div>
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="text-sm text-foreground max-w-2xl">
                              {renderAuditDetailContent(log, formatActivityDetails(log))}
                            </div>
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setSelectedActivity(log)
                                setDetailsOpen(true)
                              }}
                              className="h-8"
                            >
                              <Eye className="h-3.5 w-3.5 mr-1.5" />
                              Details
                            </Button>
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
            
            {/* Pagination */}
            {activityLogs.length > 0 && totalActivities > ITEMS_PER_PAGE && (
              <SharedPagination page={activityQuery.data?.page ?? currentPage} pageCount={Math.ceil(totalActivities / ITEMS_PER_PAGE)} pageSize={ITEMS_PER_PAGE} totalItems={totalActivities} itemLabel="activities" onPageChange={setCurrentPage} disabled={activityQuery.isFetching && activityQuery.isPlaceholderData} className="mt-4" />
            )}
          </CardContent>
        </Card>
      </div>

      {/* Activity Details Dialog */}
      <Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Info className="h-5 w-5" />
              Activity Details
            </DialogTitle>
            <DialogDescription>
              Comprehensive information about this activity
            </DialogDescription>
          </DialogHeader>
          {selectedActivity && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Action</Label>
                  <div className="flex items-center gap-2">
                    {(() => {
                      const displayAction = getDisplayAction(selectedActivity)
                      const ActionIcon = actionIcons[displayAction] || Edit
                      return (
                        <>
                          <div className={`p-1.5 rounded ${actionColors[displayAction] || 'bg-muted'}`}>
                            <ActionIcon className="h-3.5 w-3.5" />
                          </div>
                          <span className="text-sm font-medium">{actionLabels[displayAction] || displayAction}</span>
                        </>
                      )
                    })()}
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Entity</Label>
                  <div className="flex items-center gap-2">
                    {(() => {
                      const EntityIcon = entityIcons[selectedActivity.entity] || Package
                      return (
                        <>
                          <EntityIcon className="h-4 w-4 text-muted-foreground" />
                          <span className="text-sm font-medium">{selectedActivity.entity}</span>
                        </>
                      )
                    })()}
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Date</Label>
                  <div className="text-sm">{format(new Date(selectedActivity.createdAt), 'MMMM dd, yyyy')}</div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Time</Label>
                  <div className="text-sm">{format(new Date(selectedActivity.createdAt), 'HH:mm:ss')}</div>
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Description</Label>
                <div className="text-sm font-medium p-3 bg-muted/50 rounded-lg">
                    {renderAuditDetailContent(selectedActivity, formatActivityDetails(selectedActivity))}
                </div>
              </div>

              {selectedActivity.entityId && (
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Entity ID</Label>
                  <div className="text-xs font-mono p-2 bg-muted/30 rounded break-all">{selectedActivity.entityId}</div>
                </div>
              )}

              {selectedActivity.enrichedDetails && Object.keys(selectedActivity.enrichedDetails).length > 0 && (
                <div className="space-y-2">
                  <Label className="text-xs text-muted-foreground">Additional Information</Label>
                  <div className="p-3 bg-muted/30 rounded-lg space-y-2">
                    {(() => {
                      const details = selectedActivity.enrichedDetails
                      const items: Array<{ label: string; value: string }> = []
                      
                      // Recovery actions
                      if (selectedActivity.entity === 'Equipment' && selectedActivity.action === 'RECOVER') {
                        if (details.employeeName) items.push({ label: 'From Employee', value: details.employeeName })
                        if (details.officeName) items.push({ label: 'From Office', value: details.officeName })
                        if (details.destinationName) items.push({ label: 'Destination', value: details.destinationName })
                        if (details.recoveryType) items.push({ label: 'Recovery Type', value: details.recoveryType.charAt(0).toUpperCase() + details.recoveryType.slice(1) })
                        if (details.offboardingTicket) items.push({ label: 'Offboarding Ticket', value: details.offboardingTicket })
                        if (details.onboardingTicket) items.push({ label: 'Onboarding Ticket', value: details.onboardingTicket })
                        if (details.purchaseTicket) items.push({ label: 'Purchase Ticket', value: details.purchaseTicket })
                      }
                      
                      // Transfer actions
                      if (selectedActivity.entity === 'Transfer') {
                        if (details.fromEmployeeName) items.push({ label: 'From Employee', value: details.fromEmployeeName })
                        if (details.fromOfficeName) items.push({ label: 'From Office', value: details.fromOfficeName })
                        if (details.toEmployeeName) items.push({ label: 'To Employee', value: details.toEmployeeName })
                        if (details.toOfficeName) items.push({ label: 'To Office', value: details.toOfficeName })
                        if (details.equipmentName) items.push({ label: 'Equipment', value: details.equipmentName })
                        if (details.requestTicket) items.push({ label: 'Request Ticket', value: details.requestTicket })
                      }
                      
                      // Assignment actions
                      if (selectedActivity.entity === 'Assignment') {
                        if (details.employeeName) items.push({ label: 'Employee', value: details.employeeName })
                        if (details.officeName) items.push({ label: 'Office', value: details.officeName })
                        if (details.equipmentName) items.push({ label: 'Equipment', value: details.equipmentName })
                        if (details.requestTicket) items.push({ label: 'Request Ticket', value: details.requestTicket })
                        if (details.purchaseTicket) items.push({ label: 'Purchase Ticket', value: details.purchaseTicket })
                      }
                      
                      // Equipment actions
                      if (selectedActivity.entity === 'Equipment') {
                        if (details.officeName) items.push({ label: 'Office', value: details.officeName })
                        if (details.equipmentName) items.push({ label: 'Equipment Name', value: details.equipmentName })
                        if (details.equipmentType) items.push({ label: 'Equipment Type', value: details.equipmentType })
                        if (details.serialNumber) items.push({ label: 'Serial Number', value: details.serialNumber })
                        if (details.quantity) items.push({ label: 'Quantity', value: details.quantity.toString() })
                      }
                      
                      // User actions
                      if (selectedActivity.entity === 'User') {
                        if (details.userName) items.push({ label: 'User', value: details.userName })
                        if (details.roleName) items.push({ label: 'Role', value: details.roleName })
                      }
                      
                      // Office actions
                      if (selectedActivity.entity === 'Office') {
                        if (details.officeName) items.push({ label: 'Office', value: details.officeName })
                      }
                      
                      // License actions
                      if (selectedActivity.entity === 'License') {
                        if (details.licenseName) items.push({ label: 'License Name', value: details.licenseName })
                        if (details.categoryName) items.push({ label: 'Category', value: details.categoryName })
                        if (details.count && details.bulk) items.push({ label: 'Count', value: details.count.toString() })
                        if (details.status) items.push({ label: 'Status', value: details.status })
                        if (details.purchaseDate) items.push({ label: 'Purchase Date', value: new Date(details.purchaseDate).toLocaleDateString() })
                        if (details.expirationDate) items.push({ label: 'Expiration Date', value: new Date(details.expirationDate).toLocaleDateString() })
                      }
                      
                      // NetworkingEquipment actions
                      if (selectedActivity.entity === 'NetworkingEquipment') {
                        if (details.equipmentName) items.push({ label: 'Equipment Name', value: details.equipmentName })
                        if (details.typeName) items.push({ label: 'Type', value: details.typeName })
                        if (details.officeName) items.push({ label: 'Office', value: details.officeName })
                        if (details.status) items.push({ label: 'Status', value: details.status })
                        if (details.ipAddress) items.push({ label: 'IP Address', value: details.ipAddress })
                        if (details.macAddress) items.push({ label: 'MAC Address', value: details.macAddress })
                        if (details.model) items.push({ label: 'Model', value: details.model })
                        if (details.serialNumber) items.push({ label: 'Serial Number', value: details.serialNumber })
                      }
                      
                      // Integration actions
                      if (selectedActivity.entity === 'Integration') {
                        const integrationDisplayName = details.integrationName === 'azure_sso' ? 'Azure SSO' : details.integrationName === 'ticket_settings' ? 'Custom Ticket Settings' : details.integrationName || 'Integration'
                        items.push({ label: 'Integration', value: integrationDisplayName })
                        if (details.enabled !== undefined) items.push({ label: 'Status', value: details.enabled ? 'Enabled' : 'Disabled' })
                        if (details.configKeys && Array.isArray(details.configKeys) && details.configKeys.length > 0) {
                          items.push({ label: 'Configuration Keys', value: details.configKeys.join(', ') })
                        }
                      }
                      
                      // EquipmentSpec actions
                      if (selectedActivity.entity === 'EquipmentSpec') {
                        if (details.specType) items.push({ label: 'Type', value: details.specType })
                        if (details.specValue) items.push({ label: 'Value', value: details.specValue })
                        if (details.order !== undefined) items.push({ label: 'Order', value: details.order.toString() })
                      }
                      
                      // NetworkingConnection actions
                      if (selectedActivity.entity === 'NetworkingConnection') {
                        if (details.fromEquipmentName) items.push({ label: 'From Equipment', value: details.fromEquipmentName })
                        if (details.fromEquipmentType) items.push({ label: 'From Type', value: details.fromEquipmentType })
                        if (details.toEquipmentName) items.push({ label: 'To Equipment', value: details.toEquipmentName })
                        if (details.toEquipmentType) items.push({ label: 'To Type', value: details.toEquipmentType })
                        if (details.connectionType) items.push({ label: 'Connection Type', value: details.connectionType })
                        if (details.officeName) items.push({ label: 'Office', value: details.officeName })
                      }
                      
                      // If no specific formatting, show all fields in a structured way
                      if (items.length === 0) {
                        Object.entries(details).forEach(([key, value]) => {
                          if (value !== null && value !== undefined && key !== 'id') {
                            const label = key
                              .replace(/([A-Z])/g, ' $1')
                              .replace(/^./, str => str.toUpperCase())
                              .trim()
                            items.push({ label, value: String(value) })
                          }
                        })
                      }
                      
                      return items.length > 0 ? (
                        <div className="space-y-2">
                          {items.map((item) => (
                            <div key={item.label} className="flex items-start gap-3 py-1.5 border-b border-border/30 last:border-0">
                              <span className="text-xs font-medium text-muted-foreground min-w-[120px]">{item.label}:</span>
                              <span className="text-xs text-foreground flex-1">{item.value}</span>
                            </div>
                          ))}
                        </div>
                      ) : null
                    })()}
                  </div>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function ProfilePageContent() {
  return useProfilePageContent()
}

export default function ProfilePage() {
  return (
    <Suspense fallback={<div>Loading...</div>}>
      <ProfilePageContent />
    </Suspense>
  )
}
