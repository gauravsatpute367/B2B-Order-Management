# Project 1 - B2B Order Management Platform

## Stakeholders and outcome

- Primary stakeholder: Distributor operations manager.
- Supporting users: Sales managers and B2B customers.
- Decision enabled: Accept, confirm, fulfil or cancel orders based on current stock and customer demand.
- Measured outcomes: Order count, order revenue, stock accuracy and invoice availability.

## Inputs

- Authenticated user identity and role.
- Product catalog records.
- Cart quantities.
- Order status transitions.
- Admin product price and stock updates.

## Outputs

- Validated order records.
- Updated product inventory.
- Itemized invoices.
- Status history through audit logs.
- REST API responses and UI views.

## Scope boundaries

Included: RBAC, catalog, cart, orders, stock validation, invoices, audit log and Docker deployment.

Excluded from this demo: Real payment gateway, freight/tax jurisdiction integration, PDF file storage, ERP integration and email delivery.

## Success criteria

- A customer can place an order only when every quantity is valid and stock is sufficient.
- Placing an order decreases stock and creates a linked invoice.
- Cancelling an active order restores stock and voids the invoice.
- Sales/admin users can update order status.
- Admin users can update stock and price.
- Mutations create audit entries.
- The mentor can reproduce the setup using this README.

## Data model

- `users`
- `products`
- `orders`
- `order_items`
- `invoices`
- `audit_log`

See `server/migrations/001_project1_schema.sql` for the baseline schema.
