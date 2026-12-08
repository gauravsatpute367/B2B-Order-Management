import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

const api = async (path, options = {}) => {
  const token = localStorage.getItem("arrowstack_token") || sessionStorage.getItem("arrowstack_token");
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`/api${path}`, { ...options, headers });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
};

function Login({ onLogin, initialError }) {
  const [registering, setRegistering] = useState(false);
  const [email, setEmail] = useState("admin@arrowstack.demo");
  const [password, setPassword] = useState("Demo@123");
  const [name, setName] = useState("");
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const submit = async event => {
    event.preventDefault();
    setError("");
    setMessage("");
    try {
      if (registering) {
        await api("/auth/register", { method:"POST", body:JSON.stringify({name,email,password}) });
        setRegistering(false);
        setPassword("");
        setMessage("Account created. Sign in with your new credentials.");
        return;
      }
      const data = await api("/auth/login", { method: "POST", body: JSON.stringify({ email, password, remember }) });
      localStorage.removeItem("arrowstack_token");
      sessionStorage.removeItem("arrowstack_token");
      (remember ? localStorage : sessionStorage).setItem("arrowstack_token", data.token);
      onLogin(data.user);
    } catch (err) {
      setError(err.message);
    }
  };
  return (
    <main className="login-shell">
      <section className="login-brand">
        <div className="brand-mark">A</div>
        <p>ARROWSTACK</p>
        <h1>B2B Order<br/>Management.</h1>
        <div className="brand-metrics"><span>RBAC</span><span>REST API</span><span>Audit-ready</span></div>
      </section>
      <section className="login-panel">
        <form onSubmit={submit} className="login-form">
          <p className="eyebrow">ARROWSTACK DISTRIBUTION</p>
          <h2>{registering ? "Create your account" : "Welcome back"}</h2>
          {registering && <label>Full name<input value={name} onChange={e => setName(e.target.value)} autoComplete="name" required /></label>}
          <label>Email<input type="email" value={email} onChange={e => setEmail(e.target.value)} required /></label>
          <label>Password<input type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete={registering ? "new-password" : "current-password"} required minLength={registering ? 10 : undefined} /></label>
          {registering && <small className="password-hint">Use at least 10 characters with uppercase, lowercase and a number.</small>}
          {error && <p className="error">{error}</p>}
          {!error && initialError && <p className="error">{initialError}</p>}
          {message && <p className="notice">{message}</p>}
          {!registering && <label className="remember-row"><input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} /> Keep me signed in for 30 days</label>}
          <button className="primary" type="submit">{registering ? "Create customer account" : "Sign in"}</button>
          <button className="text-button" type="button" onClick={() => {setRegistering(!registering);setError("");setMessage("");}}>
            {registering ? "Already registered? Sign in" : "New customer? Create an account"}
          </button>
          {!registering && <div className="demo-users">
            <b>Demo accounts</b>
            <button type="button" onClick={() => setEmail("admin@arrowstack.demo")}>Admin</button>
            <button type="button" onClick={() => setEmail("sales@arrowstack.demo")}>Sales</button>
            <button type="button" onClick={() => setEmail("customer@arrowstack.demo")}>Customer</button>
          </div>}
        </form>
      </section>
    </main>
  );
}

function Metric({ label, value, tone = "" }) {
  return <article className={`metric ${tone}`}><span>{label}</span><strong>{value}</strong></article>;
}

function Overview({ data, user }) {
  return (
    <>
      <div className="grid metrics-grid">
        <Metric label="Order revenue" value={`$${Number(data?.orders?.revenue || 0).toLocaleString()}`} tone="orange" />
        <Metric label="Orders this month" value={data?.month || 0} tone="blue" />
        <Metric label="Orders in progress" value={data?.pending || 0} tone="purple" />
        {data?.users ? <Metric label="Active accounts" value={`${data.users.active} / ${data.users.total}`} tone="green" /> :
          <Metric label="Low-stock items" value={data?.lowStock || 0} tone="green" />}
      </div>
      <div className="trend-strip"><span>Today <b>{data?.today || 0} orders</b></span><span>Last 7 days <b>{data?.last7Days || 0} orders</b></span><span>Inventory watch <b>{data?.lowStock || 0} items low</b></span></div>
      <section className="panel recent-orders">
        <div className="panel-heading"><div><p>OPERATIONS OVERVIEW</p><h2>{user.role === "admin" || user.role === "sales" ? "Recent distributor orders" : "Your recent orders"}</h2></div></div>
        <div className="table-wrap"><table><thead><tr><th>Order</th><th>Customer</th><th>Placed</th><th>Total</th><th>Status</th></tr></thead><tbody>
          {(data?.recentOrders || []).map(order => <tr key={order.id}><td>AS-{String(order.id).padStart(4,"0")}</td><td>{order.customer_name}</td><td>{new Date(order.created_at+"Z").toLocaleDateString()}</td><td>${Number(order.total).toFixed(2)}</td><td><span className={`badge ${order.status}`}>{order.status}</span></td></tr>)}
          {!data?.recentOrders?.length && <tr><td colSpan="5">No orders yet. Browse the catalog to get started.</td></tr>}
        </tbody></table></div>
      </section>
    </>
  );
}

function Orders({ user }) {
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [orderDetails, setOrderDetails] = useState(null);
  const [cart, setCart] = useState({});
  const [orderSearch, setOrderSearch] = useState("");
  const [orderStatus, setOrderStatus] = useState("");
  const [message, setMessage] = useState("");
  const statusTransitions = { pending:["confirmed","cancelled"], confirmed:["fulfilled","cancelled"], fulfilled:[], cancelled:[] };
  const orderQuery = () => `/orders?search=${encodeURIComponent(orderSearch)}&status=${encodeURIComponent(orderStatus)}`;
  useEffect(() => { Promise.all([api("/products"), api("/invoices")]).then(([p,i]) => { setProducts(p); setInvoices(i); }).catch(e => setMessage(e.message)); }, []);
  useEffect(() => {
    let active = true;
    api(orderQuery()).then(data => { if(active) setOrders(data); }).catch(e => { if(active) setMessage(e.message); });
    return () => { active = false; };
  }, [orderSearch,orderStatus]);
  const placeOrder = async () => {
    const items = Object.entries(cart).filter(([,quantity]) => quantity > 0).map(([productId,quantity]) => ({ productId:Number(productId), quantity:Number(quantity) }));
    if (!items.length) return setMessage("Select at least one product.");
    try {
      await api("/orders", { method:"POST", body:JSON.stringify({items}) });
      setCart({});
      setOrders(await api(orderQuery()));
      setProducts(await api("/products"));
      setInvoices(await api("/invoices"));
      setMessage("Order created successfully.");
    } catch (e) { setMessage(e.message); }
  };
  const updateStatus = async (id, status) => {
    try {
      await api(`/orders/${id}/status`, { method:"PATCH", body:JSON.stringify({status}) });
      setOrders(await api(orderQuery()));
    } catch(e) { setMessage(e.message); }
  };
  const updateProduct = async (product, field, value) => {
    if (user.role !== "admin") return;
    try {
      const updated = await api(`/products/${product.id}`, { method:"PATCH", body:JSON.stringify({[field]:Number(value)}) });
      setProducts(await api("/products"));
      setMessage(`${updated.name} updated.`);
    } catch (e) { setMessage(e.message); }
  };
  const viewDetails = async id => {
    try { setOrderDetails(await api(`/orders/${id}/details`)); } catch (e) { setMessage(e.message); }
  };
  return (
    <div>
      <header className="page-header"><div><p className="eyebrow">PROJECT 01</p><h1>B2B Order Management</h1></div><span className="status-pill">Distributor portal</span></header>
      {message && <p className="notice">{message}</p>}
      <div className="split-layout">
        <section className="panel">
          <div className="panel-heading"><div><p>CATALOG</p><h2>Available products</h2></div></div>
          <div className="product-grid">
            {products.map(product => <article className="product-card" key={product.id}>
              <div className="product-icon">{product.category[0]}</div>
              <div><h3>{product.name}</h3><p>{product.sku} · <span className={product.stock ? "" : "danger"}>{product.stock ? `${product.stock} in stock` : "Out of stock"}</span></p></div>
              <strong>${product.price}</strong>
              <input type="number" min="0" max={product.stock} disabled={!product.stock} value={cart[product.id] || 0} onChange={e => setCart({...cart,[product.id]:Number(e.target.value)})} aria-label={`Quantity for ${product.name}`} />
              {user.role === "admin" && <div className="admin-product-fields">
                <label>Price<input type="number" step="0.01" defaultValue={product.price} onBlur={e => updateProduct(product,"price",e.target.value)} /></label>
                <label>Stock<input type="number" min="0" defaultValue={product.stock} onBlur={e => updateProduct(product,"stock",e.target.value)} /></label>
              </div>}
            </article>)}
          </div>
          {["customer","sales","admin"].includes(user.role) && <button className="primary full" onClick={placeOrder}>Place order</button>}
        </section>
        <section className="panel">
          <div className="panel-heading"><div><p>OPERATIONS</p><h2>Recent orders</h2></div><span>{orders.length} records</span></div>
          <div className="order-filters"><input aria-label="Filter orders" placeholder="Find order or customer" value={orderSearch} onChange={e=>setOrderSearch(e.target.value)}/><select aria-label="Filter by status" value={orderStatus} onChange={e=>setOrderStatus(e.target.value)}><option value="">All statuses</option><option value="pending">Pending</option><option value="confirmed">Confirmed</option><option value="fulfilled">Fulfilled</option><option value="cancelled">Cancelled</option></select></div>
          <div className="table-wrap"><table><thead><tr><th>ID</th><th>Customer</th><th>Total</th><th>Status</th></tr></thead><tbody>
            {orders.map(order => <tr key={order.id}><td><button className="link-button" onClick={() => viewDetails(order.id)}>#AS-{String(order.id).padStart(4,"0")}</button></td><td>{order.customer_name}</td><td>${Number(order.total).toLocaleString()}</td><td>
              {["admin","sales"].includes(user.role) ? <select value={order.status} disabled={!statusTransitions[order.status]?.length} onChange={e => updateStatus(order.id,e.target.value)}><option value={order.status}>{order.status}</option>{statusTransitions[order.status]?.map(status=><option key={status} value={status}>{status}</option>)}</select> : <span className={`badge ${order.status}`}>{order.status}</span>}
            </td></tr>)}
          </tbody></table></div>
        </section>
      </div>
      {["customer","sales","admin"].includes(user.role)&&<div className="cart-summary">{(()=>{const subtotal=Object.entries(cart).reduce((sum,[id,quantity])=>sum+(products.find(p=>p.id===Number(id))?.price||0)*quantity,0);const tax=Math.round(subtotal*.05*100)/100;return <><span>Cart subtotal <b>${subtotal.toFixed(2)}</b></span><small>Estimated tax ${tax.toFixed(2)} · Total ${ (subtotal+tax).toFixed(2) }</small></>})()}</div>}
      <section className="panel invoice-panel">
        <div className="panel-heading"><div><p>BILLING</p><h2>Invoices</h2></div><span>{invoices.length} records</span></div>
        <div className="table-wrap"><table><thead><tr><th>Invoice</th><th>Customer</th><th>Subtotal</th><th>Tax</th><th>Total</th><th>Status</th></tr></thead><tbody>
          {invoices.map(invoice => <tr key={invoice.id}><td>{invoice.invoice_number}</td><td>{invoice.customer_name}</td><td>${Number(invoice.subtotal).toFixed(2)}</td><td>${Number(invoice.tax).toFixed(2)}</td><td><b>${Number(invoice.total).toFixed(2)}</b></td><td><span className={`badge ${invoice.status}`}>{invoice.status}</span></td></tr>)}
        </tbody></table></div>
      </section>
      {orderDetails && <div className="modal-backdrop" onClick={() => setOrderDetails(null)}><article className="invoice-modal" onClick={e => e.stopPropagation()}>
        <button className="modal-close" onClick={() => setOrderDetails(null)}>×</button>
        <p className="eyebrow">ORDER DETAILS</p><h2>{orderDetails.invoice?.invoice_number || `Order #${orderDetails.order.id}`}</h2>
        <p className="muted">{orderDetails.order.customer_name} · {orderDetails.order.customer_email}</p>
        <div className="table-wrap"><table><thead><tr><th>Item</th><th>Qty</th><th>Unit</th><th>Line</th></tr></thead><tbody>{orderDetails.items.map(item => <tr key={item.id}><td>{item.product_name}<small>{item.sku}</small></td><td>{item.quantity}</td><td>${item.unit_price}</td><td>${(item.quantity*item.unit_price).toFixed(2)}</td></tr>)}</tbody></table></div>
        {orderDetails.invoice && <div className="invoice-totals"><span>Subtotal <b>${orderDetails.invoice.subtotal.toFixed(2)}</b></span><span>Tax <b>${orderDetails.invoice.tax.toFixed(2)}</b></span><span>Total <b>${orderDetails.invoice.total.toFixed(2)}</b></span></div>}
      </article></div>}
    </div>
  );
}

function Requests({ user }) {
  const [requests, setRequests] = useState([]);
  const [form, setForm] = useState({title:"",description:"",category:"IT",priority:"medium"});
  const [message, setMessage] = useState("");
  const load = () => api("/service-requests").then(setRequests).catch(e => setMessage(e.message));
  useEffect(() => { load(); }, []);
  const submit = async e => {
    e.preventDefault();
    try { await api("/service-requests",{method:"POST",body:JSON.stringify(form)}); setForm({title:"",description:"",category:"IT",priority:"medium"}); setMessage("Request submitted."); load(); } catch(e) { setMessage(e.message); }
  };
  const changeStatus = async (id,status) => {
    try { await api(`/service-requests/${id}/status`,{method:"PATCH",body:JSON.stringify({status})}); load(); }
    catch(e) { setMessage(e.message); }
  };
  return (
    <div>
      <header className="page-header"><div><p className="eyebrow">PROJECT 02</p><h1>Employee Service Requests</h1></div><span className="status-pill blue">Service desk</span></header>
      {message && <p className="notice">{message}</p>}
      <div className="split-layout request-layout">
        <section className="panel">
          <div className="panel-heading"><div><p>NEW REQUEST</p><h2>Submit a ticket</h2></div></div>
          <form className="stack-form" onSubmit={submit}>
            <label>Title<input value={form.title} onChange={e => setForm({...form,title:e.target.value})} placeholder="Short summary" required /></label>
            <label>Description<textarea value={form.description} onChange={e => setForm({...form,description:e.target.value})} placeholder="Describe the issue..." required /></label>
            <div className="form-row"><label>Category<select value={form.category} onChange={e => setForm({...form,category:e.target.value})}><option>IT</option><option>HR</option><option>Facilities</option></select></label><label>Priority<select value={form.priority} onChange={e => setForm({...form,priority:e.target.value})}><option>low</option><option>medium</option><option>high</option><option>urgent</option></select></label></div>
            <button className="primary full">Submit request</button>
          </form>
        </section>
        <section className="panel">
          <div className="panel-heading"><div><p>WORK QUEUE</p><h2>Requests</h2></div><span>{requests.filter(r => r.status !== "closed").length} active</span></div>
          <div className="request-list">{requests.map(request => <article key={request.id} className="request-card">
            <div className="request-main"><div className={`priority-dot ${request.priority}`}></div><div><h3>{request.title}</h3><p>{request.category} · {request.employee_name} · Due {new Date(request.due_at).toLocaleDateString()}</p></div></div>
            {["admin","support"].includes(user.role) ? <select value={request.status} onChange={e => changeStatus(request.id,e.target.value)}><option>open</option><option>in_progress</option><option>resolved</option><option>closed</option></select> : <span className={`badge ${request.status}`}>{request.status.replace("_"," ")}</span>}
          </article>)}</div>
        </section>
      </div>
    </div>
  );
}

function Analytics() {
  const [data,setData] = useState(null);
  const [error,setError] = useState("");
  useEffect(() => { api("/subscription/dashboard").then(setData).catch(e => setError(e.message)); },[]);
  if (error) return <p className="error">{error}</p>;
  if (!data) return <p>Loading analytics...</p>;
  const paid = data.billing.find(b => b.status === "paid")?.amount || 0;
  return (
    <div>
      <header className="page-header"><div><p className="eyebrow">PROJECT 03</p><h1>Subscription Analytics</h1></div><span className="status-pill green">SaaS MVP</span></header>
      <div className="grid metrics-grid">
        <Metric label="Paid billing events" value={`$${paid.toLocaleString()}`} tone="green" />
        <Metric label="Subscribers" value={data.subscribers.length} tone="blue" />
        <Metric label="Active accounts" value={data.subscribers.filter(s => s.status==="active").length} tone="purple" />
        <Metric label="Usage events" value={data.usage.reduce((n,v) => n+v.units,0).toLocaleString()} tone="orange" />
      </div>
      <div className="split-layout">
        <section className="panel">
          <div className="panel-heading"><div><p>PRODUCT MIX</p><h2>Subscription plans</h2></div></div>
          <div className="plan-grid">{data.plans.map((plan,i) => <article className={`plan-card plan-${i}`} key={plan.id}><p>{plan.name}</p><strong>${plan.price_monthly}<small>/mo</small></strong><span>{plan.subscribers} subscribers</span></article>)}</div>
          <div className="chart-panel"><div className="chart-heading"><span>Usage by metric</span><small>Current period</small></div><div className="bars">{data.usage.map((item,i) => <div className="bar-row" key={item.metric}><span>{item.metric}</span><div><i style={{width:`${Math.min(100,item.units/100)}%`,animationDelay:`${i*.1}s`}}></i></div><b>{item.units.toLocaleString()}</b></div>)}</div></div>
        </section>
        <section className="panel">
          <div className="panel-heading"><div><p>CUSTOMERS</p><h2>Subscriber accounts</h2></div></div>
          <div className="table-wrap"><table><thead><tr><th>Account</th><th>Plan</th><th>Status</th></tr></thead><tbody>{data.subscribers.map(s => <tr key={s.id}><td><b>{s.name}</b><small>{s.email}</small></td><td>{s.plan_name}</td><td><span className={`badge ${s.status}`}>{s.status}</span></td></tr>)}</tbody></table></div>
        </section>
      </div>
    </div>
  );
}

function Audit() {
  const [rows,setRows] = useState([]);
  const [error,setError] = useState("");
  useEffect(() => { api("/audit").then(setRows).catch(e=>setError(e.message)); },[]);
  return <div><header className="page-header"><div><p className="eyebrow">CROSS-PROJECT</p><h1>Audit Trail</h1></div></header>{error&&<p className="error">{error}</p>}<section className="panel"><div className="table-wrap"><table><thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Entity</th></tr></thead><tbody>{rows.map(row => <tr key={row.id}><td>{new Date(row.created_at+"Z").toLocaleString()}</td><td>{row.actor_name || "System"}</td><td>{row.action}</td><td>{row.entity} #{row.entity_id}</td></tr>)}</tbody></table></div></section></div>;
}

const themeOptions = [
  ["midnight","Midnight blue"],["purple","Royal violet"],["ocean","Ocean light"],
  ["gold","Luxury gold"],["cyan","Navy cyan"],["gradient","Aurora gradient"]
];

function Settings({ user, theme, onTheme, onUser, onLogout }) {
  const [name,setName] = useState(user.name);
  const [currentPassword,setCurrentPassword] = useState("");
  const [newPassword,setNewPassword] = useState("");
  const [sessions,setSessions] = useState([]);
  const [history,setHistory] = useState([]);
  const [notice,setNotice] = useState("");
  const [error,setError] = useState("");
  useEffect(() => {
    Promise.all([api("/auth/sessions"),api("/auth/login-history")])
      .then(([active,logins])=>{setSessions(active);setHistory(logins)})
      .catch(e=>setError(e.message));
  },[]);
  const saveProfile = async e => {
    e.preventDefault();setError("");setNotice("");
    try {
      const data=await api("/profile",{method:"PATCH",body:JSON.stringify({name,theme})});
      onUser(data.user);onTheme(data.preferences.theme);setNotice("Profile and appearance saved.");
    } catch(e) {setError(e.message);}
  };
  const changePassword = async e => {
    e.preventDefault();setError("");setNotice("");
    try {
      await api("/auth/password",{method:"PATCH",body:JSON.stringify({currentPassword,newPassword})});
      setCurrentPassword("");setNewPassword("");setNotice("Password updated. Please sign in again.");setTimeout(onLogout,1200);
    } catch(e) {setError(e.message);}
  };
  const revoke = async session => {
    try {
      await api(`/auth/sessions/${session.id}`,{method:"DELETE"});
      if(session.is_current) return onLogout();
      setSessions(sessions.filter(item=>item.id!==session.id));
    } catch(e) {setError(e.message);}
  };
  const strength = newPassword.length===0 ? 0 : [newPassword.length>=10,/[A-Z]/.test(newPassword),/[a-z]/.test(newPassword),/\d/.test(newPassword),/[^A-Za-z0-9]/.test(newPassword)].filter(Boolean).length;
  return <div>
    <header className="page-header"><div><p className="eyebrow">ACCOUNT</p><h1>Profile & security</h1></div></header>
    {notice&&<p className="notice">{notice}</p>}{error&&<p className="error">{error}</p>}
    <div className="settings-grid">
      <section className="panel"><div className="panel-heading"><div><p>PERSONALIZATION</p><h2>Your profile</h2></div></div>
        <form className="stack-form" onSubmit={saveProfile}>
          <div className="profile-summary"><div className="avatar">{user.name.split(" ").map(n=>n[0]).join("").slice(0,2)}</div><div><b>{user.name}</b><span>{user.email}</span><small>{user.role.replace("_"," ")}</small></div></div>
          <label>Display name<input value={name} onChange={e=>setName(e.target.value)} minLength="2" maxLength="80" required /></label>
          <label>Color theme<select value={theme} onChange={e=>onTheme(e.target.value)}>{themeOptions.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
          <button className="primary">Save profile</button>
        </form>
      </section>
      <section className="panel"><div className="panel-heading"><div><p>PROTECT YOUR ACCOUNT</p><h2>Change password</h2></div></div>
        <form className="stack-form" onSubmit={changePassword}>
          <label>Current password<input type="password" autoComplete="current-password" value={currentPassword} onChange={e=>setCurrentPassword(e.target.value)} required /></label>
          <label>New password<input type="password" autoComplete="new-password" value={newPassword} onChange={e=>setNewPassword(e.target.value)} minLength="10" required /></label>
          <div className="strength-track"><i style={{width:`${strength*20}%`}}></i></div><small className="muted">Strength indicator · use 10+ characters with mixed case and a number.</small>
          <button className="primary">Update password</button>
        </form>
      </section>
      <section className="panel"><div className="panel-heading"><div><p>ACTIVE ACCESS</p><h2>Signed-in sessions</h2></div><span>{sessions.length}</span></div>
        <div className="session-list">{sessions.map(session=><article key={session.id}><div><b>{session.is_current?"This device":"Signed-in device"}</b><span>{session.user_agent||"Unknown browser"} · {session.ip_address||"IP unavailable"}</span><small>Expires {new Date(session.expires_at).toLocaleString()}</small></div><button className="subtle-button" onClick={()=>revoke(session)}>Revoke</button></article>)}{!sessions.length&&<p className="muted">No active sessions found.</p>}</div>
      </section>
      <section className="panel"><div className="panel-heading"><div><p>SECURITY</p><h2>Recent sign-ins</h2></div></div>
        <div className="session-list">{history.map((event,index)=><article key={index}><div><b className={event.success?"":"danger"}>{event.success?"Successful sign-in":"Failed sign-in"}</b><span>{event.ip_address||"IP unavailable"}</span><small>{new Date(event.created_at+"Z").toLocaleString()}</small></div></article>)}{!history.length&&<p className="muted">No sign-in history yet.</p>}</div>
      </section>
    </div>
    <p className="provider-note">Email verification, password reset delivery, multi-factor authentication, and profile-photo storage are not enabled until an email/SMS provider and private file storage are configured. No fake delivery flow is shown.</p>
  </div>;
}

function UserManagement() {
  const [users,setUsers]=useState([]);
  const [error,setError]=useState("");
  const load=()=>api("/admin/users").then(setUsers).catch(e=>setError(e.message));
  useEffect(() => { load(); },[]);
  const update=async(id,change)=>{
    setError("");
    try { await api(`/admin/users/${id}`,{method:"PATCH",body:JSON.stringify(change)});load(); }
    catch(e){setError(e.message);}
  };
  return <div><header className="page-header"><div><p className="eyebrow">ADMINISTRATION</p><h1>Accounts & access</h1></div><span className="status-pill">{users.length} accounts</span></header>
    {error&&<p className="error">{error}</p>}
    <section className="panel"><div className="panel-heading"><div><p>ACCESS CONTROL</p><h2>Registered accounts</h2></div><span>Changes are audited</span></div>
      <div className="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>State</th><th>Joined</th></tr></thead><tbody>
      {users.map(account=><tr key={account.id}><td><b>{account.name}</b></td><td>{account.email}</td><td><select value={account.role} onChange={e=>update(account.id,{role:e.target.value})}><option value="admin">Administrator</option><option value="sales">Sales / manager</option><option value="customer">Customer / user</option><option value="employee">Employee / user</option><option value="support">Support</option></select></td><td><button className={`state-toggle ${account.is_active?"enabled":""}`} onClick={()=>update(account.id,{isActive:!account.is_active})}>{account.is_active?"Active":"Suspended"}</button></td><td>{new Date(account.created_at+"Z").toLocaleDateString()}</td></tr>)}
      </tbody></table></div>
    </section>
  </div>;
}

function TopBar({ user, theme, onTheme, onNavigate, onLogout, onError }) {
  const [query,setQuery]=useState("");
  const [results,setResults]=useState(null);
  const [notifications,setNotifications]=useState([]);
  const [showNotifications,setShowNotifications]=useState(false);
  useEffect(()=>{api("/notifications").then(setNotifications).catch(e=>onError(e.message));},[onError]);
  useEffect(()=>{
    if(!query.trim()){setResults(null);return;}
    const timer=setTimeout(()=>api(`/search?q=${encodeURIComponent(query)}`).then(setResults).catch(e=>onError(e.message)),220);
    return ()=>clearTimeout(timer);
  },[query]);
  const download=async()=>{
    try {
      const token=localStorage.getItem("arrowstack_token")||sessionStorage.getItem("arrowstack_token");
      const response=await fetch("/api/reports/orders.csv",{headers:{Authorization:`Bearer ${token}`}});
      if(!response.ok) throw new Error("Report export is not available for this role.");
      const blob=await response.blob();const url=URL.createObjectURL(blob);const anchor=document.createElement("a");
      anchor.href=url;anchor.download="arrowstack-orders.csv";anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    } catch(error) { window.alert(error.message); }
  };
  return <header className="topbar">
    <div className="global-search"><span>⌕</span><input aria-label="Search products and orders" placeholder="Search products, orders..." value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>e.key==="Escape"&&setQuery("")}/>{query&&<button onClick={()=>setQuery("")}>×</button>}
      {results&&<div className="search-results">
        <b>Products</b>{results.products.map(item=><button key={`p${item.id}`} onClick={()=>{onNavigate("orders");setQuery("");}}>{item.name}<small>{item.sku} · {item.stock} in stock</small></button>)}
        <b>Orders</b>{results.orders.map(item=><button key={`o${item.id}`} onClick={()=>{onNavigate("orders");setQuery("");}}>Order AS-{String(item.id).padStart(4,"0")} · {item.customer_name}<small>{item.status} · ${Number(item.total).toFixed(2)}</small></button>)}
        {!results.products.length&&!results.orders.length&&<small>No matching records.</small>}
      </div>}
    </div>
    <div className="topbar-actions">
      {["admin","sales"].includes(user.role)&&<button className="icon-action export-action" onClick={download} title="Export orders CSV">↓ <span>Export</span></button>}
      <label className="theme-quick" title="Change color theme"><span>◐</span><select aria-label="Color theme" value={theme} onChange={e=>onTheme(e.target.value)}>{themeOptions.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
      <div className="notification-wrap"><button className="icon-action notification-button" aria-label="Notifications" onClick={()=>setShowNotifications(!showNotifications)}>♧{notifications.length>0&&<i>{notifications.length}</i>}</button>{showNotifications&&<div className="notification-popover"><b>Operational alerts</b>{notifications.map(item=><button key={item.id} onClick={()=>{onNavigate("orders");setShowNotifications(false)}}>{item.title}<small>{item.kind}</small></button>)}{!notifications.length&&<small>You're all caught up.</small>}</div>}</div>
      <button className="profile-button" onClick={()=>onNavigate("settings")}><span className="avatar small-avatar">{user.name.split(" ").map(n=>n[0]).join("").slice(0,2)}</span><span>{user.name.split(" ")[0]}<small>{user.role}</small></span><b>⌄</b></button>
      <button className="icon-action logout-action" onClick={onLogout} title="Sign out">↗</button>
    </div>
  </header>;
}

function App() {
  const [user,setUser] = useState(null);
  const [view,setView] = useState("overview");
  const [dashboard,setDashboard] = useState(null);
  const [theme,setTheme]=useState("ocean");
  const [authReady,setAuthReady]=useState(false);
  const [appError,setAppError]=useState("");
  const [loginError,setLoginError]=useState("");
  useEffect(()=>{
    const token=localStorage.getItem("arrowstack_token")||sessionStorage.getItem("arrowstack_token");
    if(!token){setAuthReady(true);return;}
    api("/auth/me").then(({user:current})=>setUser(current)).catch(()=>{
      localStorage.removeItem("arrowstack_token");sessionStorage.removeItem("arrowstack_token");
    }).finally(()=>setAuthReady(true));
  },[]);
  useEffect(()=>{
    if(!user){setDashboard(null);return;}
    api("/profile").then(profile=>setTheme(profile.preferences.theme)).catch(e=>setAppError(e.message));
  },[user]);
  useEffect(()=>{
    if(!user||view!=="overview") return;
    api("/dashboard").then(setDashboard).catch(e=>setAppError(e.message));
  },[user,view]);
  useEffect(()=>{document.documentElement.dataset.theme=theme;},[theme]);
  const logout=async()=>{
    try {
      if(localStorage.getItem("arrowstack_token")||sessionStorage.getItem("arrowstack_token")) await api("/auth/logout");
    } catch(error) {
      setLoginError(`Server sign-out could not complete: ${error.message}`);
    } finally {
      localStorage.removeItem("arrowstack_token");sessionStorage.removeItem("arrowstack_token");
      setUser(null);setView("overview");setDashboard(null);
    }
  };
  const changeTheme=async nextTheme=>{
    setTheme(nextTheme);
    try { await api("/profile",{method:"PATCH",body:JSON.stringify({name:user.name,theme:nextTheme})}); }
    catch(e){setAppError(e.message);}
  };
  if(!authReady) return <main className="loading-screen"><div className="brand-mark">A</div><span>Opening your secure workspace...</span></main>;
  if(!user) return <Login initialError={loginError} onLogin={next => {setLoginError("");setUser(next);}} />;
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="side-brand"><div className="brand-mark">A</div><b>ARROWSTACK</b></div>
        <nav>
          <button className={view==="overview"?"active":""} onClick={()=>setView("overview")}><span>◫</span>Overview</button>
          <p>ORDER OPERATIONS</p>
          <button className={view==="orders"?"active":""} onClick={()=>setView("orders")}><span>▦</span>Order Management</button>
          <button className={view==="requests"?"active":""} onClick={()=>setView("requests")}><span>◇</span>Service Requests</button>
          {["admin","sales"].includes(user.role)&&<button className={view==="analytics"?"active":""} onClick={()=>setView("analytics")}><span>⌁</span>Subscription SaaS</button>}
          {user.role==="admin"&&<><p>ADMINISTRATION</p><button className={view==="users"?"active":""} onClick={()=>setView("users")}><span>♙</span>Accounts & access</button><button className={view==="audit"?"active":""} onClick={()=>setView("audit")}><span>✓</span>Audit trail</button></>}
          <p>WORKSPACE</p>
          <button className={view==="settings"?"active":""} onClick={()=>setView("settings")}><span>⚙</span>Profile & security</button>
        </nav>
        <div className="user-chip"><div>{user.name.split(" ").map(n=>n[0]).join("").slice(0,2)}</div><section><b>{user.name}</b><span>{user.role.replace("_"," ")}</span></section><button onClick={logout} title="Sign out">↗</button></div>
      </aside>
      <main className="workspace">
        <TopBar user={user} theme={theme} onTheme={changeTheme} onNavigate={setView} onLogout={logout} onError={setAppError}/>
        <div className="content">
        {appError&&<p className="error">{appError}<button className="notice-dismiss" onClick={()=>setAppError("")}>×</button></p>}
        {view==="overview" && <><header className="page-header"><div><p className="eyebrow">DISTRIBUTOR OPERATIONS</p><h1>Good morning, {user.name.split(" ")[0]}</h1></div><span className="status-pill">Current workspace</span></header><Overview data={dashboard} user={user}/><section className="project-cards"><article onClick={()=>setView("orders")}><span>01</span><div><p>B2B PLATFORM</p><h2>Order Management</h2><small>Catalog · cart · stock · invoices · audit trail</small></div><b>→</b></article></section></>}
        {view==="orders" && <Orders user={user}/>}
        {view==="requests" && <Requests user={user}/>}
        {view==="analytics" && <Analytics/>}
        {view==="audit" && <Audit/>}
        {view==="users"&&user.role==="admin"&&<UserManagement/>}
        {view==="settings"&&<Settings user={user} theme={theme} onTheme={setTheme} onUser={setUser} onLogout={logout}/>}
        </div>
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")).render(<App />);
