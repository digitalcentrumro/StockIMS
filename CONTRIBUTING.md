# Contributing to StockIMS

Thanks for your interest in improving StockIMS! Bug reports, feature ideas, documentation fixes, and pull requests are all welcome.

## Reporting bugs and requesting features

- Search [existing issues](https://github.com/digitalcentrumro/StockIMS/issues) first.
- For bugs, include: what you did, what you expected, what happened, your deployment type (Docker, Railway, AWS, dev), and relevant logs with any secrets removed.
- **Security vulnerabilities must not be reported in public issues.** Follow [SECURITY.md](SECURITY.md).

## Development setup

Requirements: Node.js 20+, PostgreSQL (16+; 18 recommended), and optionally Docker.

```bash
git clone https://github.com/digitalcentrumro/StockIMS.git
cd StockIMS
npm ci --legacy-peer-deps
cp .env.client.example .env   # set DATABASE_URL to your local database and fill in the secrets
npm run db:deploy
npm run dev
```

Open <http://localhost:3000> and complete the setup wizard with your `STOCKIMS_BOOTSTRAP_TOKEN`.

## Pull requests

1. Fork the repository and create a branch from `main`.
2. Keep changes focused. One feature or fix per pull request is easier to review.
3. Before opening the PR, make sure these pass:

   ```bash
   npm run typecheck
   npm run lint
   npm run build
   ```

4. **Database changes:** edit `prisma/schema.prisma` and create a migration with `npm run db:migrate -- --name short_description`. Never edit a migration that has already been released; add a new one instead.
5. **Security-sensitive code** (authentication, permissions, CSRF, file uploads, backups, public QR routes): explain the threat model in the PR description.
6. Update the docs in `docs/` when you change behavior, configuration, or environment variables.

## License of contributions

StockIMS is licensed under the [GNU AGPL v3 or later](LICENSE). By submitting a contribution, you agree that it is licensed under the same terms.
