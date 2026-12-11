# Security policy

DeskAuto runs AI agents with real computers, logins and a secrets vault, so security reports matter a lot to us.

## Reporting a vulnerability

Please **do not open a public issue**. Report it privately through GitHub: [Report a vulnerability](https://github.com/hny287/deskAuto/security/advisories/new).

Include what you found, how to reproduce it, the version or commit, and its impact. Never include real API keys, Vault values or other people's data. We aim to reply within a few days and will credit you in the fix unless you'd rather not be named.

## Scope

In scope: authentication and roles, the Vault and secret handling, the live-view proxy, the MCP server and API keys, isolation between users' sessions, and anything that sends data somewhere the user did not connect.

Out of scope: what an agent does on a site you pointed it at, prompt injection from web pages you asked it to read (keep tools that change things on Ask for sensitive work), and deployments without the documented protections (no TLS proxy, no `APP_PASSWORD`, a public Postgres).
