import { Prisma } from '@prisma/client'
import {
  endOfDay,
  endOfQuarter,
  format,
  startOfDay,
  startOfQuarter,
  subDays,
  subQuarters,
} from 'date-fns'
import { getCostSettings } from '@/lib/cost-settings-server'
import { buildDashboardEmployeeStatistics } from '@/lib/dashboard-employee-statistics'
import { getLicenseInventorySettings } from '@/lib/license-inventory-settings-server'
import { prisma } from '@/lib/prisma'
import type { DashboardStatsProps } from '@/app/(dashboard)/dashboard/dashboard-types'

type Numeric = number | bigint | Prisma.Decimal | null

type CoreStatisticsRow = {
  total_employees: Numeric
  active_employees: Numeric
  former_employees: Numeric
  total_equipment: Numeric
  assigned_equipment: Numeric
  in_stock_equipment: Numeric
  transferred_equipment: Numeric
  total_offices: Numeric
  total_transfers: Numeric
  transfers_7: Numeric
  transfers_30: Numeric
  transfers_90: Numeric
  total_recoveries: Numeric
  recoveries_7: Numeric
  recoveries_30: Numeric
  recoveries_90: Numeric
  recent_inventory_changes: Numeric
  total_network: Numeric
  active_network: Numeric
  inactive_network: Numeric
  disconnected_network: Numeric
}

type LicenseStatisticsRow = {
  total: Numeric
  expired: Numeric
  renewal_needed: Numeric
  assigned_active: Numeric
  in_stock_active: Numeric
}

type EquipmentTypeRow = {
  id: string
  name: string
  category: string
  count: Numeric
}

export type DashboardSeriesRow = {
  entity: 'equipment' | 'network'
  period: 'month' | 'quarter' | 'year'
  year: Numeric
  part: Numeric
  value: Numeric
}

type EmployeeBucketKind = 'daily' | 'weekly' | 'quarterly' | 'yearly'

type EmployeeBucket = {
  kind: EmployeeBucketKind
  ordinal: number
  label: string
  start: Date
  end: Date
}

type EmployeeBucketRow = {
  kind: EmployeeBucketKind
  ordinal: number
  joined: Numeric
  left: Numeric
}

type TeamActivityRow = {
  user_id: string | null
  user_name: string
  action_count: Numeric
}

type CostValueRow = {
  label: string
  value: Numeric
}

type OfficeCostRow = {
  office_id: string
  label: string
  value: Numeric
}

type CostSeriesRow = {
  period: 'month' | 'quarter' | 'year'
  year: Numeric
  part: Numeric
  value: Numeric
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const
const COST_LABELS = ['Equipment', 'Accessories', 'Consumables', 'Components', 'Licenses'] as const

function numberValue(value: Numeric) {
  return Number(value || 0)
}

function emptyCoreStatistics(): CoreStatisticsRow {
  return {
    total_employees: 0,
    active_employees: 0,
    former_employees: 0,
    total_equipment: 0,
    assigned_equipment: 0,
    in_stock_equipment: 0,
    transferred_equipment: 0,
    total_offices: 0,
    total_transfers: 0,
    transfers_7: 0,
    transfers_30: 0,
    transfers_90: 0,
    total_recoveries: 0,
    recoveries_7: 0,
    recoveries_30: 0,
    recoveries_90: 0,
    recent_inventory_changes: 0,
    total_network: 0,
    active_network: 0,
    inactive_network: 0,
    disconnected_network: 0,
  }
}

function emptyLicenseStatistics(): LicenseStatisticsRow {
  return { total: 0, expired: 0, renewal_needed: 0, assigned_active: 0, in_stock_active: 0 }
}

async function getCoreStatistics(referenceDate: Date) {
  const last7Days = new Date(referenceDate.getTime() - 7 * 24 * 60 * 60 * 1000)
  const last30Days = new Date(referenceDate.getTime() - 30 * 24 * 60 * 60 * 1000)
  const last90Days = new Date(referenceDate.getTime() - 90 * 24 * 60 * 60 * 1000)

  const rows = await prisma.$queryRaw<CoreStatisticsRow[]>`
    SELECT
      (SELECT COUNT(*) FROM "employees")::int AS total_employees,
      (SELECT COUNT(*) FROM "employees" WHERE "endDate" IS NULL)::int AS active_employees,
      (SELECT COUNT(*) FROM "employees" WHERE "endDate" IS NOT NULL)::int AS former_employees,
      (SELECT COUNT(*) FROM "equipment")::int AS total_equipment,
      (SELECT COUNT(*) FROM "equipment" WHERE "status" = 'ASSIGNED')::int AS assigned_equipment,
      (SELECT COUNT(*) FROM "equipment" WHERE "status" = 'IN_STOCK')::int AS in_stock_equipment,
      (
        SELECT COUNT(*)
        FROM "equipment" e
        WHERE e."status" = 'ASSIGNED'
          AND EXISTS (
            SELECT 1
            FROM "equipment_assignments" ea
            JOIN "employees" employee ON employee."id" = ea."employeeId"
            WHERE ea."equipmentId" = e."id" AND employee."endDate" IS NOT NULL
          )
      )::int AS transferred_equipment,
      (SELECT COUNT(*) FROM "offices")::int AS total_offices,
      (SELECT COUNT(*) FROM "equipment_transfers")::int AS total_transfers,
      (SELECT COUNT(*) FROM "equipment_transfers" WHERE "transferDate" >= ${last7Days})::int AS transfers_7,
      (SELECT COUNT(*) FROM "equipment_transfers" WHERE "transferDate" >= ${last30Days})::int AS transfers_30,
      (SELECT COUNT(*) FROM "equipment_transfers" WHERE "transferDate" >= ${last90Days})::int AS transfers_90,
      (SELECT COUNT(*) FROM "equipment_recoveries")::int AS total_recoveries,
      (SELECT COUNT(*) FROM "equipment_recoveries" WHERE "recoveryDate" >= ${last7Days})::int AS recoveries_7,
      (SELECT COUNT(*) FROM "equipment_recoveries" WHERE "recoveryDate" >= ${last30Days})::int AS recoveries_30,
      (SELECT COUNT(*) FROM "equipment_recoveries" WHERE "recoveryDate" >= ${last90Days})::int AS recoveries_90,
      (
        SELECT COUNT(*)
        FROM "audit_logs"
        WHERE "entity" = 'Equipment'
          AND "action" IN ('CREATE', 'UPDATE', 'DELETE')
          AND "createdAt" >= ${last7Days}
      )::int AS recent_inventory_changes,
      (SELECT COUNT(*) FROM "networking_equipment")::int AS total_network,
      (SELECT COUNT(*) FROM "networking_equipment" WHERE "status" = 'ACTIVE')::int AS active_network,
      (SELECT COUNT(*) FROM "networking_equipment" WHERE "status" = 'INACTIVE')::int AS inactive_network,
      (
        SELECT COUNT(*)
        FROM "networking_equipment" ne
        WHERE NOT EXISTS (
          SELECT 1 FROM "networking_connections" nc
          WHERE nc."fromEquipmentId" = ne."id" OR nc."toEquipmentId" = ne."id"
        )
      )::int AS disconnected_network
  `

  return rows[0] || emptyCoreStatistics()
}

async function getLicenseStatistics(referenceDate: Date) {
  const rows = await prisma.$queryRaw<LicenseStatisticsRow[]>`
    WITH license_rows AS (
      SELECT
        l."id",
        l."status",
        l."expirationDate",
        COUNT(la."id")::int AS assignments
      FROM "licenses" l
      LEFT JOIN "license_assignments" la ON la."licenseId" = l."id"
      GROUP BY l."id", l."status", l."expirationDate"
    )
    SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (
        WHERE "status" = 'EXPIRED' OR ("expirationDate" IS NOT NULL AND "expirationDate" < ${referenceDate})
      )::int AS expired,
      COUNT(*) FILTER (
        WHERE "status" = 'RENEWAL_NEEDED'
          AND NOT ("status" = 'EXPIRED' OR ("expirationDate" IS NOT NULL AND "expirationDate" < ${referenceDate}))
      )::int AS renewal_needed,
      COALESCE(SUM(assignments) FILTER (
        WHERE "status" = 'ACTIVE'
          AND NOT ("status" = 'EXPIRED' OR ("expirationDate" IS NOT NULL AND "expirationDate" < ${referenceDate}))
      ), 0)::int AS assigned_active,
      COUNT(*) FILTER (
        WHERE "status" = 'ACTIVE'
          AND NOT ("status" = 'EXPIRED' OR ("expirationDate" IS NOT NULL AND "expirationDate" < ${referenceDate}))
          AND assignments = 0
      )::int AS in_stock_active
    FROM license_rows
  `

  return rows[0] || emptyLicenseStatistics()
}

async function getEquipmentTypeStatistics() {
  const rows = await prisma.$queryRaw<EquipmentTypeRow[]>`
    SELECT
      et."id",
      et."name",
      et."category",
      COUNT(e."id")::int AS count
    FROM "equipment_types" et
    JOIN "equipment" e ON e."equipmentTypeId" = et."id" AND e."status" = 'ASSIGNED'
    GROUP BY et."id", et."name", et."category"
    ORDER BY count DESC, et."name" ASC
  `

  const normalized = rows.map((row) => ({ ...row, count: numberValue(row.count) }))
  const mostUsedEquipment = normalized.slice(0, 5).map((row) => ({
    equipmentType: row.name || 'Unknown',
    count: row.count,
  }))
  const byCategory = new Map<string, Array<{ name: string; count: number }>>()
  for (const row of normalized) {
    if (!row.category) continue
    const models = byCategory.get(row.category) || []
    models.push({ name: row.name, count: row.count })
    byCategory.set(row.category, models)
  }
  const equipmentByCategory = Array.from(byCategory, ([category, models]) => ({
    category,
    models: models.sort((left, right) => right.count - left.count || left.name.localeCompare(right.name)),
    totalCount: models.reduce((sum, model) => sum + model.count, 0),
  })).sort((left, right) => right.totalCount - left.totalCount || left.category.localeCompare(right.category))

  return { mostUsedEquipment, equipmentByCategory }
}

async function getInventoryTimeSeriesRows() {
  return prisma.$queryRaw<DashboardSeriesRow[]>`
    WITH source AS (
      SELECT 'equipment'::text AS entity, "createdAt" FROM "equipment"
      UNION ALL
      SELECT 'network'::text AS entity, "createdAt" FROM "networking_equipment"
    ), buckets AS (
      SELECT entity, 'month'::text AS period,
        EXTRACT(YEAR FROM "createdAt")::int AS year,
        EXTRACT(MONTH FROM "createdAt")::int AS part,
        COUNT(*)::int AS value
      FROM source GROUP BY entity, year, part
      UNION ALL
      SELECT entity, 'quarter'::text AS period,
        EXTRACT(YEAR FROM "createdAt")::int AS year,
        EXTRACT(QUARTER FROM "createdAt")::int AS part,
        COUNT(*)::int AS value
      FROM source GROUP BY entity, year, part
      UNION ALL
      SELECT entity, 'year'::text AS period,
        EXTRACT(YEAR FROM "createdAt")::int AS year,
        0::int AS part,
        COUNT(*)::int AS value
      FROM source GROUP BY entity, year
    )
    SELECT entity, period, year, part, value
    FROM buckets
    ORDER BY entity, period, year, part
  `
}

export function formatDashboardTimeSeries(rows: readonly DashboardSeriesRow[], entity: DashboardSeriesRow['entity']) {
  const selected: Array<Omit<DashboardSeriesRow, 'year' | 'part' | 'value'> & {
    year: number
    part: number
    value: number
  }> = []
  for (const row of rows) {
    if (row.entity !== entity) continue
    selected.push({
      ...row,
      year: numberValue(row.year),
      part: numberValue(row.part),
      value: numberValue(row.value),
    })
  }
  selected.sort((left, right) => left.year - right.year || left.part - right.part)

  const monthly: Array<{ month: string; count: number }> = []
  const quarterly: Array<{ quarter: string; count: number }> = []
  const yearly: Array<{ year: string; count: number }> = []
  for (const row of selected) {
    if (row.period === 'month') {
      monthly.push({ month: `${MONTHS[row.part - 1] || 'Jan'} ${row.year}`, count: row.value })
    } else if (row.period === 'quarter') {
      quarterly.push({ quarter: `Q${row.part} ${row.year}`, count: row.value })
    } else {
      yearly.push({ year: String(row.year), count: row.value })
    }
  }

  return {
    monthly: monthly.slice(-12),
    quarterly: quarterly.slice(-8),
    yearly,
  }
}

function buildEmployeeBuckets(referenceDate: Date): EmployeeBucket[] {
  const todayEnd = endOfDay(referenceDate)
  const daily: EmployeeBucket[] = Array.from({ length: 7 }, (_, ordinal) => {
    const start = startOfDay(subDays(referenceDate, 6 - ordinal))
    return { kind: 'daily', ordinal, label: format(start, 'MMM dd'), start, end: endOfDay(start) }
  })
  const weekly: EmployeeBucket[] = Array.from({ length: 4 }, (_, ordinal) => {
    const start = startOfDay(subDays(referenceDate, 27 - ordinal * 7))
    const end = ordinal === 3 ? todayEnd : endOfDay(subDays(start, -6))
    return { kind: 'weekly', ordinal, label: `${format(start, 'MMM dd')} - ${format(end, 'MMM dd')}`, start, end }
  })
  const quarterly: EmployeeBucket[] = Array.from({ length: 4 }, (_, ordinal) => {
    const start = startOfQuarter(subQuarters(referenceDate, 3 - ordinal))
    const naturalEnd = endOfQuarter(start)
    const end = naturalEnd > todayEnd ? todayEnd : naturalEnd
    return { kind: 'quarterly', ordinal, label: `Q${Math.floor(start.getMonth() / 3) + 1} ${start.getFullYear()}`, start, end }
  })
  const currentYear = referenceDate.getFullYear()
  const yearly: EmployeeBucket[] = Array.from({ length: 5 }, (_, ordinal) => {
    const year = currentYear - 4 + ordinal
    const start = new Date(year, 0, 1)
    const naturalEnd = new Date(year, 11, 31, 23, 59, 59, 999)
    const end = naturalEnd > todayEnd ? todayEnd : naturalEnd
    return { kind: 'yearly', ordinal, label: String(year), start, end }
  })
  return [...daily, ...weekly, ...quarterly, ...yearly]
}

async function getEmployeeStatistics(referenceDate: Date) {
  const buckets = buildEmployeeBuckets(referenceDate)
  const values = Prisma.join(buckets.map((bucket) => Prisma.sql`
    (${bucket.kind}, ${bucket.ordinal}, ${bucket.start}, ${bucket.end})
  `))
  const rows = await prisma.$queryRaw<EmployeeBucketRow[]>(Prisma.sql`
    SELECT
      bucket.kind,
      bucket.ordinal,
      COUNT(employee."id") FILTER (
        WHERE employee."startDate" >= bucket.start_at AND employee."startDate" <= bucket.end_at
      )::int AS joined,
      COUNT(employee."id") FILTER (
        WHERE employee."endDate" IS NOT NULL
          AND employee."endDate" >= bucket.start_at AND employee."endDate" <= bucket.end_at
      )::int AS left
    FROM (VALUES ${values}) AS bucket(kind, ordinal, start_at, end_at)
    LEFT JOIN "employees" employee
      ON (employee."startDate" >= bucket.start_at AND employee."startDate" <= bucket.end_at)
      OR (employee."endDate" IS NOT NULL AND employee."endDate" >= bucket.start_at AND employee."endDate" <= bucket.end_at)
    GROUP BY bucket.kind, bucket.ordinal
    ORDER BY bucket.kind, bucket.ordinal
  `)
  const counts = new Map(rows.map((row) => [`${row.kind}:${row.ordinal}`, {
    joined: numberValue(row.joined),
    left: numberValue(row.left),
  }]))
  const daily: Array<{ date: string; joined: number; left: number }> = []
  const weekly: Array<{ week: string; joined: number; left: number }> = []
  const quarterly: Array<{ quarter: string; joined: number; left: number }> = []
  const yearly: Array<{ year: string; joined: number; left: number }> = []
  for (const bucket of buckets) {
    const count = counts.get(`${bucket.kind}:${bucket.ordinal}`) || { joined: 0, left: 0 }
    if (bucket.kind === 'daily') {
      daily.push({ date: bucket.label, ...count })
    } else if (bucket.kind === 'weekly') {
      weekly.push({ week: bucket.label, ...count })
    } else if (bucket.kind === 'quarterly') {
      quarterly.push({ quarter: bucket.label, ...count })
    } else {
      yearly.push({ year: bucket.label, ...count })
    }
  }

  return { daily, weekly, quarterly, yearly }
}

async function getTeamActivity() {
  const rows = await prisma.$queryRaw<TeamActivityRow[]>`
    SELECT
      audit."userId" AS user_id,
      CASE
        WHEN audit."userId" IS NULL THEN 'System'
        ELSE COALESCE(account."name", account."username", 'Unknown')
      END AS user_name,
      COUNT(*)::int AS action_count
    FROM "audit_logs" audit
    LEFT JOIN "users" account ON account."id" = audit."userId"
    GROUP BY audit."userId", account."name", account."username"
    ORDER BY action_count DESC
    LIMIT 10
  `
  return rows.map((row) => ({
    userId: row.user_id,
    userName: row.user_name,
    actionCount: numberValue(row.action_count),
  }))
}

function licenseCostUnion(enabled: boolean) {
  return enabled ? Prisma.sql`
    UNION ALL
    SELECT 'Licenses'::text AS label, COALESCE(SUM("unitCost"), 0)::numeric AS value
    FROM "licenses"
    WHERE "unitCost" IS NOT NULL AND "status" IN ('ACTIVE', 'RENEWAL_NEEDED')
  ` : Prisma.empty
}

function licenseOfficeCostUnion(enabled: boolean) {
  return enabled ? Prisma.sql`
    UNION ALL
    SELECT allocated.office_id, SUM(allocated.unit_cost / allocated.office_count)::numeric AS value
    FROM (
      SELECT distinct_offices.office_id, distinct_offices.unit_cost,
        COUNT(*) OVER (PARTITION BY distinct_offices.license_id) AS office_count
      FROM (
        SELECT DISTINCT l."id" AS license_id, l."unitCost"::numeric AS unit_cost, employee."officeId" AS office_id
        FROM "licenses" l
        JOIN "license_assignments" assignment ON assignment."licenseId" = l."id"
        JOIN "employees" employee ON employee."id" = assignment."employeeId"
        WHERE l."unitCost" IS NOT NULL AND l."status" IN ('ACTIVE', 'RENEWAL_NEEDED')
      ) distinct_offices
    ) allocated
    GROUP BY allocated.office_id
  ` : Prisma.empty
}

function licenseHistoricalCostUnion(enabled: boolean) {
  return enabled ? Prisma.sql`
    UNION ALL
    SELECT "createdAt", "unitCost"::numeric AS value FROM "licenses" WHERE "unitCost" IS NOT NULL
  ` : Prisma.empty
}

async function getDashboardCostStatistics() {
  const [costSettings, licenseSettings] = await Promise.all([getCostSettings(), getLicenseInventorySettings()])
  const empty = {
    stockValues: COST_LABELS.map((label) => ({ label, value: 0 })),
    officeCosts: [] as Array<{ officeId: string; label: string; value: number }>,
    historicalCosts: {
      monthly: [] as Array<{ label: string; value: number }>,
      quarterly: [] as Array<{ label: string; value: number }>,
      yearly: [] as Array<{ label: string; value: number }>,
    },
    enabled: costSettings.enabled,
    currency: costSettings.currency,
  }
  if (!costSettings.enabled) return empty

  const digitalLicenses = licenseSettings.mode === 'DIGITAL'
  const [stockRows, officeRows, historyRows] = await Promise.all([
    prisma.$queryRaw<CostValueRow[]>(Prisma.sql`
      SELECT 'Equipment'::text AS label, COALESCE(SUM("purchaseCost"), 0)::numeric AS value
      FROM "equipment" WHERE "purchaseCost" IS NOT NULL AND "status" IN ('IN_STOCK', 'ASSIGNED')
      UNION ALL
      SELECT 'Accessories'::text AS label, COALESCE(SUM("unitCost"), 0)::numeric AS value
      FROM "inventory_accessories" WHERE "unitCost" IS NOT NULL AND "status" IN ('IN_STOCK', 'ASSIGNED')
      UNION ALL
      SELECT 'Consumables'::text AS label, COALESCE(SUM("unitCost" * "quantity"), 0)::numeric AS value
      FROM "inventory_consumables" WHERE "unitCost" IS NOT NULL AND "quantity" > 0
      UNION ALL
      SELECT 'Components'::text AS label, COALESCE(SUM("unitCost"), 0)::numeric AS value
      FROM "inventory_components" WHERE "unitCost" IS NOT NULL AND "status" IN ('IN_STOCK', 'INSTALLED')
      ${licenseCostUnion(digitalLicenses)}
    `),
    prisma.$queryRaw<OfficeCostRow[]>(Prisma.sql`
      WITH costs AS (
        SELECT "officeId" AS office_id, SUM("purchaseCost")::numeric AS value
        FROM "equipment" WHERE "purchaseCost" IS NOT NULL AND "status" IN ('IN_STOCK', 'ASSIGNED') GROUP BY "officeId"
        UNION ALL
        SELECT "officeId", SUM("unitCost")::numeric
        FROM "inventory_accessories" WHERE "unitCost" IS NOT NULL AND "status" IN ('IN_STOCK', 'ASSIGNED') GROUP BY "officeId"
        UNION ALL
        SELECT "officeId", SUM("unitCost" * "quantity")::numeric
        FROM "inventory_consumables" WHERE "unitCost" IS NOT NULL AND "quantity" > 0 GROUP BY "officeId"
        UNION ALL
        SELECT "officeId", SUM("unitCost")::numeric
        FROM "inventory_components" WHERE "unitCost" IS NOT NULL AND "status" IN ('IN_STOCK', 'INSTALLED') GROUP BY "officeId"
        ${licenseOfficeCostUnion(digitalLicenses)}
      )
      SELECT office."id" AS office_id, office."name" AS label, COALESCE(SUM(costs.value), 0)::numeric AS value
      FROM "offices" office
      LEFT JOIN costs ON costs.office_id = office."id"
      GROUP BY office."id", office."name"
      ORDER BY value DESC, office."name" ASC
    `),
    prisma.$queryRaw<CostSeriesRow[]>(Prisma.sql`
      WITH cost_events AS (
        SELECT "createdAt", "purchaseCost"::numeric AS value FROM "equipment" WHERE "purchaseCost" IS NOT NULL
        UNION ALL
        SELECT "createdAt", "unitCost"::numeric AS value FROM "inventory_accessories" WHERE "unitCost" IS NOT NULL
        UNION ALL
        SELECT "createdAt", ("unitCost" * "quantity")::numeric AS value
        FROM "inventory_consumables" WHERE "unitCost" IS NOT NULL AND "quantity" > 0
        UNION ALL
        SELECT "createdAt", "unitCost"::numeric AS value FROM "inventory_components" WHERE "unitCost" IS NOT NULL
        ${licenseHistoricalCostUnion(digitalLicenses)}
      ), buckets AS (
        SELECT 'month'::text AS period, EXTRACT(YEAR FROM "createdAt")::int AS year,
          EXTRACT(MONTH FROM "createdAt")::int AS part, SUM(value)::numeric AS value
        FROM cost_events GROUP BY year, part
        UNION ALL
        SELECT 'quarter'::text, EXTRACT(YEAR FROM "createdAt")::int,
          EXTRACT(QUARTER FROM "createdAt")::int, SUM(value)::numeric
        FROM cost_events GROUP BY EXTRACT(YEAR FROM "createdAt"), EXTRACT(QUARTER FROM "createdAt")
        UNION ALL
        SELECT 'year'::text, EXTRACT(YEAR FROM "createdAt")::int, 0::int, SUM(value)::numeric
        FROM cost_events GROUP BY EXTRACT(YEAR FROM "createdAt")
      )
      SELECT period, year, part, value FROM buckets ORDER BY period, year, part
    `),
  ])

  const stockByLabel = new Map(stockRows.map((row) => [row.label, numberValue(row.value)]))
  const sortedHistory: Array<Omit<CostSeriesRow, 'year' | 'part' | 'value'> & {
    year: number
    part: number
    value: number
  }> = []
  for (const row of historyRows) {
    sortedHistory.push({
      ...row,
      year: numberValue(row.year),
      part: numberValue(row.part),
      value: numberValue(row.value),
    })
  }
  sortedHistory.sort((left, right) => left.year - right.year || left.part - right.part)
  const monthly: Array<{ label: string; value: number }> = []
  const quarterly: Array<{ label: string; value: number }> = []
  const yearly: Array<{ label: string; value: number }> = []
  for (const row of sortedHistory) {
    if (row.period === 'month') {
      monthly.push({ label: `${MONTHS[row.part - 1] || 'Jan'} ${row.year}`, value: row.value })
    } else if (row.period === 'quarter') {
      quarterly.push({ label: `Q${row.part} ${row.year}`, value: row.value })
    } else {
      yearly.push({ label: String(row.year), value: row.value })
    }
  }
  return {
    stockValues: COST_LABELS.map((label) => ({ label, value: stockByLabel.get(label) || 0 })),
    officeCosts: officeRows.map((row) => ({ officeId: row.office_id, label: row.label, value: numberValue(row.value) })),
    historicalCosts: {
      monthly: monthly.slice(-12),
      quarterly: quarterly.slice(-8),
      yearly,
    },
    enabled: true,
    currency: costSettings.currency,
  }
}

export async function getDashboardData(referenceDate = new Date()) {
  const emptyEmployeeStatistics = buildDashboardEmployeeStatistics([], referenceDate)
  const [core, license, equipmentTypes, seriesRows, employeesStatistics, teamActivity, costs] = await Promise.all([
    getCoreStatistics(referenceDate).catch(() => emptyCoreStatistics()),
    getLicenseStatistics(referenceDate).catch(() => emptyLicenseStatistics()),
    getEquipmentTypeStatistics().catch(() => ({ mostUsedEquipment: [], equipmentByCategory: [] })),
    getInventoryTimeSeriesRows().catch(() => [] as DashboardSeriesRow[]),
    getEmployeeStatistics(referenceDate).catch(() => emptyEmployeeStatistics),
    getTeamActivity().catch(() => []),
    getDashboardCostStatistics().catch(() => ({
      stockValues: [],
      officeCosts: [],
      historicalCosts: { monthly: [], quarterly: [], yearly: [] },
      enabled: false,
      currency: 'EUR',
    })),
  ])

  const totalEquipment = numberValue(core.total_equipment)
  const assignedEquipment = numberValue(core.assigned_equipment)
  const assignedLicenses = numberValue(license.assigned_active)
  const inStockLicenses = numberValue(license.in_stock_active)
  const stats: DashboardStatsProps = {
    totalEmployees: numberValue(core.total_employees),
    activeEmployees: numberValue(core.active_employees),
    formerEmployees: numberValue(core.former_employees),
    totalEquipment,
    assignedEquipment,
    inStockEquipment: numberValue(core.in_stock_equipment),
    transferredEquipment: numberValue(core.transferred_equipment),
    totalOffices: numberValue(core.total_offices),
    totalLicenses: numberValue(license.total),
    activeLicenses: assignedLicenses + inStockLicenses,
    expiredLicenses: numberValue(license.expired),
    renewalNeededLicenses: numberValue(license.renewal_needed),
    assignedLicenses,
    inStockLicenses,
    totalTransfers: numberValue(core.total_transfers),
    transfersLast7Days: numberValue(core.transfers_7),
    transfersLast30Days: numberValue(core.transfers_30),
    transfersLast3Months: numberValue(core.transfers_90),
    totalRecoveries: numberValue(core.total_recoveries),
    recoveriesLast7Days: numberValue(core.recoveries_7),
    recoveriesLast30Days: numberValue(core.recoveries_30),
    recoveriesLast3Months: numberValue(core.recoveries_90),
    totalNetworkEquipment: numberValue(core.total_network),
    activeNetworkEquipment: numberValue(core.active_network),
    inactiveNetworkEquipment: numberValue(core.inactive_network),
    disconnectedNetworkEquipment: numberValue(core.disconnected_network),
    equipmentUtilization: totalEquipment > 0 ? Math.round((assignedEquipment / totalEquipment) * 100) : 0,
  }

  return {
    stats,
    operations: {
      recentInventoryChanges: numberValue(core.recent_inventory_changes),
      recentTransfers: numberValue(core.transfers_7),
      recentRecoveries: numberValue(core.recoveries_7),
    },
    equipmentAnalytics: {
      ...equipmentTypes,
      equipmentAddedOverTime: formatDashboardTimeSeries(seriesRows, 'equipment'),
    },
    timeAnalytics: {
      network: formatDashboardTimeSeries(seriesRows, 'network'),
      teamActivity,
      employeesStatistics: {
        daily: employeesStatistics.daily,
        weekly: employeesStatistics.weekly,
        quarterly: employeesStatistics.quarterly,
        yearly: employeesStatistics.yearly,
      },
      stockValues: costs.stockValues,
      officeCosts: costs.officeCosts,
      historicalCosts: costs.historicalCosts,
      costsEnabled: costs.enabled,
      currency: costs.currency,
    },
  }
}
