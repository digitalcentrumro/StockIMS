#!/usr/bin/env bash
set -euo pipefail
umask 077

# Installs StockIMS with Docker Compose from the repository files beside this script.
# It never downloads application code or images from an unverified registry.
# Set STOCKIMS_VERIFY_PUBLIC_URL=true when the installer should also require the
# configured reverse-proxy/public readiness endpoint after local readiness.

INSTALL_DIR="${STOCKIMS_INSTALL_DIR:-/opt/stockims}"
PROJECT_NAME="${STOCKIMS_COMPOSE_PROJECT:-stockims}"

prompt() {
  local label="$1"
  local default_value="${2:-}"
  local value
  if [ -n "$default_value" ]; then
    read -r -p "${label} [${default_value}]: " value
    printf '%s' "${value:-$default_value}"
  else
    read -r -p "${label}: " value
    printf '%s' "$value"
  fi
}

prompt_secret() {
  local label="$1"
  local value
  read -r -s -p "${label}: " value
  printf '\n' >&2
  printf '%s' "$value"
}

confirm() {
  local label="$1"
  local value
  read -r -p "${label} [y/N]: " value
  case "$value" in
    y|Y|yes|YES) return 0 ;;
    *) return 1 ;;
  esac
}

require_command() {
  local command_name="$1"
  if ! command -v "$command_name" >/dev/null 2>&1; then
    echo "Missing required command: ${command_name}" >&2
    exit 1
  fi
}

random_hex() {
  openssl rand -hex "$1"
}

require_docker() {
  require_command docker
  if ! docker info >/dev/null 2>&1; then
    echo "Docker is installed but the Docker engine is unavailable." >&2
    exit 1
  fi
  if ! docker compose version >/dev/null 2>&1; then
    echo "Docker Compose v2 is required (the 'docker compose' command)." >&2
    exit 1
  fi
}

validate_url() {
  case "$1" in
    http://*|https://*) return 0 ;;
    *) echo "The StockIMS URL must start with http:// or https://." >&2; return 1 ;;
  esac
}

prepare_install_directory() {
  if [ -e "${INSTALL_DIR}/.env" ] || [ -L "${INSTALL_DIR}/.env" ]; then
    echo "An existing StockIMS environment was found at ${INSTALL_DIR}/.env." >&2
    echo "Refusing to overwrite it. Upgrade using the documented release procedure." >&2
    exit 1
  fi

  if [ -d "$INSTALL_DIR" ] && [ -n "$(find "$INSTALL_DIR" -mindepth 1 -maxdepth 1 -print -quit)" ]; then
    echo "The installation directory is not empty: ${INSTALL_DIR}" >&2
    echo "Refusing to overwrite unrelated or partially installed files." >&2
    exit 1
  fi

  if command -v sudo >/dev/null 2>&1; then
    sudo install -d -m 0750 "$INSTALL_DIR"
    sudo chown "$USER":"$(id -gn)" "$INSTALL_DIR"
  else
    mkdir -p "$INSTALL_DIR"
    chmod 0750 "$INSTALL_DIR"
  fi
}

write_env_file() {
  local app_url="$1"
  local bind_address="$2"
  local port="$3"
  local image="$4"
  local version="$5"
  local trust_proxy="$6"
  local storage_driver="$7"
  local storage_endpoint="$8"
  local storage_region="$9"
  local storage_bucket="${10}"
  local storage_access_key="${11}"
  local storage_secret_key="${12}"
  local storage_force_path_style="${13}"
  local postgres_password nextauth_secret bootstrap_token integration_secret mfa_key backup_key env_temp

  postgres_password="$(random_hex 24)"
  nextauth_secret="$(random_hex 32)"
  bootstrap_token="$(random_hex 32)"
  integration_secret="$(random_hex 32)"
  mfa_key="$(random_hex 32)"
  backup_key="$(random_hex 32)"

  # docker-compose.yml always runs the bundled MinIO service and requires its root
  # credentials plus non-empty storage keys, whichever storage driver is selected.
  local minio_user="stockimsadmin" minio_password auto_create_bucket=false
  minio_password="$(random_hex 32)"
  if [ "$storage_driver" = "minio" ]; then
    storage_driver=s3
    storage_endpoint="http://minio:9000"
    storage_bucket="stockims"
    storage_access_key="$minio_user"
    storage_secret_key="$minio_password"
    storage_force_path_style=true
    auto_create_bucket=true
  elif [ "$storage_driver" = "local" ]; then
    storage_access_key="$minio_user"
    storage_secret_key="$minio_password"
  fi

  env_temp="$(mktemp "${INSTALL_DIR}/.env.tmp.XXXXXX")"
  chmod 0600 "$env_temp"

  if ! cat > "$env_temp" <<EOF
NEXTAUTH_URL=${app_url}
STOCKIMS_APP_URL=${app_url}
STOCKIMS_PORT=${port}
STOCKIMS_BIND_ADDRESS=${bind_address}
STOCKIMS_IMAGE=${image}
STOCKIMS_VERSION=${version}
STOCKIMS_TRUST_PROXY_HEADERS=${trust_proxy}

NEXTAUTH_SECRET=${nextauth_secret}
STOCKIMS_BOOTSTRAP_TOKEN=${bootstrap_token}
STOCKIMS_INTEGRATION_SECRET=${integration_secret}
STOCKIMS_ENCRYPTION_KEY=${mfa_key}

POSTGRES_DB=stockims
POSTGRES_USER=stockims
POSTGRES_PASSWORD=${postgres_password}
DATABASE_URL=postgresql://stockims:${postgres_password}@postgres:5432/stockims?schema=public
STOCKIMS_DATABASE_CONNECTION_LIMIT=3
STOCKIMS_DATABASE_POOL_TIMEOUT=30

MINIO_ROOT_USER=${minio_user}
MINIO_ROOT_PASSWORD=${minio_password}

STOCKIMS_STORAGE_DRIVER=${storage_driver}
STOCKIMS_STORAGE_LOCAL_PATH=/app/storage
STOCKIMS_BACKUP_LOCAL_PATH=/app/backups
STOCKIMS_STORAGE_ENDPOINT=${storage_endpoint}
STOCKIMS_STORAGE_REGION=${storage_region}
STOCKIMS_STORAGE_BUCKET=${storage_bucket}
STOCKIMS_STORAGE_ACCESS_KEY=${storage_access_key}
STOCKIMS_STORAGE_SECRET_KEY=${storage_secret_key}
STOCKIMS_STORAGE_FORCE_PATH_STYLE=${storage_force_path_style}
STOCKIMS_STORAGE_AUTO_CREATE_BUCKET=${auto_create_bucket}

BACKUP_ENCRYPTION_KEY=${backup_key}
ALLOW_UNENCRYPTED_BACKUPS=false
STOCKIMS_BACKUP_TOKEN=

AZURE_AD_CLIENT_ID=
AZURE_AD_CLIENT_SECRET=
AZURE_AD_TENANT_ID=
AZURE_AD_ALLOW_JIT_PROVISIONING=false
AZURE_AD_ALLOW_ACCOUNT_LINKING=false

POSTGRES_MEMORY_LIMIT=1g
POSTGRES_CPU_LIMIT=1.0
MIGRATE_MEMORY_LIMIT=1g
MIGRATE_CPU_LIMIT=1.0
STOCKIMS_MEMORY_LIMIT=2g
STOCKIMS_CPU_LIMIT=2.0
EOF
  then
    rm -f "$env_temp"
    echo "Unable to write the StockIMS environment file." >&2
    exit 1
  fi

  mv "$env_temp" "${INSTALL_DIR}/.env"
  chmod 0600 "${INSTALL_DIR}/.env"
}

verify_local_image() {
  local image="$1"
  if ! docker image inspect "$image" >/dev/null 2>&1; then
    echo "The requested StockIMS image is not available locally after image preparation: ${image}" >&2
    echo "Check the archive tag/digest or provide the exact loaded image reference." >&2
    exit 1
  fi
}

build_or_load_image() {
  local source_root="$1"
  local image="$2"
  local version="$3"

  if [ -n "${STOCKIMS_IMAGE_ARCHIVE:-}" ]; then
    local load_output
    if [ ! -f "$STOCKIMS_IMAGE_ARCHIVE" ]; then
      echo "STOCKIMS_IMAGE_ARCHIVE does not exist: ${STOCKIMS_IMAGE_ARCHIVE}" >&2
      exit 1
    fi
    load_output="$(docker load --input "$STOCKIMS_IMAGE_ARCHIVE" 2>&1)"
    printf '%s\n' "$load_output"
    case "$load_output" in
      *"Loaded image: ${image}"*) ;;
      *)
        echo "The image archive did not load the requested tag: ${image}" >&2
        echo "Refusing to continue with a possibly stale local image." >&2
        exit 1
        ;;
    esac
    verify_local_image "$image"
    return
  fi

  if [ "${STOCKIMS_USE_EXISTING_IMAGE:-false}" = "true" ]; then
    verify_local_image "$image"
    return
  fi

  if [ ! -f "${source_root}/Dockerfile" ] || [ ! -f "${source_root}/package-lock.json" ]; then
    echo "The StockIMS source folder is incomplete; Dockerfile or package-lock.json is missing." >&2
    exit 1
  fi
  docker build --pull --build-arg "STOCKIMS_VERSION=${version}" --tag "$image" "$source_root"
  verify_local_image "$image"
}

poll_health_endpoint() {
  local health_url="$1"
  local description="$2"
  echo "Waiting for StockIMS ${description} readiness at ${health_url}"
  for _ in $(seq 1 120); do
    if curl --connect-timeout 2 --max-time 5 -fsS "$health_url" >/dev/null 2>&1; then
      echo "StockIMS ${description} endpoint is ready."
      return 0
    fi
    sleep 5
  done
  echo "StockIMS did not become ready within ten minutes." >&2
  echo "Inspect logs with: cd ${INSTALL_DIR} && docker compose -p ${PROJECT_NAME} logs app" >&2
  return 1
}

local_health_host() {
  local bind_address="$1"
  case "$bind_address" in
    ""|0.0.0.0) printf '%s' "127.0.0.1" ;;
    ::|"[::]") printf '%s' "[::1]" ;;
    \[*\]) printf '%s' "$bind_address" ;;
    *:*) printf '[%s]' "$bind_address" ;;
    *) printf '%s' "$bind_address" ;;
  esac
}

poll_health() {
  local bind_address="$1"
  local port="$2"
  local app_url="$3"
  local verify_public_url="$4"
  local health_host local_health_url public_health_url

  health_host="$(local_health_host "$bind_address")"
  local_health_url="http://${health_host}:${port}/api/health/ready"
  poll_health_endpoint "$local_health_url" "local"

  if [ "$verify_public_url" = "true" ]; then
    public_health_url="${app_url%/}/api/health/ready"
    if [ "$public_health_url" != "$local_health_url" ]; then
      poll_health_endpoint "$public_health_url" "public"
    fi
  elif [ "${app_url%/}/api/health/ready" != "$local_health_url" ]; then
    echo "Public URL verification was not requested; local readiness is confirmed."
    echo "Verify it later with: curl -fsS ${app_url%/}/api/health/ready"
  fi
}

main() {
  require_command openssl
  require_command curl
  require_command find
  require_docker

  local script_dir source_root package_version app_url bind_address port image version trust_proxy verify_public_url
  local storage_driver storage_endpoint storage_region storage_bucket storage_access_key storage_secret_key storage_force_path_style
  script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  source_root="$(cd "${script_dir}/.." && pwd)"
  package_version="$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "${source_root}/package.json" | head -n 1)"
  version="${STOCKIMS_VERSION:-${package_version:-1.0.0}}"

  app_url="$(prompt "Public StockIMS URL" "http://localhost:3000")"
  validate_url "$app_url"
  bind_address="$(prompt "Docker bind address" "127.0.0.1")"
  port="$(prompt "Host port" "3000")"
  image="$(prompt "Local Docker image tag" "stockims/stockims-app:${version}")"
  trust_proxy=false
  if confirm "Is StockIMS behind a trusted reverse proxy that overwrites forwarding headers"; then
    trust_proxy=true
  fi
  verify_public_url="${STOCKIMS_VERIFY_PUBLIC_URL:-false}"
  case "$verify_public_url" in
    true|false) ;;
    *)
      echo "STOCKIMS_VERIFY_PUBLIC_URL must be true or false." >&2
      exit 1
      ;;
  esac

  storage_driver="$(prompt "File storage (minio = bundled MinIO, s3 = external S3-compatible, local = Docker volume)" "minio")"
  storage_endpoint=""
  storage_region="us-east-1"
  storage_bucket=""
  storage_access_key=""
  storage_secret_key=""
  storage_force_path_style=true
  if [ "$storage_driver" = "s3" ]; then
    storage_endpoint="$(prompt "S3 endpoint (leave blank for AWS S3)" "")"
    storage_region="$(prompt "S3 region" "us-east-1")"
    storage_bucket="$(prompt "S3 bucket")"
    storage_access_key="$(prompt "S3 access key" "")"
    storage_secret_key="$(prompt_secret "S3 secret key")"
    if [ -z "$storage_access_key" ] || [ -z "$storage_secret_key" ]; then
      echo "The Docker Compose stack requires an S3 access key and secret key. For IAM roles, see docs/deployment/aws.md." >&2
      exit 1
    fi
    storage_force_path_style=false
    if [ -n "$storage_endpoint" ] && confirm "Use path-style S3 requests"; then
      storage_force_path_style=true
    fi
    if [ -z "$storage_bucket" ]; then
      echo "An S3 bucket is required when the storage driver is s3." >&2
      exit 1
    fi
  elif [ "$storage_driver" != "local" ] && [ "$storage_driver" != "minio" ]; then
    echo "File storage must be minio, s3, or local." >&2
    exit 1
  fi

  prepare_install_directory
  build_or_load_image "$source_root" "$image" "$version"
  cp "${source_root}/docker-compose.yml" "${INSTALL_DIR}/docker-compose.yml"
  cp "${source_root}/.env.client.example" "${INSTALL_DIR}/.env.client.example"
  write_env_file "$app_url" "$bind_address" "$port" "$image" "$version" "$trust_proxy" \
    "$storage_driver" "$storage_endpoint" "$storage_region" "$storage_bucket" \
    "$storage_access_key" "$storage_secret_key" "$storage_force_path_style"

  cd "$INSTALL_DIR"
  docker compose -p "$PROJECT_NAME" config --quiet
  docker compose -p "$PROJECT_NAME" up -d
  poll_health "$bind_address" "$port" "$app_url" "$verify_public_url"

  cat <<EOF

StockIMS installation completed.

Open: ${app_url}/setup
The one-time setup token is stored securely in ${INSTALL_DIR}/.env.
Retrieve it locally with:
  sed -n 's/^STOCKIMS_BOOTSTRAP_TOKEN=//p' ${INSTALL_DIR}/.env

Useful commands:
  cd ${INSTALL_DIR} && docker compose -p ${PROJECT_NAME} ps
  cd ${INSTALL_DIR} && docker compose -p ${PROJECT_NAME} logs -f app

Keep ${INSTALL_DIR}/.env private and include its encryption keys in your secured
credential escrow. Losing the backup key makes encrypted backups unrecoverable.
EOF
}

main "$@"
