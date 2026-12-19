<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/brand/stockims-mark-white-256.png">
  <img src="public/brand/stockims-mark-black.png" alt="StockIMS logo" width="96" height="96">
</picture>

# StockIMS

**Inventory Management Software. Open-source, self-hosted IT inventory and asset management for teams of any size.**

[![License](https://img.shields.io/badge/license-AGPL--3.0-2563eb?style=for-the-badge&logo=gnu&logoColor=white&labelColor=555555)](LICENSE)
[![Price](https://img.shields.io/badge/price-free-16a34a?style=for-the-badge&logo=opensourceinitiative&logoColor=white&labelColor=555555)](#-license)
[![Hosting](https://img.shields.io/badge/hosting-self--hosted-0f766e?style=for-the-badge&logo=homeassistant&logoColor=white&labelColor=555555)](#-deployment)
[![Version](https://img.shields.io/badge/version-1.0.0-7c3aed?style=for-the-badge&logo=semanticrelease&logoColor=white&labelColor=555555)](package.json)

[![Next.js](https://img.shields.io/badge/next.js-15-000000?style=for-the-badge&logo=nextdotjs&logoColor=white&labelColor=555555)](https://nextjs.org)
[![React](https://img.shields.io/badge/react-18-149eca?style=for-the-badge&logo=react&logoColor=white&labelColor=555555)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/typescript-5-3178c6?style=for-the-badge&logo=typescript&logoColor=white&labelColor=555555)](https://www.typescriptlang.org)
[![PostgreSQL](https://img.shields.io/badge/postgresql-18-4169e1?style=for-the-badge&logo=postgresql&logoColor=white&labelColor=555555)](https://www.postgresql.org)
[![Prisma](https://img.shields.io/badge/prisma-5-2d3748?style=for-the-badge&logo=prisma&logoColor=white&labelColor=555555)](https://www.prisma.io)

[![Docker](https://img.shields.io/badge/deploy-docker-2496ed?style=for-the-badge&logo=docker&logoColor=white&labelColor=555555)](docs/deployment/local-docker.md)
[![Railway](https://img.shields.io/badge/deploy-railway-0b0d0e?style=for-the-badge&logo=railway&logoColor=white&labelColor=555555)](docs/deployment/railway.md)
[![AWS](https://img.shields.io/badge/deploy-aws-ff9900?style=for-the-badge&logo=data:image/svg%2bxml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI+PHBhdGggZmlsbD0id2hpdGUiIGQ9Ik0xOSAxOEg2YTQgNCAwIDAgMS0uNi03Ljk2QTYgNiAwIDAgMSAxNyA4LjEgNSA1IDAgMCAxIDE5IDE4eiIvPjwvc3ZnPg==&labelColor=555555)](docs/deployment/aws.md)
[![S3](https://img.shields.io/badge/storage-s3%20compatible-c72e49?style=for-the-badge&logo=minio&logoColor=white&labelColor=555555)](docs/technical-guide.md)

[Features](#-features) · [Quick start](#-quick-start) · [Deployment](#-deployment) · [Configuration](#-configuration) · [Documentation](#-documentation) · [Contributing](#-contributing)

</div>

---

## 📦 About the project

StockIMS gives IT teams **one searchable source of truth** for everything they manage: people, devices, licenses, consumables, networking gear, and offices. It replaces scattered spreadsheets and informal handover notes with structured records, a full change history, and clear ownership.

It is **free and self-hosted**. You run it on your own machine, server, or cloud account, and your data stays with you. There are no subscriptions, no telemetry, and no vendor lock-in.

| | |
|---|---|
| **Who it's for** | IT coordinators, helpdesks, sysadmins, and small to mid-sized organizations |
| **Where it runs** | Docker on Windows, macOS, or Linux · Railway · AWS · any Node.js 20+ host with PostgreSQL |
| **What it costs** | Nothing. Licensed under the GNU AGPL v3 |
| **Your data** | Lives in your own PostgreSQL database and your own file storage |

## ✨ Features

| Area | What you get |
|---|---|
| 👥 **People** | Employee records, onboarding and offboarding workflows with printable PDF records, notes, documents, tracking, and QR profile cards |
| 💻 **Equipment** | Laptops, desktops, phones, monitors, and custom types with specs, asset tags, invoices, images, status history, and QR labels |
| 🧩 **Inventory** | Accessories, consumables with stock transactions, components with PC builds, and categories with custom icons |
| 🔑 **Licenses** | Software licenses with seat assignment, utilization, transfers, and reclaiming seats from former employees |
| 🌐 **Networking** | Routers, switches, firewalls, access points, and ISPs, with an interactive topology map of connections |
| 🔄 **Lifecycle** | Assignments, person-to-person and office transfers, recoveries, maintenance with attachments, and an inventory change log |
| 🏢 **Organization** | Multiple offices with map locations, asset tag formats, label templates, and CSV/Excel import and export |
| 📋 **Board** | Personal and team kanban boards with comments, item history, and automatic archiving |
| 🛡️ **Access control** | Roles, per-user permission overrides, office scoping, authenticator-app MFA, and optional Microsoft Entra ID SSO |
| 📊 **Insights** | Dashboards, equipment statistics, time-based charts, audit logs, and onboarding, offboarding, and equipment history reports |
| 🔔 **Notifications** | In-app, email (SMTP), Slack, and Microsoft Teams alerts with routing rules and watchlists |
| 🔗 **Integrations** | Ticket links for Jira, ServiceNow, Zendesk, Freshservice, Azure DevOps, GitHub, GitLab, Linear, and more · Intune and Jamf sync |
| 🤖 **Stocky AI** *(optional)* | An assistant that answers questions about your inventory using your own OpenAI or OpenRouter key. Off by default |
| 💾 **Backups** | Encrypted (AES-256-GCM) PostgreSQL backups on a schedule, to local disk or S3, with verify, download, and restore |

## 🚀 Quick start

> **Requirements:** [Docker Desktop](https://www.docker.com/products/docker-desktop/) (Windows/macOS) or Docker Engine with the Compose plugin (Linux).

**1. Clone the repository**

```bash
git clone https://github.com/gd-moarph/StockIMS.git
cd StockIMS
```

**2. Create your environment file**

```bash
cp .env.client.example .env        # PowerShell: Copy-Item .env.client.example .env
```

Open `.env` and replace every `replace-with-*` value. Every secret must be **unique** and at least **32 characters** long:

```bash
openssl rand -hex 32
```

**3. Start the stack**

```bash
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
```

This builds StockIMS and starts **PostgreSQL**, **MinIO** (S3-compatible file storage), the **database migrations**, and the **app**.

**4. Finish the setup wizard**

| Step | Action |
|:---:|---|
| 1 | Open **<http://localhost:3000>**. You are redirected to `/setup` |
| 2 | Enter the `STOCKIMS_BOOTSTRAP_TOKEN` from your `.env` |
| 3 | Create the first **Owner** account and choose Quick or Advanced setup |
| 4 | Sign in at `/login` and start adding your inventory |

> [!TIP]
> On Linux you can use the guided installer instead: `bash scripts/install-stockims.sh`. It generates every secret for you. See the [Docker guide](docs/deployment/local-docker.md).

## ☁️ Deployment

| Platform | Best for | Guide | Config |
|---|---|---|---|
| 🐳 **Docker Compose** | Laptops, on-prem servers, home labs | [local-docker.md](docs/deployment/local-docker.md) | [`.env.client.example`](.env.client.example) |
| 🚄 **Railway** | Managed cloud hosting with minimal setup | [railway.md](docs/deployment/railway.md) | [`.env.railway.example`](.env.railway.example) · [`railway.json`](railway.json) |
| 🟧 **AWS** | EC2/ECS with RDS PostgreSQL and S3 | [aws.md](docs/deployment/aws.md) | [`.env.aws.example`](.env.aws.example) |

> [!IMPORTANT]
> For anything reachable from the internet: serve StockIMS over **HTTPS** behind a reverse proxy, keep **PostgreSQL private**, configure **encrypted backups**, and read the [security guide](docs/security.md).

## ⚙️ Configuration

All configuration is done with environment variables. These are the most important ones; see the [technical guide](docs/technical-guide.md) for the full reference.

| Variable | Required | Description |
|---|:---:|---|
| `DATABASE_URL` | ✅ | PostgreSQL connection string |
| `NEXTAUTH_URL` / `STOCKIMS_APP_URL` | ✅ | Public URL of your instance (HTTPS in production) |
| `NEXTAUTH_SECRET` | ✅ | Session signing secret (32+ characters) |
| `STOCKIMS_BOOTSTRAP_TOKEN` | ✅ | One-time token that unlocks the setup wizard |
| `STOCKIMS_INTEGRATION_SECRET` | ✅ | Encrypts stored integration credentials |
| `STOCKIMS_ENCRYPTION_KEY` | ⚪ | Dedicated key for MFA secrets (recommended) |
| `BACKUP_ENCRYPTION_KEY` | ⚪ | 64 hex characters, used to encrypt backups |
| `STOCKIMS_STORAGE_DRIVER` | ⚪ | `s3` (MinIO, AWS S3, R2, B2, ...) or `local` |
| `AZURE_AD_CLIENT_ID` / `_SECRET` / `_TENANT_ID` | ⚪ | Enables Microsoft Entra ID single sign-on |
| `STOCKIMS_TRUST_PROXY_HEADERS` | ⚪ | Set `true` only behind a trusted reverse proxy |

## 🧱 Tech stack

| Layer | Technology |
|---|---|
| **Frontend** | Next.js 15 (App Router), React 18, Tailwind CSS, Radix UI, TanStack Query, Recharts, React Flow, Leaflet |
| **Backend** | Next.js API routes, NextAuth (credentials + Microsoft Entra ID), Zod validation |
| **Database** | PostgreSQL with Prisma ORM and versioned migrations |
| **Storage** | Local disk or any S3-compatible service via the AWS SDK |
| **Runtime** | Node.js 20, multi-stage Docker image running as a non-root user |

<details>
<summary><b>📁 Project structure</b></summary>

```text
StockIMS/
├── app/                  # Next.js App Router: pages and API routes
│   ├── (auth)/           # Login, Microsoft callback, setup wizard
│   ├── (dashboard)/      # Authenticated application screens
│   ├── (public)/         # QR code entry points
│   └── api/              # REST API routes
├── components/           # React UI components
├── lib/                  # Server logic: auth, permissions, storage, backups, integrations
├── prisma/               # Database schema, migrations, and seed data
├── public/               # Static assets and branding
├── scripts/              # Startup, health check, and Linux installer scripts
├── docs/                 # Deployment, technical, database, and security guides
├── Dockerfile            # Production image
├── docker-compose.yml    # PostgreSQL + MinIO + migrations + app
└── railway.json          # Railway deployment configuration
```

</details>

## 🛠️ Local development

> **Requirements:** Node.js 20+ and a PostgreSQL database.

```bash
npm ci --legacy-peer-deps
cp .env.client.example .env      # set DATABASE_URL to your local database and fill in the secrets
npm run db:deploy                # apply database migrations
npm run dev                      # start on http://localhost:3000
```

| Script | Purpose |
|---|---|
| `npm run dev` | Start the development server |
| `npm run build` | Create a production build |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | Run the TypeScript compiler checks |
| `npm run db:migrate` | Create a new database migration |
| `npm run db:studio` | Open Prisma Studio |

## 📚 Documentation

| Guide | Description |
|---|---|
| 📘 [Technical guide](docs/technical-guide.md) | Architecture, configuration reference, storage, backups, background jobs, operations |
| 🧙 [Setup wizard](docs/setup-wizard.md) | Walkthrough of the first-run Quick and Advanced setup |
| 🗄️ [Database](docs/database.md) | Schema overview and migration workflow |
| 🔐 [Security](docs/security.md) | Security model, hardening checklist, and known limitations |
| 🐳 [Docker](docs/deployment/local-docker.md) · 🚄 [Railway](docs/deployment/railway.md) · 🟧 [AWS](docs/deployment/aws.md) | Step-by-step deployment guides |

## 🤝 Contributing

Contributions are welcome: bug reports, feature ideas, documentation, and pull requests.

1. Read the [contributing guide](CONTRIBUTING.md).
2. Open an [issue](https://github.com/gd-moarph/StockIMS/issues) to discuss larger changes first.
3. Make sure `npm run typecheck`, `npm run lint`, and `npm run build` pass before you open a pull request.

> [!CAUTION]
> Please **do not** report security vulnerabilities in public issues. Follow the [security policy](SECURITY.md) instead.

## 📄 License

Copyright © 2026 [gd-moarph](https://github.com/gd-moarph)

StockIMS is free software, released under the **[GNU Affero General Public License v3.0 or later](LICENSE)**.

| ✅ You can | 📌 You must |
|---|---|
| Use it for personal or commercial purposes | Keep the copyright and license notices |
| Modify it and self-host it | Release your modifications under AGPL-3.0 |
| Distribute copies | Share the source code with the users of a modified, network-hosted version |

Third-party dependencies remain under their own licenses (mostly MIT, Apache-2.0, ISC, and BSD).

Developed by **Digital Centrum S.R.L** · [www.digitalcentrum.ro](https://www.digitalcentrum.ro)

<div align="center">

<br>

**If StockIMS is useful to you, please consider giving it a ⭐ on GitHub.**

</div>
