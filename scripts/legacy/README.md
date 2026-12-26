# Legacy Debug & Maintenance Scripts

These scripts were moved out of the repository root during Phase 1 security cleanup.
They are **not** safe to run against production databases without inspection — several
delete all rows (`clear*.ts`, `clear_all.js`) or mutate user privileges directly (`upgrade_user.ts`).

Do not import them from application code.
