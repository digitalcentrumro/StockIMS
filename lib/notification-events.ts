import { addDays, addYears, subHours } from 'date-fns'
import { prisma } from '@/lib/prisma'
import { getAbsoluteAppUrl } from '@/lib/app-links'
import { sendNotificationToChannel, type NotificationPayload } from '@/lib/notification-channels'
import { createAssetAlertNotifications, createLicenseAlertNotifications } from '@/lib/notifications'
import { getEventRouting, type NotificationEventKey, type NotificationRouteChannel } from '@/lib/notification-routing'
import { categoryEventEnabled, normalizeNotificationSettings } from '@/lib/notification-preferences'

interface OperationalEventInput extends NotificationPayload {
  type: NotificationEventKey
  dedupeKey?: string
}

let ownerCache: { expiresAt: number; users: Array<{ id: string; username: string; notificationSettings: string | null }> } | null = null

const inventoryPreferenceEvent: Partial<Record<NotificationEventKey, string>> = {
  consumable_stock_low: 'consumableStockLow',
  accessory_stock_low: 'accessoryStockLow',
  component_stock_low: 'componentStockLow',
}

function groupBy<T, K>(items: Iterable<T>, keyFor: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>()

  for (const item of items) {
    const key = keyFor(item)
    const group = groups.get(key)
    if (group) group.push(item)
    else groups.set(key, [item])
  }

  return groups
}

async function ownerUsers() {
  if (ownerCache && ownerCache.expiresAt > Date.now()) return ownerCache.users
  const users = await prisma.user.findMany({
    where: {
      OR: [
        { canManageUsers: true },
        { canManageBackups: true },
        { role: { hasFullAccess: true } },
      ],
    },
    select: {
      id: true,
      username: true,
      notificationSettings: true,
    },
  })
  ownerCache = { users, expiresAt: Date.now() + 30_000 }
  return users
}

async function notificationExists(userId: string, input: OperationalEventInput, since: Date) {
  return prisma.notification.findFirst({
    where: {
      userId,
      type: input.type,
      entity: input.entity,
      entityId: input.entityId,
      createdAt: { gte: since },
    },
    select: { id: true },
  })
}

async function absoluteEventLink(path?: string) {
  if (!path) return undefined

  const configured = process.env.STOCKIMS_APP_URL || process.env.NEXTAUTH_URL
  if (configured) {
    try {
      return new URL(path, configured).toString()
    } catch {
      return path
    }
  }

  try {
    return await getAbsoluteAppUrl(path)
  } catch {
    return path
  }
}

export async function notifyOperationalEvent(input: OperationalEventInput, options: { dedupeHours?: number } = {}) {
  const [routing, users, absoluteLink] = await Promise.all([
    getEventRouting(input.type),
    ownerUsers(),
    absoluteEventLink(input.link),
  ])
  const dedupeHours = options.dedupeHours ?? 24
  const since = new Date(Date.now() - dedupeHours * 60 * 60 * 1000)
  let inAppCreated = 0
  let emailSent = 0
  const channelResults: Record<string, unknown> = {}

  const dedupeKey = input.dedupeKey || `${input.type}:${input.entity || 'system'}:${input.entityId || 'global'}`

  async function deliverOnce(channel: NotificationRouteChannel | `email:${string}`, deliver: () => Promise<Record<string, any>>) {
    const existing = await prisma.notificationDispatchLog.findUnique({
      where: { dedupeKey_channel: { dedupeKey, channel } },
    })
    if (existing?.success && existing.createdAt >= since) return { success: true, skipped: true, reason: 'deduplicated' }
    const result = await deliver()
    await prisma.notificationDispatchLog.upsert({
      where: { dedupeKey_channel: { dedupeKey, channel } },
      create: { eventKey: input.type, dedupeKey, channel, success: result.success === true, error: result.error || null },
      update: { success: result.success === true, error: result.error || null, createdAt: new Date() },
    })
    return result
  }

  const userResults = await Promise.all(users.map(async (user) => {
    const exists = await notificationExists(user.id, input, since)
    const inventoryEvent = inventoryPreferenceEvent[input.type]
    const inventoryEnabled = inventoryEvent
      ? categoryEventEnabled(normalizeNotificationSettings(user.notificationSettings), 'INVENTORY_ALERTS', inventoryEvent)
      : true
    const shouldCreateInApp = routing.inApp && !exists && inventoryEnabled
    if (shouldCreateInApp) await sendNotificationToChannel('in_app', input, { userId: user.id })

    if (routing.email && user.username.includes('@')) {
      const emailResult = await deliverOnce(`email:${user.id}`, () =>
        sendNotificationToChannel('email', { ...input, link: absoluteLink || input.link }, { to: user.username }))
      return { created: shouldCreateInApp, emailSent: emailResult.success === true && !emailResult.skipped, emailResult }
    }

    return { created: shouldCreateInApp, emailSent: false, emailResult: null }
  }))

  inAppCreated = userResults.filter((result) => result.created).length
  emailSent = userResults.filter((result) => result.emailSent).length
  const lastEmailResult = userResults.findLast((result) => result.emailResult)?.emailResult
  if (lastEmailResult) {
    channelResults.email = lastEmailResult
  }

  const webhookPayload = { ...input, link: absoluteLink || input.link }
  channelResults.slack = routing.slack
    ? await deliverOnce('slack', () => sendNotificationToChannel('slack', webhookPayload))
    : { success: true, skipped: true, reason: 'disabled_by_routing' }
  channelResults.teams = routing.teams
    ? await deliverOnce('teams', () => sendNotificationToChannel('teams', webhookPayload))
    : { success: true, skipped: true, reason: 'disabled_by_routing' }

  return { users: users.length, inAppCreated, emailSent, channelResults }
}

export async function runNotificationEventScan() {
  const now = new Date()
  const expiringBefore = addDays(now, 30)
  const expiringAlertBefore = addDays(now, 7)
  const lifecycleCutoff = addYears(now, -4)
  const results: Array<{ type: NotificationEventKey; count: number }> = []

  const expiringLicenses = await prisma.license.findMany({
    where: {
      status: 'ACTIVE',
      expirationDate: { gte: now, lte: expiringBefore },
    },
    include: { product: true, category: true, assignedEmployees: { include: { employee: true } } },
    orderBy: { expirationDate: 'asc' },
    take: 100,
  })
  await Promise.all(expiringLicenses.map(async (license) => {
    const licenseName = license.product?.name || license.name
    await notifyOperationalEvent({
      type: license.expirationDate && license.expirationDate <= expiringAlertBefore ? 'license_expiring_7' : 'license_expiring_30',
      title: 'License expiring soon',
      message: `${licenseName} expires soon.`,
      entity: 'License',
      entityId: license.id,
      link: `/inventory/licenses?licenseId=${encodeURIComponent(license.id)}&action=edit`,
    }, { dedupeHours: 24 * 7 })

    if (license.expirationDate && license.expirationDate <= expiringAlertBefore) {
      const expirationDate = license.expirationDate
      const assignments = license.assignedEmployees.length > 0 ? license.assignedEmployees : [null]
      await Promise.all(assignments.map((assignment) =>
        createLicenseAlertNotifications({
          event: 'expiring7Days',
          licenseId: license.id,
          title: 'License expires in the next 7 days',
          message: assignment
            ? `${licenseName} assigned to ${assignment.employee.name} expires in the next 7 days.`
            : `${licenseName} expires in the next 7 days and is currently in stock.`,
          employeeId: assignment?.employeeId || null,
          employeeOfficeId: assignment?.employee.officeId || null,
          metadata: {
            expirationDate: expirationDate.toISOString(),
            licenseName,
            employeeName: assignment?.employee.name || null,
          },
        }),
      ))
    }
  }))
  results.push({ type: 'license_expiring_30', count: expiringLicenses.filter((license) => !license.expirationDate || license.expirationDate > expiringAlertBefore).length })
  results.push({ type: 'license_expiring_7', count: expiringLicenses.filter((license) => license.expirationDate && license.expirationDate <= expiringAlertBefore).length })

  const expiredLicenses = await prisma.license.findMany({
    where: {
      OR: [
        { status: 'EXPIRED' },
        { expirationDate: { lt: now } },
      ],
    },
    include: { product: true, category: true, assignedEmployees: { include: { employee: true } } },
    orderBy: { expirationDate: 'asc' },
    take: 100,
  })
  await Promise.all(expiredLicenses.map((license) => {
    const licenseName = license.product?.name || license.name
    const assignments = license.assignedEmployees.length > 0 ? license.assignedEmployees : [null]
    return Promise.all([
      notifyOperationalEvent({
        type: 'license_expired', title: 'License expired', message: `${licenseName} has expired.`, entity: 'License', entityId: license.id,
        link: `/inventory/licenses?licenseId=${encodeURIComponent(license.id)}&action=edit`,
      }, { dedupeHours: 24 * 7 }),
      ...assignments.map((assignment) =>
      createLicenseAlertNotifications({
        event: 'expired',
        licenseId: license.id,
        title: 'License expired',
        message: assignment
          ? `${licenseName} assigned to ${assignment.employee.name} has expired.`
          : `${licenseName} has expired and is currently in stock.`,
        employeeId: assignment?.employeeId || null,
        employeeOfficeId: assignment?.employee.officeId || null,
        metadata: {
          expirationDate: license.expirationDate?.toISOString() || null,
          licenseName,
          employeeName: assignment?.employee.name || null,
        },
      })),
    ])
  }))
  results.push({ type: 'license_expired', count: expiredLicenses.length })

  const lifecycleEquipment = await prisma.equipment.findMany({
    where: { lifecycleStartDate: { lte: lifecycleCutoff } },
    include: { equipmentType: true, office: true },
    orderBy: { lifecycleStartDate: 'asc' },
    take: 100,
  })
  await Promise.all(lifecycleEquipment.map((equipment) => {
    const equipmentTypeName = equipment.equipmentType.name
    const officeName = equipment.office.name
    return Promise.all([
      notifyOperationalEvent({
      type: 'lifecycle_review',
      title: 'Equipment lifecycle review needed',
      message: `${equipmentTypeName} in ${officeName} is past the default lifecycle window.`,
      entity: 'Equipment',
      entityId: equipment.id,
      link: `/inventory/equipment?equipmentId=${encodeURIComponent(equipment.id)}&panel=detail`,
    }, { dedupeHours: 24 * 7 }),
      createAssetAlertNotifications({
      entity: 'Equipment',
      entityId: equipment.id,
      label: `${equipmentTypeName}${equipment.assetTag ? ` (${equipment.assetTag})` : ''}`,
      officeId: equipment.officeId,
      event: 'lifecycleEnds',
      type: 'ASSET_LIFECYCLE_ENDS',
      title: 'Equipment lifecycle review needed',
      message: `${equipmentTypeName} in ${officeName} is past the default lifecycle window.`,
      dedupeKey: `ASSET_LIFECYCLE_ENDS:${equipment.id}:${lifecycleCutoff.toISOString().slice(0, 10)}`,
      metadata: {
        officeName,
        lifecycleStartDate: equipment.lifecycleStartDate?.toISOString() || null,
      },
    }),
    ])
  }))
  results.push({ type: 'lifecycle_review', count: lifecycleEquipment.length })

  const formerCutoff = subHours(now, 24)
  const equipmentAssignments = await prisma.equipmentAssignment.findMany({
    where: { employee: { endDate: { lte: formerCutoff } } },
    include: { employee: true, equipment: { include: { equipmentType: true } } },
    take: 100,
  })
  const equipmentByEmployee = groupBy(equipmentAssignments, (assignment) => assignment.employeeId)
  await Promise.all(Array.from(equipmentByEmployee.values()).map((assignments) => {
    const assignment = assignments[0]
    return notifyOperationalEvent({
      type: 'former_employee_equipment_24h',
      title: 'Former employee still has equipment',
      message: `${assignment.employee.name} was offboarded more than 24 hours ago and still has ${assignments.length} equipment item${assignments.length === 1 ? '' : 's'} assigned.`,
      entity: 'Employee',
      entityId: assignment.employeeId,
      link: `/employees/${encodeURIComponent(assignment.employeeId)}`,
    }, { dedupeHours: 24 * 3 })
  }))
  results.push({ type: 'former_employee_equipment_24h', count: equipmentAssignments.length })

  const licenseAssignments = await prisma.licenseAssignment.findMany({
    where: { employee: { endDate: { lte: formerCutoff } } },
    include: { employee: true, license: { include: { product: true } } },
    take: 100,
  })
  const licensesByEmployee = groupBy(licenseAssignments, (assignment) => assignment.employeeId)
  await Promise.all(Array.from(licensesByEmployee.values()).map((assignments) => {
    const assignment = assignments[0]
    return notifyOperationalEvent({
      type: 'former_employee_licenses_24h',
      title: 'Former employee still has licenses',
      message: `${assignment.employee.name} was offboarded more than 24 hours ago and still has ${assignments.length} license${assignments.length === 1 ? '' : 's'} assigned.`,
      entity: 'Employee',
      entityId: assignment.employeeId,
      link: `/employees/${encodeURIComponent(assignment.employeeId)}`,
    }, { dedupeHours: 24 * 3 })
  }))
  results.push({ type: 'former_employee_licenses_24h', count: licenseAssignments.length })

  const renewalLicenses = await prisma.license.findMany({
    where: { status: 'RENEWAL_NEEDED' }, include: { product: true }, take: 100,
  })
  await Promise.all(renewalLicenses.map((license) => notifyOperationalEvent({
    type: 'license_renewal_required', title: 'License renewal required',
    message: `${license.product?.name || license.name} is marked for renewal.`, entity: 'License', entityId: license.id,
    link: `/inventory/licenses?licenseId=${encodeURIComponent(license.id)}&action=edit`,
  }, { dedupeHours: 24 * 7 })))
  results.push({ type: 'license_renewal_required', count: renewalLicenses.length })

  const activeLicenses = await prisma.license.findMany({
    where: { status: 'ACTIVE' }, include: { product: true, assignedEmployees: true }, take: 500,
  })
  const licensesByProduct = groupBy(activeLicenses, (license) => license.productId || `${license.categoryId}:${license.name}`)
  const fullLicenseProducts = Array.from(licensesByProduct.values()).filter((licenses) => licenses.length > 0 && licenses.every((license) => license.assignedEmployees.length > 0))
  await Promise.all(fullLicenseProducts.map((licenses) => notifyOperationalEvent({
    type: 'license_no_seats', title: 'No license seats available',
    message: `All ${licenses.length} ${licenses[0].product?.name || licenses[0].name} license record${licenses.length === 1 ? ' is' : 's are'} assigned.`,
    entity: 'LicenseProduct', entityId: licenses[0].productId || `${licenses[0].categoryId}:${licenses[0].name}`,
    link: '/inventory/licenses',
  }, { dedupeHours: 24 * 7 })))
  results.push({ type: 'license_no_seats', count: fullLicenseProducts.length })

  const assignmentEquipment = await prisma.equipment.findMany({
    where: { OR: [{ status: 'ASSIGNED' }, { status: 'IN_STOCK' }] },
    include: { assignments: true, equipmentType: true }, take: 500,
  })
  const inconsistentAssignments = assignmentEquipment.filter((equipment) =>
    (equipment.status === 'ASSIGNED' && equipment.assignments.length !== 1) ||
    (equipment.status === 'IN_STOCK' && equipment.assignments.length > 0))
  await Promise.all(inconsistentAssignments.map((equipment) => notifyOperationalEvent({
    type: 'assignment_inconsistency', title: 'Equipment assignment inconsistency',
    message: `${equipment.equipmentType.name}${equipment.assetTag ? ` (${equipment.assetTag})` : ''} is ${equipment.status} with ${equipment.assignments.length} active assignment record${equipment.assignments.length === 1 ? '' : 's'}.`,
    entity: 'Equipment', entityId: equipment.id,
    link: `/inventory/equipment?equipmentId=${encodeURIComponent(equipment.id)}&panel=detail`,
  }, { dedupeHours: 24 * 3 })))
  results.push({ type: 'assignment_inconsistency', count: inconsistentAssignments.length })

  const employeesWithoutEquipment = await prisma.employee.findMany({
    where: { startDate: { lte: now }, endDate: null, equipmentAssignments: { none: {} } }, take: 100,
  })
  await Promise.all(employeesWithoutEquipment.map((employee) => notifyOperationalEvent({
    type: 'employee_started_without_equipment', title: 'Employee started without equipment',
    message: `${employee.name} reached their start date without assigned equipment.`, entity: 'Employee', entityId: employee.id,
    link: `/employees/${encodeURIComponent(employee.id)}`,
  }, { dedupeHours: 24 * 3 })))
  results.push({ type: 'employee_started_without_equipment', count: employeesWithoutEquipment.length })

  const workflowTickets = await prisma.workflowFieldSetting.findMany({
    where: { OR: [
      { workflowKey: 'quick_onboarding', fieldKey: 'onboarding_ticket', required: true, enabled: true },
      { workflowKey: 'quick_offboarding', fieldKey: 'offboarding_ticket', required: true, enabled: true },
    ] },
  })
  const onboardingTicketRequired = workflowTickets.some((field) => field.workflowKey === 'quick_onboarding')
  const offboardingTicketRequired = workflowTickets.some((field) => field.workflowKey === 'quick_offboarding')
  const missingOnboardingTickets = onboardingTicketRequired ? await prisma.employee.findMany({ where: { requestTicket: null, endDate: null }, take: 100 }) : []
  const missingOffboardingTickets = offboardingTicketRequired ? await prisma.employee.findMany({ where: { offboardingTicket: null, endDate: { not: null } }, take: 100 }) : []
  await Promise.all([
    ...missingOnboardingTickets.map((employee) => notifyOperationalEvent({ type: 'onboarding_ticket_missing', title: 'Required onboarding ticket missing', message: `${employee.name} does not have the required onboarding ticket.`, entity: 'Employee', entityId: employee.id, link: `/employees/${encodeURIComponent(employee.id)}` }, { dedupeHours: 24 * 3 })),
    ...missingOffboardingTickets.map((employee) => notifyOperationalEvent({ type: 'offboarding_ticket_missing', title: 'Required offboarding ticket missing', message: `${employee.name} does not have the required offboarding ticket.`, entity: 'Employee', entityId: employee.id, link: `/employees/${encodeURIComponent(employee.id)}` }, { dedupeHours: 24 * 3 })),
  ])
  results.push({ type: 'onboarding_ticket_missing', count: missingOnboardingTickets.length })
  results.push({ type: 'offboarding_ticket_missing', count: missingOffboardingTickets.length })

  const lowConsumables = await prisma.inventoryConsumable.findMany({ where: { minimumStock: { gt: 0 } }, include: { office: true }, take: 200 })
  const breachedConsumables = lowConsumables.filter((item) => item.quantity <= item.minimumStock)
  await Promise.all(breachedConsumables.map((item) => notifyOperationalEvent({
    type: 'consumable_stock_low', title: 'Consumable stock low', message: `${item.name} in ${item.office.name} has ${item.quantity} ${item.unit || 'units'} remaining (minimum ${item.minimumStock}).`, entity: 'Consumable', entityId: item.id, link: '/inventory/consumables',
  }, { dedupeHours: 24 * 3 })))
  results.push({ type: 'consumable_stock_low', count: breachedConsumables.length })

  const accessoryRoute = await getEventRouting('accessory_stock_low')
  const accessoryMinimum = Number(accessoryRoute.settings.minimumAvailable ?? 1)
  const accessories = await prisma.inventoryAccessory.findMany({ include: { office: true }, take: 500 })
  const accessoryGroups = groupBy(accessories, (item) => `${item.officeId}:${item.name}`)
  const lowAccessories = Array.from(accessoryGroups.values()).filter((items) => items.filter((item) => item.status === 'IN_STOCK').length <= accessoryMinimum)
  await Promise.all(lowAccessories.map((items) => {
    const available = items.filter((item) => item.status === 'IN_STOCK').length
    return notifyOperationalEvent({ type: 'accessory_stock_low', title: 'Accessory stock low', message: `${items[0].name} in ${items[0].office.name} has ${available} available unit${available === 1 ? '' : 's'} (threshold ${accessoryMinimum}).`, entity: 'AccessoryProduct', entityId: `${items[0].officeId}:${items[0].name}`, link: '/inventory/accessories' }, { dedupeHours: 24 * 3 })
  }))
  results.push({ type: 'accessory_stock_low', count: lowAccessories.length })

  const componentRoute = await getEventRouting('component_stock_low')
  const componentMinimum = Number(componentRoute.settings.minimumAvailable ?? 1)
  const components = await prisma.inventoryComponent.findMany({ include: { office: true }, take: 500 })
  const componentGroups = groupBy(components, (item) => `${item.officeId}:${item.name}`)
  const lowComponents = Array.from(componentGroups.values()).filter((items) => items.filter((item) => item.status === 'IN_STOCK').length <= componentMinimum)
  await Promise.all(lowComponents.map((items) => {
    const available = items.filter((item) => item.status === 'IN_STOCK').length
    return notifyOperationalEvent({ type: 'component_stock_low', title: 'Component stock low', message: `${items[0].name} in ${items[0].office.name} has ${available} available unit${available === 1 ? '' : 's'} (threshold ${componentMinimum}).`, entity: 'ComponentProduct', entityId: `${items[0].officeId}:${items[0].name}`, link: '/inventory/components' }, { dedupeHours: 24 * 3 })
  }))
  results.push({ type: 'component_stock_low', count: lowComponents.length })

  const inactiveNetworking = await prisma.networkingEquipment.findMany({ where: { status: { in: ['INACTIVE', 'DISCONNECTED'] } }, include: { office: true, type: true }, take: 100 })
  await Promise.all(inactiveNetworking.map((item) => notifyOperationalEvent({ type: 'network_status_inactive', title: 'Networking equipment marked inactive', message: `${item.name} (${item.type.name}) in ${item.office.name} is recorded as ${item.status}. This is an administrative status, not a live connectivity check.`, entity: 'NetworkingEquipment', entityId: item.id, link: '/inventory/networking' }, { dedupeHours: 24 * 7 })))
  results.push({ type: 'network_status_inactive', count: inactiveNetworking.length })

  return {
    scannedAt: now.toISOString(),
    results,
    total: results.reduce((sum, result) => sum + result.count, 0),
  }
}
