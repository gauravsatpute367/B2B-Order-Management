const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const testDatabaseDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "arrowstack-tests-"));
process.env.DATABASE_PATH = path.join(testDatabaseDirectory, "test.sqlite");
const db = require("../server/database");
const seed = require("../server/seed");

test.after(() => fs.rmSync(testDatabaseDirectory, { recursive: true, force: true }));

test("database initializes with all three project datasets", async () => {
  await db.initialize();
  await seed();
  assert.equal(db.get("SELECT COUNT(*) AS count FROM users").count, 5);
  assert.equal(db.get("SELECT COUNT(*) AS count FROM products").count, 5);
  assert.ok(db.get("SELECT COUNT(*) AS count FROM service_requests").count >= 3);
  assert.ok(db.get("SELECT COUNT(*) AS count FROM subscribers").count >= 4);
  assert.ok(db.get("SELECT COUNT(*) AS count FROM billing_events").count >= 4);
});

test("stock constraints prevent negative product inventory", async () => {
  await db.initialize();
  await seed();
  const product = db.get("SELECT * FROM products WHERE stock=0 LIMIT 1");
  assert.ok(product);
  assert.equal(product.stock, 0);
  assert.throws(() => db.run("UPDATE products SET stock=-1 WHERE id=?", [product.id]));
});

test("audit table can retain mutation records", async () => {
  await db.initialize();
  await seed();
  const before = db.get("SELECT COUNT(*) AS count FROM audit_log").count;
  db.run("INSERT INTO audit_log (action,entity,entity_id,metadata_json) VALUES (?,?,?,?)",
    ["test","validation","1","{}"]);
  const after = db.get("SELECT COUNT(*) AS count FROM audit_log").count;
  assert.equal(after, before + 1);
});

test("project 1 invoice records are linked to orders", async () => {
  await db.initialize();
  await seed();
  const invoice = db.get(`SELECT i.*, o.id order_id FROM invoices i
    JOIN orders o ON o.id=i.order_id LIMIT 1`);
  assert.ok(invoice);
  assert.match(invoice.invoice_number, /^INV-\d{4}-\d{6}$/);
  assert.equal(invoice.status, "paid");
});

test("database transactions persist once at commit and roll back on failure", async () => {
  await db.initialize();
  await seed();
  const before = db.get("SELECT COUNT(*) AS count FROM audit_log").count;
  assert.throws(() => db.transaction(() => {
    db.run("INSERT INTO audit_log (action,entity,entity_id) VALUES (?,?,?)", ["test","transaction","rollback"]);
    throw new Error("force rollback");
  }), /force rollback/);
  assert.equal(db.get("SELECT COUNT(*) AS count FROM audit_log").count, before);

  db.transaction(() => {
    db.run("INSERT INTO audit_log (action,entity,entity_id) VALUES (?,?,?)", ["test","transaction","commit"]);
  });
  assert.equal(db.get("SELECT COUNT(*) AS count FROM audit_log").count, before + 1);
});
