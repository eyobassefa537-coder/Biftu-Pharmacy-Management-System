# Legacy prototype code — do not use

This folder holds code from the first prototype, before the phase 1 schema:

- `prototype-src/routes/` — the old routes. They query the old tables
  (`medicines.quantity`, `roles` as a text column) and are not mounted.
- The old database scripts are in `backend/database/legacy/`.

The current code is in `backend/app.js`, `routes/`, `controllers/`,
`services/`, `middleware/`, `config/` and `utils/`.
