# StockIMS Database and Migrations

How the StockIMS PostgreSQL schema is organized and how to apply, verify and change it safely.

Related documents: [Technical Guide](technical-guide.md), [README.md](../README.md), [README-DOCKER.md](../README-DOCKER.md), [Local Docker](deployment/local-docker.md), [Railway](deployment/railway.md), [AWS](deployment/aws.md), [Security](security.md), [Setup Wizard](setup-wizard.md).

## Overview

- Database: PostgreSQL (the Docker Compose stack uses PostgreSQL 18). PostgreSQL is the only supported engine.
- ORM and migrations: Prisma 5. The source of truth is [`prisma/schema.prisma`](../prisma/schema.prisma) (about 69 models, table names mapped to snake_case plural via `@@map`, for example `users`, `offices`).
- Migrations: ordered SQL files under [`prisma/migrations/`](../prisma/migrations), currently 34 directories named `YYYYMMDDHHMMSS_description` plus `migration_lock.toml` (`provider = "postgresql"`). The first, `20260710000000_baseline`, creates the full initial schema.
- Applied migrations are recorded in the `_prisma_migrations` table.
- `prisma/seed.ts` (`npm run db:seed`) loads reference data such as default equipment categories/types, license categories, roles and permissions. Production installs get their first Owner through the [Setup Wizard](setup-wizard.md), not through seeding.

## Schema overview by domain

Model names below are taken from `prisma/schema.prisma`; read that file for fields, relations and indexes.

| Domain | Main models |
| --- | --- |
| Identity, access, organization | `User`, `Role`, `Office`, `Organization`, `UserOffice`, `UserLookupHistory`, `PresentationFeatureImage` |
| Employees and lifecycle | `Employee`, `EmployeeNote`, `EmployeeDocument`, `EmployeeTracking` |
| Equipment (products and physical units) | `EquipmentCategory`, `EquipmentType`, `EquipmentTemplate`, `EquipmentTemplateItem`, `Equipment`, `EquipmentSpec`, `EquipmentNote`, `EquipmentStatusHistory`, `EquipmentLifecycleAlert`, `EquipmentQrGroup` |
| Custody and movement | `EquipmentAssignment`, `OfficeEquipmentAssignment`, `EquipmentTransfer`, `EquipmentRecovery`, `EquipmentInvoice`, `EquipmentInvoiceStorageDeletion` |
| Asset tags and labels | `AssetTagRegistry`, `AssetTagCode`, `AssetTagCounter`, `LabelTemplate` |
| Accessories, consumables, components | `InventoryAccessory`, `AccessoryCategory`, `AccessoryAssignment`, `InventoryConsumable`, `ConsumableCategory`, `ConsumableTransaction`, `InventoryComponent`, `ComponentCategory` |
| Maintenance | `MaintenanceRecord`, `MaintenanceAttachment` |
| Software licensing | `LicenseCategory`, `LicenseProduct`, `License`, `LicenseAssignment`, `UserLicenseCategoryPermission` |
| Networking | `NetworkingEquipmentType`, `NetworkingEquipment`, `NetworkingConnection`, `UserNetworkingPermission` |
| Audit and events | `AuditLog`, `AuditEventSetting`, `RealtimeEvent`, `InventoryChangeIndex` |
| Notifications | `Notification`, `NotificationRoutingSetting`, `NotificationDispatchLog` |
| Integrations, import, workflow | `Integration`, `IntegrationSyncJob`, `IntegrationSyncLog`, `ImportMappingProfile`, `ImportJob`, `WorkflowFieldSetting` |
| Boards | `KanbanItem`, `KanbanNote` |
| Stocky assistant | `StockyConversation`, `StockyMessage` |
| Runtime coordination | `BackgroundJobLease` (single-instance background jobs), `DemoSessionLease` (public-demo overlays only) |

Notes:

- Equipment separates the product/model from individually tracked physical units; assignments, transfers and recoveries each have their own history table and also write audit events.
- Users are soft-deleted so historical records keep the original name with a deleted indicator. System-generated events use a System actor rather than a human user.
- Settings that are not relational (backup configuration, SMTP, ticket settings, Stocky, and similar) are stored as named rows in `Integration`.

## Migration history

Migrations are applied in name order. Do not rename directories, reorder them, or edit a migration that has been applied anywhere.

| Group | Migrations |
| --- | --- |
| Baseline | `20260710000000_baseline` |
| Users, audit and notifications | `soft_delete_users`, `add_audit_event_settings`, `notification_routing`, `add_system_audit_actors`, `migrate_legacy_failed_login_actors`, `add_notification_dismissal` |
| Employees and equipment | `employee_line_manager_and_equipment_qr`, `equipment_assignment_operator`, `remove_product_mode`, `add_employee_department`, `equipment_recovery_notes`, `automatic_asset_qr`, `standard_asset_tags`, `equipment_invoice_storage_deletions` |
| Inventory | `inventory_costs`, `license_inventory_modes`, `component_roles`, `correct_component_role_backfill`, `restore_gpu_component_roles`, `accessory_assignment_tickets`, `accessory_product_queries`, `backfill_recovery_ledger`, `maintenance_record_deletion_audit`, `networking_connection_handles` |
| Search, boards and Stocky | `smart_lookup_pagination`, `kanban_notes`, `board_lifecycle`, `stocky_conversations`, `stocky_demo_session_scope` |
| Runtime infrastructure | `background_job_leases`, `inventory_change_index`, `realtime_domain_events`, `demo_session_overlays` |

(Directory names carry a `YYYYMMDDHHMMSS_` prefix; list them with `ls prisma/migrations`.)

## Applying migrations

Production and any shared environment use `migrate deploy`, which applies pending migrations and never generates new ones:

```bash
npx prisma migrate deploy
```

Do not use `prisma migrate dev` or `prisma db push` against production data. The npm script `db:deploy` wraps `prisma migrate deploy`.

The database user needs permission to create tables, indexes and constraints and the `_prisma_migrations` table.

### Docker Compose

A dedicated `migrate` service runs after PostgreSQL is healthy; the `app` service starts only when it completes successfully.

```bash
docker compose -f docker-compose.yml -f docker-compose.build.yml build
docker compose up -d
docker compose logs migrate
docker compose ps
```

The `migrate` container is expected to exit with code 0 after a successful run. Its command is `node node_modules/prisma/build/index.js migrate deploy` (the runtime image has no `npm`).

### Railway

[`railway.json`](../railway.json) runs the same command as a pre-deploy step, so a failed migration blocks activation of the new deployment. Review the pre-deploy logs if a deploy does not go live. See [Railway deployment](deployment/railway.md).

### AWS and other hosts

Use the Compose flow above on a VM, or run the Prisma command from your release pipeline against the target `DATABASE_URL`. When using managed PostgreSQL such as Amazon RDS, point `DATABASE_URL` at the private endpoint (with SSL where required) before the migration runs. See [AWS deployment](deployment/aws.md).

### Fresh installation

1. Create an empty PostgreSQL database.
2. Set `DATABASE_URL`.
3. Run `prisma migrate deploy` (or start the stack as above).
4. Confirm `/api/health/ready` is successful, then complete the [Setup Wizard](setup-wizard.md).

## Verifying status

```bash
npx prisma migrate status
```

A healthy result reports that the database schema is up to date with no failed or pending migrations. You can also inspect the ledger directly:

```sql
SELECT migration_name, started_at, finished_at, rolled_back_at
FROM "_prisma_migrations"
ORDER BY started_at;
```

Any row with `finished_at IS NULL` and no `rolled_back_at` is a failed migration. Do not mark a migration as applied unless you have confirmed every statement and data change completed.

## Upgrading an existing database

1. Record the current application version.
2. Take an encrypted backup and confirm you hold `BACKUP_ENCRYPTION_KEY` (see [Backups](technical-guide.md#5-backups-and-restore)).
3. Rehearse on a staging copy or a restored backup when practical.
4. Deploy the new release; migrations run via the flow above.
5. Check migration status, `/api/health`, sign-in, core inventory workflows and the audit log.

Application rollbacks are not automatically safe after a migration. The dependable rollback boundary is the pre-upgrade backup together with the application version that created it.

### PostgreSQL major versions

Never attach a data directory from an older PostgreSQL major version to PostgreSQL 18. Upgrade with a logical dump and restore, or your managed provider's upgrade process. The bundled Compose volume is mounted at `/var/lib/postgresql`, matching the PostgreSQL 18 image layout.

## If a migration fails

1. Stop the rollout and keep the logs.
2. Do not restart in a loop. Check PostgreSQL availability, credentials, privileges, disk space, locks and connection limits.
3. Identify the failed migration in the logs and in `_prisma_migrations`.
4. If data recovery is needed, restore the pre-migration backup into a separate environment first.
5. Fix the cause. If the migration SQL itself is wrong, ship a new corrective migration rather than editing the old file.
6. Re-run the deploy and re-verify.

Do not delete rows from `_prisma_migrations` to bypass a failure. `prisma migrate resolve` exists for recovery but should be used only after you have verified the actual database state.

## Changing the schema (contributors)

1. Edit `prisma/schema.prisma`.
2. Create a named migration against a development database:

   ```bash
   npx prisma migrate dev --name describe_the_change
   ```

3. Review the generated SQL and its data impact (backfills, locks, destructive changes). Add data-migration SQL to the same migration when needed.
4. Test on an empty database and on a database upgraded from the previous release.
5. Regenerate the client (`npm run db:generate`) and run `npm run typecheck`, `npm run lint` and `npm run build`.
6. Commit the schema and the new migration directory together. Never rewrite migration history that has been released.

## Backup and restore of the database

Backups are produced by the application with `pg_dump` (custom format) and restored with `pg_restore`; encryption, destinations, retention and restore steps are described in the [Technical Guide](technical-guide.md#5-backups-and-restore). Restores replace objects in the target database (`--clean --if-exists`), so restore into a scratch environment first when you only need to inspect data.
