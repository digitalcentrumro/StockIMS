import 'next-auth'

declare module 'next-auth' {
  interface Session {
    user: {
      id: string
      username: string
      role: string
      roleId: string
      hasFullAccess: boolean
      authProvider: string | null
      mfaEnabled: boolean
      canManageUsers: boolean
      canManageOffices: boolean
      canManageEquipmentTypes: boolean
      canManageBackups: boolean
      offices: string[]
      demoSessionId?: string
    }
  }

  interface User {
    id: string
    username: string
    role: string
    roleId?: string
    hasFullAccess?: boolean
    authProvider?: string | null
    canManageUsers?: boolean
    canManageOffices?: boolean
    canManageEquipmentTypes?: boolean
    canManageBackups?: boolean
    offices: string[]
    demoSessionId?: string
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    id: string
    username: string
    role: string
    roleId?: string
    hasFullAccess?: boolean
    authProvider?: string | null
    canManageUsers?: boolean
    canManageOffices?: boolean
    canManageEquipmentTypes?: boolean
    canManageBackups?: boolean
    offices: string[]
    demoSessionId?: string
  }
}
