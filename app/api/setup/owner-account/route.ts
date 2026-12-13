import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { hashPassword } from '@/lib/auth'
import { validatePassword } from '@/lib/password-policy'
import { ALL_PERMISSION_KEYS, createPermissionMap } from '@/lib/access-control'
import { enforceSetupSession } from '@/lib/setup-session'
import { z } from 'zod'

const ownerAccountSchema = z.object({
  type: z.enum(['local', 'microsoft']),
  username: z.string().min(1).optional(),
  password: z.string().min(12).optional(),
  name: z.string().min(1).optional(),
  microsoftEmail: z.string().email().optional(),
})

export async function POST(req: NextRequest) {
  const setupAccess = await enforceSetupSession(req)
  if (setupAccess) return setupAccess

  try {
    const body = await req.json()
    const validated = ownerAccountSchema.parse(body)

    // Check if Owner role exists, create if not
    // IMPORTANT: Always use Owner role for setup wizard accounts
    let ownerRole = await prisma.role.findUnique({
      where: { name: 'Owner' },
    })

    if (!ownerRole) {
      console.log('[SETUP] Creating Owner role...')
      ownerRole = await prisma.role.create({
        data: {
          name: 'Owner',
          isSystem: true,
          hasFullAccess: true, // Owner role has full access permissions
          permissions: createPermissionMap(ALL_PERMISSION_KEYS),
        },
      })
      console.log('[SETUP] Owner role created with ID:', ownerRole.id)
    } else {
      console.log('[SETUP] Found Owner role with ID:', ownerRole.id, 'Name:', ownerRole.name)
      // Ensure Owner role has hasFullAccess set to true (in case it was created before this field existed)
      if (!ownerRole.hasFullAccess || !ownerRole.permissions) {
        console.log('[SETUP] Updating Owner role to have full access...')
        ownerRole = await prisma.role.update({
          where: { id: ownerRole.id },
          data: { hasFullAccess: true, permissions: createPermissionMap(ALL_PERMISSION_KEYS) },
        })
        console.log('[SETUP] Owner role updated with hasFullAccess: true')
      }
    }

    // Double-check we have the correct Owner role
    if (ownerRole.name !== 'Owner') {
      console.error('[SETUP] ERROR: Role name mismatch! Expected Owner, got:', ownerRole.name)
      return NextResponse.json({ error: 'Owner role not found correctly' }, { status: 500 })
    }

    // Check if owner user already exists
    const existingOwner = await prisma.user.findFirst({
      where: { roleId: ownerRole.id },
    })

    if (existingOwner) {
      return NextResponse.json({ error: 'Owner account already exists' }, { status: 400 })
    }

    let user

    if (validated.type === 'microsoft' && validated.microsoftEmail) {
      // For Microsoft account, find or create user with that email
      user = await prisma.user.findFirst({
        where: { username: validated.microsoftEmail },
      })

      if (user) {
        // Update existing user to Owner role
        console.log('[SETUP] Updating existing user to Owner role ID:', ownerRole.id)
        user = await prisma.user.update({
          where: { id: user.id },
          data: {
            roleId: ownerRole.id, // ALWAYS use Owner role for setup wizard
            canManageUsers: true,
            canManageOffices: true,
            canManageEquipmentTypes: true,
            canManageBackups: true,
          },
          include: {
            role: true,
          },
        })
        console.log('[SETUP] User updated. User role:', user.role.name, 'Role ID:', user.roleId)
      } else {
        // Create new user with Microsoft email
        console.log('[SETUP] Creating Microsoft owner account with Owner role ID:', ownerRole.id)
        user = await prisma.user.create({
          data: {
            username: validated.microsoftEmail,
            name: validated.name || validated.microsoftEmail.split('@')[0],
            roleId: ownerRole.id, // ALWAYS use Owner role for setup wizard
            authProvider: 'azure-ad',
            canManageUsers: true,
            canManageOffices: true,
            canManageEquipmentTypes: true,
            canManageBackups: true,
          },
          include: {
            role: true,
          },
        })
        console.log('[SETUP] Owner account created. User role:', user.role.name, 'Role ID:', user.roleId)
      }
    } else if (validated.type === 'local' && validated.username && validated.password && validated.name) {
      // Validate password against policy
      const passwordValidation = validatePassword(validated.password)
      if (!passwordValidation.valid) {
        return NextResponse.json(
          { error: 'Password does not meet security requirements', errors: passwordValidation.errors },
          { status: 400 }
        )
      }
      
      // Create local account
      const hashedPassword = await hashPassword(validated.password)

      // Check if username already exists
      const existingUser = await prisma.user.findUnique({
        where: { username: validated.username },
      })

      if (existingUser) {
        return NextResponse.json({ error: 'Username already exists' }, { status: 400 })
      }

      console.log('[SETUP] Creating local owner account with Owner role ID:', ownerRole.id)
      user = await prisma.user.create({
        data: {
          username: validated.username,
          password: hashedPassword,
          name: validated.name,
          roleId: ownerRole.id, // ALWAYS use Owner role for setup wizard
          authProvider: 'credentials',
          canManageUsers: true,
          canManageOffices: true,
          canManageEquipmentTypes: true,
          canManageBackups: true,
        },
        include: {
          role: true,
        },
      })
      console.log('[SETUP] Owner account created. User role:', user.role.name, 'Role ID:', user.roleId)
    } else {
      return NextResponse.json({ error: 'Invalid account data' }, { status: 400 })
    }

    // Final verification: ensure the user has Owner role
    const verifiedUser = await prisma.user.findUnique({
      where: { id: user.id },
      include: { role: true },
    })

    if (!verifiedUser || verifiedUser.role.name !== 'Owner') {
      console.error('[SETUP] CRITICAL ERROR: User was not assigned Owner role! User role:', verifiedUser?.role.name)
      return NextResponse.json({ 
        error: `Failed to assign Owner role. User got role: ${verifiedUser?.role.name}` 
      }, { status: 500 })
    }

    console.log('[SETUP] SUCCESS: Owner account created with Owner role. Username:', verifiedUser.username)

    return NextResponse.json({
      success: true,
      user: {
        id: verifiedUser.id,
        username: verifiedUser.username,
        name: verifiedUser.name,
        role: verifiedUser.role.name, // Include role name for verification
      },
    })
  } catch (error: any) {
    console.error('Failed to create owner account:', error)
    if (error instanceof Error && error.message.startsWith('Forbidden')) {
      return NextResponse.json({ error: error.message }, { status: 403 })
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid input data' }, { status: 400 })
    }
    if (error.code === 'P2002') {
      return NextResponse.json({ error: 'Username already exists' }, { status: 400 })
    }
    return NextResponse.json({ error: 'Failed to create owner account' }, { status: 500 })
  }
}
