'use client'

import { useEffect, useMemo, useState, useCallback } from 'react'
import Image from 'next/image'
import { useSession } from 'next-auth/react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { DetailSidePanel } from '@/components/history/detail-side-panel'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Check, Crown, MagnifyingGlass, PencilSimple, Plus, Shield, Trash, Users, X } from '@phosphor-icons/react'
import { useToast } from '@/components/providers/toast-context'
import { useQuery } from '@tanstack/react-query'
import { PermissionMatrix } from '@/components/manage/permission-matrix'
import {
  DEFAULT_USER_PERMISSIONS,
  type PermissionKey,
  type PermissionOverrides,
  createPermissionMap,
  getPermissionDependencyIssues,
} from '@/lib/access-control'

const Edit = PencilSimple
const Search = MagnifyingGlass
const Trash2 = Trash

interface User {
  id: string
  name: string | null
  username: string
  avatar: string | null
}

interface Role {
  id: string
  name: string
  isSystem: boolean
  hasFullAccess?: boolean
  permissions?: Partial<Record<PermissionKey, boolean>>
  _count?: { users: number }
  users?: User[]
}

const getRoleColor = (name: string, isSystem: boolean) => {
  if (isSystem) {
    return 'bg-gray-100 border-gray-300 text-gray-700 dark:bg-gray-800 dark:border-gray-600 dark:text-gray-300'
  }
  const colors = [
    'bg-gray-100 border-gray-300 text-gray-700 dark:bg-gray-800 dark:border-gray-600 dark:text-gray-300',
    'bg-gray-200 border-gray-400 text-gray-800 dark:bg-gray-700 dark:border-gray-500 dark:text-gray-200',
    'bg-gray-50 border-gray-200 text-gray-600 dark:bg-gray-900 dark:border-gray-700 dark:text-gray-400',
    'bg-gray-300 border-gray-500 text-gray-900 dark:bg-gray-600 dark:border-gray-400 dark:text-gray-100',
    'bg-gray-100 border-gray-300 text-gray-700 dark:bg-gray-800 dark:border-gray-600 dark:text-gray-300',
  ]
  const hash = name.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0)
  return colors[hash % colors.length]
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

function useRolesPage() {
  const { data: session } = useSession()
  const toast = useToast()
  const [roles, setRoles] = useState<Role[]>([])
  const [open, setOpen] = useState(false)
  const [editingRole, setEditingRole] = useState<Role | null>(null)
  const [formData, setFormData] = useState({
    name: '',
    hasFullAccess: false,
    permissions: createPermissionMap(DEFAULT_USER_PERMISSIONS) as PermissionOverrides,
  })
  const [loading, setLoading] = useState(true)
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([])
  const [userSearchQuery, setUserSearchQuery] = useState('')
  
  // Role mutation is deliberately Owner-only; manage.roles is read-only so a
  // delegated viewer never sees controls that the API will reject.
  const canManageUsers = (session?.user as any)?.hasFullAccess === true

  const { data: allUsers = [] } = useQuery<User[]>({
    queryKey: ['roles', 'users'],
    enabled: Boolean(session?.user && canManageUsers),
    queryFn: async () => {
      const users: User[] = []
      let page = 1
      let total = Number.POSITIVE_INFINITY

      while (users.length < total) {
        const res = await fetch(`/api/users?limit=100&page=${page}`)
        if (!res.ok) throw new Error('Failed to fetch users')
        const data = await res.json()
        const pageUsers = Array.isArray(data.users) ? data.users : []
        users.push(...pageUsers)
        total = typeof data.pagination?.total === 'number' ? data.pagination.total : users.length
        if (pageUsers.length === 0) break
        page += 1
      }

      return users
    },
  })

  const fetchRoles = useCallback(async () => {
    try {
      const res = await fetch('/api/roles')
      if (res.ok) {
        const data = await res.json()
        setRoles(data)
      }
    } catch (error) {
      console.error('Failed to fetch roles:', error)
      toast.showError('Failed to load roles')
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    if (!session?.user) return
    
    // All authenticated users can view the Roles page
    // Write operations are controlled by permission checks in the UI
    fetchRoles()
  }, [session, fetchRoles])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const dependencyIssues = getPermissionDependencyIssues(formData.permissions)
    if (!formData.hasFullAccess && dependencyIssues.length > 0) {
      toast.showWarning(`Resolve permission conflicts before saving: ${dependencyIssues.map((issue) => issue.message).join(' ')}`)
      return
    }
    try {
      const url = editingRole ? `/api/roles/${editingRole.id}` : '/api/roles'
      const method = editingRole ? 'PUT' : 'POST'

      const requestBody: any = { 
        name: formData.name,
        hasFullAccess: formData.hasFullAccess,
        permissions: formData.permissions,
      }
      if (editingRole) {
        requestBody.userIds = selectedUserIds
      }

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
      })

      if (res.ok) {
        setOpen(false)
        setEditingRole(null)
        setFormData({ name: '', hasFullAccess: false, permissions: createPermissionMap(DEFAULT_USER_PERMISSIONS) })
        setSelectedUserIds([])
        setUserSearchQuery('')
        fetchRoles()
        // Dispatch event to notify other components
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('rolesChanged'))
        }
        toast.showSuccess(editingRole ? 'Role updated successfully' : 'Role created successfully')
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to save role')
      }
    } catch (error) {
      console.error('Failed to save role:', error)
      toast.showError('Failed to save role')
    }
  }

  const handleDelete = async (id: string) => {
    const role = roles.find(r => r.id === id)
    if (role?.isSystem) {
      toast.showError('Cannot delete system roles')
      return
    }
    if (role?._count?.users && role._count.users > 0) {
      toast.showError('Cannot delete role that is assigned to users')
      return
    }

    toast.showConfirm(
      'Are you sure you want to delete this role?',
      async () => {
        try {
          const res = await fetch(`/api/roles/${id}`, { method: 'DELETE' })
          if (res.ok) {
            toast.showSuccess('Role deleted successfully')
            fetchRoles()
            // Dispatch event to notify other components
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('rolesChanged'))
            }
          } else {
            const error = await res.json()
            toast.showError(error.error || 'Failed to delete role')
          }
        } catch (error) {
          console.error('Failed to delete role:', error)
          toast.showError('Failed to delete role')
        }
      }
    )
  }

  const handleEdit = (role: Role) => {
    setEditingRole(role)
    setFormData({
      name: role.name,
      hasFullAccess: role.hasFullAccess ?? false,
      permissions: role.permissions || createPermissionMap(DEFAULT_USER_PERMISSIONS),
    })
    // Set selected user IDs from role's users
    setSelectedUserIds(role.users?.map(u => u.id) || [])
    setOpen(true)
  }

  const visibleUsers = useMemo(() => {
    const query = userSearchQuery.toLowerCase()
    const selectedUserIdSet = new Set(selectedUserIds)
    return allUsers.reduce<User[]>((items, user) => {
      if (selectedUserIdSet.has(user.id)) {
        return items
      }

      if (
        query &&
        !user.name?.toLowerCase().includes(query) &&
        !user.username.toLowerCase().includes(query)
      ) {
        return items
      }

      items.push(user)
      return items
    }, [])
  }, [allUsers, selectedUserIds, userSearchQuery])

  if (loading) {
    return <div>Loading...</div>
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Role Management</h1>
          <p className="text-xs text-muted-foreground mt-0.5">Manage system roles</p>
        </div>
        {canManageUsers && (
          <Button size="sm" onClick={() => {
            setEditingRole(null)
            setFormData({ name: '', hasFullAccess: false, permissions: createPermissionMap(DEFAULT_USER_PERMISSIONS) })
            setOpen(true)
          }}>
            <Plus className="h-3.5 w-3.5 mr-1.5" />
            Add Role
          </Button>
        )}
      </div>

      {roles.length === 0 ? (
        <Card className="border-border/50">
          <CardContent className="py-12">
            <div className="text-center text-muted-foreground">
              <Shield className="h-8 w-8 mx-auto mb-2 opacity-50" />
              <p className="text-sm font-medium">No roles yet</p>
              <p className="text-xs mt-1">Create your first role to get started</p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
        <div className="space-y-2 md:hidden">
          {roles.map((role) => {
            const userCount = role._count?.users || 0
            return (
              <div
                key={`${role.id}-card`}
                className="w-full rounded-lg border border-border/80 bg-card p-3 text-left"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border ${getRoleColor(role.name, role.isSystem)}`}>
                      <Shield className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">{role.name}</div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {userCount} {userCount === 1 ? 'user' : 'users'}
                      </div>
                    </div>
                  </div>
                  <span className={`inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 text-xs font-medium ${
                    role.isSystem
                      ? 'border-gray-400 bg-gray-200 text-gray-800 dark:border-gray-500 dark:bg-gray-700 dark:text-gray-200'
                      : 'border-gray-300 bg-gray-100 text-gray-700 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300'
                  }`}>
                    {role.isSystem ? 'System' : 'Custom'}
                  </span>
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-border/70 pt-3 text-xs">
                  <span className="text-muted-foreground">Access</span>
                  {role.hasFullAccess ? (
                    <span className="inline-flex items-center gap-1 rounded-md border border-yellow-300 bg-yellow-100 px-2 py-0.5 text-xs font-medium text-yellow-800 dark:border-yellow-700 dark:bg-yellow-900/50 dark:text-yellow-300">
                      <Crown className="h-3 w-3" />
                      Full Access
                    </span>
                  ) : (
                    <span className="font-medium text-muted-foreground">
                      {Object.values(role.permissions || {}).filter(Boolean).length} permissions
                    </span>
                  )}
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {role.users?.slice(0, 4).map((user) => (
                    <span key={user.id} className="inline-flex items-center gap-1.5 rounded-md border border-border/60 bg-muted/30 px-2 py-1 text-xs">
                      {user.avatar ? (
                        <Image
                          src={user.avatar}
                          alt={user.name || user.username}
                          width={18}
                          height={18}
                          unoptimized
                          className="h-[18px] w-[18px] rounded-full object-cover"
                        />
                      ) : (
                        <span className="flex h-4 w-4 items-center justify-center rounded-full bg-primary/15 text-[9px] font-semibold text-primary">
                          {getUserInitials(user)}
                        </span>
                      )}
                      <span className="max-w-[120px] truncate">{user.name || user.username}</span>
                    </span>
                  ))}
                  {(role.users?.length || 0) > 4 ? (
                    <span className="rounded-md border border-border/60 bg-muted/30 px-2 py-1 text-xs text-muted-foreground">
                      +{(role.users?.length || 0) - 4} more
                    </span>
                  ) : null}
                  {(!role.users || role.users.length === 0) ? <span className="text-xs text-muted-foreground">No users assigned</span> : null}
                </div>
                {canManageUsers ? (
                  <div className="mt-3 flex justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      onClick={() => handleEdit(role)}
                      aria-label={`Edit ${role.name}`}
                      title={`Edit ${role.name}`}
                    >
                      <Edit className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-destructive hover:text-destructive"
                      onClick={(e) => {
                        e.stopPropagation()
                        if (!role.isSystem && userCount === 0) {
                          handleDelete(role.id)
                        }
                      }}
                      disabled={role.isSystem || userCount > 0}
                      aria-label={`Delete ${role.name}`}
                      title={`Delete ${role.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
        <div className="hidden overflow-hidden rounded-lg border border-border/80 bg-card md:block">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/35">
                <TableHead>Role</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Access</TableHead>
                <TableHead>Users</TableHead>
                <TableHead>Assigned Preview</TableHead>
                {canManageUsers ? <TableHead className="w-[96px] text-right">Actions</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {roles.map((role) => {
                const userCount = role._count?.users || 0
                return (
                  <TableRow
                    key={role.id}
                    className={canManageUsers ? 'cursor-pointer hover:bg-muted/35' : undefined}
                    onClick={() => {
                      if (canManageUsers) {
                        handleEdit(role)
                      }
                    }}
                  >
                    <TableCell>
                      <div className="flex items-center gap-2.5">
                        <span className={`flex h-8 w-8 items-center justify-center rounded-md border ${getRoleColor(role.name, role.isSystem)}`}>
                          <Shield className="h-4 w-4" />
                        </span>
                        <span className="font-semibold">{role.name}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${
                        role.isSystem
                          ? 'border-gray-400 bg-gray-200 text-gray-800 dark:border-gray-500 dark:bg-gray-700 dark:text-gray-200'
                          : 'border-gray-300 bg-gray-100 text-gray-700 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300'
                      }`}>
                        {role.isSystem ? 'System' : 'Custom'}
                      </span>
                    </TableCell>
                    <TableCell>
                      {role.hasFullAccess ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-yellow-300 bg-yellow-100 px-2 py-0.5 text-xs font-medium text-yellow-800 dark:border-yellow-700 dark:bg-yellow-900/50 dark:text-yellow-300">
                          <Crown className="h-3 w-3" />
                          Full Access
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          {Object.values(role.permissions || {}).filter(Boolean).length} permissions
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {userCount} {userCount === 1 ? 'user' : 'users'}
                    </TableCell>
                    <TableCell>
                      <div className="flex max-w-[420px] flex-wrap gap-1.5">
                        {role.users?.slice(0, 5).map((user) => (
                          <span key={user.id} className="inline-flex items-center gap-1.5 rounded-md border border-border/60 bg-muted/30 px-2 py-1 text-xs">
                            {user.avatar ? (
                              <Image
                                src={user.avatar}
                                alt={user.name || user.username}
                                width={18}
                                height={18}
                                unoptimized
                                className="h-[18px] w-[18px] rounded-full object-cover"
                              />
                            ) : (
                              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-primary/15 text-[9px] font-semibold text-primary">
                                {getUserInitials(user)}
                              </span>
                            )}
                            <span className="max-w-[120px] truncate">{user.name || user.username}</span>
                          </span>
                        ))}
                        {(role.users?.length || 0) > 5 ? (
                          <span className="rounded-md border border-border/60 bg-muted/30 px-2 py-1 text-xs text-muted-foreground">
                            +{(role.users?.length || 0) - 5} more
                          </span>
                        ) : null}
                        {(!role.users || role.users.length === 0) ? <span className="text-xs text-muted-foreground">No users assigned</span> : null}
                      </div>
                    </TableCell>
                    {canManageUsers ? (
                      <TableCell className="text-right">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleEdit(role)
                          }}
                          aria-label={`Edit ${role.name}`}
                          title={`Edit ${role.name}`}
                        >
                          <Edit className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-destructive hover:text-destructive"
                          onClick={(e) => {
                            e.stopPropagation()
                            if (!role.isSystem && userCount === 0) {
                              handleDelete(role.id)
                            }
                          }}
                          disabled={role.isSystem || userCount > 0}
                          aria-label={`Delete ${role.name}`}
                          title={`Delete ${role.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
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
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen)
          if (!nextOpen) {
          setEditingRole(null)
          setFormData({ name: '', hasFullAccess: false, permissions: createPermissionMap(DEFAULT_USER_PERMISSIONS) })
          setSelectedUserIds([])
          setUserSearchQuery('')
        }
        }}
        title={editingRole ? 'Edit Role' : 'Add Role'}
        description={editingRole ? 'Update role name and manage users' : 'Create a new role'}
        size="standard"
        contentClassName="px-3 py-3 sm:px-4 sm:py-4"
      >
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name" className="text-sm">Role Name</Label>
              <Input
                id="name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                required
                placeholder="e.g., Manager, Support"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="hasFullAccess"
                  checked={formData.hasFullAccess}
                  onCheckedChange={(checked) => setFormData({ ...formData, hasFullAccess: checked === true })}
                />
                <Label htmlFor="hasFullAccess" className="text-sm font-normal cursor-pointer flex items-center gap-2">
                  <Crown className="h-4 w-4 text-yellow-500" />
                  Full Access (grants all permissions)
                </Label>
              </div>
              <p className="text-xs text-muted-foreground ml-6">
                When enabled, all users with this role automatically receive every application permission.
              </p>
            </div>

            <div className="space-y-2">
              <Label className="text-sm font-semibold">Role Permissions</Label>
              <PermissionMatrix
                value={formData.permissions}
                disabled={formData.hasFullAccess}
                onChange={(permissions) => setFormData({ ...formData, permissions })}
              />
              {formData.hasFullAccess ? (
                <p className="text-xs text-muted-foreground">
                  Full access roles ignore the scoped matrix and grant the whole application.
                </p>
              ) : null}
            </div>

            {editingRole?.isSystem && (
              <p className="text-xs text-muted-foreground">
                System roles cannot be deleted. Only the name can be edited.
              </p>
            )}
            
            {editingRole && (
              <div className="space-y-3 border-t pt-4">
                <Label className="text-sm font-semibold">Manage Users</Label>
                
                {/* Current Users */}
                {selectedUserIds.length > 0 && (
                  <div className="space-y-2">
                    <Label className="text-xs text-muted-foreground">Assigned Users ({selectedUserIds.length})</Label>
                    <div className="flex flex-wrap gap-2 p-2 border rounded-md min-h-[60px]">
                      {selectedUserIds.map(userId => {
                        const user = allUsers.find(u => u.id === userId)
                        if (!user) return null
                        return (
                          <div
                            key={userId}
                            className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-primary/10 border border-primary/20"
                          >
                            {user.avatar ? (
                              <Image
                                src={user.avatar}
                                alt={user.name || user.username}
                                width={20}
                                height={20}
                                unoptimized
                                className="w-5 h-5 rounded-full object-cover"
                              />
                            ) : (
                              <div className="w-5 h-5 rounded-full bg-primary/20 flex items-center justify-center text-[10px] font-semibold text-primary">
                                {getUserInitials(user)}
                              </div>
                            )}
                            <span className="text-xs font-medium">{user.name || user.username}</span>
                            <button
                              type="button"
                              aria-label={`Remove ${user.name || user.username} from role`}
                              onClick={() => setSelectedUserIds(prev => prev.filter(id => id !== userId))}
                              className="ml-1 hover:text-destructive transition-colors"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}

                {/* User Search */}
                <div className="space-y-2">
                  <Label className="text-xs text-muted-foreground">Add Users</Label>
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Search users..."
                      value={userSearchQuery}
                      onChange={(e) => setUserSearchQuery(e.target.value)}
                      className="pl-9"
                    />
                  </div>
                  
                  {/* User List */}
                  <div className="border rounded-md max-h-[200px] overflow-y-auto">
                    {visibleUsers.map(user => (
                        <button
                          type="button"
                          key={user.id}
                          className="flex w-full items-center gap-2 p-2 hover:bg-muted/50 cursor-pointer transition-colors text-left"
                          onClick={() => setSelectedUserIds(prev => [...prev, user.id])}
                        >
                          {user.avatar ? (
                            <Image
                              src={user.avatar}
                              alt={user.name || user.username}
                              width={24}
                              height={24}
                              unoptimized
                              className="w-6 h-6 rounded-full object-cover"
                            />
                          ) : (
                            <div className="w-6 h-6 rounded-full bg-primary/20 flex items-center justify-center text-xs font-semibold text-primary">
                              {getUserInitials(user)}
                            </div>
                          )}
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-medium truncate">{user.name || user.username}</div>
                            {user.name && (
                              <div className="text-xs text-muted-foreground truncate">@{user.username}</div>
                            )}
                          </div>
                          <Check className="h-4 w-4 text-primary opacity-0 group-hover:opacity-100" />
                        </button>
                      ))}
                    {visibleUsers.length === 0 && (
                      <div className="p-4 text-center text-sm text-muted-foreground">
                        {userSearchQuery ? 'No users found' : 'All users are already assigned'}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t">
              <Button type="button" variant="outline" size="sm" onClick={() => {
                setOpen(false)
                setSelectedUserIds([])
                setUserSearchQuery('')
              }}>
                Cancel
              </Button>
              <Button type="submit" size="sm">Save</Button>
            </div>
          </form>
      </DetailSidePanel>
    </div>
  )
}

export default function RolesPage() {
  return useRolesPage()
}
