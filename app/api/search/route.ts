import { NextRequest, NextResponse } from 'next/server'
import { officeScopeWhere, requireAuth } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { checkRateLimit, getClientIp } from '@/lib/security'

export async function GET(req: NextRequest) {
  try {
    // Rate limiting
    const ip = getClientIp(req)
    const rateLimit = checkRateLimit(`search:${ip}`, 300, 60000)
    
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: 'Too many requests. Please try again later.' },
        { 
          status: 429,
          headers: {
            'Retry-After': String(Math.ceil((rateLimit.resetTime - Date.now()) / 1000)),
            'X-RateLimit-Limit': '30',
            'X-RateLimit-Remaining': '0',
            'X-RateLimit-Reset': String(rateLimit.resetTime),
          }
        }
      )
    }

    const permissions = await requireAuth()
    const searchParams = req.nextUrl.searchParams
    const query = searchParams.get('q')

    if (!query || query.length < 2) {
      return NextResponse.json({ employees: [], assignments: [] })
    }

    // Sanitize and limit search query length
    const sanitizedQuery = query.trim().substring(0, 100) // Limit to 100 characters
    if (sanitizedQuery.length < 2) {
      return NextResponse.json({ employees: [], assignments: [] })
    }

    const canViewEmployees = permissions.hasFullAccess || permissions.permissions['employees.view'] === true
    const canViewEquipment = permissions.hasFullAccess || permissions.permissions['equipment.view'] === true
    const officeScope = officeScopeWhere(permissions)

    const [employees, assignments] = await Promise.all([
      canViewEmployees
        ? prisma.employee.findMany({
            where: {
              officeId: officeScope,
              OR: [
                { name: { contains: sanitizedQuery, mode: 'insensitive' } },
                { requestTicket: { contains: sanitizedQuery, mode: 'insensitive' } },
              ],
            },
            include: { office: true },
            take: 20,
          })
        : Promise.resolve([]),
      canViewEquipment
        ? prisma.equipmentAssignment.findMany({
            where: {
              employee: {
                is: { officeId: officeScope },
              },
              equipment: {
                is: { officeId: officeScope },
              },
              OR: [
                { purchaseTicket: { contains: sanitizedQuery, mode: 'insensitive' } },
                { requestTicket: { contains: sanitizedQuery, mode: 'insensitive' } },
                { employee: { is: { name: { contains: sanitizedQuery, mode: 'insensitive' } } } },
                { equipment: { is: { OR: [
                  { assetTag: { contains: sanitizedQuery, mode: 'insensitive' } },
                  { serialNumber: { contains: sanitizedQuery, mode: 'insensitive' } },
                  { imei: { contains: sanitizedQuery, mode: 'insensitive' } },
                  { equipmentType: { is: { name: { contains: sanitizedQuery, mode: 'insensitive' } } } },
                ] } } },
              ],
            },
            include: {
              employee: {
                include: {
                  office: true,
                },
              },
              equipment: {
                include: {
                  equipmentType: true,
                },
              },
            },
            take: 20,
          })
        : Promise.resolve([]),
    ])

    // Format results
    const results = {
      employees: employees.map((emp) => ({
        type: 'employee',
        id: emp.id,
        name: emp.name,
        office: emp.office.name,
        requestTicket: emp.requestTicket,
        matchType: emp.requestTicket?.toLowerCase().includes(sanitizedQuery.toLowerCase())
          ? 'ticket'
          : 'name',
      })),
      assignments: assignments.map((assignment) => ({
        type: 'assignment',
        id: assignment.id,
        employeeName: assignment.employee.name,
        employeeOffice: assignment.employee.office.name,
        equipmentName: assignment.equipment.equipmentType.name,
        purchaseTicket: assignment.purchaseTicket,
        requestTicket: assignment.requestTicket,
        matchType: assignment.purchaseTicket?.toLowerCase().includes(sanitizedQuery.toLowerCase())
          ? 'purchase_ticket'
          : assignment.requestTicket?.toLowerCase().includes(sanitizedQuery.toLowerCase())
            ? 'service_desk_ticket'
            : 'equipment',
      })),
    }

    const response = NextResponse.json(results)
    response.headers.set('X-RateLimit-Limit', '30')
    response.headers.set('X-RateLimit-Remaining', String(rateLimit.remaining))
    response.headers.set('X-RateLimit-Reset', String(rateLimit.resetTime))
    return response
  } catch (error: any) {
    return NextResponse.json(
      { error: 'Failed to search' },
      { status: 400 }
    )
  }
}
