# Security model and hardening guide

This guide describes how StockIMS protects its data and what you, as the operator, must do to run it safely. It covers the application's built-in controls, then a deployment hardening checklist.

To report a vulnerability, follow [SECURITY.md](../SECURITY.md). Do not open a public issue.

Related documents: [Technical guide](technical-guide.md) · [Docker deployment](deployment/local-docker.md) · [Railway deployment](deployment/railway.md) · [AWS deployment](deployment/aws.md)

Contents

1. [Threat model and responsibilities](#1-threat-model-and-responsibilities)
2. [Authentication](#2-authentication)
3. [Sessions](#3-sessions)
4. [CSRF, origin checks, and rate limiting](#4-csrf-origin-checks-and-rate-limiting)
5. [Roles, permissions, and office scope](#5-roles-permissions-and-office-scope)
6. [First-run setup and the bootstrap token](#6-first-run-setup-and-the-bootstrap-token)
7. [Secrets and encryption keys](#7-secrets-and-encryption-keys)
8. [File uploads](#8-file-uploads)
9. [QR codes](#9-qr-codes)
10. [Backups](#10-backups)
11. [Integrations and secret handling](#11-integrations-and-secret-handling)
12. [Stocky AI assistant](#12-stocky-ai-assistant)
13. [Audit logging](#13-audit-logging)
14. [Security headers and middleware](#14-security-headers-and-middleware)
15. [Deployment hardening checklist](#15-deployment-hardening-checklist)
16. [Compliance disclaimer](#16-compliance-disclaimer)

## 1. Threat model and responsibilities

StockIMS stores employee names, serial numbers and IMEIs, software license keys, office and network details, invoices, and operational history. Treat it as sensitive business data.

The application is designed to:

- Require authentication for all inventory data and enforce permissions on the server for every API call.
- Treat every request as untrusted: validate input with schemas, use parameterized Prisma queries, check origins and CSRF tokens.
- Keep secrets out of the database in plaintext (integration credentials, MFA secrets) and out of audit records.
- Make administrative and security-relevant actions attributable.

The application does not provide, and you must supply:

- TLS termination, HTTP-to-HTTPS redirection, and certificate management.
- Network isolation for PostgreSQL and object storage.
- Secret generation, storage, rotation, and backup of encryption keys.
- Monitoring, patching, log retention, and incident response.
- Identity-provider policy (Entra assignments, conditional access, MFA for Microsoft sign-ins).

## 2. Authentication

### Local accounts

- Passwords are hashed with bcrypt (cost 12). See `lib/auth.ts`.
- Password policy (`lib/password-policy.ts`): at least 12 characters with an uppercase letter, a lowercase letter, a digit, and a special character. Passwords containing a short list of common strings (for example `password`, `qwerty`) are rejected. This is a composition check, not a breach-list check.
- Failed sign-ins return a generic failure. Unknown user, disabled account, locked account, and wrong password are indistinguishable to the caller; the reason is recorded in the audit log only.
- Account lockout: five consecutive wrong passwords lock the account for 15 minutes. A successful sign-in resets the counter.
- Disabled or deleted users lose access on their next request (see [Sessions](#3-sessions)).

### Multi-factor authentication (TOTP)

- Local users can enroll an authenticator app (RFC 6238: SHA-1, 6 digits, 30-second period, plus or minus one step of clock drift). See `lib/mfa.ts`.
- Secrets are encrypted at rest with AES-256-GCM. The key is derived (SHA-256) from `STOCKIMS_ENCRYPTION_KEY`, falling back to `NEXTAUTH_SECRET` if it is unset. Always set `STOCKIMS_ENCRYPTION_KEY` explicitly.
- Enabling, disabling, or resetting MFA increments the user's session version, which invalidates older sessions.
- An administrator can reset another user's MFA.
- MFA is opt-in per user. The application does not enforce mandatory MFA, and there are no recovery codes: a user who loses their authenticator needs an administrator to reset MFA.
- MFA applies to local credential sign-ins only. Microsoft sign-ins rely on your Entra policies.
- A wrong or missing MFA code is audited as a failed login but does not increment the password-failure counter used for account lockout.

### Microsoft Entra ID (optional)

Enable it by setting all three of `AZURE_AD_CLIENT_ID`, `AZURE_AD_CLIENT_SECRET`, and `AZURE_AD_TENANT_ID`. Partial configuration fails startup validation. Configuration comes from the environment only; the setup wizard does not store these values.

- Sign-in is restricted to your tenant: the token's `tid` claim must equal `AZURE_AD_TENANT_ID`.
- The user's identity is the email-like claim from the token (`email`, then `preferred_username`, then `upn`), lowercased and used as the StockIMS username.
- Just-in-time (JIT) provisioning creates a standard `User` role account, never an administrator. Set `AZURE_AD_ALLOW_JIT_PROVISIONING=false` to require pre-created users. The example env file sets it to `false`; if the variable is unset, JIT is enabled and startup logs a warning.
- Restrict who can reach StockIMS with "Assignment required" and user or group assignment on the Entra Enterprise Application.
- Linking a Microsoft sign-in to an existing local account (one with a password) is rejected unless `AZURE_AD_ALLOW_ACCOUNT_LINKING=true`. Leave it off unless you have verified that every matching username belongs to the same person: when enabled, the first Microsoft sign-in converts the local account to a Microsoft account and removes its password.
- Disabled StockIMS users cannot sign in through Microsoft either.

## 3. Sessions

- Sessions are signed NextAuth JWTs stored in an `HttpOnly`, `SameSite=Lax` cookie. The cookie is `Secure` (and named `__Secure-next-auth.session-token`) when `NEXTAUTH_URL` starts with `https://`. Set `NEXTAUTH_URL` to your real HTTPS URL in production.
- Absolute lifetime is 12 hours. A 30-minute inactivity timeout applies, and the browser sends a heartbeat every 2 minutes while the app is open (`lib/session-expiry.ts`).
- On every session read, the server reloads the user from the database. The session is rejected if the user is disabled, deleted, or the stored session version no longer matches. Role and permission changes therefore take effect without a new sign-in.
- The session version is incremented on password changes, MFA changes, administrator password resets, and user enable/disable. This invalidates all earlier sessions for that user.
- Sessions are stateless JWTs, so there is no server-side token deny list. Logout clears the cookie and the client cache and is audited. If a token might have leaked, bump the user's session version (for example by resetting their password) or rotate `NEXTAUTH_SECRET`, which invalidates every session.
- Post-login redirects are limited to same-origin paths.
- If the database is briefly unavailable during session validation, the existing signed token is kept and re-validated on the next request. API authorization itself reads permissions from the database and fails closed.

## 4. CSRF, origin checks, and rate limiting

All of this is implemented in `middleware.ts`.

### CSRF protection

- Every `POST`, `PUT`, `PATCH`, and `DELETE` under `/api/` must carry an `X-CSRF-Token` header. Tokens are random values signed with HMAC-SHA-256 and verified in constant time (`lib/csrf.ts`). The signing key is `CSRF_SECRET` if set, otherwise `NEXTAUTH_SECRET`.
- The client obtains a token from `GET /api/csrf-token`, which requires a signed-in session (or a valid setup session during first-run setup).
- Tokens are stateless and not bound to a specific session. Their protection comes from being required in a custom header, combined with the origin check and `SameSite=Lax` cookies.
- Exemptions: `/api/auth/*` (NextAuth applies its own CSRF protection), `/api/setup/session` (bootstrap token exchange), and `/api/backup/external` (authenticated by its own token header, see [Backups](#10-backups)).

### Origin checks

If a request carries an `Origin` or `Referer` header, it must match the request's own origin, the `Host` header (with `X-Forwarded-Proto`), `STOCKIMS_APP_URL`, or `NEXTAUTH_URL`. Otherwise it is rejected with 403. Requests that carry neither header are still required to present a valid CSRF token.

### Rate limiting

Limits are counted per client key in process memory, in one-minute windows unless noted:

| Traffic | Limit |
| --- | --- |
| API, unauthenticated / with a session cookie | 180 / 2000 per minute |
| Credential sign-in and other auth endpoints | 50 per 5 minutes |
| Setup bootstrap (`/api/setup/session`) | 5 per 15 minutes |
| Uploads (documents, invoices) | 20 / 120 per minute |
| Search | 60 / 300 per minute |

Things to know:

- Sign-in and setup-unlock requests are always counted per client IP, even when a session cookie is present, so unverified cookies cannot be used to obtain fresh counters. Other API buckets use the session cookie as the key for signed-in users. Treat the in-app limits as a baseline and enforce perimeter limits at your proxy.
- Counters live in memory, so they reset on restart and are per instance. Running several replicas multiplies the effective limits. Add rate limiting at your reverse proxy or WAF as well.
- The client key is the client IP. By default (`STOCKIMS_TRUST_PROXY_HEADERS=false`) the app does not read `X-Forwarded-For`, so **all clients share one key** (`direct-client`). That is safe against spoofing but means the sign-in limit is shared by everyone behind the app.
- Set `STOCKIMS_TRUST_PROXY_HEADERS=true` only when the app is reachable exclusively through a reverse proxy that overwrites (not appends to) `X-Forwarded-For` and `X-Real-IP`. If the app is directly reachable with this flag on, any client can spoof its IP.
- Per-account lockout (five failures, 15 minutes) is enforced separately in `lib/auth.ts`.

## 5. Roles, permissions, and office scope

- Authorization is enforced in the API route handlers, not only by hiding UI. Each handler resolves the caller's permissions from the database (`lib/permissions.ts`) and checks them before touching data. A route-to-permission map in `lib/route-permissions.ts` also gates page navigation.
- Permissions are fine-grained keys (for example `equipment.assign`, `audit.view`, `manage.backups`) grouped as Core, People, Assets, Reports and Export, and Administration. The full list is in `lib/access-control.ts`. Action permissions require their matching view permission (for example `equipment.manage` requires `equipment.view`).
- A role has a permission set. A user can additionally carry per-user overrides that grant or revoke individual keys.
- Built-in roles: **Owner** (full access, bootstrapped by setup), **User**, **Inventory Manager**, **Help Desk**, and **Auditor** (read-only and workspace-wide). Only roles flagged as having full access bypass permission checks. Creating and editing roles is restricted to the Owner.
- **Office scope:** employees, equipment, accessories, consumables, components, licenses, networking, and reports are limited to the offices assigned to the user. Full-access roles and the built-in `Auditor` role see all offices. Records are checked by office on every read and write, so guessing an ID does not bypass scope.
- License category and networking office permissions add a second, per-user restriction for those areas.
- Disabled users have no permissions, and the Owner-only operations (roles, full-access changes) are not delegable through ordinary permission keys.

Recommendation: give day-to-day administrators a non-Owner role, keep the number of full-access users small, and review role changes in the audit log.

## 6. First-run setup and the bootstrap token

A fresh instance has no users. To prevent a stranger from claiming it first, setup requires a deployment secret:

1. Set `STOCKIMS_BOOTSTRAP_TOKEN` (at least 32 characters, distinct from other secrets) before first start.
2. In the setup wizard, the operator submits the token to `POST /api/setup/session`. The comparison is constant-time and rate-limited to 5 attempts per 15 minutes.
3. On success the server issues a signed, `HttpOnly`, `SameSite=Strict` setup cookie valid for 15 minutes. Every other `/api/setup/*` write endpoint requires that cookie.
4. When setup finishes, the instance records completion and **setup is permanently locked**: all setup endpoints return 403, and sign-in is refused until setup has completed.
5. Remote factory reset (`/api/setup/wipe`) and the old remote reset password (`/api/setup/password`) are disabled and return 410.

Operator guidance:

- Generate the token with `openssl rand -hex 32`. Do not reuse it for another secret. Startup validation rejects duplicates among `NEXTAUTH_SECRET`, `STOCKIMS_BOOTSTRAP_TOKEN`, and `STOCKIMS_INTEGRATION_SECRET`.
- Complete setup immediately after the first deployment, over HTTPS, before exposing the instance more widely.
- After setup the token is no longer used. You may keep it set (the app requires it at startup) but treat it as a secret.

## 7. Secrets and encryption keys

| Variable | Purpose | If lost or changed |
| --- | --- | --- |
| `NEXTAUTH_SECRET` | Signs session JWTs; fallback signing key for CSRF and setup cookies | All users are signed out |
| `STOCKIMS_BOOTSTRAP_TOKEN` | Authorizes first-run setup | Only matters before setup completes |
| `STOCKIMS_INTEGRATION_SECRET` | Encrypts integration credentials (AES-256-GCM) | Stored integration secrets cannot be decrypted and must be re-entered |
| `STOCKIMS_ENCRYPTION_KEY` | Encrypts TOTP secrets (AES-256-GCM) | Users with MFA cannot sign in until an administrator resets their MFA |
| `BACKUP_ENCRYPTION_KEY` | Encrypts backups (64 hex characters) | Existing encrypted backups cannot be restored |
| `STOCKIMS_BACKUP_TOKEN` | Optional, authorizes the external backup scheduler | Scheduler calls fail |
| `CSRF_SECRET` / `STOCKIMS_SETUP_SESSION_SECRET` | Optional overrides for CSRF and setup-cookie signing | Setup cookies and CSRF tokens reissue |
| `AZURE_AD_CLIENT_SECRET`, `STOCKIMS_STORAGE_SECRET_KEY`, `DATABASE_URL`, `STOCKIMS_STOCKY_API_KEY` | Third-party credentials | Per provider |

Startup validation (`lib/env-validation.ts`) fails fast if a required secret is missing, shorter than 32 characters, still contains a `replace-with-...` placeholder, or if the three primary secrets are not distinct. `NEXTAUTH_URL` and `STOCKIMS_APP_URL` must be HTTPS in production unless they point at loopback.

Guidance:

- Generate every secret randomly (`openssl rand -hex 32`). Never commit `.env`.
- Use your platform's secret store where available (Railway variables, AWS Secrets Manager or SSM, Docker secrets) instead of files on disk.
- Store `BACKUP_ENCRYPTION_KEY`, `STOCKIMS_ENCRYPTION_KEY`, and `STOCKIMS_INTEGRATION_SECRET` in a password manager or vault **separately from the backups themselves**. Losing them means losing the data they protect. There is no built-in key rotation or re-encryption tool.
- Rotating `NEXTAUTH_SECRET` is safe (users sign in again). Rotating the encryption keys requires re-entering the data they protect.
- The app's runtime environment holds all of these secrets. Restrict who can read the container environment. The `pg_dump` and `pg_restore` child processes receive only system basics, libpq `PG*` settings, and the database password through `PGPASSWORD`. Application secrets are not passed to them, and the password never appears on the command line.

## 8. File uploads

Uploads are accepted for employee documents (20 MB per file, 10 files per request), equipment invoices and maintenance attachments (10 MB per file), and user and inventory images (inventory images are capped at 4 MB).

Controls, from `lib/security.ts` and the upload routes:

- Permission and office-scope checks run before the file is read.
- The declared MIME type must be in a per-route allow-list (for documents: PDF, JPEG, PNG, ZIP, RAR).
- The file's leading magic bytes must match the declared type.
- Filenames are sanitized (path components stripped, characters outside `A-Za-z0-9._-` replaced, length capped). Storage keys are generated by the server, so user input never forms a filesystem or object path. The extension must be on an allow-list.
- Files are stored in private S3-compatible storage (or a private local directory), never in `public/`. They are served only through authenticated endpoints. Document downloads set `X-Content-Type-Options: nosniff` and an explicit `attachment` or `inline` disposition.
- Avatars are processed with `sharp`. External avatar URLs (for example the Microsoft Entra `picture` claim) are only stored, rendered, or redirected to when they are HTTPS URLs on Microsoft identity hosts, and local avatar paths must stay on the same origin (`lib/avatar-url.ts`). Custom category icons accepted as SVG are passed through an allow-list sanitizer that removes scripts, event handlers, `style`, external references, and `href` attributes (`lib/svg-sanitizer.ts`).
- The upload endpoints have their own tighter rate limit (see [section 4](#4-csrf-origin-checks-and-rate-limiting)).

Limitations to be aware of: the magic-byte check inspects only the first bytes. The application does **not** scan uploads for malware, and ZIP/RAR contents are not inspected. If your users upload documents from untrusted sources, add antivirus scanning on your storage layer or a processing hook, and keep object storage private.

## 9. QR codes

- Employee and equipment QR codes encode an application URL, not data. The old unauthenticated "public QR" data endpoints (`/api/public/equipment/*`, `/api/public/employee/*`) are retired and return 410. The equipment QR page shows a notice only.
- Opening an employee QR URL redirects to the signed-in employee page; the visitor must authenticate and have `employees.view` plus office access to see anything. The QR protection setting (`qr_protection`) can disable QR-code access entirely.
- Shared equipment QR groups use unguessable tokens, but the token alone does not grant access to data. Scanning requires an authenticated, authorized session.
- Creating and revoking equipment QR codes requires `equipment.manage` and is audited.

Practical effect: a QR label that is photographed, shared, or left on a lost device does not disclose inventory data to someone without an account.

## 10. Backups

StockIMS creates PostgreSQL backups with `pg_dump` (custom format) to local persistent storage or private S3-compatible storage.

- **Encryption:** backups are encrypted with AES-256-GCM using `BACKUP_ENCRYPTION_KEY`. The authentication tag means altered, truncated, or wrong-key files fail to decrypt and are rejected during verify and restore.
- **Fail closed:** if `BACKUP_ENCRYPTION_KEY` is missing or malformed, creating a backup fails. Plaintext backups happen only if you explicitly set `ALLOW_UNENCRYPTED_BACKUPS=true`. Do not set it in production.
- **Access:** creating, listing, verifying, downloading, restoring, and deleting backups require the backup permission (`manage.backups`). Backup events (creation, verification, restore, deletion) are recorded in the audit log, and that event family cannot be switched off.
- **Filename safety:** backup names must match `backup_*.dump(.enc)` and contain no path components. Local backup folders must stay inside `STOCKIMS_BACKUP_LOCAL_PATH`.
- **Concurrency:** backup, restore, and delete operations are serialized by an in-process lock. It does not coordinate between multiple app instances, so run backup jobs from a single instance.
- **External scheduler:** if you set `STOCKIMS_BACKUP_TOKEN` (32+ characters) and select the external-scheduler trigger mode, `POST /api/backup/external` accepts the token in the `x-stockims-backup-token` header (constant-time comparison). Keep that token secret and call it only over HTTPS.
- **Restore** replaces the current database contents (`pg_restore --clean`). Restart the application afterward. Test restores regularly in a non-production environment.
- No plaintext dump is written to disk. `pg_dump` output is encrypted as it streams into the backup file (mode `0600`). On restore, the backup is decrypted and authenticated in memory and streamed to `pg_restore`, so a tampered file is rejected before anything reaches the database. Restores therefore need enough memory to hold one backup. Still use a private volume for the backup path.

Back up the encryption keys separately, and keep at least one copy of backups off the host that runs the application. See the [Technical guide](technical-guide.md) for scheduling and retention.

## 11. Integrations and secret handling

- Credentials entered for integrations (Slack/Teams webhook URLs, Microsoft/Intune/Jamf secrets and tokens, the Stocky API key) are encrypted with AES-256-GCM using `STOCKIMS_INTEGRATION_SECRET` (`lib/integration-secrets.ts`) before they are stored.
- The API returns masked values (`********`). Submitting a masked value back keeps the stored secret unchanged, so a settings page save does not overwrite or expose it.
- Integration configuration requires `manage.integrations` (or `manage.platformSettings` for the settings page). Configuration changes, tests, and syncs are audited.
- Slack and Teams webhook URLs must use HTTPS, and Slack URLs must be on Slack's hook hosts. The Teams webhook is only required to be HTTPS. Because the server makes outbound requests to administrator-supplied URLs, only trusted administrators should hold `manage.integrations`, and you should apply egress filtering if your network requires it.
- Secrets can be supplied through environment variables instead of the UI (for example `STOCKIMS_STOCKY_API_KEY`), which keeps them out of the database.
- Audit records redact fields named like secrets, tokens, and keys, and mask license keys to the last few characters.

## 12. Stocky AI assistant

Stocky is optional and disabled until an administrator configures a provider, model, and API key (or sets `STOCKIMS_STOCKY_API_KEY`).

Data flow for each question:

1. The signed-in user must hold `stocky.use`, and if the administrator restricted Stocky to specific users, must be on that list.
2. The question (max 2000 characters) and recent chat history go to your configured provider (OpenAI-compatible `/chat/completions`: OpenAI, OpenRouter, OpenCode, or a custom base URL) so a model can pick read-only lookup tools.
3. The server runs those tools against the database **as the requesting user**, applying the same office scope and permission rules as the rest of the application. Tool calls per question are capped, and result lists are limited in size.
4. The matching records are then sent to the provider as context so it can phrase an answer.
5. The answer is returned to the user.

What this means for you:

- **Inventory data leaves your infrastructure.** Anything a tool returns (employee names, equipment and serial/IMEI identifiers, office names, license details, activity summaries) is transmitted to the provider you configure. Choose a provider and data-processing terms you are comfortable with, or point the base URL at a self-hosted OpenAI-compatible endpoint. Do not enable Stocky if this is unacceptable.
- Stocky is read-only: it has no tools that create, change, or delete records, restore backups, or call integrations. Its instructions tell the model to refuse requests to bypass permissions or reveal secrets, but prompt instructions are not a security boundary. The boundary is the server-side tool layer.
- The provider API key is stored encrypted and masked in the API.
- License keys are masked (for example `****1A2B`) before tool results are sent to the provider. Full keys remain visible only in the StockIMS interface.
- Stocky is limited to users with `stocky.use`. Grant it deliberately.

## 13. Audit logging

- Audit records capture who acted (a user, or the `System` actor for automated events and failed sign-ins), the action, the entity, the entity ID, a timestamp, and details. Former users stay attributable after deletion.
- Events include sign-in success, failure, and logout; lockouts; user, role, permission, password, and MFA changes; employee onboarding and offboarding; equipment and license assignment, transfer, recovery, and retirement; imports, exports, integrations, QR changes, platform settings, and backup operations.
- Administrators can switch off individual event families under the audit settings. **Security-sensitive families (authentication, account security, and backups) cannot be switched off.**
- Details are redacted before storage: fields named like passwords, secrets, tokens, and API keys are replaced, and license keys are masked.
- Viewing the log requires `audit.view`. Audit and history data can be exported to spreadsheets with `export.run`.
- Audit logging is best-effort by design: a failure to write an audit record is logged to the server console and does not abort the underlying operation. Monitor application logs for `Failed to create audit log`.
- Audit rows live in the same PostgreSQL database and are not cryptographically tamper-evident. A database administrator can alter them. If you need stronger evidence, forward database or application logs to an append-only external system.
- The `ipAddress` recorded for sign-out is the value from `getClientIp`, so it is only meaningful when `STOCKIMS_TRUST_PROXY_HEADERS` is configured correctly. Failed sign-ins are recorded without an IP address.

## 14. Security headers and middleware

`middleware.ts` runs on every request except `/_next/static`, `/_next/image`, and `favicon.ico`. It applies, in order, the demo-mode mutation block (demo deployments only), rate limiting, then CSRF and origin checks for API requests, and finally sets headers.

Headers set on responses:

| Header | Value |
| --- | --- |
| `Content-Security-Policy` | Per-request nonce with `'strict-dynamic'` for scripts; `default-src 'self'`; `connect-src 'self'`; `frame-ancestors 'none'`; `base-uri 'self'`; `form-action 'self'`; `object-src blob:`; `img-src` allows self, `data:`, `blob:`, and CARTO map tiles; `style-src` uses the nonce, with inline style attributes allowed; `'unsafe-eval'` only outside production |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains`, sent in production when the request is HTTPS (directly or via `X-Forwarded-Proto: https`) |
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `DENY` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | camera, microphone, geolocation, payment, and USB disabled |
| `Cross-Origin-Opener-Policy` | `same-origin` |
| `Cross-Origin-Resource-Policy` | `same-origin` |
| `Cross-Origin-Embedder-Policy` | `credentialless` |

`next.config.js` applies HSTS, `nosniff`, Permissions-Policy, CORP, and COEP to the static assets that middleware skips, and disables the `X-Powered-By` header.

Notes:

- HSTS is not set over plain HTTP. Terminate TLS in front of the app and forward `X-Forwarded-Proto`.
- The map tiles come from `*.basemaps.cartocdn.com`. If you do not use maps and want a stricter CSP, remove those hosts from `img-src` in `middleware.ts`.
- Production error responses are sanitized to generic messages (`lib/security.ts`); details stay in server logs.

## 15. Deployment hardening checklist

Network and TLS

- [ ] Serve StockIMS only over HTTPS with TLS 1.2 or newer. Redirect HTTP to HTTPS at your proxy or load balancer. The app does not terminate TLS or redirect.
- [ ] Set `NEXTAUTH_URL` and `STOCKIMS_APP_URL` to the exact public HTTPS URL, with no trailing path. Origin checks and the secure cookie flag depend on them.
- [ ] Put the app behind a reverse proxy (nginx, Caddy, Traefik, a cloud load balancer). The provided compose file binds the app to `127.0.0.1` by default (`STOCKIMS_BIND_ADDRESS`) so that only a local proxy can reach it. Do not change that to `0.0.0.0` unless a firewall protects the port.
- [ ] The proxy must set `X-Forwarded-Proto` and `Host`, and must **overwrite** any client-supplied `X-Forwarded-For` / `X-Real-IP`.
- [ ] Set `STOCKIMS_TRUST_PROXY_HEADERS=true` only after the previous item is true and the app is not reachable except through the proxy. Otherwise leave it `false`.
- [ ] Add proxy-level rate limiting and request size limits (uploads up to 20 MB per file).

Data stores

- [ ] PostgreSQL is not published to the internet. In the provided compose file it has no published ports and is reachable only on the internal Docker network. On managed databases, use a private network or an allow-list, require TLS, and use a dedicated least-privilege role.
- [ ] Object storage (MinIO, S3, R2) is private, with no public bucket policy and a dedicated access key restricted to the StockIMS bucket. The compose file binds MinIO to `127.0.0.1`. Keep the console off the public network and change the default MinIO credentials.
- [ ] Enable disk or volume encryption for the database, object storage, and backup volumes.

Secrets and identity

- [ ] Replace every `replace-with-*` value with a random secret. Keep all primary secrets distinct.
- [ ] `BACKUP_ENCRYPTION_KEY` is set and `ALLOW_UNENCRYPTED_BACKUPS` is `false`. Encryption keys are stored apart from the backups.
- [ ] Complete setup immediately and confirm that `/api/setup/*` returns 403 afterward.
- [ ] Give most administrators a non-Owner role. Enable MFA for every local administrator. Disable local sign-in for people who use Microsoft sign-in by relying on Entra, and enforce MFA and conditional access in Entra.
- [ ] If using Entra: set `AZURE_AD_ALLOW_JIT_PROVISIONING=false` unless you want auto-created users, require assignment on the Enterprise Application, and keep `AZURE_AD_ALLOW_ACCOUNT_LINKING=false`.
- [ ] Never set `STOCKIMS_DEMO_MODE=true` on a production instance. It is intended for isolated public demos only.

Container and host

- [ ] Run the provided image as-is: it runs as a non-root user, drops all Linux capabilities, sets `no-new-privileges`, and limits processes, CPU, memory, and log size. Do not weaken these settings.
- [ ] Pin image versions or digests, rebuild regularly for base-image security fixes, and apply host OS updates. The compose file references `minio/minio:latest`; pin it to a specific release.
- [ ] Keep the app, backups, and storage on separate persistent volumes.

Operations

- [ ] Run `npm audit` (or your scanner of choice) and update dependencies on a regular schedule.
- [ ] Monitor `/api/health/ready` (database readiness) for uptime. Both it and the basic `/api/health` status are unauthenticated; `/api/health` returns extra detail (storage usage, last backup time) to signed-in users only.
- [ ] Ship application and proxy logs to central storage with a retention period that matches your policy.
- [ ] Schedule backups, copy them off-host, and rehearse a restore.
- [ ] Review users, roles, office assignments, and integration credentials periodically, and remove access when people leave.

## 16. Compliance disclaimer

StockIMS provides technical controls (access control, MFA, audit history, encrypted backups, secret handling) that can support your security and compliance program. It is **not certified** against ISO/IEC 27001, SOC 2, PCI DSS, HIPAA, GDPR, FedRAMP, or any other standard or framework, and nothing in this repository should be read as a statement of compliance or an assurance.

Certification and compliance attach to an organization's people, processes, infrastructure, and evidence as a whole, not to a single application. Whether a StockIMS deployment meets a given requirement depends on how you host, configure, monitor, and operate it. No software can be guaranteed free of vulnerabilities. The software is provided under the AGPL-3.0 license, without warranty. See [LICENSE](../LICENSE).
