const bcrypt = require("bcryptjs");
const db = require("./database");

async function seed() {
  if (db.get("SELECT COUNT(*) AS count FROM users").count > 0) {
    const firstOrder = db.get("SELECT * FROM orders ORDER BY id LIMIT 1");
    if (firstOrder && db.get("SELECT COUNT(*) AS count FROM invoices").count === 0) {
      db.run("INSERT OR IGNORE INTO invoices (order_id,invoice_number,subtotal,tax,total,status) VALUES (?,?,?,?,?,?)",
        [firstOrder.id, `INV-2026-${String(firstOrder.id).padStart(6,"0")}`, firstOrder.total, 0, firstOrder.total, "paid"]);
    }
    return;
  }

  const password = await bcrypt.hash("Demo@123", 10);
  db.run("INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?), (?,?,?,?), (?,?,?,?), (?,?,?,?), (?,?,?,?)",
    ["Admin User","admin@arrowstack.demo",password,"admin",
     "Sales Manager","sales@arrowstack.demo",password,"sales",
     "Jordan Lee","employee@arrowstack.demo",password,"employee",
     "Alex Customer","customer@arrowstack.demo",password,"customer",
     "Support Agent","support@arrowstack.demo",password,"support"]);

  db.run(`INSERT INTO products (name,sku,price,stock,category) VALUES
    ('Industrial Printer','PRN-100',1299,18,'Hardware'),
    ('Safety Gloves','GLV-240',24.5,0,'Safety'),
    ('Label Rolls','LBL-080',8.75,420,'Supplies'),
    ('Barcode Scanner','SCN-300',189,43,'Hardware'),
    ('Packing Tape','TAP-050',6.25,160,'Packaging')`);

  const customer = db.get("SELECT id FROM users WHERE email='customer@arrowstack.demo'");
  db.run("INSERT INTO orders (customer_id,status,total) VALUES (?, 'fulfilled', 1944.25)", [customer.id]);
  db.run("INSERT INTO order_items (order_id,product_id,quantity,unit_price) VALUES (1,1,1,1299),(1,3,25,8.75)");
  db.run("INSERT OR IGNORE INTO invoices (order_id,invoice_number,subtotal,tax,total,status) VALUES (1,'INV-2026-000001',1517.75,75.89,1593.64,'paid')");

  const employee = db.get("SELECT id FROM users WHERE email='employee@arrowstack.demo'");
  const support = db.get("SELECT id FROM users WHERE email='support@arrowstack.demo'");
  db.run(`INSERT INTO service_requests (employee_id,assignee_id,title,description,category,priority,status,sla_hours,due_at) VALUES
    (?, ?, 'Laptop overheating', 'Fan noise and thermal shutdowns during meetings', 'IT', 'high', 'in_progress', 8, datetime('now', '+4 hours')),
    (?, ?, 'New monitor request', 'Dual monitor setup for design work', 'Facilities', 'medium', 'open', 24, datetime('now', '+18 hours')),
    (?, ?, 'Payroll portal issue', 'Unable to download tax form', 'HR', 'urgent', 'resolved', 4, datetime('now', '-1 hour'))`,
    [employee.id,support.id,employee.id,support.id,employee.id,support.id]);

  db.run(`INSERT INTO subscription_plans (name,price_monthly,limits_json) VALUES
    ('Starter',19,'{"seats":5,"usage":1000}'),
    ('Growth',49,'{"seats":25,"usage":10000}'),
    ('Scale',149,'{"seats":100,"usage":100000}')`);
  db.run(`INSERT INTO subscribers (name,email,plan_id,status) VALUES
    ('Northwind Labs','billing@northwind.demo',2,'active'),
    ('Brightstar Co','billing@brightstar.demo',3,'active'),
    ('Cedar Works','billing@cedar.demo',1,'paused'),
    ('Redwood Media','billing@redwood.demo',2,'active')`);
  db.run(`INSERT INTO usage_records (subscriber_id,metric,units) VALUES
    (1,'api_calls',820),(1,'api_calls',940),(2,'api_calls',7400),(2,'storage_gb',180),
    (3,'api_calls',220),(4,'api_calls',5100),(4,'storage_gb',95)`);
  db.run(`INSERT INTO billing_events (subscriber_id,amount,status,description) VALUES
    (1,49,'paid','November Growth invoice'),
    (2,149,'paid','November Scale invoice'),
    (3,19,'pending','November Starter invoice'),
    (4,49,'paid','November Growth invoice')`);
  db.run("INSERT INTO audit_log (actor_id,action,entity,entity_id,metadata_json) VALUES (1,'seed','system','startup','{}')");
}

module.exports = seed;
