const express = require("express");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const path = require("path");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { randomUUID } = require("crypto");
const db = require("./database");
const seed = require("./seed");

const app = express();
const PORT = process.env.PORT || 3001;
const JWT_SECRET = process.env.JWT_SECRET || "development-only-change-me";
const isProduction = process.env.NODE_ENV === "production";

if (isProduction && (JWT_SECRET.length < 32 || JWT_SECRET === "development-only-change-me")) {
  throw new Error("Set a unique JWT_SECRET of at least 32 characters in production.");
}

app.use(helmet({
  contentSecurityPolicy: isProduction ? {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'","'unsafe-inline'","https://fonts.googleapis.com"],
      styleSrcAttr: ["'unsafe-inline'"],
      fontSrc: ["'self'","data:","https://fonts.gstatic.com"],
      imgSrc: ["'self'","data:"],
      connectSrc: ["'self'"],
      "upgrade-insecure-requests": null
    }
  } : false
}));
app.use(express.json({ limit: "32kb" }));
const trustedProxyHops = Number(process.env.TRUST_PROXY);
if (Number.isInteger(trustedProxyHops) && trustedProxyHops > 0) app.set("trust proxy", trustedProxyHops);

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many authentication attempts. Try again later." }
});
const registrationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Registration limit reached. Try again later." }
});

function audit(actorId, action, entity, entityId, metadata = {}) {
  db.run("INSERT INTO audit_log (actor_id,action,entity,entity_id,metadata_json) VALUES (?,?,?,?,?)",
    [actorId || null, action, entity, String(entityId), JSON.stringify(metadata)]);
}

function authenticate(req, res, next) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) return res.status(401).json({ error: "Authentication required" });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    const session = db.get(`SELECT id,user_id FROM auth_sessions
      WHERE id=? AND revoked_at IS NULL AND datetime(expires_at)>datetime('now')`, [req.user.jti]);
    const user = session && db.get("SELECT id,name,email,role,is_active FROM users WHERE id=?", [session.user_id]);
    if (!user || !user.is_active) return res.status(401).json({ error: "Session is no longer active" });
    req.sessionId = session.id;
    req.user = { id: user.id, name: user.name, email: user.email, role: user.role };
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired token" });
  }
}

function authorize(...roles) {
  return (req, res, next) => roles.includes(req.user.role) ? next() : res.status(403).json({ error: "Forbidden" });
}

function orderIdPattern(value) {
  const search = String(value).trim();
  if (/^AS[-#]?$/i.test(search)) return "";
  const normalized = search.replace(/^AS[-#]?/i,"").replace(/^0+(?=\d)/,"");
  return `%${normalized}%`;
}

app.get("/api/health", (req, res) => res.json({ status: "ok", time: new Date().toISOString() }));

function validPassword(password) {
  return typeof password === "string" && password.length >= 10 && password.length <= 128 &&
    /[a-z]/.test(password) && /[A-Z]/.test(password) && /\d/.test(password);
}

app.post("/api/auth/register", registrationLimiter, async (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const password = req.body?.password;
  if (name.length < 2 || name.length > 80) return res.status(400).json({ error: "Name must be between 2 and 80 characters" });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return res.status(400).json({ error: "Enter a valid email address" });
  if (!validPassword(password)) return res.status(400).json({ error: "Password must be 10-128 characters and include upper/lowercase letters and a number" });
  if (db.get("SELECT id FROM users WHERE email=?", [email])) return res.status(409).json({ error: "An account with that email already exists" });

  const passwordHash = await bcrypt.hash(password, 12);
  let user;
  try {
    user = db.transaction(() => {
      db.run("INSERT INTO users (name,email,password_hash,role,is_active) VALUES (?,?,?,'customer',1)", [name,email,passwordHash]);
      const created = db.get("SELECT id,name,email,role FROM users WHERE email=?", [email]);
      db.run("INSERT INTO user_preferences (user_id,theme) VALUES (?,'ocean')", [created.id]);
      audit(created.id, "register", "user", created.id);
      return created;
    });
  } catch (error) {
    if (db.get("SELECT id FROM users WHERE email=?", [email])) return res.status(409).json({ error: "An account with that email already exists" });
    throw error;
  }
  res.status(201).json({ user });
});

app.post("/api/auth/login", authLimiter, async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: "Email and password are required" });
  const normalizedEmail = String(email).trim().toLowerCase();
  const user = db.get("SELECT * FROM users WHERE email = ?", [normalizedEmail]);
  if (!user || !user.is_active || !(await bcrypt.compare(password, user.password_hash))) {
    db.run("INSERT INTO login_events (user_id,email,success,ip_address) VALUES (?,?,0,?)",
      [user?.id || null, normalizedEmail.slice(0,254), req.ip]);
    return res.status(401).json({ error: "Invalid credentials" });
  }
  const remember = req.body.remember === true;
  const sessionId = randomUUID();
  const expiresIn = remember ? "30d" : "8h";
  const durationMs = remember ? 30 * 86400000 : 8 * 3600000;
  const expiresAt = new Date(Date.now() + durationMs).toISOString();
  const token = jwt.sign({ id: user.id, name: user.name, role: user.role, email: user.email, jti: sessionId }, JWT_SECRET, { expiresIn });
  db.run("INSERT INTO auth_sessions (id,user_id,user_agent,ip_address,expires_at) VALUES (?,?,?,?,?)",
    [sessionId,user.id,String(req.get("user-agent") || "").slice(0,512),req.ip,expiresAt]);
  db.run("INSERT INTO login_events (user_id,email,success,ip_address) VALUES (?,?,1,?)", [user.id, normalizedEmail, req.ip]);
  audit(user.id, "login", "auth", user.id);
  res.json({ token, remember, user: { id: user.id, name: user.name, role: user.role, email: user.email } });
});

app.get("/api/auth/me", authenticate, (req, res) => res.json({ user: req.user }));

app.post("/api/auth/logout", authenticate, (req, res) => {
  db.run("UPDATE auth_sessions SET revoked_at=datetime('now') WHERE id=?", [req.sessionId]);
  audit(req.user.id, "logout", "auth_session", req.sessionId);
  res.json({ success: true });
});

app.get("/api/auth/sessions", authenticate, (req, res) => {
  res.json(db.all(`SELECT id,user_agent,ip_address,created_at,expires_at,
      CASE WHEN id=? THEN 1 ELSE 0 END is_current FROM auth_sessions
    WHERE user_id=? AND revoked_at IS NULL AND datetime(expires_at)>datetime('now')
    ORDER BY created_at DESC`, [req.sessionId,req.user.id]));
});

app.delete("/api/auth/sessions/:id", authenticate, (req, res) => {
  const session = db.get("SELECT id FROM auth_sessions WHERE id=? AND user_id=? AND revoked_at IS NULL",
    [req.params.id,req.user.id]);
  if (!session) return res.status(404).json({ error: "Session not found" });
  db.run("UPDATE auth_sessions SET revoked_at=datetime('now') WHERE id=?", [session.id]);
  audit(req.user.id, "revoke", "auth_session", session.id);
  res.json({ success: true });
});

app.get("/api/auth/login-history", authenticate, (req, res) => {
  res.json(db.all("SELECT success,ip_address,created_at FROM login_events WHERE user_id=? ORDER BY id DESC LIMIT 20", [req.user.id]));
});

app.get("/api/profile", authenticate, (req, res) => {
  const preferences = db.get("SELECT theme FROM user_preferences WHERE user_id=?", [req.user.id]);
  res.json({ user: req.user, preferences: preferences || { theme: "ocean" } });
});

app.patch("/api/profile", authenticate, (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : req.user.name;
  const theme = req.body?.theme;
  const themes = ["midnight","purple","ocean","gold","cyan","gradient"];
  if (name.length < 2 || name.length > 80) return res.status(400).json({ error: "Name must be between 2 and 80 characters" });
  if (theme !== undefined && !themes.includes(theme)) return res.status(400).json({ error: "Invalid theme" });
  const nextTheme = theme === undefined
    ? (db.get("SELECT theme FROM user_preferences WHERE user_id=?", [req.user.id])?.theme || "ocean")
    : theme;
  db.run("UPDATE users SET name=? WHERE id=?", [name,req.user.id]);
  db.run(`INSERT INTO user_preferences (user_id,theme) VALUES (?,?)
    ON CONFLICT(user_id) DO UPDATE SET theme=excluded.theme`, [req.user.id,nextTheme]);
  audit(req.user.id, "update_profile", "user", req.user.id, { name, theme: nextTheme });
  res.json({ user: db.get("SELECT id,name,email,role FROM users WHERE id=?", [req.user.id]),
    preferences: db.get("SELECT theme FROM user_preferences WHERE user_id=?", [req.user.id]) });
});

app.patch("/api/auth/password", authenticate, async (req, res) => {
  const currentPassword = req.body?.currentPassword;
  const newPassword = req.body?.newPassword;
  const user = db.get("SELECT password_hash FROM users WHERE id=?", [req.user.id]);
  if (!(await bcrypt.compare(String(currentPassword || ""), user.password_hash))) {
    return res.status(400).json({ error: "Current password is incorrect" });
  }
  if (!validPassword(newPassword)) return res.status(400).json({ error: "New password must be 10-128 characters and include upper/lowercase letters and a number" });
  db.run("UPDATE users SET password_hash=? WHERE id=?", [await bcrypt.hash(newPassword,12),req.user.id]);
  db.run("UPDATE auth_sessions SET revoked_at=datetime('now') WHERE user_id=? AND revoked_at IS NULL", [req.user.id]);
  audit(req.user.id, "change_password", "user", req.user.id);
  res.json({ success: true, message: "Password changed. Sign in again on your devices." });
});

app.get("/api/admin/users", authenticate, authorize("admin"), (req, res) => {
  res.json(db.all(`SELECT id,name,email,role,is_active,created_at FROM users ORDER BY created_at DESC`));
});

app.patch("/api/admin/users/:id", authenticate, authorize("admin"), (req, res) => {
  const target = db.get("SELECT id,role,is_active FROM users WHERE id=?", [req.params.id]);
  if (!target) return res.status(404).json({ error: "User not found" });
  const allowedRoles = ["admin","sales","employee","customer","support"];
  const role = req.body.role === undefined ? target.role : req.body.role;
  const isActive = req.body.isActive === undefined ? target.is_active : (req.body.isActive === true ? 1 : 0);
  if (!allowedRoles.includes(role) || ![0,1].includes(isActive)) return res.status(400).json({ error: "Invalid role or account state" });
  if (target.id === req.user.id && (!isActive || role !== "admin")) return res.status(400).json({ error: "You cannot disable or demote your own administrator account" });
  if (target.role === "admin" && target.is_active && (!isActive || role !== "admin") &&
      db.get("SELECT COUNT(*) count FROM users WHERE role='admin' AND is_active=1").count <= 1) {
    return res.status(409).json({ error: "At least one active administrator must remain" });
  }
  db.run("UPDATE users SET role=?,is_active=? WHERE id=?", [role,isActive,target.id]);
  if (!isActive) db.run("UPDATE auth_sessions SET revoked_at=datetime('now') WHERE user_id=? AND revoked_at IS NULL", [target.id]);
  audit(req.user.id, "update_account", "user", target.id, { role,isActive });
  res.json(db.get("SELECT id,name,email,role,is_active,created_at FROM users WHERE id=?", [target.id]));
});

app.get("/api/admin/login-history", authenticate, authorize("admin"), (req, res) => {
  res.json(db.all(`SELECT l.email,l.success,l.ip_address,l.created_at,u.name
    FROM login_events l LEFT JOIN users u ON u.id=l.user_id ORDER BY l.id DESC LIMIT 100`));
});

app.get("/api/dashboard", authenticate, (req, res) => {
  const isAdmin = req.user.role === "admin";
  const canSeeAll = ["admin","sales"].includes(req.user.role);
  const ownerClause = canSeeAll ? "" : "WHERE customer_id=?";
  const params = canSeeAll ? [] : [req.user.id];
  const users = isAdmin ? {
    total: db.get("SELECT COUNT(*) count FROM users").count,
    active: db.get("SELECT COUNT(*) count FROM users WHERE is_active=1").count,
    inactive: db.get("SELECT COUNT(*) count FROM users WHERE is_active=0").count
  } : null;
  res.json({
    orders: db.get(`SELECT COUNT(*) count,
      COALESCE(SUM(CASE WHEN status!='cancelled' THEN total ELSE 0 END),0) revenue
      FROM orders ${ownerClause}`, params),
    today: db.get(`SELECT COUNT(*) count FROM orders ${ownerClause}${ownerClause ? " AND" : "WHERE"} date(created_at)=date('now')`, params).count,
    last7Days: db.get(`SELECT COUNT(*) count FROM orders ${ownerClause}${ownerClause ? " AND" : "WHERE"} date(created_at)>=date('now','-6 days')`, params).count,
    month: db.get(`SELECT COUNT(*) count FROM orders ${ownerClause}${ownerClause ? " AND" : "WHERE"} strftime('%Y-%m',created_at)=strftime('%Y-%m','now')`, params).count,
    pending: db.get(`SELECT COUNT(*) count FROM orders ${ownerClause}${ownerClause ? " AND" : "WHERE"} status IN ('pending','confirmed')`, params).count,
    lowStock: db.get("SELECT COUNT(*) count FROM products WHERE active=1 AND stock <= 10").count,
    users,
    recentOrders: db.all(`SELECT o.id,o.status,o.total,o.created_at,u.name customer_name
      FROM orders o JOIN users u ON u.id=o.customer_id ${canSeeAll ? "" : "WHERE o.customer_id=?"}
      ORDER BY o.id DESC LIMIT 6`, params)
  });
});

app.get("/api/notifications", authenticate, (req, res) => {
  const items = [];
  if (["admin","sales"].includes(req.user.role)) {
    const pending = db.get("SELECT COUNT(*) count FROM orders WHERE status='pending'").count;
    const lowStock = db.get("SELECT COUNT(*) count FROM products WHERE active=1 AND stock <= 10").count;
    if (pending) items.push({ id:"pending-orders", title:`${pending} orders need review`, kind:"orders" });
    if (lowStock) items.push({ id:"low-stock", title:`${lowStock} products have low stock`, kind:"inventory" });
  } else {
    const pending = db.get("SELECT COUNT(*) count FROM orders WHERE customer_id=? AND status IN ('pending','confirmed')", [req.user.id]).count;
    if (pending) items.push({ id:"my-orders", title:`${pending} of your orders are in progress`, kind:"orders" });
  }
  res.json(items);
});

app.get("/api/search", authenticate, (req, res) => {
  const query = String(req.query.q || "").trim().slice(0,80);
  if (!query) return res.json({ products:[], orders:[] });
  const like = `%${query}%`;
  const orderLike = orderIdPattern(query);
  const products = db.all("SELECT id,name,sku,stock,price FROM products WHERE active=1 AND (name LIKE ? OR sku LIKE ?) ORDER BY name LIMIT 8", [like,like]);
  const canSeeAll = ["admin","sales"].includes(req.user.role);
  const orders = db.all(`SELECT o.id,o.status,o.total,u.name customer_name FROM orders o JOIN users u ON u.id=o.customer_id
    WHERE (CAST(o.id AS TEXT) LIKE ? OR u.name LIKE ?) ${canSeeAll ? "" : "AND o.customer_id=?"}
    ORDER BY o.id DESC LIMIT 8`, canSeeAll ? [orderLike,like] : [orderLike,like,req.user.id]);
  res.json({ products,orders });
});

app.get("/api/reports/orders.csv", authenticate, authorize("admin","sales"), (req, res) => {
  const rows = db.all(`SELECT o.id,o.created_at,u.name customer_name,u.email,o.status,o.total,i.invoice_number
    FROM orders o JOIN users u ON u.id=o.customer_id LEFT JOIN invoices i ON i.order_id=o.id
    ORDER BY o.id DESC`);
  const escape = value => {
    const text = String(value ?? "");
    const safe = /^[\t\r=+\-@]/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g,'""')}"`;
  };
  const csv = [["Order ID","Created","Customer","Email","Status","Total","Invoice"],
    ...rows.map(row => [row.id,row.created_at,row.customer_name,row.email,row.status,Number(row.total).toFixed(2),row.invoice_number])]
    .map(row => row.map(escape).join(",")).join("\r\n");
  res.set({ "Content-Type":"text/csv; charset=utf-8", "Content-Disposition":"attachment; filename=arrowstack-orders.csv" });
  res.send(csv);
});

app.get("/api/products", authenticate, (req, res) => {
  const search = String(req.query.search || "").trim().slice(0,80);
  const like = `%${search}%`;
  res.json(db.all(`SELECT * FROM products WHERE active=1 AND (?='' OR name LIKE ? OR sku LIKE ? OR category LIKE ?) ORDER BY name`,
    [search,like,like,like]));
});

app.patch("/api/products/:id", authenticate, authorize("admin"), (req, res) => {
  const product = db.get("SELECT * FROM products WHERE id=?", [req.params.id]);
  if (!product) return res.status(404).json({ error: "Product not found" });
  const stock = req.body.stock === undefined ? product.stock : Number(req.body.stock);
  const price = req.body.price === undefined ? product.price : Number(req.body.price);
  if (!Number.isInteger(stock) || stock < 0) return res.status(400).json({ error: "Stock must be a non-negative integer" });
  if (!Number.isFinite(price) || price < 0) return res.status(400).json({ error: "Price must be non-negative" });
  db.run("UPDATE products SET stock=?,price=? WHERE id=?", [stock, price, req.params.id]);
  audit(req.user.id, "update", "product", req.params.id, { stock, price });
  res.json(db.get("SELECT * FROM products WHERE id=?", [req.params.id]));
});

app.post("/api/orders", authenticate, authorize("customer","sales","admin"), (req, res) => {
  const items = Array.isArray(req.body.items) ? req.body.items : [];
  if (!items.length) return res.status(400).json({ error: "An order needs at least one item" });
  const requested = new Map();
  for (const item of items) {
    const productId = Number(item?.productId);
    const quantity = Number(item?.quantity);
    if (!Number.isSafeInteger(productId) || productId < 1 || !Number.isSafeInteger(quantity) || quantity < 1) {
      return res.status(400).json({ error: "Invalid product or quantity" });
    }
    const combined = (requested.get(productId) || 0) + quantity;
    if (!Number.isSafeInteger(combined)) return res.status(400).json({ error: "Requested quantity is too large" });
    requested.set(productId, combined);
  }
  let total = 0;
  const normalized = [];
  for (const [productId,quantity] of requested) {
    const product = db.get("SELECT * FROM products WHERE id=? AND active=1", [productId]);
    if (!product) return res.status(400).json({ error: "Invalid product or quantity" });
    if (product.stock < quantity) return res.status(409).json({ error: `Insufficient stock for ${product.name}` });
    normalized.push({ product, quantity });
    total += product.price * quantity;
  }
  const tax = Math.round(total * 0.05 * 100) / 100;
  const grandTotal = Math.round((total + tax) * 100) / 100;
  const { order, invoiceNumber } = db.transaction(() => {
    db.run("INSERT INTO orders (customer_id,status,total) VALUES (?,?,?)", [req.user.id, "pending", grandTotal]);
    const createdOrder = db.get("SELECT id FROM orders ORDER BY id DESC LIMIT 1");
    for (const { product, quantity } of normalized) {
      db.run("INSERT INTO order_items (order_id,product_id,quantity,unit_price) VALUES (?,?,?,?)",
        [createdOrder.id, product.id, quantity, product.price]);
      db.run("UPDATE products SET stock=stock-? WHERE id=?", [quantity, product.id]);
    }
    const number = `INV-${new Date().getUTCFullYear()}-${String(createdOrder.id).padStart(6,"0")}`;
    db.run("INSERT INTO invoices (order_id,invoice_number,subtotal,tax,total) VALUES (?,?,?,?,?)",
      [createdOrder.id, number, total, tax, grandTotal]);
    return { order: createdOrder, invoiceNumber: number };
  });
  audit(req.user.id, "create", "order", order.id, { subtotal: total, tax, total: grandTotal, invoiceNumber });
  res.status(201).json({ id: order.id, status: "pending", subtotal: total, tax, total: grandTotal, invoiceNumber });
});

app.get("/api/orders", authenticate, (req, res) => {
  const ownOnly = !["admin","sales"].includes(req.user.role);
  const search = String(req.query.search || "").trim().slice(0,80);
  const status = String(req.query.status || "").trim();
  if (status && !["pending","confirmed","fulfilled","cancelled"].includes(status)) {
    return res.status(400).json({ error: "Invalid order status filter" });
  }
  const sql = ownOnly
    ? `SELECT o.*, u.name AS customer_name FROM orders o JOIN users u ON u.id=o.customer_id
      WHERE o.customer_id=? AND (?='' OR u.name LIKE ? OR CAST(o.id AS TEXT) LIKE ?) AND (?='' OR o.status=?)
      ORDER BY o.id DESC`
    : `SELECT o.*, u.name AS customer_name FROM orders o JOIN users u ON u.id=o.customer_id
      WHERE (?='' OR u.name LIKE ? OR CAST(o.id AS TEXT) LIKE ?) AND (?='' OR o.status=?)
      ORDER BY o.id DESC`;
  const like = `%${search}%`;
  const orderLike = orderIdPattern(search);
  const params = ownOnly
    ? [req.user.id,search,like,orderLike,status,status]
    : [search,like,orderLike,status,status];
  res.json(db.all(sql, params));
});

app.patch("/api/orders/:id/status", authenticate, authorize("admin","sales"), (req, res) => {
  const status = String(req.body.status || "");
  if (!["pending","confirmed","fulfilled","cancelled"].includes(status)) return res.status(400).json({ error: "Invalid status" });
  const order = db.get("SELECT * FROM orders WHERE id=?", [req.params.id]);
  if (!order) return res.status(404).json({ error: "Order not found" });
  if (status === order.status) return res.json(order);
  const transitions = { pending:["confirmed","cancelled"], confirmed:["fulfilled","cancelled"], fulfilled:[], cancelled:[] };
  if (!transitions[order.status]?.includes(status)) {
    return res.status(409).json({ error: `Order cannot transition from ${order.status} to ${status}` });
  }
  db.transaction(() => {
    if (status === "cancelled") {
      const items = db.all("SELECT product_id,quantity FROM order_items WHERE order_id=?", [req.params.id]);
      for (const item of items) db.run("UPDATE products SET stock=stock+? WHERE id=?", [item.quantity,item.product_id]);
      db.run("UPDATE invoices SET status='void' WHERE order_id=?", [req.params.id]);
    }
    db.run("UPDATE orders SET status=? WHERE id=?", [status, req.params.id]);
    audit(req.user.id, "update_status", "order", req.params.id, { status });
  });
  res.json(db.get("SELECT * FROM orders WHERE id=?", [req.params.id]));
});

app.get("/api/orders/:id/details", authenticate, (req, res) => {
  const order = db.get(`SELECT o.*, u.name customer_name, u.email customer_email
    FROM orders o JOIN users u ON u.id=o.customer_id WHERE o.id=?`, [req.params.id]);
  if (!order) return res.status(404).json({ error: "Order not found" });
  if (!["admin","sales"].includes(req.user.role) && order.customer_id !== req.user.id) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const items = db.all(`SELECT oi.*, p.name product_name, p.sku
    FROM order_items oi JOIN products p ON p.id=oi.product_id WHERE oi.order_id=?`, [req.params.id]);
  const invoice = db.get("SELECT * FROM invoices WHERE order_id=?", [req.params.id]);
  res.json({ order, items, invoice });
});

app.get("/api/invoices", authenticate, (req, res) => {
  const ownOnly = !["admin","sales"].includes(req.user.role);
  const sql = ownOnly
    ? `SELECT i.*, o.customer_id, u.name customer_name FROM invoices i JOIN orders o ON o.id=i.order_id
       JOIN users u ON u.id=o.customer_id WHERE o.customer_id=? ORDER BY i.id DESC`
    : `SELECT i.*, o.customer_id, u.name customer_name FROM invoices i JOIN orders o ON o.id=i.order_id
       JOIN users u ON u.id=o.customer_id ORDER BY i.id DESC`;
  res.json(db.all(sql, ownOnly ? [req.user.id] : []));
});

app.get("/api/service-requests", authenticate, (req, res) => {
  const rows = ["employee","customer"].includes(req.user.role)
    ? db.all(`SELECT r.*, u.name employee_name, a.name assignee_name
      FROM service_requests r JOIN users u ON u.id=r.employee_id LEFT JOIN users a ON a.id=r.assignee_id
      WHERE r.employee_id=? ORDER BY r.id DESC`, [req.user.id])
    : db.all(`SELECT r.*, u.name employee_name, a.name assignee_name
      FROM service_requests r JOIN users u ON u.id=r.employee_id LEFT JOIN users a ON a.id=r.assignee_id
      ORDER BY r.id DESC`);
  res.json(rows);
});

app.post("/api/service-requests", authenticate, (req, res) => {
  const { title, description, category, priority } = req.body || {};
  if (!title || !description || !category) return res.status(400).json({ error: "Title, description and category are required" });
  if (!["IT","HR","Facilities"].includes(category)) return res.status(400).json({ error: "Invalid category" });
  const priorityHours = { low: 72, medium: 24, high: 8, urgent: 4 };
  const level = priorityHours[priority] ? priority : "medium";
  db.run(`INSERT INTO service_requests (employee_id,title,description,category,priority,sla_hours,due_at)
    VALUES (?,?,?,?,?,?,datetime('now',?))`,
    [req.user.id, title.trim(), description.trim(), category, level, priorityHours[level], `+${priorityHours[level]} hours`]);
  const request = db.get("SELECT * FROM service_requests ORDER BY id DESC LIMIT 1");
  db.run("INSERT INTO service_request_events (request_id,actor_id,action,note) VALUES (?,?,?,?)",
    [request.id,req.user.id,"created","Request submitted"]);
  audit(req.user.id, "create", "service_request", request.id, { category, priority: level });
  res.status(201).json(request);
});

app.patch("/api/service-requests/:id/status", authenticate, authorize("admin","support"), (req, res) => {
  const status = String(req.body.status || "");
  if (!["open","in_progress","resolved","closed"].includes(status)) return res.status(400).json({ error: "Invalid status" });
  db.run("UPDATE service_requests SET status=?,updated_at=datetime('now') WHERE id=?", [status, req.params.id]);
  db.run("INSERT INTO service_request_events (request_id,actor_id,action,note) VALUES (?,?,?,?)",
    [req.params.id,req.user.id,"status_changed",status]);
  audit(req.user.id, "update_status", "service_request", req.params.id, { status });
  res.json(db.get("SELECT * FROM service_requests WHERE id=?", [req.params.id]));
});

app.get("/api/subscription/dashboard", authenticate, authorize("admin","sales"), (req, res) => {
  res.json({
    plans: db.all("SELECT p.*, COUNT(s.id) subscribers FROM subscription_plans p LEFT JOIN subscribers s ON s.plan_id=p.id GROUP BY p.id"),
    subscribers: db.all("SELECT s.*, p.name plan_name, p.price_monthly FROM subscribers s JOIN subscription_plans p ON p.id=s.plan_id ORDER BY s.id"),
    usage: db.all("SELECT metric,SUM(units) units FROM usage_records GROUP BY metric"),
    billing: db.all("SELECT status,COUNT(*) count,SUM(amount) amount FROM billing_events GROUP BY status"),
    recent: db.all(`SELECT b.*, s.name subscriber_name FROM billing_events b JOIN subscribers s ON s.id=b.subscriber_id ORDER BY b.id DESC LIMIT 8`)
  });
});

app.get("/api/audit", authenticate, authorize("admin"), (req, res) => {
  res.json(db.all(`SELECT a.*, u.name actor_name FROM audit_log a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT 100`));
});

app.use(express.static(path.join(__dirname, "..", "dist")));
app.get("/{*splat}", (req, res) => {
  if (req.path.startsWith("/api/")) return res.status(404).json({ error: "API endpoint not found" });
  res.sendFile(path.join(__dirname, "..", "dist", "index.html"));
});

app.use((error, req, res, next) => {
  console.error(error);
  if (res.headersSent) return next(error);
  const status = Number(error.status || error.statusCode) || 500;
  res.status(status).json({ error: status >= 500 ? "Internal server error" : error.message });
});

(async () => {
  await db.initialize();
  await seed();
  app.listen(PORT, () => console.log(`Arrowstack running at http://localhost:${PORT}`));
})();
