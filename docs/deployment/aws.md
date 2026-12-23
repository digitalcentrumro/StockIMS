# Deploy StockIMS on AWS

This guide runs StockIMS on a single Ubuntu EC2 instance with Docker, built from your own clone of <https://github.com/digitalcentrumro/StockIMS>, fronted by HTTPS. It then describes optional upgrades to managed RDS PostgreSQL and native S3 storage.

Related docs: [README-DOCKER.md](../../README-DOCKER.md) · [Local Docker](local-docker.md) · [Railway](railway.md) · [Security](../security.md) · [Technical guide](../technical-guide.md) · [Setup wizard](../setup-wizard.md)

## Architecture

- One EC2 Ubuntu LTS instance with an encrypted EBS volume.
- Docker Compose runs `app`, one-shot `migrate`, `postgres` (18), and `minio` (S3-compatible storage). See `docker-compose.yml`.
- A reverse proxy (Caddy or Nginx on the host, or an Application Load Balancer with an ACM certificate) terminates TLS and forwards to `127.0.0.1:3000`.
- Security group exposes only 80/443 and restricted SSH. Ports `3000` (app), `5432` (PostgreSQL), `9000`/`9001` (MinIO) stay closed to the internet; the Compose file binds them to `127.0.0.1` by default.
- Optional: RDS PostgreSQL and a native S3 bucket in place of the bundled containers.

## Prerequisites

- An AWS account with MFA and permissions for EC2, VPC, EBS, and DNS (plus RDS/S3/IAM if you use the optional upgrades).
- A domain name (for example `inventory.example.com`).
- Secrets, generated separately:

```bash
openssl rand -base64 48   # NEXTAUTH_SECRET
openssl rand -base64 48   # STOCKIMS_BOOTSTRAP_TOKEN
openssl rand -base64 48   # STOCKIMS_INTEGRATION_SECRET
openssl rand -base64 48   # STOCKIMS_ENCRYPTION_KEY
openssl rand -base64 36   # POSTGRES_PASSWORD
openssl rand -base64 36   # MINIO_ROOT_PASSWORD
openssl rand -hex 32      # BACKUP_ENCRYPTION_KEY (exactly 64 hex chars)
```

The first three must be distinct and at least 32 characters. Values containing placeholder text such as `replace-with` are rejected at startup. Avoid characters such as `@`, `:`, `/`, `?`, `#` in `POSTGRES_PASSWORD` unless you URL-encode them inside `DATABASE_URL`.

## 1. Launch the EC2 instance

1. Choose one Region and open **EC2 > Launch instances**.
2. AMI: current Ubuntu LTS, 64-bit. Size: at least 2 vCPU and 4 GB RAM (the Dockerfile builds the Next.js app, which is memory-hungry), and at least 40 GB gp3 with **Encryption** enabled.
3. Create an SSH key pair and store the private key safely.
4. Security group inbound rules:
   - SSH 22 from your administrator IP only (never `0.0.0.0/0`), or use Systems Manager Session Manager and open no SSH port;
   - HTTP 80 and HTTPS 443 as your policy allows;
   - nothing else.
5. Allocate an Elastic IP if you are not using a load balancer.

## 2. Install Docker

```bash
chmod 400 stockims-key.pem
ssh -i stockims-key.pem ubuntu@EC2-PUBLIC-DNS

sudo apt update && sudo apt upgrade -y
```

Install Docker Engine and the Compose plugin from [Docker's official Ubuntu instructions](https://docs.docker.com/engine/install/ubuntu/), then:

```bash
sudo systemctl enable --now docker
docker --version
docker compose version
```

Membership in the `docker` group is effectively root access on the host; restrict it.

## 3. Get the source and configure

```bash
sudo mkdir -p /opt/stockims
sudo chown "$USER":"$(id -gn)" /opt/stockims
git clone https://github.com/digitalcentrumro/StockIMS.git /opt/stockims   # or your fork
cd /opt/stockims
cp .env.client.example .env
chmod 600 .env
nano .env
```

Replace every `replace-with-*` value in `.env`. For a single-host deployment behind HTTPS the important settings are:

```dotenv
NEXTAUTH_URL=https://inventory.example.com
STOCKIMS_APP_URL=https://inventory.example.com
STOCKIMS_BIND_ADDRESS=127.0.0.1
STOCKIMS_PORT=3000
STOCKIMS_TRUST_PROXY_HEADERS=true   # only because a trusted proxy sets forwarding headers

POSTGRES_PASSWORD=<generated>
DATABASE_URL=postgresql://stockims:<same-password>@postgres:5432/stockims?schema=public

MINIO_ROOT_USER=stockimsadmin
MINIO_ROOT_PASSWORD=<generated>
STOCKIMS_STORAGE_ACCESS_KEY=stockimsadmin
STOCKIMS_STORAGE_SECRET_KEY=<same as MINIO_ROOT_PASSWORD>

BACKUP_ENCRYPTION_KEY=<generated 64-hex>
ALLOW_UNENCRYPTED_BACKUPS=false
```

`NEXTAUTH_URL` and `STOCKIMS_APP_URL` must be HTTPS in production. Passwords must match in both places (Postgres/`DATABASE_URL`, MinIO/`STOCKIMS_STORAGE_SECRET_KEY`). The template file documents every other variable; the full list is in the [technical guide](../technical-guide.md).

## 4. Build and start

```bash
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
docker compose ps
curl -fsS http://127.0.0.1:3000/api/health/ready
docker compose logs --tail 200 app migrate postgres
```

The `migrate` service runs `prisma migrate deploy` and exits; the `app` service starts after it succeeds. The container health check polls `/api/health/ready`, which returns `200` when the database is reachable. `/api/health` additionally reports storage and setup state and reports `degraded` until the setup wizard is finished.

## 5. DNS and HTTPS

1. Point an A/AAAA record for your domain at the Elastic IP or load balancer.
2. Terminate TLS with Caddy, Nginx, or an ALB with an ACM certificate, and proxy to `127.0.0.1:3000`. Redirect HTTP to HTTPS. Minimal Caddy example (`/etc/caddy/Caddyfile`):

```caddyfile
inventory.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

3. Confirm `https://inventory.example.com/api/health/ready` succeeds. If you use an ALB, allow traffic to the instance only from the ALB security group, and set the target group health check path to `/api/health/ready`.

## 6. Run the setup wizard

Open `https://inventory.example.com/setup` and unlock it with `STOCKIMS_BOOTSTRAP_TOKEN` from `.env` (not the owner password). Choose Advanced Setup for production and create a named local owner with a strong password; keep it as emergency access. For backups, the bundled MinIO bucket and the local backup volume are both available; whichever you choose, copy backups off the instance. See the [setup wizard guide](../setup-wizard.md).

Then verify: create and verify a backup, upload and download a file, create an office, user, and employee/equipment lifecycle, check the audit log, and test notifications.

## Hardening and operations

- Enforce MFA and least privilege for IAM; use CloudTrail for control-plane auditing.
- Prefer Session Manager over public SSH.
- Patch Ubuntu, Docker, and rebuild the image on a regular schedule.
- Send CloudWatch metrics and alarms for CPU, memory, disk, and availability; watch certificate expiry and backup age.
- Snapshot the encrypted EBS volume and keep a tested, off-host StockIMS backup. Test restores into a separate environment.
- Never put secrets in EC2 tags, user data, shell history, or source control.
- Review [Security](../security.md).

### Updating

```bash
cd /opt/stockims
# 1. Create and verify a backup in the app (Manage > Backups) and snapshot EBS/RDS.
git pull
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
docker compose ps
```

Migrations run automatically through the `migrate` service. Verify health, login, storage, and backups afterwards.

## Optional: native S3 storage

Use a dedicated private bucket in the same Region with all four Block Public Access settings on, default encryption, and versioning. Grant an EC2 instance role least-privilege access (`s3:ListBucket` on the bucket, and `s3:GetObject`, `s3:PutObject`, `s3:DeleteObject` on its objects).

Variables (see [`.env.aws.example`](../../.env.aws.example)):

```dotenv
STOCKIMS_STORAGE_DRIVER=s3
STOCKIMS_STORAGE_REGION=us-east-1
STOCKIMS_STORAGE_BUCKET=your-bucket-name
STOCKIMS_STORAGE_ENDPOINT=               # leave empty for native AWS S3
STOCKIMS_STORAGE_FORCE_PATH_STYLE=false
STOCKIMS_STORAGE_ACCESS_KEY=             # leave empty to use the instance role
STOCKIMS_STORAGE_SECRET_KEY=
STOCKIMS_STORAGE_AUTO_CREATE_BUCKET=false
```

Details verified against `lib/config/storage.ts`:

- With no access key and secret, the AWS SDK default credential chain is used (instance role). For containers on EC2 using IMDSv2, set the metadata hop limit to 2 so the container can reach the role credentials.
- Without a custom endpoint, `FORCE_PATH_STYLE` defaults to `false`. With an endpoint it defaults to `true`.
- The app does not create the bucket unless `STOCKIMS_STORAGE_AUTO_CREATE_BUCKET=true`. Note that `docker-compose.yml` defaults this to `true`, so set it to `false` explicitly for managed S3. If the bucket is missing, startup fails with a clear message.
- Alias variables such as `AWS_REGION`, `AWS_S3_BUCKET`, and `AWS_ACCESS_KEY_ID` are also honored.

`docker-compose.yml` still defines MinIO, requires `STOCKIMS_STORAGE_ACCESS_KEY`/`SECRET_KEY` to be set, and makes `app` depend on `minio`. To run without the bundled services, use the image directly (below) or write your own Compose override for your environment.

## Optional: RDS PostgreSQL

1. Create private subnets and a DB subnet group.
2. **RDS > Create database > PostgreSQL**, a supported PostgreSQL 18 version (the image bundles `pg_dump` 18), **Public access = No**, storage encryption on, automated backups, and deletion protection.
3. Allow port 5432 only from the StockIMS instance's security group.
4. Use a `DATABASE_URL` with TLS options appropriate to your setup, for example `postgresql://stockims:PASSWORD@HOST:5432/stockims?schema=public&sslmode=require` (URL-encode special characters in the password).
5. Take a logical backup from the bundled PostgreSQL, restore it into a non-production RDS instance, validate counts and history, then schedule cutover.

## Running the image without Compose

Use this for RDS and/or native S3. Put the variables from `.env.aws.example` in an env file (no bundled `postgres` or `minio`), then:

```bash
cd /opt/stockims
docker build -t stockims/stockims-app:local .

# Apply migrations
docker run --rm --env-file .env.aws stockims/stockims-app:local \
  node node_modules/prisma/build/index.js migrate deploy

# Start the app (bound to localhost; the reverse proxy forwards to it)
docker run -d --name stockims --restart unless-stopped \
  --env-file .env.aws \
  -p 127.0.0.1:3000:3000 \
  -v stockims-backups:/app/backups \
  stockims/stockims-app:local

curl -fsS http://127.0.0.1:3000/api/health/ready
```

The container listens on port `3000` and runs as non-root user `stockims` (uid 1001). Re-run the migrate command after every image rebuild.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| `Environment validation failed` in app logs | Missing, short, placeholder, or non-distinct secrets; non-HTTPS `NEXTAUTH_URL`/`STOCKIMS_APP_URL`. |
| `migrate` exits non-zero | Wrong `DATABASE_URL` or password mismatch with `POSTGRES_PASSWORD`. |
| `Object storage bucket "..." does not exist` | Bucket missing and auto-create disabled, or wrong name. |
| `Object storage initialization failed` | Check endpoint, region, credentials, IAM permissions, and IMDS hop limit. |
| Redirect loop after login | URLs must equal the exact public HTTPS origin. |
| Build killed or very slow | Instance has too little memory; use at least 4 GB or add swap. |
