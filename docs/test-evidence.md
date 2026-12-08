# Test Evidence

Run:

```powers
npm test
```

Record date, environment and result for mentor review.

The automated test suite covers:

- Schema initialization.
- Demo account, product and SaaS seed completeness.
- Relational data availability.
- Stock data integrity.
- Audit log availability.

Manual browser review:

1. Sign in as admin.
2. Open Order Management and verify catalog, stock and order status controls.
3. Sign in as employee and submit an IT high-priority request.
4. Sign in as support and move the request to resolved.
5. Open Subscription SaaS as admin and verify MRR, subscribers and usage bars.
6. Open the Audit Trail and verify mutation/login records.
