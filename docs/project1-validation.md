# Project 1 - Validation Evidence

## Automated validation

Run:

```powers
npm test
```

Tests cover:

- Schema and demo seed completeness.
- Product stock integrity.
- Audit record creation.
- Invoice-to-order linkage.

## Manual acceptance tests

| Test | Steps | Expected result |
|---|---|---|
| Customer login | Sign in as customer | Customer sees own orders only |
| Empty cart | Submit no quantities | Error: select or enter an item |
| Stock overflow | Increase quantity above stock | HTTP 409 and no inventory change |
| Valid order | Select one or more in-stock items | Stock decreases and invoice is created |
| Status update | Admin/sales changes pending to confirmed | Order status changes |
| Cancellation | Cancel a pending or confirmed order | Stock is restored and invoice is void |
| Admin controls | Admin updates price and stock | Product record updates and audit log is created |
| Unauthorized action | Customer attempts admin-only action | HTTP 403 |

## Known limitations

- SQLite is demo-friendly, not horizontally scaled.
- Invoice tax is fixed at 5% for demonstration.
- Invoice PDF download is not generated.
- Authentication uses development JWT configuration unless environment variables are changed.
