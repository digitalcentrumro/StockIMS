# Setup wizard

The first time StockIMS starts against an empty database, it serves a protected setup wizard at `/setup`. The wizard creates your first Owner account and a baseline configuration. It does not create demo data or any predefined user accounts.

This guide assumes StockIMS is already running. If not, start with [Local Docker](deployment/local-docker.md), [Railway](deployment/railway.md) or [AWS](deployment/aws.md); the quick start is in [README-DOCKER.md](../README-DOCKER.md).

## Before you start

- The app is healthy and reachable at its final URL (`/api/health/ready` returns OK) and database migrations have completed.
- You have `STOCKIMS_BOOTSTRAP_TOKEN`, a random value of at least 32 characters set in your environment (`.env` for Docker, or your platform's variable settings).
- `NEXTAUTH_SECRET` is set (at least 32 characters). It signs the setup session cookie.
- You have decided on: the Owner's name and username, your organisation name and optional logo, and (for Advanced setup) your ticket URL format, QR policy and backup schedule.
- For backups: `BACKUP_ENCRYPTION_KEY` (exactly 64 hex characters) is set, and `ALLOW_UNENCRYPTED_BACKUPS=false`.

## Unlock setup

1. Open `/setup` on your StockIMS URL (for example `http://localhost:3000/setup`).
2. Paste `STOCKIMS_BOOTSTRAP_TOKEN` into **Bootstrap token** and unlock.

The token only unlocks first-time setup; it is not a password. Unlock attempts are rate limited (5 per 15 minutes per IP), and the setup session expires after 15 minutes. Once setup has completed, `/setup` is locked and cannot be used again.

## Choose a path

On the **Welcome** step choose:

- **Quick Configure** (recommended for most self-hosted installs): Owner account, optional branding, roles and default system settings. Ticketing, QR protection and backup scheduling can be set later. 6 steps.
- **Advanced Setup**: adds Ticketing, QR Protection and Backups. Use it when you already know your policies. 9 steps.

Everything can be changed later under **Manage**.

## Steps

### Owner Account

Creates the first account, assigned the Owner role (full access).

- **Full Name**: a named administrator rather than a shared identity.
- **Username**: unique; used for sign-in.
- **Password**: at least 12 characters with an upper-case letter, a lower-case letter, a number and a special character.

The wizard only creates a local Owner. Microsoft Entra SSO cannot be set up in the wizard; configure it afterwards (see [After setup](#after-setup)). Keep the local Owner as your break-glass administrator even if you later enable SSO.

### Branding

All fields are optional and can be changed later.

- **Workspace / Company Name**
- **Website URL**
- **Application Description**
- **Company Logo**: JPEG, PNG or WebP, up to 2 MB. If empty, the StockIMS logo is used.

### Ticketing (Advanced)

Controls how ticket references are formatted and linked.

- **Ticket Platform**: Jira / Jira Service Management, ServiceNow, Zendesk, Freshservice / Freshdesk, Azure DevOps Boards, GitHub Issues, GitLab Issues, Linear, YouTrack, Monday.com, ClickUp, Zoho Desk, ManageEngine ServiceDesk Plus, or Other / Custom.
- **URL Structure**: a link to a real ticket with the ticket ID replaced by `{ticket}`, for example `https://yourcompany.atlassian.net/browse/{ticket}`.
- **Onboarding / Offboarding / Request / Purchase Ticket Format**: match the formats your organisation uses.

**Skip (Use Defaults)** if you have no ticket platform; do not invent values.

### QR Protection (Advanced)

**Enable QR Protection** shows QR codes for equipment and employees. Scanning requires a signed-in StockIMS session; there is no public or PIN-based access. When disabled, QR widgets and printable QR labels are hidden.

### Backups (Advanced)

- **Enable Backups**: requires `BACKUP_ENCRYPTION_KEY` to be set, otherwise saving fails.
- **Trigger Mode**: *App scheduler* (the app runs backups on the interval), *External scheduler* (your cron/service triggers them), or *Manual only*.
- **Backup Destination**: *Local / Docker volume* or *S3-compatible bucket*. With the bundled Compose file, local backups go to the `stockims-backups` volume.
- **Backup Frequency** and **Retention Period**: the defaults are every 8 hours and 30 days. Choose values that match your recovery needs.
- **Local Backup Folder**: defaults to `backups/`.

Store `BACKUP_ENCRYPTION_KEY` separately from the backup files. Losing it makes encrypted backups unrecoverable; leaking it removes their protection.

### Roles

Select **Create Roles & Continue**. StockIMS creates five system roles: Owner, Inventory Manager, Help Desk, Auditor and User. Review their permissions under **Manage** before creating other accounts, and avoid granting Owner for routine work. Custom roles can be created later.

### Review

Check every value; go back to correct anything before applying. Do not share screenshots that contain passwords, tokens or keys.

### Complete

Finishing the wizard applies the configuration, creates the default equipment categories and any missing core settings (defaults are used for steps you skipped), and shows a success page. Sign in with the Owner account on the normal sign-in page. If setup reports an error, check the application logs and database connectivity before retrying.

## After setup

1. Sign in as the Owner and enable MFA from your profile page. Store recovery information safely.
2. Confirm the workspace name and logo.
3. Add your first office (address, country, phone, manager).
4. Review default equipment categories and serial/IMEI rules.
5. Create a limited, non-Owner user and confirm its permissions and office scope.
6. Create a test employee and equipment record; assign, transfer and recover it.
7. Generate and open an equipment QR code, both signed in and in a signed-out browser (it should require sign-in).
8. Upload and download a test document to confirm file storage works.
9. Check the Audit Log shows the correct actor.
10. Under **Manage > Backups**, create and verify an encrypted backup, then test a restore.
11. Configure and test notification channels.
12. Optional Microsoft Entra SSO: follow **Manage > Integrations > Azure SSO > Instructions**. Credentials (`AZURE_AD_CLIENT_ID`, `AZURE_AD_CLIENT_SECRET`, `AZURE_AD_TENANT_ID`) are set as environment variables and require a restart; they cannot be saved inside the app.
13. Remove test data before importing production records.

See [Security](security.md) for hardening guidance and the [Technical guide](technical-guide.md) for how the application is put together.

## Troubleshooting

| Symptom | Resolution |
| --- | --- |
| "STOCKIMS_BOOTSTRAP_TOKEN must be configured with at least 32 characters" | The variable is unset or too short. Set it and restart or redeploy. |
| Token rejected ("Invalid bootstrap token") | The value does not match the running environment. Check for stray spaces, and confirm the container was recreated after you changed `.env` (`docker compose up -d`). |
| "Too many setup access attempts" | Wait 15 minutes. |
| Setup session expired | Unlock again with the token (sessions last 15 minutes). |
| Setup is locked or redirects to sign-in | Setup has already been completed. Sign in with the existing Owner account. |
| Database or migration error | Confirm PostgreSQL is healthy, `DATABASE_URL` is correct and the `migrate` service finished (`docker compose logs migrate`). |
| Logo or documents do not persist | Confirm persistent storage: the Compose volumes or your S3-compatible bucket. Do not rely on a container's ephemeral filesystem. |
| Backups cannot be enabled | `BACKUP_ENCRYPTION_KEY` must be exactly 64 hex characters. Also check storage permissions and free space. |
