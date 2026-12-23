# Deploy StockIMS on Railway

This guide deploys StockIMS from your own GitHub fork or clone to [Railway](https://railway.com) using one web service, a Railway PostgreSQL database, and a private Railway Bucket for file storage.

Related docs: [README-DOCKER.md](../../README-DOCKER.md) · [Local Docker](local-docker.md) · [AWS](aws.md) · [Security](../security.md) · [Technical guide](../technical-guide.md) · [Setup wizard](../setup-wizard.md)

## How the deployment works

`railway.json` in the repository root configures everything Railway needs:

| Setting | Value |
| --- | --- |
| Builder | `DOCKERFILE` (root `Dockerfile`) |
| Pre-deploy command | `node node_modules/prisma/build/index.js migrate deploy` |
| Healthcheck path | `/api/health/ready` (timeout 900 s) |
| Restart policy | `ON_FAILURE`, max 10 retries |

The container starts with `node scripts/start-stockims.mjs`, which runs the Next.js standalone server. It listens on the `PORT` that Railway injects (the image defaults to `3000`). On startup the app validates its environment and waits for the storage bucket to be reachable.

`/api/health/ready` returns `200` only when the database answers. The richer `/api/health` endpoint also reports storage and setup state.

## Prerequisites

- A Railway account.
- A GitHub fork or clone of <https://github.com/digitalcentrumro/StockIMS> (private or public).
- `openssl` (or any secure generator) to create secrets.

Generate separate values. The first three must be distinct from one another and at least 32 characters:

```bash
openssl rand -base64 48   # NEXTAUTH_SECRET
openssl rand -base64 48   # STOCKIMS_BOOTSTRAP_TOKEN
openssl rand -base64 48   # STOCKIMS_INTEGRATION_SECRET
openssl rand -base64 48   # STOCKIMS_ENCRYPTION_KEY (min 32 chars)
openssl rand -hex 32      # BACKUP_ENCRYPTION_KEY (exactly 64 hex characters)
openssl rand -base64 48   # STOCKIMS_BACKUP_TOKEN (optional, min 32 chars)
```

Store them in a password manager. Never commit them. Values containing `replace-with`, `change-me`, or similar placeholder text are rejected at startup.

## 1. Create the Railway project

1. In Railway, choose **New Project > Empty Project**.
2. Add **PostgreSQL** (**Create > Database > PostgreSQL**) and wait for it to deploy. PostgreSQL 18 is recommended: the image ships `pg_dump`/`pg_restore` 18 for backups. Use a fresh, empty database; do not attach an older-version data volume to a newer major version.
3. In the PostgreSQL service's **Settings > Networking**, remove any public TCP proxy. The app connects over Railway's private network.
4. Add a **Bucket** (**Create > Bucket**) and keep it private.
5. Add an **Empty Service** for the app. Set its variables (next step) before connecting GitHub so the first deploy does not fail on missing secrets.

## 2. Configure variables

In the app service, open **Variables > Raw Editor**. Adjust the reference prefixes (`Postgres`, `Bucket`) if your services are named differently.

```dotenv
NODE_ENV=production

NEXTAUTH_URL=https://${{RAILWAY_PUBLIC_DOMAIN}}
STOCKIMS_APP_URL=https://${{RAILWAY_PUBLIC_DOMAIN}}
STOCKIMS_TRUST_PROXY_HEADERS=true

NEXTAUTH_SECRET=<generated>
STOCKIMS_BOOTSTRAP_TOKEN=<generated>
STOCKIMS_INTEGRATION_SECRET=<generated>
STOCKIMS_ENCRYPTION_KEY=<generated>

DATABASE_URL=${{Postgres.DATABASE_URL}}
STOCKIMS_DATABASE_CONNECTION_LIMIT=3
STOCKIMS_DATABASE_POOL_TIMEOUT=30

STOCKIMS_STORAGE_DRIVER=s3
STOCKIMS_STORAGE_ENDPOINT=${{Bucket.ENDPOINT}}
STOCKIMS_STORAGE_REGION=${{Bucket.REGION}}
STOCKIMS_STORAGE_BUCKET=${{Bucket.BUCKET}}
STOCKIMS_STORAGE_ACCESS_KEY=${{Bucket.ACCESS_KEY_ID}}
STOCKIMS_STORAGE_SECRET_KEY=${{Bucket.SECRET_ACCESS_KEY}}
STOCKIMS_STORAGE_FORCE_PATH_STYLE=false

BACKUP_ENCRYPTION_KEY=<generated 64-hex>
ALLOW_UNENCRYPTED_BACKUPS=false
STOCKIMS_BACKUP_TOKEN=<generated, optional>
```

This mirrors [`.env.railway.example`](../../.env.railway.example). Notes:

- **Do not set `PORT`.** Railway injects it and the server listens on it. `STOCKIMS_PORT` and `STOCKIMS_BIND_ADDRESS` only affect the Docker Compose files and are not needed here.
- **`STOCKIMS_TRUST_PROXY_HEADERS=true`** is appropriate because Railway's edge proxy sets the forwarding headers. Only enable it behind a trusted proxy.
- **`STOCKIMS_ENCRYPTION_KEY`** is used for MFA secrets (it falls back to `NEXTAUTH_SECRET` if unset). The Compose files require it; set it explicitly and keep it stable, because rotating it invalidates enrolled MFA secrets.
- **`STOCKIMS_DATABASE_CONNECTION_LIMIT=3`** suits small database plans. Raise it only after checking connection capacity.
- Prefer Railway variable references (`${{...}}`) over copying credentials by hand.
- **Bucket variable names** (`ENDPOINT`, `REGION`, `BUCKET`, `ACCESS_KEY_ID`, `SECRET_ACCESS_KEY`) come from the example file; confirm them in your Bucket's **Credentials** tab. If your bucket exposes different names, copy the values into the `STOCKIMS_STORAGE_*` variables directly.
- The storage layer also accepts aliases (first match wins): bucket `STOCKIMS_STORAGE_BUCKET`, `RAILWAY_BUCKET_NAME`, `BUCKET`, `AWS_S3_BUCKET`, `S3_BUCKET`, `MINIO_BUCKET`; region `STOCKIMS_STORAGE_REGION`, `REGION`, `AWS_REGION`, `S3_REGION`, `MINIO_REGION` (default `us-east-1`); endpoint `STOCKIMS_STORAGE_ENDPOINT`, `RAILWAY_BUCKET_ENDPOINT`, `AWS_S3_ENDPOINT`, `AWS_ENDPOINT_URL_S3`, `S3_ENDPOINT`, `MINIO_ENDPOINT`; plus `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY` style key aliases.
- `FORCE_PATH_STYLE` defaults to `true` when an endpoint is set, so the explicit `false` above selects virtual-hosted-style addressing. If the bucket returns addressing or signature errors, try `true`.
- **`STOCKIMS_STORAGE_AUTO_CREATE_BUCKET`** defaults to `false`. Railway Buckets already exist, so leave it unset. If the bucket is missing the app fails at startup with an explicit message.

## 3. Connect GitHub and deploy

1. In the app service, open **Settings > Source** and connect your fork/clone and branch (for example `main`).
2. Railway detects `railway.json`, builds with the Dockerfile, runs the Prisma migration as the pre-deploy step, then starts the container and polls `/api/health/ready`.
3. Wait for the deployment to reach **Success**. If it fails, check **Deploy Logs**. Common causes are a missing or placeholder variable, a wrong database reference, or an incomplete bucket credential.
4. Under **Settings > Networking**, choose **Generate Domain**. Do not force a port.
5. Verify:

```bash
curl -fsS https://YOUR-DOMAIN/api/health/ready
curl -fsS https://YOUR-DOMAIN/api/health
```

`/api/health` is expected to report `degraded` until the setup wizard is complete. Signed-out callers get status only; signed-in users get extra detail.

### Custom domain

Add the domain in Railway, create the DNS record Railway displays, and wait for the certificate. Then set `NEXTAUTH_URL` and `STOCKIMS_APP_URL` to the exact final HTTPS origin (no trailing path), redeploy, and test sign-in and sign-out. Production requires HTTPS for both URLs.

## 4. Run the setup wizard

Open `https://YOUR-DOMAIN/setup` and unlock it with `STOCKIMS_BOOTSTRAP_TOKEN` (this is not the owner password). The wizard creates the first owner, branding, ticketing, backup, and role configuration. See the [setup wizard guide](../setup-wizard.md) for each step.

For backups, choose the **S3-compatible bucket** destination to reuse the Railway Bucket. Credentials stay in Railway variables. Backups are encrypted with `BACKUP_ENCRYPTION_KEY`.

## 5. Verify the deployment

1. **Manage > Backups**: confirm storage is reachable, create an encrypted backup, and verify it.
2. Upload and download a small non-sensitive document to confirm bucket access.
3. Create a test office, user, employee, and equipment record, and confirm the audit log.
4. Configure SMTP, Slack, or Teams one at a time and use each integration's test action.

## Optional: Microsoft Entra ID sign-in

```dotenv
AZURE_AD_CLIENT_ID=<application-client-id>
AZURE_AD_TENANT_ID=<directory-tenant-id>
AZURE_AD_CLIENT_SECRET=<client-secret VALUE, not the secret ID>
AZURE_AD_ALLOW_JIT_PROVISIONING=false
AZURE_AD_ALLOW_ACCOUNT_LINKING=false
```

All three `AZURE_AD_*` identifiers must be set together or the app refuses to start. Register this Web redirect URI exactly:

```text
https://YOUR-DOMAIN/api/auth/callback/azure-ad
```

Just-in-time provisioning is **enabled whenever `AZURE_AD_ALLOW_JIT_PROVISIONING` is anything other than `false`**. The example file sets it to `false` (users must be created in StockIMS first). If you enable it, restrict access with the Entra enterprise application's "Assignment required" setting. Changing authentication variables requires a redeploy. See [Security](../security.md).

## Operations

- **Updates:** sync your fork with upstream, take and verify a backup, then push. Railway rebuilds, runs migrations, and health-checks before switching traffic.
- **Backups:** keep a copy outside Railway. To replace PostgreSQL, take a logical backup, restore into a fresh service, and re-point `DATABASE_URL` (references to deleted services disappear).
- **Scaling:** scheduled jobs (backups, notifications) use a database-backed lease, so they run on only one instance even with multiple replicas. A single replica is still the simplest starting point.
- Keep PostgreSQL private and the bucket non-public.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| Startup fails with `Environment validation failed` | A required secret is missing, under 32 characters, a placeholder, duplicated across the three primary secrets, or `NEXTAUTH_URL`/`STOCKIMS_APP_URL` is not HTTPS. |
| Pre-deploy fails | `DATABASE_URL` reference is wrong or the database is not yet running. |
| Healthcheck times out | Check runtime logs; confirm `PORT` is not overridden and the database is reachable. |
| `Object storage bucket "..." does not exist` | Wrong bucket name, or create it manually (or set `STOCKIMS_STORAGE_AUTO_CREATE_BUCKET=true` if the credentials may create buckets). |
| `Object storage initialization failed` | Check endpoint, region, credentials, and path style. |
| Redirect loop after login | `NEXTAUTH_URL` and `STOCKIMS_APP_URL` must equal the exact public HTTPS origin. |
| `OAuthCallback invalid_client` | `AZURE_AD_CLIENT_SECRET` must be the secret value, not its ID. |
| Microsoft `AccessDenied` | JIT provisioning is off and the user does not exist in StockIMS. |

Further reading: [Railway: config as code](https://docs.railway.com/reference/config-as-code), [Railway: healthchecks](https://docs.railway.com/reference/healthchecks).
