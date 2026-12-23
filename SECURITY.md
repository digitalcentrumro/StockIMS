# Security Policy

## Reporting a vulnerability

Please **do not** open a public GitHub issue for security problems.

Report vulnerabilities privately through GitHub: open the repository's **Security** tab and click **Report a vulnerability** ([direct link](https://github.com/digitalcentrumro/StockIMS/security/advisories/new)).

Please include:

- a description of the issue and its impact;
- steps to reproduce or a proof of concept;
- the affected version or commit, and your deployment type (Docker, Railway, AWS, ...).

You can expect an acknowledgement within a few days. Please give the maintainer reasonable time to release a fix before disclosing the issue publicly. StockIMS is a volunteer-maintained project and does not offer a bug bounty.

## Supported versions

Security fixes are made on the `main` branch and included in the next release. Please stay on the latest release.

## Hardening your installation

StockIMS is self-hosted, so you are responsible for securing your own deployment. See the [security model and hardening guide](docs/security.md) for HTTPS, reverse proxy, secrets, backups, and access-control recommendations.
