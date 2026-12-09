# English psychology checklist deployment — 2026-10-31

Deployed to https://inguardy.com using the existing production server and application service.

- Updated only `src/app/api/journal/checklists/route.ts`, `src/app/journal/checklists/page.tsx`, and migration `20261031090000_english_default_checklists`.
- Production had one active Persian psychology template with five items and no default. The migration translated its title, description and five options to English and enabled it as the default. Existing IDs and all other fields were verified against the backup.
- The editor now loads saved content directly, preventing translated display text from being saved over the English defaults.
- Fresh installations seed English starter content with Psychology as the default. Existing installations retain any previously selected active default.

## Deployment and validation

- Built production successfully into `/opt/tradivix/app/.next-checklists-20261031`.
- Applied the migration with `prisma migrate deploy`; it was the only pending migration.
- Restarted `inguardy-app` using `/etc/systemd/system/inguardy-app.service.d/zz-checklists-build.conf`.
- Verified the public login page returns HTTP 200 and the public checklist API returns HTTP 200 with the English psychology title, description, all five options, and `isDefault: true`.
- Verified the service is active and deployed source and migration SHA-256 hashes match the local files.
- Local TypeScript and targeted ESLint checks passed before deployment. The migration was also checked using temporary PostgreSQL tables, including preserving checked answers, notes, progress, custom content and an existing default.

## Recovery

Previous sources, service overrides and a private checklist-data backup are in `/opt/tradivix/checklists-release-20261031/backup/`. The previous application build remains `.next-trades-20261004T055529Z`. Removing the new `zz-checklists-build.conf` override and restarting the service selects the previous build. The data translation is compatible with that build.
