'use client'

import { useEffect, useState, useRef, useCallback } from 'react'
import Image from 'next/image'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { DetailSidePanel } from '@/components/history/detail-side-panel'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Lock, LockOpen, Plus, Trash, User as UserIcon } from '@phosphor-icons/react'
import { useToast } from '@/components/providers/toast-context'
import { PermissionMatrix } from '@/components/manage/permission-matrix'
import {
  getPermissionDependencyIssues,
  resolveEffectivePermissions,
  usesOfficeScopedData,
  type PermissionOverrides,
} from '@/lib/access-control'
import { useClientTime } from '@/lib/hooks/use-client-time'
import { useQuery } from '@tanstack/react-query'

const Trash2 = Trash
const Unlock = LockOpen

interface User {
  id: string
  name: string | null
  username: string
  avatar: string | null
  role: { id: string; name: string }
  roleId: string
  authProvider: string | null
  canManageUsers: boolean
  canManageOffices: boolean
  canManageEquipmentTypes: boolean
  canManageBackups: boolean
  permissionOverrides?: PermissionOverrides
  assignedOffices: Array<{ office: { id: string; name: string } }>
  lockedUntil: string | null
  failedLoginAttempts: number
}

interface Office {
  id: string
  name: string
}

interface Role {
  id: string
  name: string
  isSystem: boolean
  hasFullAccess?: boolean
  permissions?: PermissionOverrides
  _count?: { users: number }
}

const getUserInitials = (user: User) => {
  if (user.name) {
    return user.name
      .split(' ')
      .map(n => n[0])
      .join('')
      .toUpperCase()
      .slice(0, 2)
  }
  return user.username.slice(0, 2).toUpperCase()
}

function useUsersPage() {
  const { data: session } = useSession()
  const router = useRouter()
  const toast = useToast()
  const [users, setUsers] = useState<User[]>([])
  const [offices, setOffices] = useState<Office[]>([])
  const [roles, setRoles] = useState<Role[]>([])
  const [open, setOpen] = useState(false)
  const [editingUser, setEditingUser] = useState<User | null>(null)
  
  // Check if current user can manage users
  const canManageUsers = (session?.user as any)?.canManageUsers === true
  const [formData, setFormData] = useState({
    name: '',
    username: '',
    password: '',
    roleId: '',
    authProvider: 'local' as 'local' | 'microsoft',
    officeIds: [] as string[],
    canManageUsers: false,
    canManageOffices: false,
    canManageEquipmentTypes: false,
    canManageBackups: false,
    permissionOverrides: {} as PermissionOverrides,
    stockyAccess: false,
    licenseCategoryIds: [] as string[],
    networkingOfficeIds: [] as string[],
  })
  const [loading, setLoading] = useState(true)
  const currentTime = useClientTime()
  const defaultRoleSetRef = useRef(false)
  const { data: licenseCategories = [] } = useQuery<Array<{ id: string; name: string }>>({
    queryKey: ['license-categories'],
    enabled: Boolean(session?.user),
    queryFn: async () => {
      const res = await fetch('/api/license-categories')
      if (!res.ok) {
        throw new Error('Failed to fetch license categories')
      }
      return res.json()
    },
  })

  const fetchRoles = useCallback(async () => {
    try {
      const res = await fetch('/api/roles')
      if (res.ok) {
        const data = await res.json()
        setRoles(data)
        // Set default roleId to User if available (only once on initial load)
        if (!defaultRoleSetRef.current) {
          const userRole = data.find((r: Role) => r.name === 'User')
          if (userRole) {
            defaultRoleSetRef.current = true
            setFormData(prev => prev.roleId
              ? prev
              : { ...prev, roleId: userRole.id, permissionOverrides: userRole.permissions || {} })
          }
        }
      }
    } catch (error) {
      console.error('Failed to fetch roles:', error)
    }
  }, [])

  const fetchUsers = useCallback(async () => {
    try {
      const res = await fetch('/api/users')
      if (!res.ok) {
        throw new Error(`Failed to fetch users: ${res.status} ${res.statusText}`)
      }
      const data = await res.json()
      // API returns { users: [...], pagination: {...} }
      setUsers(Array.isArray(data.users) ? data.users : Array.isArray(data) ? data : [])
    } catch (error) {
      console.error('Failed to fetch users:', error)
      setUsers([])
    } finally {
      setLoading(false)
    }
  }, [])

  const fetchOffices = useCallback(async () => {
    try {
      const res = await fetch('/api/offices')
      if (!res.ok) {
        throw new Error(`Failed to fetch offices: ${res.status} ${res.statusText}`)
      }
      const data = await res.json()
      setOffices(Array.isArray(data) ? data : [])
    } catch (error) {
      console.error('Failed to fetch offices:', error)
    }
  }, [])

  useEffect(() => {
    if (!session?.user) return
    
    fetchRoles()
    fetchUsers()
    fetchOffices()
  }, [session, fetchRoles, fetchUsers, fetchOffices])

  // Listen for roles and offices changes to update dropdowns
  useEffect(() => {
    const handleRolesChange = () => {
      fetchRoles()
    }
    const handleOfficesChange = () => {
      fetchOffices()
    }

    window.addEventListener('rolesChanged', handleRolesChange)
    window.addEventListener('officesChanged', handleOfficesChange)

    return () => {
      window.removeEventListener('rolesChanged', handleRolesChange)
      window.removeEventListener('officesChanged', handleOfficesChange)
    }
  }, [fetchRoles, fetchOffices])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const selectedRole = roles.find((role) => role.id === formData.roleId)
    const effectivePermissions = resolveEffectivePermissions({
      roleName: selectedRole?.name,
      hasFullAccess: selectedRole?.hasFullAccess === true,
      rolePermissions: selectedRole?.permissions,
      userOverrides: formData.permissionOverrides,
    })
    const dependencyIssues = getPermissionDependencyIssues(effectivePermissions)
    if (dependencyIssues.length > 0) {
      toast.showWarning(`Resolve permission conflicts before saving: ${dependencyIssues.map((issue) => issue.message).join(' ')}`)
      return
    }
    if (
      !selectedRole?.hasFullAccess &&
      selectedRole?.name !== 'Auditor' &&
      formData.officeIds.length === 0 &&
      usesOfficeScopedData(effectivePermissions)
    ) {
      toast.showWarning('Assign at least one office. This account has permissions for office-scoped data, but no Assigned Office, so those pages would contain no records.')
      return
    }
    try {
      const url = editingUser ? `/api/users/${editingUser.id}` : '/api/users'
      const method = editingUser ? 'PUT' : 'POST'
      const body: any = {
        name: formData.name,
        roleId: formData.roleId,
        officeIds: formData.officeIds,
        permissionOverrides: formData.permissionOverrides,
        licenseCategoryIds: formData.licenseCategoryIds,
        networkingOfficeIds: formData.networkingOfficeIds,
        }
      
      // Only include username if not editing a Microsoft user
      if (!editingUser || editingUser.authProvider !== 'microsoft') {
        body.username = formData.username
      }
      
      if (!editingUser) {
        body.authProvider = formData.authProvider
        if (formData.authProvider === 'local' && formData.password) {
          body.password = formData.password
        }
      } else if (formData.password && editingUser.authProvider !== 'microsoft') {
        body.password = formData.password
      }

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })

      if (res.ok) {
        const savedUser = await res.json().catch(() => null)
        const stockyUserId = editingUser?.id || savedUser?.id
        if (stockyUserId) {
          const stockyAccessRes = await fetch(`/api/stocky/users/${stockyUserId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ enabled: formData.stockyAccess }),
          })
          if (!stockyAccessRes.ok) {
            toast.showWarning('User saved, but Stocky access could not be updated')
          }
        }
        setOpen(false)
        setEditingUser(null)
        const userRole = roles.find(r => r.name === 'User')
        setFormData({ 
          name: '', 
          username: '', 
          password: '', 
          roleId: userRole?.id || '', 
          authProvider: 'local',
          officeIds: [],
          canManageUsers: false,
          canManageOffices: false,
          canManageEquipmentTypes: false,
          canManageBackups: false,
          permissionOverrides: userRole?.permissions || {},
          stockyAccess: false,
          licenseCategoryIds: [],
          networkingOfficeIds: [],
        })
        fetchUsers()
        // Dispatch event to notify other components
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('usersChanged'))
        }
        toast.showSuccess(editingUser ? 'User updated successfully' : 'User created successfully')
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to save user')
      }
    } catch (error) {
      console.error('Failed to save user:', error)
      toast.showError('Failed to save user')
    }
  }

  const handleDelete = async (id: string) => {
    toast.showConfirm(
      'Are you sure you want to delete this user?',
      async () => {
        try {
          const res = await fetch(`/api/users/${id}`, { method: 'DELETE' })
          if (res.ok) {
            toast.showSuccess('User deleted successfully')
            fetchUsers()
            // Dispatch event to notify other components
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('usersChanged'))
            }
          } else {
            toast.showError('Failed to delete user')
          }
        } catch (error) {
          console.error('Failed to delete user:', error)
          toast.showError('Failed to delete user')
        }
      }
    )
  }

  const handleUnlock = async (id: string) => {
    try {
      const res = await fetch(`/api/users/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'unlock' }),
      })
      if (res.ok) {
        toast.showSuccess('Account unlocked successfully')
        fetchUsers()
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to unlock account')
      }
    } catch (error) {
      console.error('Failed to unlock account:', error)
      toast.showError('Failed to unlock account')
    }
  }

  const handleEdit = async (user: User) => {
    setEditingUser(user)
    
    // Fetch user permissions
    let licenseCategoryIds: string[] = []
    let networkingOfficeIds: string[] = []
    let permissionOverrides: PermissionOverrides = user.permissionOverrides || {}
    let stockyAccess = false
    
    try {
      const permRes = await fetch(`/api/users/${user.id}/permissions`)
      if (permRes.ok) {
        const permData = await permRes.json()
        licenseCategoryIds = permData.licenseCategoryPermissions || []
        networkingOfficeIds = permData.networkingOfficePermissions || []
        permissionOverrides = permData.effectivePermissions || permData.permissionOverrides || permissionOverrides
      }
    } catch (error) {
      console.error('Failed to fetch user permissions:', error)
    }

    try {
      const stockyRes = await fetch(`/api/stocky/users/${user.id}`)
      if (stockyRes.ok) {
        const stockyData = await stockyRes.json()
        stockyAccess = stockyData.enabled === true
      }
    } catch (error) {
      console.error('Failed to fetch Stocky access:', error)
    }
    
    setFormData({
      name: user.name || '',
      username: user.username,
      password: '',
      roleId: user.roleId,
      authProvider: (user.authProvider || 'local') as 'local' | 'microsoft',
      officeIds: user.assignedOffices.map((uo) => uo.office.id),
      canManageUsers: user.canManageUsers,
      canManageOffices: user.canManageOffices,
      canManageEquipmentTypes: user.canManageEquipmentTypes,
      canManageBackups: user.canManageBackups,
      permissionOverrides,
      stockyAccess,
      licenseCategoryIds,
      networkingOfficeIds,
    })
    setOpen(true)
  }

  if (loading) {
    return <div>Loading...</div>
  }

  // Generate color based on role for visual distinction
  const getRoleColor = (roleName: string) => {
    // Check if role has full access
    const role = roles.find(r => r.name === roleName)
    if (role?.hasFullAccess) {
      return 'bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200 border-gray-400 dark:border-gray-500'
    }
    if (roleName === 'User') {
      return 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300 border-gray-300 dark:border-gray-600'
    }
    return 'bg-gray-50 text-gray-600 dark:bg-gray-900 dark:text-gray-400 border-gray-200 dark:border-gray-700'
  }

  const licenseCategoryIdSet = new Set(formData.licenseCategoryIds)
  const networkingOfficeIdSet = new Set(formData.networkingOfficeIds)
  const assignedOfficeIdSet = new Set(formData.officeIds)
  const selectedRole = roles.find(r => r.id === formData.roleId)
  const selectedRoleHasFullAccess = selectedRole?.hasFullAccess ?? false

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">User Management</h1>
          <p className="text-xs text-muted-foreground mt-0.5">Manage system users and their office assignments</p>
        </div>
        {canManageUsers && (
          <Button size="sm" onClick={() => {
            setEditingUser(null)
            const userRole = roles.find(r => r.name === 'User')
            setFormData({ 
              name: '', 
              username: '', 
              password: '', 
              roleId: userRole?.id || '', 
              authProvider: 'local',
              officeIds: [],
              canManageUsers: false,
              canManageOffices: false,
              canManageEquipmentTypes: false,
              canManageBackups: false,
              permissionOverrides: userRole?.permissions || {},
              stockyAccess: false,
              licenseCategoryIds: [],
              networkingOfficeIds: [],
            })
            setOpen(true)
          }}>
            <Plus className="h-3.5 w-3.5 mr-1.5" />
            Add User
          </Button>
        )}
      </div>

      {users.length === 0 ? (
        <Card className="border-border/50">
          <CardContent className="py-12">
            <div className="text-center text-muted-foreground">
              <UserIcon className="h-8 w-8 mx-auto mb-2 opacity-50" />
              <p className="text-sm font-medium">No users yet</p>
              <p className="text-xs mt-1">Create your first user to get started</p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
        <div className="space-y-2 md:hidden">
          {users.map((user) => {
            const userRole = roles.find(r => r.id === user.roleId)
            const hasFullAccess = userRole?.hasFullAccess ?? false
            const locked = currentTime !== null && user.lockedUntil && new Date(user.lockedUntil).getTime() > currentTime
            return (
              <button
                type="button"
                key={`${user.id}-card`}
                className={canManageUsers ? 'w-full rounded-lg border border-border/80 bg-card p-3 text-left transition-[border-color,background-color] hover:border-primary/30 hover:bg-muted/25' : 'w-full rounded-lg border border-border/80 bg-card p-3 text-left'}
                onClick={() => {
                  if (canManageUsers) {
                    handleEdit(user)
                  }
                }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    {user.avatar ? (
                      <Image
                        src={user.avatar}
                        alt={user.name || user.username}
                        width={36}
                        height={36}
                        unoptimized
                        className="h-9 w-9 rounded-full object-cover"
                      />
                    ) : (
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary">
                        {getUserInitials(user)}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">{user.name || user.username}</div>
                      <div className="truncate text-xs text-muted-foreground">@{user.username}</div>
                    </div>
                  </div>
                  {locked ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-orange-500/25 bg-orange-500/10 px-2 py-0.5 text-xs font-medium text-orange-600 dark:text-orange-300">
                      <Lock className="h-3 w-3" />
                      Locked
                    </span>
                  ) : (
                    <span className="shrink-0 rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-600 dark:text-emerald-300">
                      Active
                    </span>
                  )}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border/70 pt-3 text-xs">
                  <div>
                    <div className="text-[11px] text-muted-foreground">Role</div>
                    <span className={`mt-1 inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${getRoleColor(user.role.name)}`}>
                      {hasFullAccess ? `${user.role.name} / Full access` : user.role.name}
                    </span>
                  </div>
                  <div>
                    <div className="text-[11px] text-muted-foreground">Provider</div>
                    <div className="mt-1 font-medium">{user.authProvider === 'microsoft' ? 'Microsoft' : 'Local'}</div>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-1">
                  {user.assignedOffices.slice(0, 3).map((uo) => (
                    <span key={uo.office.id} className="rounded-md border border-border/60 bg-muted/30 px-2 py-0.5 text-xs text-muted-foreground">
                      {uo.office.name}
                    </span>
                  ))}
                  {user.assignedOffices.length > 3 ? (
                    <span className="rounded-md border border-border/60 bg-muted/30 px-2 py-0.5 text-xs text-muted-foreground">
                      +{user.assignedOffices.length - 3} more
                    </span>
                  ) : null}
                  {user.assignedOffices.length === 0 ? <span className="text-xs text-muted-foreground">No offices</span> : null}
                </div>
                {canManageUsers ? (
                  <div className="mt-3 flex justify-end gap-1">
                    {locked ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-orange-600 hover:text-orange-700"
                        onClick={(e) => {
                          e.stopPropagation()
                          handleUnlock(user.id)
                        }}
                        title="Unlock account"
                      >
                        <Unlock className="h-3.5 w-3.5" />
                      </Button>
                    ) : null}
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-destructive hover:text-destructive"
                      onClick={(e) => {
                        e.stopPropagation()
                        handleDelete(user.id)
                      }}
                      aria-label={`Delete ${user.name || user.username}`}
                      title={`Delete ${user.name || user.username}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ) : null}
              </button>
            )
          })}
        </div>
        <div className="hidden overflow-hidden rounded-lg border border-border/80 bg-card md:block">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/35">
                <TableHead>User</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Provider</TableHead>
                <TableHead>Assigned Offices</TableHead>
                <TableHead>Status</TableHead>
                {canManageUsers ? <TableHead className="w-[96px] text-right">Actions</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((user) => {
                const userRole = roles.find(r => r.id === user.roleId)
                const hasFullAccess = userRole?.hasFullAccess ?? false
                const locked = currentTime !== null && user.lockedUntil && new Date(user.lockedUntil).getTime() > currentTime
                return (
                  <TableRow
                    key={user.id}
                    className={canManageUsers ? 'cursor-pointer hover:bg-muted/35' : undefined}
                    onClick={() => {
                      if (canManageUsers) {
                        handleEdit(user)
                      }
                    }}
                  >
                    <TableCell>
                      <div className="flex min-w-0 items-center gap-3">
                        {user.avatar ? (
                          <Image
                            src={user.avatar}
                            alt={user.name || user.username}
                            width={36}
                            height={36}
                            unoptimized
                            className="h-9 w-9 rounded-full object-cover"
                          />
                        ) : (
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary">
                            {getUserInitials(user)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <button
                            type="button"
                            className="block truncate text-left text-sm font-semibold hover:text-primary"
                            onClick={(e) => {
                              e.stopPropagation()
                              router.push(`/profile?userId=${user.id}`)
                            }}
                          >
                            {user.name || user.username}
                          </button>
                          <div className="truncate text-xs text-muted-foreground">@{user.username}</div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${getRoleColor(user.role.name)}`}>
                        {hasFullAccess ? `${user.role.name} / Full access` : user.role.name}
                      </span>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {user.authProvider === 'microsoft' ? 'Microsoft' : 'Local'}
                    </TableCell>
                    <TableCell>
                      <div className="flex max-w-[420px] flex-wrap gap-1">
                        {user.assignedOffices.slice(0, 4).map((uo) => (
                          <span key={uo.office.id} className="rounded-md border border-border/60 bg-muted/30 px-2 py-0.5 text-xs text-muted-foreground">
                            {uo.office.name}
                          </span>
                        ))}
                        {user.assignedOffices.length > 4 ? (
                          <span className="rounded-md border border-border/60 bg-muted/30 px-2 py-0.5 text-xs text-muted-foreground">
                            +{user.assignedOffices.length - 4} more
                          </span>
                        ) : null}
                        {user.assignedOffices.length === 0 ? <span className="text-xs text-muted-foreground">No offices</span> : null}
                      </div>
                    </TableCell>
                    <TableCell>
                      {locked ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-orange-500/25 bg-orange-500/10 px-2 py-0.5 text-xs font-medium text-orange-600 dark:text-orange-300">
                          <Lock className="h-3 w-3" />
                          Locked
                        </span>
                      ) : (
                        <span className="rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-600 dark:text-emerald-300">
                          Active
                        </span>
                      )}
                    </TableCell>
                    {canManageUsers ? (
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          {locked ? (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-orange-600 hover:text-orange-700"
                              onClick={(e) => {
                                e.stopPropagation()
                                handleUnlock(user.id)
                              }}
                              title="Unlock account"
                            >
                              <Unlock className="h-3.5 w-3.5" />
                            </Button>
                          ) : null}
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-destructive hover:text-destructive"
                            onClick={(e) => {
                              e.stopPropagation()
                              handleDelete(user.id)
                            }}
                            aria-label={`Delete ${user.name || user.username}`}
                            title={`Delete ${user.name || user.username}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    ) : null}
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
        </>
      )}

      <DetailSidePanel
        open={open}
        onOpenChange={setOpen}
        title={editingUser ? 'Edit User' : 'Add User'}
        description={editingUser ? 'Update user information' : 'Create a new user account'}
        size="standard"
        contentClassName="px-3 py-3 sm:px-4 sm:py-4"
      >
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor="name" className="text-sm">Name</Label>
                <Input
                  id="name"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  required
                  placeholder="Full name"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="username" className="text-sm">Username</Label>
                {editingUser && editingUser.authProvider === 'microsoft' ? (
                  <div className="p-2 bg-muted/50 rounded text-xs text-muted-foreground">
                    Username managed by Microsoft account
                  </div>
                ) : (
                  <Input
                    id="username"
                    value={formData.username}
                    onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                    required
                    disabled={editingUser?.authProvider === 'microsoft'}
                  />
                )}
              </div>
              {(!editingUser || editingUser.authProvider !== 'microsoft') && (
                <div className="space-y-2">
                  <Label htmlFor="password" className="text-sm">
                    {editingUser ? 'New Password' : 'Password'}
                  </Label>
                  <Input
                    id="password"
                    type="password"
                    value={formData.password}
                    onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                    required={!editingUser && formData.authProvider === 'local'}
                    minLength={12}
                    placeholder={editingUser ? 'Leave blank to keep current' : ''}
                  />
                </div>
              )}
              {editingUser && editingUser.authProvider === 'microsoft' && (
                <div className="space-y-2">
                  <Label className="text-sm">Password</Label>
                  <div className="p-2 bg-muted/50 rounded text-xs text-muted-foreground">
                    Password managed by Microsoft account
                  </div>
                </div>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="roleId" className="text-sm">Role</Label>
              <Select
                id="roleId"
                value={formData.roleId}
                onChange={(e) => {
                  const selectedRole = roles.find(r => r.id === e.target.value)
                  setFormData({ 
                    ...formData, 
                    roleId: e.target.value,
                    permissionOverrides: selectedRole?.permissions || {},
                    officeIds: selectedRole?.hasFullAccess ? offices.map(o => o.id) : formData.officeIds
                  })
                }}
                required
              >
                <option value="">Select a role</option>
                {roles.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.name}
                  </option>
                ))}
              </Select>
            </div>
            {formData.roleId && (
              <div className="space-y-2">
                <Label className="text-sm">Access Overrides</Label>
                <div className="rounded-lg border border-border/80 bg-muted/20 p-3">
                  {(() => {
                    const selectedRole = roles.find(r => r.id === formData.roleId)
                    const isFullAccess = selectedRole?.hasFullAccess || selectedRole?.name === 'Owner'
                    return (
                      <>
                        <p className="mb-3 text-xs leading-5 text-muted-foreground">
                          These switches override the selected role for this user. Full access roles always inherit every permission.
                        </p>
                        <PermissionMatrix
                          value={formData.permissionOverrides}
                          disabled={Boolean(isFullAccess)}
                          mode="overrides"
                          onChange={(permissionOverrides) => setFormData({ ...formData, permissionOverrides })}
                        />
                        <label htmlFor="permission-stocky-access" className="mt-3 flex items-center gap-2 rounded p-2 text-sm transition-colors hover:bg-muted/50">
                          <input
                            id="permission-stocky-access"
                            type="checkbox"
                            checked={Boolean(isFullAccess || formData.stockyAccess)}
                            disabled={Boolean(isFullAccess)}
                            onChange={(event) => {
                              if (!isFullAccess) {
                                setFormData({ ...formData, stockyAccess: event.target.checked })
                              }
                            }}
                            className="h-3.5 w-3.5"
                          />
                          <span>Use Stocky AI Assistant</span>
                        </label>
                        {isFullAccess && (
                          <p className="mt-2 text-xs text-muted-foreground">Full access roles have all permissions enabled.</p>
                        )}
                      </>
                    )
                  })()}
                </div>
              </div>
            )}
            {canManageUsers && (
              <>
                <div className="space-y-2">
                  <Label className="text-sm">License Category Permissions</Label>
                  <div className="border rounded-lg p-3 bg-muted/20">
                    <p className="text-xs text-muted-foreground mb-2">
                      Allow this user to add/edit/delete licenses for specific categories
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {licenseCategories.map((category) => (
                        <label
                          key={category.id}
                          className="flex items-center gap-2 p-2 rounded hover:bg-muted/50 cursor-pointer transition-colors"
                        >
                          <input
                            type="checkbox"
                            checked={licenseCategoryIdSet.has(category.id)}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setFormData({
                                  ...formData,
                                  licenseCategoryIds: [...formData.licenseCategoryIds, category.id],
                                })
                              } else {
                                setFormData({
                                  ...formData,
                                  licenseCategoryIds: formData.licenseCategoryIds.filter(
                                    (id) => id !== category.id
                                  ),
                                })
                              }
                            }}
                            className="w-3.5 h-3.5"
                          />
                          <span className="text-sm">{category.name}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label className="text-sm">Networking Office Permissions</Label>
                  <div className="border rounded-lg p-3 bg-muted/20">
                    <p className="text-xs text-muted-foreground mb-2">
                      Allow this user to manage networking equipment for specific offices
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {offices.map((office) => (
                        <label
                          key={office.id}
                          className="flex items-center gap-2 p-2 rounded hover:bg-muted/50 cursor-pointer transition-colors"
                        >
                          <input
                            type="checkbox"
                            checked={networkingOfficeIdSet.has(office.id)}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setFormData({
                                  ...formData,
                                  networkingOfficeIds: [...formData.networkingOfficeIds, office.id],
                                })
                              } else {
                                setFormData({
                                  ...formData,
                                  networkingOfficeIds: formData.networkingOfficeIds.filter(
                                    (id) => id !== office.id
                                  ),
                                })
                              }
                            }}
                            className="w-3.5 h-3.5"
                          />
                          <span className="text-sm">{office.name}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              </>
            )}
            <div className="space-y-2">
              <Label className="text-sm">Assigned Offices</Label>
              <div className="border rounded-lg p-3 bg-muted/20">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {offices.map((office) => {
                    return (
                      <label
                        key={office.id}
                        className="flex items-center gap-2 p-2 rounded hover:bg-muted/50 cursor-pointer transition-colors"
                      >
                        <input
                          type="checkbox"
                          checked={assignedOfficeIdSet.has(office.id)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setFormData({ ...formData, officeIds: [...formData.officeIds, office.id] })
                            } else {
                              setFormData({ ...formData, officeIds: formData.officeIds.filter((id) => id !== office.id) })
                            }
                          }}
                          disabled={selectedRoleHasFullAccess}
                          className="w-3.5 h-3.5"
                        />
                        <span className="text-sm">{office.name}</span>
                      </label>
                    )
                  })}
                </div>
              </div>
              {(() => {
                const selectedRole = roles.find(r => r.id === formData.roleId)
                if (selectedRole?.hasFullAccess) {
                  return <p className="text-xs text-muted-foreground">Full access role has access to all offices by default</p>
                }
                if (selectedRole?.name === 'Auditor') {
                  return <p className="text-xs text-muted-foreground">The built-in Auditor role has workspace-wide read-only visibility; office selection is optional.</p>
                }
                if (formData.officeIds.length === 0) {
                  return (
                    <p role="alert" className="text-xs font-medium text-amber-700 dark:text-amber-300">
                      Assign at least one office. Office-scoped permissions cannot return data without an Assigned Office.
                    </p>
                  )
                }
                return null
              })()}
            </div>
            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm">Save</Button>
            </div>
          </form>
      </DetailSidePanel>
    </div>
  )
}

export default function UsersPage() {
  return useUsersPage()
}
