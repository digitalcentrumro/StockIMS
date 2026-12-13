import { compare, hash } from 'bcryptjs'
import type { NextAuthOptions } from 'next-auth'
import CredentialsProvider from 'next-auth/providers/credentials'
import AzureADProvider from 'next-auth/providers/azure-ad'
import { activateDemoPrismaSession, prisma } from './prisma'
import { createFailedAuthLog, createAuditLog } from './audit'
import { getSetupRuntimeStatus } from './setup-status'
import { getLegacyPermissionFlags, resolveEffectivePermissions } from './access-control'
import { decryptMfaSecret, verifyTotp } from './mfa'
import { getDemoUsername, isDemoMode } from './demo-mode'
import { SESSION_ABSOLUTE_MAX_AGE_SECONDS } from './session-expiry'
import { getTrustedExternalAvatarUrl } from './avatar-url'

// Build providers array - Azure AD only if configured
const providers: any[] = []
const authDebug = process.env.AUTH_DEBUG === 'true'

// Only add Azure AD provider if environment variables are set
if (!isDemoMode() && process.env.AZURE_AD_CLIENT_ID && process.env.AZURE_AD_CLIENT_SECRET && process.env.AZURE_AD_TENANT_ID) {
  if (authDebug) {
    console.log('[AUTH] Azure AD provider configured with Client ID:', process.env.AZURE_AD_CLIENT_ID.substring(0, 8) + '...')
  }
  providers.push(
    AzureADProvider({
      clientId: process.env.AZURE_AD_CLIENT_ID,
      clientSecret: process.env.AZURE_AD_CLIENT_SECRET,
      tenantId: process.env.AZURE_AD_TENANT_ID,
      authorization: {
        params: {
          scope: 'openid profile email',
        },
      },
    })
  )
}

if (authDebug) {
  console.log('[AUTH] Azure AD provider configured:', providers.length > 0 ? 'YES' : 'NO')
}

providers.push(
  CredentialsProvider({
    name: 'Credentials',
    credentials: {
      username: { label: 'Username', type: 'text' },
      password: { label: 'Password', type: 'password' },
      otp: { label: 'Authenticator code', type: 'text' },
    },
    async authorize(credentials) {
        if (!credentials?.username || !credentials?.password) {
          console.log('[AUTH] Missing credentials')
          return null
        }

        // Trim whitespace from credentials
        const username = credentials.username.trim()
        const password = credentials.password
        try {
          if (isDemoMode() && username.toLocaleLowerCase() !== getDemoUsername().toLocaleLowerCase()) {
            return null
          }

          const user = await prisma.user.findUnique({
            where: { username },
            include: {
              role: true,
              assignedOffices: {
                include: {
                  office: true,
                },
              },
            },
          })

          if (!user) {
            // Log failed login attempt
            if (!isDemoMode()) await createFailedAuthLog(username, 'User not found')
            // Don't log username in production to prevent information disclosure
            if (process.env.NODE_ENV !== 'production') {
            console.log(`[AUTH] User not found: ${username}`)
            }
            return null
          }

          if (!user.isActive) {
            if (!isDemoMode()) await createFailedAuthLog(username, 'Account disabled')
            return null
          }

          // Check if account is locked
          if (user.lockedUntil && user.lockedUntil > new Date()) {
            if (!isDemoMode()) await createFailedAuthLog(username, 'Account locked')
            if (process.env.NODE_ENV !== 'production') {
              console.log(`[AUTH] Account locked until: ${user.lockedUntil}`)
            }
            return null
          }

          // If lockout expired, reset it
          if (!isDemoMode() && user.lockedUntil && user.lockedUntil <= new Date()) {
            await prisma.user.update({
              where: { id: user.id },
              data: {
                lockedUntil: null,
                failedLoginAttempts: 0,
              },
            })
          }

          if (!user.password) {
            if (!isDemoMode()) await createFailedAuthLog(username, 'User has no password (Microsoft account)')
            if (process.env.NODE_ENV !== 'production') {
            console.log(`[AUTH] User has no password: ${username}`)
            }
            return null
          }

          const isPasswordValid = await compare(password, user.password)

          if (!isPasswordValid) {
            // The public demo account is shared. Never allow one visitor's failed
            // attempt to lock it or persist authentication noise in the baseline.
            if (isDemoMode()) return null

            // Increment failed login attempts
            const newFailedAttempts = (user.failedLoginAttempts || 0) + 1
            const lockoutDuration = 15 * 60 * 1000 // 15 minutes in milliseconds
            
            // Lock account after 5 failed attempts
            if (newFailedAttempts >= 5) {
              const lockedUntil = new Date(Date.now() + lockoutDuration)
              // react-doctor-disable-next-line react-doctor/async-parallel -- Account lock must persist before audit/auth-failure records are written.
              await prisma.user.update({
                where: { id: user.id },
                data: {
                  failedLoginAttempts: newFailedAttempts,
                  lockedUntil,
                },
              })
              
              // Log account lockout
              await createAuditLog({
                userId: user.id,
                action: 'UPDATE',
                entity: 'User',
                entityId: user.id,
                details: {
                  reason: 'Account locked due to failed login attempts',
                  failedAttempts: newFailedAttempts,
                  lockedUntil: lockedUntil.toISOString(),
                },
              })
              
              await createFailedAuthLog(username, `Account locked after ${newFailedAttempts} failed attempts`)
            } else {
              // Just increment failed attempts
              await prisma.user.update({
                where: { id: user.id },
                data: {
                  failedLoginAttempts: newFailedAttempts,
                },
              })
            }
            
            // Log failed login attempt
            await createFailedAuthLog(username, 'Invalid password')
            // Don't log failed login attempts with username in production
            if (process.env.NODE_ENV !== 'production') {
            console.log(`[AUTH] Invalid password for user: ${username} (attempt ${newFailedAttempts}/5)`)
            }
            return null
          }

          if (user.mfaEnabled && !isDemoMode()) {
            const suppliedOtp = credentials.otp?.trim() || ''
            let mfaValid = false
            try {
              mfaValid = Boolean(user.mfaSecret) && verifyTotp(decryptMfaSecret(user.mfaSecret!), suppliedOtp)
            } catch (error) {
              console.error('[AUTH] Failed to verify MFA:', error)
            }
            if (!mfaValid) {
              await createFailedAuthLog(username, 'Invalid or missing MFA code')
              return null
            }
          }

          if (!isDemoMode()) {
            await prisma.user.update({
              where: { id: user.id },
              data: {
                failedLoginAttempts: 0,
                lockedUntil: null,
                lastLoginAt: new Date(),
              },
            })
          }

          // Log successful login (safe to log)
          if (process.env.NODE_ENV !== 'production') {
          console.log(`[AUTH] ✓ Successful login: ${username}`)
          }

          // If role has full access, grant all permissions regardless of user flags
          const hasFullAccess = user.role.hasFullAccess
          const permissionMap = resolveEffectivePermissions({
            roleName: user.role.name,
            hasFullAccess,
            rolePermissions: user.role.permissions,
            userOverrides: user.permissionOverrides,
          })
          const legacy = getLegacyPermissionFlags(permissionMap)
          
          return {
            id: user.id,
            name: user.name,
            username: user.username,
            avatar: user.avatar,
            role: user.role.name,
            roleId: user.roleId,
            authProvider: user.authProvider,
            sessionVersion: user.sessionVersion,
            mfaEnabled: user.mfaEnabled,
            permissions: permissionMap,
            canManageUsers: hasFullAccess ? true : user.canManageUsers || legacy.canManageUsers,
            canManageOffices: hasFullAccess ? true : user.canManageOffices || legacy.canManageOffices,
            canManageEquipmentTypes: hasFullAccess ? true : user.canManageEquipmentTypes || legacy.canManageEquipmentTypes,
            canManageBackups: hasFullAccess ? true : user.canManageBackups || legacy.canManageBackups,
            offices: user.assignedOffices.map((uo) => uo.officeId),
          }
        } catch (error: any) {
          console.error('[AUTH] Error during authentication:', error)
          return null
        }
      },
    })
)

const isHttps = (process.env.NEXTAUTH_URL || '').startsWith('https://')

function getAzureProfileEmail(profile: any, account: any): string | null {
  const email = (
    profile?.email ||
    profile?.preferred_username ||
    profile?.upn ||
    account?.email
  )?.toLowerCase()

  return email || null
}

function getAzureTenantId(profile: any, account: any): string | null {
  const tenantId = (
    profile?.tid ||
    profile?.tenantId ||
    account?.tenantId ||
    account?.id_token_claims?.tid
  )?.toString()

  return tenantId || null
}

function isAzureTenantAllowed(profile: any, account: any): boolean {
  const expectedTenantId = process.env.AZURE_AD_TENANT_ID?.trim()
  if (!expectedTenantId) return true

  const actualTenantId = getAzureTenantId(profile, account)
  return actualTenantId === expectedTenantId
}

async function ensureUserRole() {
  const existing = await prisma.role.findUnique({ where: { name: 'User' } })
  if (existing) return existing

  return prisma.role.create({
    data: {
      name: 'User',
      isSystem: true,
    },
  })
}

function applyDbUserToNextAuthUser(user: any, dbUser: any) {
  user.id = dbUser.id
  user.name = dbUser.name
  user.username = dbUser.username
  user.avatar = dbUser.avatar
  user.role = dbUser.role.name
  user.roleId = dbUser.roleId
  user.authProvider = dbUser.authProvider
  user.sessionVersion = dbUser.sessionVersion
  user.mfaEnabled = dbUser.mfaEnabled

  const hasFullAccess = dbUser.role.hasFullAccess
  const permissionMap = resolveEffectivePermissions({
    roleName: dbUser.role.name,
    hasFullAccess,
    rolePermissions: dbUser.role.permissions,
    userOverrides: dbUser.permissionOverrides,
  })
  const legacy = getLegacyPermissionFlags(permissionMap)

  user.permissions = permissionMap
  user.canManageUsers = hasFullAccess ? true : dbUser.canManageUsers || legacy.canManageUsers
  user.canManageOffices = hasFullAccess ? true : dbUser.canManageOffices || legacy.canManageOffices
  user.canManageEquipmentTypes = hasFullAccess ? true : dbUser.canManageEquipmentTypes || legacy.canManageEquipmentTypes
  user.canManageBackups = hasFullAccess ? true : dbUser.canManageBackups || legacy.canManageBackups
  user.offices = dbUser.assignedOffices.map((uo: any) => uo.officeId)
}

async function getSetupComplete(): Promise<boolean> {
  const status = await getSetupRuntimeStatus()
  return status.setupComplete
}

export const authOptions: NextAuthOptions = {
  providers,
  session: {
    strategy: 'jwt',
    maxAge: SESSION_ABSOLUTE_MAX_AGE_SECONDS,
    updateAge: 2 * 60,
  },
  callbacks: {
    async signIn({ user, account, profile }) {
      try {
        const setupComplete = await getSetupComplete()

        if (!setupComplete) {
          console.log('[AUTH] Application setup is not complete. Login blocked.')
          return false
        }

        console.log('[AUTH] Application setup verified. Login allowed.')
      } catch (error: any) {
        console.error('[AUTH] Error checking setup status:', error)
        return false
      }

      // Handle Azure AD sign-in
      if (account?.provider === 'azure-ad') {
        try {
          const email = getAzureProfileEmail(profile, account)

          if (!email) {
            console.error('[AUTH] Azure AD sign-in missing email/preferred_username/upn')
            return false
          }

          if (!isAzureTenantAllowed(profile, account)) {
            console.error('[AUTH] Azure AD sign-in rejected: tenant id mismatch')
            return false
          }

          const profileName = (profile?.name as string) || email
          const includeUser = {
            role: true,
            assignedOffices: { include: { office: true } },
          } as const
          let dbUser = await prisma.user.findUnique({ where: { username: email }, include: includeUser })

          if (!dbUser) {
            if (process.env.AZURE_AD_ALLOW_JIT_PROVISIONING === 'false') {
              console.error('[AUTH] Azure AD sign-in rejected: account is not pre-provisioned')
              return false
            }
            const userRole = await ensureUserRole()
            dbUser = await prisma.user.create({
              data: {
                username: email,
                name: profileName,
                password: null,
                authProvider: 'microsoft',
                roleId: userRole.id,
                avatar: getTrustedExternalAvatarUrl((profile as any)?.picture),
                lastLoginAt: new Date(),
              },
              include: includeUser,
            })
          } else {
            if (!dbUser.isActive) {
              console.error('[AUTH] Azure AD sign-in rejected: account is disabled')
              return false
            }
            const canLinkLocalAccount = process.env.AZURE_AD_ALLOW_ACCOUNT_LINKING === 'true'
            if (dbUser.password && dbUser.authProvider !== 'microsoft' && !canLinkLocalAccount) {
              console.error('[AUTH] Azure AD sign-in rejected: local account linking is disabled')
              return false
            }
            dbUser = await prisma.user.update({
              where: { id: dbUser.id },
              data: {
                authProvider: 'microsoft',
                password: canLinkLocalAccount ? null : undefined,
                name: profileName,
                avatar: getTrustedExternalAvatarUrl((profile as any)?.picture) ?? undefined,
                lastLoginAt: new Date(),
              },
              include: includeUser,
            })
          }

          applyDbUserToNextAuthUser(user as any, dbUser)
        } catch (error: any) {
          console.error('[AUTH] Error handling Azure AD sign-in:', error)
          return false
        }
      }
      return true
    },
    async jwt({ token, user, account, trigger, session }) {
      const now = Math.floor(Date.now() / 1000)
      const INACTIVITY_TIMEOUT = 30 * 60 // 30 minutes in seconds
      
      // Check inactivity timeout
      if (token.lastActivity) {
        const timeSinceLastActivity = now - (token.lastActivity as number)
        if (timeSinceLastActivity > INACTIVITY_TIMEOUT) {
          // Session expired due to inactivity
          return { ...token, expired: true }
        }
      }
      
      // Update last activity time
      token.lastActivity = now

      // Repair or initialize a visitor's isolated demo schema before the
      // existing-token refresh reads the user and role from Prisma. Without
      // this early activation, a stale/partial overlay can emit a burst of
      // P2021 errors during the JWT callback before the session callback gets
      // a chance to initialize it.
      if (!user && isDemoMode() && token.demoSessionId) {
        await activateDemoPrismaSession(token.demoSessionId)
      }
      
      if (user) {
        if (isDemoMode()) {
          token.demoSessionId = crypto.randomUUID()
          await activateDemoPrismaSession(token.demoSessionId)
        }
        token.id = user.id
        token.name = (user as any).name || user.username
        token.username = user.username
        token.avatar = (user as any).avatar
        token.role = (user as any).role
        token.roleId = (user as any).roleId
        token.authProvider = (user as any).authProvider
        token.sessionVersion = (user as any).sessionVersion
        token.mfaEnabled = (user as any).mfaEnabled
        token.canManageUsers = (user as any).canManageUsers
        token.canManageOffices = (user as any).canManageOffices
        token.canManageEquipmentTypes = (user as any).canManageEquipmentTypes
        token.canManageBackups = (user as any).canManageBackups
        token.permissions = (user as any).permissions
        token.offices = (user as any).offices
        
        // Log successful login
        try {
          await createAuditLog({
            userId: user.id,
            action: 'LOGIN',
            entity: 'User',
            entityId: user.id,
            details: {
              username: user.username,
              authProvider: account?.provider || 'credentials',
              success: true,
            },
          })
        } catch (error) {
          // Don't fail login if audit logging fails
          console.error('[AUTH] Failed to log login audit:', error)
        }
      }
      
      // ALWAYS fetch latest user data from database to ensure we have the most up-to-date role
      // This prevents stale session data showing wrong roles
      if (token.id) {
        try {
          const dbUser = await prisma.user.findUnique({
            where: { id: token.id as string },
            include: {
              role: true,
              assignedOffices: {
                include: {
                  office: true,
                },
              },
            },
          })
          
          if (dbUser) {
            if (!dbUser.isActive || Number(token.sessionVersion) !== dbUser.sessionVersion) {
              return { ...token, expired: true }
            }
            // Always use database role (most up-to-date)
            token.role = dbUser.role.name
            token.roleId = dbUser.roleId
            token.name = dbUser.name
            token.avatar = dbUser.avatar
            token.authProvider = dbUser.authProvider
            token.mfaEnabled = dbUser.mfaEnabled
            
            // If role has full access, grant all permissions regardless of user flags
            const hasFullAccess = dbUser.role.hasFullAccess
            const permissionMap = resolveEffectivePermissions({
              roleName: dbUser.role.name,
              hasFullAccess,
              rolePermissions: dbUser.role.permissions,
              userOverrides: dbUser.permissionOverrides,
            })
            const legacy = getLegacyPermissionFlags(permissionMap)
            
            if (hasFullAccess) {
              token.canManageUsers = true
              token.canManageOffices = true
              token.canManageEquipmentTypes = true
              token.canManageBackups = true
            } else {
            token.canManageUsers = dbUser.canManageUsers || legacy.canManageUsers
            token.canManageOffices = dbUser.canManageOffices || legacy.canManageOffices
            token.canManageEquipmentTypes = dbUser.canManageEquipmentTypes || legacy.canManageEquipmentTypes
            token.canManageBackups = dbUser.canManageBackups || legacy.canManageBackups
            }
            token.permissions = permissionMap
            token.hasFullAccess = hasFullAccess
            
            token.offices = dbUser.assignedOffices.map((uo) => uo.officeId)
          } else {
            return { ...token, expired: true }
          }
        } catch (error) {
          console.error('[AUTH] Error fetching user data in JWT callback:', error)
          // A temporary database or network failure is not proof that the
          // account is invalid. Preserve the existing signed token and retry
          // validation on the next session request. Confirmed deletion,
          // deactivation, and session-version changes still expire above.
          token.authValidationFailedAt = now
        }
      }
      
      // Update token when session is updated (e.g., avatar change)
      if (trigger === 'update' && session) {
        // Also apply any direct session updates
        if (session.avatar !== undefined) {
          token.avatar = session.avatar
        }
        if (session.name !== undefined) {
          token.name = session.name
        }
        // Update last activity on session update
        token.lastActivity = Math.floor(Date.now() / 1000)
      }
      
      // Always update last activity on JWT callback (each request)
      token.lastActivity = Math.floor(Date.now() / 1000)
      
      return token
    },
    async session({ session, token }) {
      // Check if session expired due to inactivity
      if ((token as any).expired) {
        return null as any // Return null to force re-authentication
      }
      
      if (session.user) {
        session.user.id = token.id as string
        session.user.username = token.username as string
        ;(session.user as any).name = token.name as string | null
        ;(session.user as any).avatar = token.avatar as string | null
        session.user.role = token.role as string
        session.user.roleId = token.roleId as string
        session.user.hasFullAccess = token.hasFullAccess === true
        session.user.authProvider = token.authProvider as string | null
        session.user.mfaEnabled = token.mfaEnabled === true
        session.user.canManageUsers = token.canManageUsers as boolean
        session.user.canManageOffices = token.canManageOffices as boolean
        session.user.canManageEquipmentTypes = token.canManageEquipmentTypes as boolean
        session.user.canManageBackups = token.canManageBackups as boolean
        ;(session.user as any).permissions = token.permissions
        session.user.offices = token.offices as string[]
        session.user.demoSessionId = token.demoSessionId as string | undefined
        await activateDemoPrismaSession(session.user.demoSessionId)
      }
      return session
    },
    async redirect({ url, baseUrl }) {
      // Allow relative callback URLs
      if (url.startsWith('/')) return `${baseUrl}${url}`
      // Allow callback URLs on the same origin
      if (new URL(url).origin === baseUrl) return url
      return baseUrl
    },
  },
  pages: {
    signIn: '/login',
    signOut: '/login',
    error: '/login',
  },
  secret: process.env.NEXTAUTH_SECRET,
  cookies: {
    sessionToken: {
      name: isHttps
        ? '__Secure-next-auth.session-token'
        : 'next-auth.session-token',
      options: {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: isHttps,
      },
    },
  },
}

export async function hashPassword(password: string): Promise<string> {
  return hash(password, 12)
}

export async function verifyPassword(password: string, hashedPassword: string): Promise<boolean> {
  return compare(password, hashedPassword)
}
