import { PrismaClient } from '@prisma/client'
import { DEFAULT_TICKET_SETTINGS, TICKET_SETTINGS_INTEGRATION_NAME } from '../lib/ticket-settings'
import { ALL_PERMISSION_KEYS, AUDITOR_PERMISSIONS, DEFAULT_USER_PERMISSIONS, HELP_DESK_PERMISSIONS, INVENTORY_MANAGER_PERMISSIONS, createPermissionMap } from '../lib/access-control'
import { DEFAULT_EQUIPMENT_CATEGORIES } from '../lib/default-equipment-categories'

const prisma = new PrismaClient()

const equipmentCategories = DEFAULT_EQUIPMENT_CATEGORIES

const equipmentTypes = [
  { name: 'Standard Laptop', category: 'Laptops', isCustom: false },
  { name: 'Standard Desktop', category: 'Workstations', isCustom: false },
  { name: 'Custom Workstation', category: 'Workstations', isCustom: true },
  { name: 'Smartphone', category: 'Phones', isCustom: false },
  { name: 'Tablet', category: 'Tablets', isCustom: false },
  { name: 'Monitor', category: 'Monitors', isCustom: false },
  { name: 'Printer', category: 'Printers & Scanners', isCustom: false },
]

const licenseCategories = [
  'Operating System',
  'Office & Productivity',
  'Communication',
  'Security',
  'Development',
  'Design',
  'Analytics & BI',
  'AI/ML',
  'ERP & Finance',
  'Other',
]

const networkingEquipmentTypes = [
  { name: 'Router', icon: 'router' },
  { name: 'VPN', icon: 'shield' },
  { name: 'Main ISP', icon: 'globe' },
  { name: 'Switch', icon: 'network' },
  { name: 'Firewall', icon: 'lock' },
  { name: 'Access Point', icon: 'wifi' },
  { name: 'Modem', icon: 'server' },
  { name: 'Load Balancer', icon: 'scale' },
  { name: 'Network Storage', icon: 'database' },
]

async function main() {
  console.log('Starting StockIMS product seed...')

  const ownerRole = await prisma.role.upsert({
    where: { name: 'Owner' },
    update: {
      isSystem: true,
      hasFullAccess: true,
      permissions: createPermissionMap(ALL_PERMISSION_KEYS),
    },
    create: {
      name: 'Owner',
      isSystem: true,
      hasFullAccess: true,
      permissions: createPermissionMap(ALL_PERMISSION_KEYS),
    },
  })

  await prisma.role.upsert({
    where: { name: 'User' },
    update: {
      isSystem: true,
      hasFullAccess: false,
      permissions: createPermissionMap(DEFAULT_USER_PERMISSIONS),
    },
    create: {
      name: 'User',
      isSystem: true,
      hasFullAccess: false,
      permissions: createPermissionMap(DEFAULT_USER_PERMISSIONS),
    },
  })

  await Promise.all([
    { name: 'Inventory Manager', permissions: INVENTORY_MANAGER_PERMISSIONS },
    { name: 'Help Desk', permissions: HELP_DESK_PERMISSIONS },
    { name: 'Auditor', permissions: AUDITOR_PERMISSIONS },
  ].map((role) => prisma.role.upsert({
    where: { name: role.name },
    update: {
      isSystem: true,
      hasFullAccess: false,
      permissions: createPermissionMap(role.permissions),
    },
    create: {
      name: role.name,
      isSystem: true,
      hasFullAccess: false,
      permissions: createPermissionMap(role.permissions),
    },
  })))

  console.log(`Ensured system roles. Owner role ID: ${ownerRole.id}`)

  console.log('Seeding equipment categories...')
  await Promise.all(
    equipmentCategories.map((category) =>
      prisma.equipmentCategory.upsert({
        where: { name: category.name },
        update: {
          assignmentType: category.assignmentType,
          requiresSerialNumber: category.requiresSerialNumber,
          requiresImei: category.requiresImei,
        },
        create: category,
      })
    )
  )

  console.log('Seeding equipment types...')
  await Promise.all(
    equipmentTypes.map(async (eqType) => {
      const [category, existing] = await Promise.all([
        prisma.equipmentCategory.findUnique({
          where: { name: eqType.category },
        }),
        prisma.equipmentType.findFirst({
          where: { name: eqType.name },
        }),
      ])

      if (!existing) {
        await prisma.equipmentType.create({
          data: {
            ...eqType,
            categoryId: category?.id,
          },
        })
      }
    })
  )

  console.log('Seeding license categories...')
  await Promise.all(
    licenseCategories.map((categoryName) =>
      prisma.licenseCategory.upsert({
        where: { name: categoryName },
        update: {},
        create: { name: categoryName },
      })
    )
  )

  console.log('Seeding networking equipment types...')
  await Promise.all(
    networkingEquipmentTypes.map((type) =>
      prisma.networkingEquipmentType.upsert({
        where: { name: type.name },
        update: { icon: type.icon },
        create: type,
      })
    )
  )

  await Promise.all([
    prisma.integration.upsert({
      where: { name: TICKET_SETTINGS_INTEGRATION_NAME },
      update: {},
      create: {
        name: TICKET_SETTINGS_INTEGRATION_NAME,
        enabled: false,
        config: JSON.stringify(DEFAULT_TICKET_SETTINGS),
      },
    }),
    prisma.integration.upsert({
      where: { name: 'backups' },
      update: {},
      create: {
        name: 'backups',
        enabled: false,
        config: JSON.stringify({
          enabled: false,
          frequency: 8,
          frequencyType: 'preset',
          retentionDays: 30,
          folderLocation: 'backups/',
        }),
      },
    }),
    prisma.integration.upsert({
      where: { name: 'qr_protection' },
      update: {},
      create: {
        name: 'qr_protection',
        enabled: true,
        config: JSON.stringify({ mode: 'authenticated' }),
      },
    }),
  ])

  console.log('StockIMS product seed completed. Create the first owner through the setup wizard.')
}

main()
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
