# Local Docker deployment

Run StockIMS on your own machine or server with Docker Compose. This guide covers Windows (Docker Desktop) and Linux (Docker Engine).

For a condensed version see [README-DOCKER.md](../../README-DOCKER.md). For hosted deployments see [Railway](railway.md) and [AWS](aws.md). Before exposing an instance to a network, read [Security](../security.md); for architecture details see the [Technical guide](../technical-guide.md).

## What gets installed

`docker-compose.yml` defines these services:

| Service | Purpose |
| --- | --- |
| `app` | StockIMS (Next.js), published on `STOCKIMS_BIND_ADDRESS:STOCKIMS_PORT` (default `127.0.0.1:3000`) |
| `postgres` | PostgreSQL 18 database |
| `minio` | S3-compatible object storage for uploaded files (default storage driver is `s3`). API on `127.0.0.1:9000`, console on `127.0.0.1:9001` |
| `migrate` | One-time job that runs `prisma migrate deploy`, then exits |

Named volumes: `stockims-postgres-data` (database), `stockims-minio-data` (uploaded files in MinIO), `stockims-files` (`/app/storage`), `stockims-backups` (`/app/backups`).

MinIO is a convenient default, not a requirement. StockIMS speaks the S3 API, so you can point it at AWS S3, Cloudflare R2, Backblaze B2, Wasabi, DigitalOcean Spaces or any compatible service (see [Using a different object store](#using-a-different-object-store)). You can also set `STOCKIMS_STORAGE_DRIVER=local` to store files on the `stockims-files` volume, but the `app` service still depends on `minio` in the stock Compose file, so you must either keep MinIO running or edit the file (see below).

By default only `localhost` can reach the app. For internet-facing use, put an HTTPS reverse proxy in front of it and never expose PostgreSQL.

## Requirements

- 64-bit Windows 10/11 or a 64-bit Linux distribution
- 8 GB RAM recommended, 20 GB free disk for evaluation
- Docker with the Compose v2 plugin (`docker compose`), and administrator/sudo access to install it
- Git

Docker Desktop's licence terms may apply to larger organisations; check Docker's current terms.

## Install Docker

**Windows**

1. From an Administrator PowerShell run `wsl --install` and restart if prompted.
2. Install Docker Desktop for Windows with the WSL 2 (Linux containers) backend, start it, and wait for "Engine running".
3. Verify:

```powershell
docker version
docker compose version
```

**Linux (Ubuntu example)**

Install Docker Engine and the Compose plugin from Docker's official Ubuntu instructions (avoid unofficial or conflicting packages), then:

```bash
sudo systemctl enable --now docker
docker --version
docker compose version
```

## Get the code

```powershell
git clone https://github.com/digitalcentrumro/StockIMS.git
cd StockIMS
```

```bash
git clone https://github.com/digitalcentrumro/StockIMS.git
cd StockIMS
```

## Generate secrets

Every value must be different. Store them in a password manager.

| Variable | Requirement |
| --- | --- |
| `NEXTAUTH_SECRET` | random, at least 32 characters |
| `STOCKIMS_BOOTSTRAP_TOKEN` | random, at least 32 characters (unlocks the [setup wizard](../setup-wizard.md)) |
| `STOCKIMS_INTEGRATION_SECRET` | random, at least 32 characters |
| `STOCKIMS_ENCRYPTION_KEY` | random, at least 32 characters (encrypts MFA secrets) |
| `POSTGRES_PASSWORD` | random; URL-safe (see note below) |
| `MINIO_ROOT_PASSWORD` | random; reuse the same value for `STOCKIMS_STORAGE_SECRET_KEY` |
| `BACKUP_ENCRYPTION_KEY` | exactly 64 hexadecimal characters |

**PowerShell**

```powershell
function New-Secret([int]$Bytes = 48) {
    $buffer = New-Object byte[] $Bytes
    [Security.Cryptography.RandomNumberGenerator]::Fill($buffer)
    [Convert]::ToBase64String($buffer)
}

New-Secret 48   # NEXTAUTH_SECRET
New-Secret 48   # STOCKIMS_BOOTSTRAP_TOKEN
New-Secret 48   # STOCKIMS_INTEGRATION_SECRET
New-Secret 48   # STOCKIMS_ENCRYPTION_KEY
New-Secret 36   # POSTGRES_PASSWORD
New-Secret 36   # MINIO_ROOT_PASSWORD

# BACKUP_ENCRYPTION_KEY (64 hex characters)
$buffer = New-Object byte[] 32
[Security.Cryptography.RandomNumberGenerator]::Fill($buffer)
($buffer | ForEach-Object { $_.ToString('x2') }) -join ''
```

**Linux / macOS**

```bash
openssl rand -base64 48   # NEXTAUTH_SECRET
openssl rand -base64 48   # STOCKIMS_BOOTSTRAP_TOKEN
openssl rand -base64 48   # STOCKIMS_INTEGRATION_SECRET
openssl rand -base64 48   # STOCKIMS_ENCRYPTION_KEY
openssl rand -hex 24      # POSTGRES_PASSWORD (hex avoids URL-escaping issues)
openssl rand -hex 24      # MINIO_ROOT_PASSWORD
openssl rand -hex 32      # BACKUP_ENCRYPTION_KEY
```

> Base64 output can contain `+`, `/` and `=`. That is fine for the secrets above, but `POSTGRES_PASSWORD` is embedded in `DATABASE_URL`: either URL-encode it there or use an alphanumeric/hex password.

## Configure `.env`

```powershell
Copy-Item .env.client.example .env
notepad .env
```

```bash
cp .env.client.example .env
chmod 600 .env
nano .env
```

Replace every `replace-with-*` value. A minimal local configuration:

```dotenv
NEXTAUTH_URL=http://localhost:3000
STOCKIMS_APP_URL=http://localhost:3000
STOCKIMS_PORT=3000
STOCKIMS_BIND_ADDRESS=127.0.0.1

NEXTAUTH_SECRET=<generated>
STOCKIMS_BOOTSTRAP_TOKEN=<generated>
STOCKIMS_INTEGRATION_SECRET=<generated>
STOCKIMS_ENCRYPTION_KEY=<generated>

POSTGRES_DB=stockims
POSTGRES_USER=stockims
POSTGRES_PASSWORD=<database-password>
DATABASE_URL=postgresql://stockims:<same-database-password>@postgres:5432/stockims?schema=public

MINIO_ROOT_USER=stockimsadmin
MINIO_ROOT_PASSWORD=<minio-password>
STOCKIMS_STORAGE_DRIVER=s3
STOCKIMS_STORAGE_ENDPOINT=http://minio:9000
STOCKIMS_STORAGE_BUCKET=stockims
STOCKIMS_STORAGE_ACCESS_KEY=stockimsadmin
STOCKIMS_STORAGE_SECRET_KEY=<same-minio-password>
STOCKIMS_STORAGE_FORCE_PATH_STYLE=true
STOCKIMS_STORAGE_AUTO_CREATE_BUCKET=true

BACKUP_ENCRYPTION_KEY=<64-hex-characters>
ALLOW_UNENCRYPTED_BACKUPS=false
```

Passwords that must match in two places:

- `POSTGRES_PASSWORD` and the password inside `DATABASE_URL`
- `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD` and `STOCKIMS_STORAGE_ACCESS_KEY` / `STOCKIMS_STORAGE_SECRET_KEY`

`docker compose` refuses to start if any required value is unset. Optional settings (Microsoft Entra ID, resource limits, `STOCKIMS_TRUST_PROXY_HEADERS`, `STOCKIMS_BACKUP_TOKEN`, connection pool tuning) are documented inline in `.env.client.example`.

## Build and start

```powershell
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
docker compose ps
```

```bash
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
docker compose ps
```

This builds the image, starts PostgreSQL and MinIO, runs migrations, and starts the app. Expect `postgres` and `app` to become healthy and `migrate` to show as exited successfully (it is a one-time job). The first build takes several minutes.

If something looks wrong:

```bash
docker compose logs --tail 200 app migrate postgres minio
```

## Verify

```powershell
Invoke-WebRequest http://localhost:3000/api/health/ready
```

```bash
curl -fsS http://127.0.0.1:3000/api/health/ready
```

`/api/health/ready` checks database readiness; `/api/health/live` is a liveness probe and `/api/health` reports deeper diagnostics. `scripts/health-check.sh [url] [timeout-seconds]` polls the readiness endpoint until it succeeds.

The MinIO console is at <http://localhost:9001> (sign in with `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD`).

## First run

Open <http://localhost:3000/setup> and follow the [Setup Wizard guide](../setup-wizard.md). You will need `STOCKIMS_BOOTSTRAP_TOKEN` from `.env`.

After setup, complete these checks:

1. Open **Manage > Backups**, confirm the destination, create one encrypted backup and confirm verification succeeds.
2. Add offices and review the predefined equipment categories.
3. Review roles and create individual user accounts rather than sharing logins.
4. Import a small sanitised sample before any bulk import, then check counts, serial/IMEI values, assignments, licences and history.
5. Configure and test notification channels.
6. If you want Microsoft Entra SSO, follow **Manage > Integrations > Azure SSO > Instructions** (credentials are set through environment variables, then restart the app).

## Day-to-day operations

```bash
docker compose stop              # stop, keep everything
docker compose start
docker compose ps
docker compose logs --tail 200 app
```

`docker compose down` removes containers but keeps named volumes. **Never run `docker compose down -v` unless you intend to erase the database, uploaded files and backups.**

### Backups

Encrypted backups are written to the `stockims-backups` volume (`/app/backups`) by default and require `BACKUP_ENCRYPTION_KEY`. Keep that key somewhere separate from the backups: losing it makes them unreadable, and leaking it removes the protection. Copy backups off the host regularly; a backup that lives only on the same disk is not a recovery plan. Restore at least once in a test environment before relying on it.

### Upgrading

1. Create and verify a backup, and keep a copy of `.env`.
2. Read the release notes.
3. Update and rebuild:

   ```bash
   git pull
   docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
   ```

   The `migrate` service applies new database migrations before the app starts.
4. Check `docker compose ps` and `/api/health/ready`, then smoke-test sign-in, an upload and a backup.

## Using a different object store

To use AWS S3, Cloudflare R2 or another provider instead of MinIO, set in `.env`:

```dotenv
STOCKIMS_STORAGE_DRIVER=s3
STOCKIMS_STORAGE_ENDPOINT=https://your-provider-endpoint
STOCKIMS_STORAGE_REGION=your-region
STOCKIMS_STORAGE_BUCKET=your-bucket
STOCKIMS_STORAGE_ACCESS_KEY=your-access-key
STOCKIMS_STORAGE_SECRET_KEY=your-secret-key
STOCKIMS_STORAGE_FORCE_PATH_STYLE=false
STOCKIMS_STORAGE_AUTO_CREATE_BUCKET=false
```

Some providers need `STOCKIMS_STORAGE_FORCE_PATH_STYLE=true`; follow their S3-compatibility notes. Then edit `docker-compose.yml` to remove the `minio` service, its `stockims-minio-data` volume, and the `minio` entry under `app.depends_on`. The Compose file still requires `MINIO_ROOT_USER`/`MINIO_ROOT_PASSWORD` only while the `minio` service exists. See [AWS](aws.md) for an S3-based deployment.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| `Set ... in .env` error from Compose | A required variable is empty or missing. Compare with `.env.client.example`. |
| `migrate` exits non-zero | `docker compose logs migrate`. Usually `DATABASE_URL` does not match `POSTGRES_*`, or the password needs URL-encoding. |
| `app` stays unhealthy | `docker compose logs app`. Check required secrets and that `/api/health/ready` can reach PostgreSQL. |
| Uploads fail or disappear | MinIO must be running and the storage keys must match the MinIO root credentials. Never `down -v`. |
| Port already in use | Change `STOCKIMS_PORT` (and `NEXTAUTH_URL`/`STOCKIMS_APP_URL` to match). |
| Setup token rejected | See [Setup Wizard troubleshooting](../setup-wizard.md#troubleshooting). |

## Security notes

- Keep `STOCKIMS_BIND_ADDRESS=127.0.0.1` unless you have configured the network and a reverse proxy. Docker-published ports can bypass some host-firewall rules.
- Set `STOCKIMS_TRUST_PROXY_HEADERS=true` only behind a trusted proxy that overwrites forwarding headers.
- Keep `.env` private (`chmod 600` on Linux) and never commit it.
- See [Security](../security.md) for the full hardening checklist.
