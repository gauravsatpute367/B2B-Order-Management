# Decision Log

## 2026-12-07

### Combined portfolio application

Selected a shared monorepo to make all three handbook projects runnable through one installation. A shared login, API, database and audit system reduces setup effort while each project remains a clearly separated workflow.

### SQLite / SQL.js

SQLite was selected for zero-configuration local setup and Docker persistence. The handbook explicitly permits documented stack alternatives. A PostgreSQL migration is documented as the next production step.

### Simulated billing

No external payment provider credentials are used. Billing events are seeded and displayed locally to demonstrate SaaS analytics without payment-card data or unsafe external testing.

### RBAC roles

Admin, sales, customer, employee and support roles cover the stakeholder interactions represented by the three projects.
