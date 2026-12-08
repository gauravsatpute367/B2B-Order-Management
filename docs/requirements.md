# Requirements and Acceptance Matrix

## Stakeholders

- Distributor operations manager: inventory and order visibility.
- Sales manager: customer orders and fulfillment updates.
- Employees and support agents: internal request intake and resolution.
- SaaS owner: subscriber, usage and billing insight.

## Success measures

- Demo user can authenticate and access only permitted role actions.
- A customer can place an order only when stock is available.
- An employee can submit a categorized request with a calculated SLA date.
- Support/admin users can move requests through a controlled status workflow.
- Admin/sales users can review SaaS subscribers and usage.
- Mutations create audit records.

## Acceptance mapping

| Requirement | Implementation evidence |
|---|---|
| Role-based access | JWT middleware and role authorization in `server/index.js` |
| REST API | Express routes under `/api` |
| Relational database/migrations | SQL bootstrap in `server/database.js`; seeded data in `server/seed.js` |
| Validation/error handling | Required-field checks, enum checks, stock checks and HTTP status responses |
| Audit records | `audit_log` table and mutation logging |
| Deployment-ready config | Environment variables, Dockerfile and Docker Compose |
| Testing evidence | `npm test` and test artifacts |

## Edge cases handled

- Empty or missing order items.
- Invalid quantity or unknown product.
- Insufficient stock.
- Invalid request category or status.
- Invalid credentials.
- Forbidden role access.
- Missing JWT token.
