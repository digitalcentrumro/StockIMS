# StockIMS Technical Guide

Reference for people who deploy, configure and operate StockIMS: architecture, configuration, storage, backups, health checks, background jobs, upgrades and troubleshooting.

Related documents:

- [README.md](../README.md): project overview and quick start
- [README-DOCKER.md](../README-DOCKER.md): step-by-step Docker Desktop start
- [Local Docker deployment](deployment/local-docker.md)
- [Railway deployment](deployment/railway.md)
- [AWS deployment](deployment/aws.md)
- [Security](security.md)
- [Setup Wizard](setup-wizard.md)
- [Database schema and migrations](database.md)

StockIMS is an IT inventory and lifecycle application: employees, offices, equipment (products and physical units), accessories, consumables, components, software licenses, networking equipment, QR identification, assignments, transfers, recovery, onboarding/offboarding, import/export, boards, notifications, audit history, backups, and the Stocky assistant. It is not a live network-monitoring or endpoint-detection product; networking records are inventory data.

## 1. Architecture and stack

| Layer | Technology |
| --- | --- |
| Application | Next.js 15 (App Router) with React 18, TypeScript |
| Authentication | NextAuth v4: local credentials, optional MFA, optional Microsoft Entra ID |
| Database access | Prisma 5 (`@prisma/client`), PostgreSQL only |
| Database | PostgreSQL 18 (the version used by the Docker Compose stack) |
| Object storage | S3-compatible via `@aws-sdk/client-s3` (MinIO, AWS S3, Railway Bucket, R2, B2, Wasabi, Spaces, ...), or a local directory |
| Runtime image | `node:20-alpine`, non-root user, Next.js `standalone` output |
| Backup tooling | `pg_dump` / `pg_restore` (PostgreSQL 18 client binaries copied into the image) |

Authorization (roles, permissions, office scope) is enforced server-side in the API routes.

### Runtime components

```text
 Browser ──HTTPS──> [reverse proxy / platform ingress] ──> app (Next.js, :3000)
                                                            ├── PostgreSQL (private)
                                                            ├── Object storage (S3 API, or local dir)
                                                            └── Backups (local dir or S3 prefix)
```

The default `docker-compose.yml` starts:

| Service | Purpose |
| --- | --- |
| `postgres` | PostgreSQL 18 (`postgres:18-alpine`), data in the `stockims-postgres-data` volume |
| `minio` | S3-compatible object storage, data in `stockims-minio-data`; API on `:9000`, console on `:9001`, both bound to `127.0.0.1` by default |
| `migrate` | One-shot job running `prisma migrate deploy`; exits after success |
| `app` | The StockIMS web application on port 3000 (bound to `127.0.0.1` by default) |

The app starts only after PostgreSQL is healthy and `migrate` has completed successfully. Additional volumes: `stockims-files` (`/app/storage`) and `stockims-backups` (`/app/backups`).

The container entry point is `node scripts/start-stockims.mjs`, which launches `.next/standalone/server.js` and forwards `SIGINT`/`SIGTERM`. The runtime image does not contain `npm`; the migration job calls the Prisma CLI directly (`node node_modules/prisma/build/index.js migrate deploy`).

### Startup sequence

On the Node.js runtime, `instrumentation.ts` runs once per process:

1. `validateEnvironmentVariables()` (`lib/env-validation.ts`) checks required variables and refuses to start on errors.
2. `initializeStorage()` (`lib/config/storage.ts`) blocks startup until storage is ready (see [Storage](#4-storage)).
3. Background services are started asynchronously (see [Background jobs](#7-background-jobs)).

## 2. Requirements

- 64-bit Windows or Linux host with Docker Desktop, or Docker Engine plus the Compose plugin.
- Suggested starting size: 2 vCPU, 4 GB RAM, 40 GB disk, plus room for PostgreSQL, uploads, and retained backups. Measure CPU, memory, DB connections, storage growth, latency and backup duration, then scale.
- For network or production access, put an HTTPS reverse proxy (or your platform's ingress) in front of the app.
- For cloud deployments: a PostgreSQL service and durable S3-compatible object storage. Container filesystems are ephemeral and must not hold uploads or backups.

## 3. Configuration reference

Start from [`.env.client.example`](../.env.client.example) (Docker Compose), [`.env.railway.example`](../.env.railway.example) or [`.env.aws.example`](../.env.aws.example). Never commit a populated `.env`.

### Required secrets

Generate each value independently, for example `openssl rand -hex 32`.

| Variable | Notes |
| --- | --- |
| `NEXTAUTH_SECRET` | Session signing secret, at least 32 characters. Also the fallback for CSRF and setup-session secrets. |
| `STOCKIMS_BOOTSTRAP_TOKEN` | Authorizes the first-run [Setup Wizard](setup-wizard.md). At least 32 characters. |
| `STOCKIMS_INTEGRATION_SECRET` | Encrypts stored integration credentials. At least 32 characters. |
| `STOCKIMS_ENCRYPTION_KEY` | Separate key for sensitive data such as MFA secrets, at least 32 characters when set. Required by `docker-compose.yml`. |
| `DATABASE_URL` | `postgresql://` or `postgres://` connection string. |

Startup validation fails if `NEXTAUTH_SECRET`, `STOCKIMS_BOOTSTRAP_TOKEN` and `STOCKIMS_INTEGRATION_SECRET` are missing, shorter than 32 characters, still contain a placeholder such as `replace-with-...`, or are not distinct from each other. `NEXTAUTH_URL` and `STOCKIMS_APP_URL` must be absolute URLs and must use HTTPS in production unless they point at loopback.

Rotating an encryption key requires re-protecting data that was encrypted with the previous key; plan it before you do it.

### Application and network

| Variable | Default (Compose) | Notes |
| --- | --- | --- |
| `NEXTAUTH_URL` | `http://localhost:3000` | Final public origin. |
| `STOCKIMS_APP_URL` | `http://localhost:3000` | Origin used in generated links. |
| `STOCKIMS_PORT` / `STOCKIMS_BIND_ADDRESS` | `3000` / `127.0.0.1` | Host port mapping in Compose. |
| `STOCKIMS_TRUST_PROXY_HEADERS` | `false` | Set `true` only behind a trusted proxy that overwrites forwarded headers. |
| `STOCKIMS_VERSION` | `1.0.0` | Reported by the health endpoints. |
| `STOCKIMS_IMAGE` | `stockims/stockims-app:local` | Image name used by `app` and `migrate`. |

### Database

| Variable | Default | Notes |
| --- | --- | --- |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | `stockims`, `stockims`, required | Used by the bundled `postgres` service. `POSTGRES_PASSWORD` must match the password inside `DATABASE_URL`. |
| `STOCKIMS_DATABASE_CONNECTION_LIMIT` | `3` | Prisma pool size per instance. |
| `STOCKIMS_DATABASE_POOL_TIMEOUT` | `30` | Seconds to wait for a pooled connection. |

### Storage and backups

| Variable | Default (Compose) | Notes |
| --- | --- | --- |
| `STOCKIMS_STORAGE_DRIVER` | `s3` | `s3` or `local`. If unset in the code, the driver is `local`. |
| `STOCKIMS_STORAGE_LOCAL_PATH` | `/app/storage` | Used by the `local` driver. |
| `STOCKIMS_STORAGE_ENDPOINT` | `http://minio:9000` | Leave empty for native AWS S3. |
| `STOCKIMS_STORAGE_REGION` | `us-east-1` | |
| `STOCKIMS_STORAGE_BUCKET` | `stockims` | Required when the driver is `s3`. |
| `STOCKIMS_STORAGE_ACCESS_KEY` / `STOCKIMS_STORAGE_SECRET_KEY` | required in Compose | Leave empty on AWS to use an IAM role. Optional `STOCKIMS_STORAGE_SESSION_TOKEN`. |
| `STOCKIMS_STORAGE_FORCE_PATH_STYLE` | `true` | Defaults to `true` when an endpoint is set. Use `false` for AWS S3 and Railway Bucket. |
| `STOCKIMS_STORAGE_AUTO_CREATE_BUCKET` | `true` | Code default is `false`. Set `false` for managed providers. |
| `STOCKIMS_BACKUP_LOCAL_PATH` | `/app/backups` | Root for local backups. |
| `BACKUP_ENCRYPTION_KEY` | required in Compose | Exactly 64 hexadecimal characters (`openssl rand -hex 32`). |
| `ALLOW_UNENCRYPTED_BACKUPS` | `false` | Leave `false`. Without a key and without this flag, backup creation fails. |
| `STOCKIMS_BACKUP_TOKEN` | empty | At least 32 characters when set. Enables the external backup trigger (see [Backups](#5-backups-and-restore)). |

The storage layer also accepts provider aliases (for example `AWS_S3_BUCKET`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `RAILWAY_BUCKET_NAME`, `S3_ENDPOINT`, `MINIO_ROOT_USER`); the `STOCKIMS_STORAGE_*` names take precedence. See `lib/config/storage.ts` for the full list.

### Optional integrations

| Variable | Notes |
| --- | --- |
| `AZURE_AD_CLIENT_ID`, `AZURE_AD_CLIENT_SECRET`, `AZURE_AD_TENANT_ID` | Microsoft Entra ID sign-in. Set all three or none. |
| `AZURE_AD_ALLOW_JIT_PROVISIONING`, `AZURE_AD_ALLOW_ACCOUNT_LINKING` | Both `false` in the examples. Restrict access via assignment on the Entra Enterprise Application. |
| `STOCKIMS_SMTP_HOST`, `STOCKIMS_EMAIL_FROM`, `STOCKIMS_SMTP_PORT` (587), `STOCKIMS_SMTP_SECURE`, `STOCKIMS_SMTP_USERNAME`, `STOCKIMS_SMTP_PASSWORD`, `STOCKIMS_EMAIL_REPLY_TO` | Environment fallback for email. SMTP saved in the application takes precedence. Not listed in the example files. |
| `STOCKIMS_STOCKY_API_KEY`, `STOCKIMS_STOCKY_PROVIDER` (`openai`, `openrouter`, `opencode`, `custom`), `STOCKIMS_STOCKY_BASE_URL`, `STOCKIMS_STOCKY_MODEL` | Environment configuration for the Stocky assistant. |
| `STOCKIMS_SETUP_SESSION_SECRET`, `CSRF_SECRET` | Optional; both fall back to `NEXTAUTH_SECRET`. |
| `STOCKIMS_DEMO_MODE`, `STOCKIMS_DEMO_SESSION_OVERLAY` | Public-demo features. Keep `false` for real deployments (Compose pins them to `false`). |

Slack, Teams, Intune, Jamf and similar integrations are configured inside the application; their credentials are encrypted with `STOCKIMS_INTEGRATION_SECRET`.

### Resource limits

Compose reads `POSTGRES_MEMORY_LIMIT`, `POSTGRES_CPU_LIMIT`, `MIGRATE_*`, `MINIO_*` and `STOCKIMS_MEMORY_LIMIT` / `STOCKIMS_CPU_LIMIT` (defaults 1g/1.0 for supporting services, 2g/2.0 for the app). The app container runs with `cap_drop: ALL` and `no-new-privileges`.

## 4. Storage

Uploaded documents (employee documents, equipment invoices, maintenance attachments) and, optionally, backups live in object storage.

- **S3 driver (default in Compose):** MinIO bundled in Compose, or any S3-compatible service. At startup the app issues `HeadBucket`, retrying up to 30 times at 2-second intervals for transient errors. If the bucket is missing it creates it only when `STOCKIMS_STORAGE_AUTO_CREATE_BUCKET=true`; otherwise it fails with an explicit message.
- **Local driver:** files are written under `STOCKIMS_STORAGE_LOCAL_PATH`, which must be a persistent volume.
- MinIO is a convenience, not a requirement. To move to another provider, change the `STOCKIMS_STORAGE_*` variables, set `STOCKIMS_STORAGE_AUTO_CREATE_BUCKET=false`, copy the existing objects, and remove the `minio` service from your Compose file if you no longer need it.
- Keep object storage private; do not expose MinIO ports beyond what you need (`MINIO_BIND_ADDRESS` defaults to `127.0.0.1`).

## 5. Backups and restore

### How backups work

- `lib/backup.ts` runs `pg_dump --format=custom --no-owner --no-privileges` and encrypts its output with AES-256-GCM using `BACKUP_ENCRYPTION_KEY` as it streams to disk, so no plaintext dump file is ever created. Files are named `backup_<timestamp>_<uuid>.dump.enc` (`.dump` when unencrypted).
- Destination is chosen in the application's backup settings: a local directory (inside `STOCKIMS_BACKUP_LOCAL_PATH`) or the `stockims/backups/` prefix in the configured S3-compatible bucket.
- Retention (1 to 365 days, default 30) is applied after each scheduled backup; older `backup_*` files are deleted.
- Backup operations are serialized inside a process, and a failed scheduled backup raises a `backup_failed` notification.
- Manual backup, listing, download, verification and restore are available from the application's backup page (`/manage/backups`) and the `/api/backup/*` routes.

Trigger modes (set in the application's backup settings; the default is `manual_only`):

| Mode | Behavior |
| --- | --- |
| `app_scheduler` | The app runs backups on an interval of the configured number of hours. |
| `external_scheduler` | Your scheduler calls `POST /api/backup/external` with header `x-stockims-backup-token: <STOCKIMS_BACKUP_TOKEN>`. Returns 503 if no token is configured, 401 on a wrong token, 409 if this mode is not enabled. |
| `manual_only` | Backups only run when an administrator starts one. |

External trigger example:

```bash
curl -fsS -X POST https://stockims.example.com/api/backup/external \
  -H "x-stockims-backup-token: $STOCKIMS_BACKUP_TOKEN"
```

For ad-hoc backups use the application's backup page or the external trigger. The runtime image does not include `npm`; `npm run backup:create` is a development-checkout script only.

### Backup policy recommendations

- Keep encryption enabled and store the key separately from the backups. Without the key a backup cannot be restored.
- Store backups outside the app container; keep an additional off-host copy for anything critical.
- Monitor backup success, notification delivery, and storage capacity.
- A backup you have never restored is unproven. Run restore drills against a copy, record the backup file name and the time to recover, and never test against your only production database without a rollback plan.

### Restore

Restores decrypt and authenticate the backup in memory, then stream it to `pg_restore --clean --if-exists --no-owner --no-privileges` without writing a plaintext file. The app disconnects Prisma before restoring and should be restarted afterwards. The restore flow can take a safety backup first.

1. Take a fresh backup (or confirm one exists) and confirm you have `BACKUP_ENCRYPTION_KEY`.
2. Restore from the application's backup page, or into a new environment configured with the same key.
3. Restart the app: `docker compose restart app`.
4. Check `/api/health`, sign in, and verify data and uploaded documents.

Backups contain the database only. Uploaded files live in object storage and need their own copy or replication (bucket versioning, `mc mirror`, provider backup).

## 6. Health checks

| Endpoint | Purpose | Notes |
| --- | --- | --- |
| `GET /api/health/live` | Liveness | No dependencies; returns `{"status":"alive"}`. |
| `GET /api/health/ready` | Readiness | Runs `SELECT 1` with a 4-second timeout. 200 when ready, 503 otherwise. Used by the Docker `HEALTHCHECK` in Compose and by Railway (`healthcheckPath`). |
| `GET /api/health` | Deep diagnostics | Database, storage and setup state. Status `ok`, `degraded` or `error`; 503 only on `error`. Anonymous callers get a minimal body; signed-in users also get backup and storage-usage details (cached for 2 minutes). An incomplete Setup Wizard reports `degraded`. |

`scripts/health-check.sh [url] [timeout_seconds]` polls the readiness endpoint (default `http://localhost:3000/api/health/ready`, 180 seconds):

```bash
bash scripts/health-check.sh http://localhost:3000/api/health/ready 120
```

Also monitor HTTP errors, container restarts, PostgreSQL connections and disk growth, object-storage access, backup results, authentication failures, and integration errors. "System uptime" in the application reflects the current process lifetime and resets on restart.

## 7. Background jobs

Started from `instrumentation-node.ts` after storage is ready:

| Job | Interval | Lease key |
| --- | --- | --- |
| Automatic backups (only in `app_scheduler` mode) | Configured number of hours | `scheduled-backup`, `backup-cleanup` |
| Notification health monitor | 5 minutes | `notification-health-monitor` |
| Notification event scan (license/equipment lifecycle, thresholds, ...) | 60 minutes | `notification-event-scan` |
| Board auto-archive of completed items | 60 minutes | `board-auto-archive` |

Jobs take a database lease (`background_job_leases` table, `lib/server/background-job-lease.ts`), so with multiple replicas only one instance runs each job at a time. In session-isolated demo mode the notification and board monitors are disabled.

## 8. Operations

Common commands (run from the repository folder; with Compose, build the image first because `pull_policy: never` is set):

```bash
# Build the image and start the stack
docker compose -f docker-compose.yml -f docker-compose.build.yml build
docker compose up -d

# Status, logs, migration output
docker compose ps
docker compose logs -f app
docker compose logs migrate

# Stop (keeps volumes)
docker compose down
```

Deployment flow for any platform:

1. Generate all secrets and set the environment variables.
2. Provide PostgreSQL 18 and object storage.
3. Build and start the image. Migrations run first: Compose uses the `migrate` service, Railway uses `preDeployCommand` from `railway.json`.
4. Confirm `GET /api/health/ready` returns 200.
5. Open `/setup`, enter `STOCKIMS_BOOTSTRAP_TOKEN` and create the first Owner (see [Setup Wizard](setup-wizard.md)). No account or password is predefined.
6. Create named accounts and roles, enable MFA for privileged users, configure the backup destination, and run a test backup and restore.

Platform specifics: [Local Docker](deployment/local-docker.md), [Railway](deployment/railway.md), [AWS](deployment/aws.md). Hardening guidance is in [Security](security.md).

Ownership checklist for production: hosting, DNS and TLS certificates, cloud IAM, database, object storage, secrets and key custody, identity provider, email delivery (SPF/DKIM), backups and restore drills, monitoring, retention, updates, and incident handling. Record a responsible person or team for each.

## 9. Upgrades

1. Read the release notes and any dependency or migration changes.
2. Take an encrypted backup, confirm you hold the key, and keep the previous image or source revision for rollback.
3. Rehearse against a staging copy when practical.
4. Pull the new source, rebuild the image, and redeploy. Migrations are applied with `prisma migrate deploy` before the app takes traffic (see [database.md](database.md)).
5. Verify `/api/health`, sign-in, key workflows, uploads, exports, integrations and the audit log.

Database migrations can include changes that older application code cannot read. The reliable rollback boundary is the pre-upgrade backup together with the application version that produced it.

PostgreSQL major-version upgrades are separate: never mount a data directory created by an older major version in PostgreSQL 18. Use a logical dump/restore or your provider's managed upgrade. Note that the Compose volume mounts at `/var/lib/postgresql`, the layout used by PostgreSQL 18 images.

Development checks used by the project scripts: `npm run typecheck`, `npm run lint`, `npm run build`.

## 10. Troubleshooting

Work through this order:

1. Are the `app` and `postgres` services running? `docker compose ps`.
2. `GET /api/health/ready`, then `/api/health` for storage and setup detail; read `docker compose logs app`.
3. Are `DATABASE_URL`, the public URLs and all secrets present? Startup validation errors are printed in the app log and stop the process.
4. Did migrations finish? `docker compose logs migrate`.
5. Storage credentials, endpoint, region and bucket.
6. Reverse proxy forwarding headers and TLS.
7. Reproduce with a non-privileged test account and record the time. Do not paste passwords, tokens, connection strings or exports into support channels.

| Symptom | Likely cause |
| --- | --- |
| App exits at startup with "Environment validation failed" | Missing, short, duplicated or placeholder secret; non-HTTPS public URL in production |
| `docker compose` refuses to start: "Set X in .env" | A `:?` required variable is empty (`POSTGRES_PASSWORD`, `DATABASE_URL`, `NEXTAUTH_SECRET`, `STOCKIMS_BOOTSTRAP_TOKEN`, `STOCKIMS_INTEGRATION_SECRET`, `STOCKIMS_ENCRYPTION_KEY`, `STOCKIMS_STORAGE_ACCESS_KEY`, `STOCKIMS_STORAGE_SECRET_KEY`, `BACKUP_ENCRYPTION_KEY`, `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`) |
| `migrate` fails with authentication error | `POSTGRES_PASSWORD` differs from the password in `DATABASE_URL`, or the volume was initialized earlier with another password |
| Bucket does not exist / storage init fails | Wrong endpoint, credentials or region; bucket missing and auto-create is off |
| Uploads vanish after redeploy | Local storage without a persistent volume |
| Backup fails: "BACKUP_ENCRYPTION_KEY is required" | Key unset or not 64 hex characters |
| Backup or restore: `pg_dump` not found | Running outside the provided image |
| Sign-in loops or redirects to the wrong host | `NEXTAUTH_URL` / `STOCKIMS_APP_URL` do not match the public origin, or proxy headers not forwarded |
| Entra sign-in fails | Redirect URI mismatch, partial `AZURE_AD_*` set |
| Email not delivered | Blocked SMTP port, wrong credentials, missing SPF/DKIM |
| Setup page unavailable or token rejected | Wrong `STOCKIMS_BOOTSTRAP_TOKEN`; see [Setup Wizard](setup-wizard.md) |
