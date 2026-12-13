import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { createAuditLog } from '@/lib/audit'
import { getClientIp } from '@/lib/security'
import { discardDemoPrismaSession } from '@/lib/prisma'

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    
    if (session?.user?.id) {
      // Log logout action before signing out
      try {
        const ipAddress = getClientIp(req)
        const userAgent = req.headers.get('user-agent') || undefined
        
        await createAuditLog({
          userId: session.user.id,
          action: 'LOGOUT',
          entity: 'User',
          entityId: session.user.id,
          details: {
            username: session.user.username,
            success: true,
          },
          ipAddress,
          userAgent,
        })
      } catch (error) {
        // Don't fail logout if audit logging fails
        console.error('[AUTH] Failed to log logout audit:', error)
      }
      await discardDemoPrismaSession(session.user.demoSessionId)
    }
    
    const response = NextResponse.json({ success: true })
    
    // Add Clear-Site-Data header to clear cached data on logout
    response.headers.set(
      'Clear-Site-Data',
      '"cache", "cookies", "storage"'
    )
    
    return response
  } catch (error: any) {
    console.error('Error in logout endpoint:', error)
    return NextResponse.json({ error: 'Failed to log logout' }, { status: 500 })
  }
}
