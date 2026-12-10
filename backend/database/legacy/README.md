# Legacy prototype files — do not use

This folder holds the first prototype database scripts:

- `schema.sql.disabled` — the old 6-table schema.
- `init.js.disabled` — the old database setup script.

The extensions are changed on purpose. `node`, `npm` and the migration runner ignore these files, so they cannot create the old schema by accident.

The old schema conflicts with the current migration: it puts `quantity` and `expiry_date` on `medicines`, while stock and expiry now live in `medicine_batches`.

Use `npm run db:migrate` from the `backend` folder instead. See `docs/database.md`.
