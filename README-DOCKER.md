# Start StockIMS with Docker Desktop

This setup starts:

- StockIMS
- PostgreSQL
- MinIO
- the database migration job

StockIMS creates its MinIO bucket automatically on first start (`STOCKIMS_STORAGE_AUTO_CREATE_BUCKET=true`).

MinIO is not required by StockIMS specifically. StockIMS uses S3-compatible object storage, so MinIO can later be replaced with AWS S3, Cloudflare R2, Backblaze B2, Wasabi, DigitalOcean Spaces, or another compatible service. MinIO is included because it is an easy local/self-hosted starting point.

## 1. Install and start Docker Desktop

Open Docker Desktop and wait until Docker says the engine is running.

## 2. Get the code and create the `.env` file

```powershell
git clone https://github.com/digitalcentrumro/StockIMS.git
cd StockIMS
```

In the StockIMS folder, copy:

```powershell
Copy-Item .env.client.example .env
```

Open `.env` and replace every `replace-with-*` value.

The MinIO password must match in both places:

```dotenv
MINIO_ROOT_PASSWORD=your-password
STOCKIMS_STORAGE_SECRET_KEY=your-password
```

The PostgreSQL password must also match in both places:

```dotenv
POSTGRES_PASSWORD=your-database-password
DATABASE_URL=postgresql://stockims:your-database-password@postgres:5432/stockims?schema=public
```

## 3. Start everything

Open PowerShell in the StockIMS folder and run:

```powershell
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
```

That single command builds the app, starts PostgreSQL and MinIO, applies database migrations, and starts StockIMS.

## 4. Open the application

StockIMS:

```text
http://localhost:3000
```

MinIO console:

```text
http://localhost:9001
```

Sign in to MinIO using `MINIO_ROOT_USER` and `MINIO_ROOT_PASSWORD` from `.env`.

## 5. Check that everything is healthy

```powershell
docker compose ps
```

The `app`, `postgres`, and `minio` services should be running. The `migrate` service should show that it exited successfully; that is normal because it is a one-time setup job.

View logs:

```powershell
docker compose logs --tail 100
```

## Stop the application

```powershell
docker compose down
```

This keeps the database and uploaded files.

To delete all Docker volumes and all stored data:

```powershell
docker compose down -v
```

Do not use `-v` unless you intend to erase the database, MinIO objects, backups, and local files.

## Replacing MinIO later

Set the S3-compatible provider values in `.env`:

```dotenv
STOCKIMS_STORAGE_ENDPOINT=https://your-provider-endpoint
STOCKIMS_STORAGE_REGION=your-region
STOCKIMS_STORAGE_BUCKET=your-bucket
STOCKIMS_STORAGE_ACCESS_KEY=your-access-key
STOCKIMS_STORAGE_SECRET_KEY=your-secret-key
STOCKIMS_STORAGE_FORCE_PATH_STYLE=false
```

Then remove the `minio` service and the `stockims-minio-data` volume from `docker-compose.yml`, and remove `minio` from the `depends_on` list of the `app` service. Set `STOCKIMS_STORAGE_AUTO_CREATE_BUCKET=false` if the bucket already exists or your credentials cannot create buckets. Some providers require `STOCKIMS_STORAGE_FORCE_PATH_STYLE=true`; follow the provider's S3 compatibility instructions.

## More

Full guide: [docs/deployment/local-docker.md](docs/deployment/local-docker.md) · First-run setup: [docs/setup-wizard.md](docs/setup-wizard.md) · Security: [docs/security.md](docs/security.md)
