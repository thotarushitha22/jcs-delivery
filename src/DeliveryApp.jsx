import { useState, useEffect, useMemo, useCallback } from "react";
import {
  Navigation,
  MapPin,
  Phone,
  CheckCircle2,
  Package,
  User,
  Navigation2,
  LogOut,
  IndianRupee,
  CreditCard,
  Truck,
  Search,
  MessageCircle,
  AlertCircle,
  Star,
  Wallet,
  RefreshCw,
  ArrowLeft,
  Copy,
  Clock,
  CheckCheck,
  Eye,
  EyeOff,
  Inbox,
} from "lucide-react";
import {
  fetchAllOrders,
  updateOrderStatus,
  loginUser,
  registerUser,
  submitFeedbackApi,
} from "./api";
import toast from "react-hot-toast";
import "./DeliveryApp.css";

/* =========================================================
   HELPERS
========================================================= */

const CITIES = ["Hyderabad", "Vijayawada", "Visakhapatnam", "Guntur"];

const STATUS_ALIASES = {
  PLACED: "PENDING",
  CONFIRMED: "PROCESSING",
  ACCEPTED: "PROCESSING",
  PACKED: "PROCESSING",
  DISPATCHED: "SHIPPED",
  COMPLETED: "DELIVERED",
};

const TO_DELIVER = ["PENDING", "PAID", "PROCESSING", "SHIPPED", "HUB_1", "HUB_2", "HUB_3", "HUB_4"];
const OUT = ["OUT_FOR_DELIVERY"];
const DONE = ["DELIVERED", "CANCELLED", "FAILED"];

const getId = (o) => o.id || o._id || o.orderId;

const getStatus = (o) => {
  const raw = String(o.status || "PENDING").trim().toUpperCase().replace(/[\s-]+/g, "_");
  return STATUS_ALIASES[raw] || raw;
};

const isCod = (o) => String(o.paymentMethod || o.payment_method || "").toLowerCase() === "cod";
const getAmount = (o) => Number(o.totalAmount || o.total_amount || o.totalPrice || 0);
const money = (n) => `₹${Number(n || 0).toLocaleString("en-IN")}`;
const orderNo = (o) => `JCS-${String(getId(o)).slice(-6)}`;
// some orders have a placeholder name such as "UNSPECIFIED"; treat that as missing
const realName = (value) => {
  const text = String(value || "").trim();
  return !text || /^(unspecified|n\/?a|none|null|undefined)$/i.test(text) ? "" : text;
};
const getCustomerName = (o) => realName(o.shippingName) || realName(o.user_name) || "Customer";
const getPhone = (o) => o.shippingPhone || "";

const addressParts = (o) => ({
  city: o.shippingCity || "",
  area: [o.shippingAddress || o.address, o.shippingPincode].filter(Boolean).join(", "),
});

const getItems = (o) => {
  let items = o.items ?? o.orderItems ?? o.order_items ?? o.products ?? [];
  if (typeof items === "string") {
    try { items = JSON.parse(items); } catch { items = []; }
  }
  if (!Array.isArray(items)) return [];
  return items
    .map((i) => ({
      name: i?.title || i?.name || i?.productName || i?.product?.title || i?.product?.name || "",
      qty: Number(i?.qty ?? i?.quantity ?? 1),
    }))
    .filter((i) => i.name);
};

const sameDay = (value) => {
  if (!value) return false;
  const d = new Date(value);
  const n = new Date();
  return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
};

const formatDateTime = (value) => {
  const d = new Date(value);
  return value && !Number.isNaN(d.getTime())
    ? d.toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "numeric", minute: "2-digit", hour12: true })
    : "";
};

const STATUS_TEXT = {
  PENDING: "Order placed",
  PAID: "Payment confirmed",
  PROCESSING: "Being packed",
  SHIPPED: "Shipped",
  HUB_1: "At hub",
  HUB_2: "In transit",
  HUB_3: "At hub",
  HUB_4: "At hub",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  FAILED: "Delivery failed",
  CANCELLED: "Cancelled",
};

const statusTone = (s) =>
  s === "DELIVERED" ? "green" : s === "FAILED" || s === "CANCELLED" ? "red" : s === "OUT_FOR_DELIVERY" ? "blue" : "amber";

// true on desktop-width screens (list and detail side by side)
function useIsWide() {
  const query = "(min-width: 1000px)";
  const [wide, setWide] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const handler = (e) => setWide(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);
  return wide;
}

/* =========================================================
   MAIN COMPONENT
========================================================= */

export default function DeliveryApp() {
  const [isLoggedIn, setIsLoggedIn] = useState(!!localStorage.getItem("token"));
  const [isRegistering, setIsRegistering] = useState(false);

  // Auth state
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [agentCity, setAgentCity] = useState(localStorage.getItem("agentCity") || "Hyderabad");

  // Dashboard state
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState("TO_DELIVER");
  const [paymentFilter, setPaymentFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [updating, setUpdating] = useState(false);

  // Modal state
  const [failedOrder, setFailedOrder] = useState(null);
  const [failureReason, setFailureReason] = useState("");
  const [confirmOrder, setConfirmOrder] = useState(null);
  const [feedbackOrder, setFeedbackOrder] = useState(null);
  const [rating, setRating] = useState(5);
  const [feedbackText, setFeedbackText] = useState("");

  const isWide = useIsWide();

  const agent = (() => {
    try { return JSON.parse(localStorage.getItem("user") || "{}"); } catch { return {}; }
  })();
  const agentName = agent?.name || agent?.email || "Delivery partner";

  /* ---------- data ---------- */

  const loadData = useCallback(async (silent = false) => {
    silent ? setRefreshing(true) : setLoading(true);
    try {
      const loaded = await fetchAllOrders();
      setOrders(Array.isArray(loaded) ? loaded : []);
    } catch (err) {
      if (!silent) toast.error("Failed to load deliveries. Check backend connection.");
      console.error(err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!isLoggedIn) return;
    loadData();
    const timer = setInterval(() => loadData(true), 30000); // refresh every 30 s
    return () => clearInterval(timer);
  }, [isLoggedIn, loadData]);

  /* ---------- auth ---------- */

  const handleAuth = async (e) => {
    e.preventDefault();
    setAuthLoading(true);
    try {
      if (isRegistering) {
        await registerUser({ name, email, password, role: "delivery" });
        toast.success("Registration successful! Please log in.");
        setIsRegistering(false);
      } else {
        await loginUser({ email, password });
        localStorage.setItem("agentCity", agentCity);
        setIsLoggedIn(true);
        toast.success(`Logged in for ${agentCity} deliveries!`);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || "Invalid credentials");
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    setIsLoggedIn(false);
    setOrders([]);
    setSelectedId(null);
  };

  /* ---------- actions ---------- */

  const handleUpdateStatus = async (order, newStatus, extraData = {}) => {
    const orderId = getId(order);
    setUpdating(true);
    try {
      await updateOrderStatus(orderId, newStatus);
      setOrders((prev) =>
        prev.map((o) => (String(getId(o)) === String(orderId) ? { ...o, status: newStatus, updatedAt: new Date().toISOString(), ...extraData } : o))
      );
      toast.success(newStatus === "DELIVERED" ? "Marked as delivered" : "Status updated");
      setFailedOrder(null);
      setFailureReason("");
      setConfirmOrder(null);
    } catch (err) {
      toast.error("Failed to update status.");
    } finally {
      setUpdating(false);
    }
  };

  const handleSubmitFeedback = async (e) => {
    e.preventDefault();
    try {
      const orderId = getId(feedbackOrder);
      await submitFeedbackApi(orderId, { rating, feedback: feedbackText });
      setOrders((prev) =>
        prev.map((o) => (String(getId(o)) === String(orderId) ? { ...o, deliveryRating: rating, deliveryFeedback: feedbackText } : o))
      );
      toast.success("Feedback submitted!");
      setFeedbackOrder(null);
      setFeedbackText("");
      setRating(5);
    } catch (err) {
      toast.error("Failed to submit feedback.");
    }
  };

  const copyAddress = async (order) => {
    const { city, area } = addressParts(order);
    try {
      await navigator.clipboard.writeText(`${getCustomerName(order)}, ${area}, ${city}`);
      toast.success("Address copied");
    } catch {
      toast.error("Could not copy the address.");
    }
  };

  /* ---------- derived lists (must stay above any early return) ---------- */

  const cityOrders = useMemo(() => {
    const target = agentCity.toLowerCase().trim();
    return orders.filter((o) => {
      const text = `${o.shippingCity || ""} ${o.shippingAddress || ""} ${o.address || ""} ${o.shippingPincode || ""}`.toLowerCase();
      return text.includes(target);
    });
  }, [orders, agentCity]);

  const toDeliver = cityOrders.filter((o) => TO_DELIVER.includes(getStatus(o)));
  const outForDelivery = cityOrders.filter((o) => OUT.includes(getStatus(o)));
  const completed = cityOrders.filter((o) => DONE.includes(getStatus(o)));

  const deliveredToday = completed.filter((o) => getStatus(o) === "DELIVERED" && sameDay(o.updatedAt || o.deliveredAt));
  const cashToCollect = [...toDeliver, ...outForDelivery]
    .filter(isCod)
    .reduce((sum, o) => sum + getAmount(o), 0);
  const delivered = completed.filter((o) => getStatus(o) === "DELIVERED").length;
  const successRate = completed.length ? Math.round((delivered / completed.length) * 100) : null;

  const tabOrders = activeTab === "TO_DELIVER" ? toDeliver : activeTab === "OUT" ? outForDelivery : completed;

  const displayed = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tabOrders.filter((o) => {
      if (paymentFilter === "COD" && !isCod(o)) return false;
      if (paymentFilter === "ONLINE" && isCod(o)) return false;
      if (!q) return true;
      const hay = `${getId(o)} ${getCustomerName(o)} ${o.shippingPincode || ""} ${o.shippingAddress || ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [tabOrders, paymentFilter, searchQuery]);

  // on wide screens always show something in the detail panel
  const selected =
    displayed.find((o) => String(getId(o)) === String(selectedId)) ||
    (isWide ? displayed[0] : null);

  /* =========================================================
     LOGIN / REGISTER SCREEN
  ========================================================= */

  if (!isLoggedIn) {
    return (
      <div className="dp-auth">
        <div className="dp-auth-brand">
          <div className="dp-brand-row">
            <span className="dp-brand-icon"><Navigation size={24} /></span>
            <span className="dp-brand-name">JCS Delivery</span>
          </div>

          <div className="dp-auth-copy">
            <span className="dp-eyebrow">Delivery partner app</span>
            <h1>Deliver faster.<br />Collect smarter.</h1>
            <p>See your route, call customers, collect cash on delivery and confirm every drop in one place.</p>

            <ul className="dp-auth-points">
              <li><MapPin size={16} /> Orders filtered to your city</li>
              <li><Wallet size={16} /> Cash on delivery totals at a glance</li>
              <li><CheckCircle2 size={16} /> One-tap delivery confirmation</li>
            </ul>
          </div>

          <span className="dp-auth-foot">© {new Date().getFullYear()} JCSGlobal</span>
        </div>

        <div className="dp-auth-form-side">
          <form className="dp-auth-card" onSubmit={handleAuth}>
            <h2>{isRegistering ? "Partner registration" : "Agent login"}</h2>
            <p className="dp-muted">
              {isRegistering ? "Create an account to start delivering." : "Sign in to start your delivery route."}
            </p>

            {isRegistering && (
              <div className="dp-field">
                <label htmlFor="dp-name">Full name</label>
                <input id="dp-name" type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Your full name" />
              </div>
            )}

            <div className="dp-field">
              <label htmlFor="dp-email">Email</label>
              <input id="dp-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" />
            </div>

            <div className="dp-field">
              <label htmlFor="dp-password">Password</label>
              <div className="dp-password">
                <input
                  id="dp-password"
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  autoComplete={isRegistering ? "new-password" : "current-password"}
                />
                <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? "Hide password" : "Show password"}>
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <div className="dp-field">
              <label htmlFor="dp-city">Your delivery city</label>
              <select id="dp-city" value={agentCity} onChange={(e) => setAgentCity(e.target.value)}>
                {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>

            <button type="submit" className="dp-btn dp-btn-primary dp-btn-block" disabled={authLoading}>
              {authLoading ? "Please wait…" : isRegistering ? "Register account" : "Log in"}
            </button>

            <p className="dp-switch">
              {isRegistering ? "Already have an account? " : "New delivery partner? "}
              <button type="button" onClick={() => setIsRegistering(!isRegistering)}>
                {isRegistering ? "Log in here" : "Register here"}
              </button>
            </p>
          </form>
        </div>
      </div>
    );
  }

  /* =========================================================
     DASHBOARD
  ========================================================= */

  const tabs = [
    { key: "TO_DELIVER", label: "To deliver", count: toDeliver.length },
    { key: "OUT", label: "Out for delivery", count: outForDelivery.length },
    { key: "COMPLETED", label: "Completed", count: completed.length },
  ];

  return (
    <div className="dp-app">

      {/* TOP BAR */}
      <header className="dp-topbar">
        <div className="dp-topbar-inner">
          <div className="dp-brand-row">
            <span className="dp-brand-icon"><Navigation size={22} /></span>
            <div>
              <span className="dp-brand-name">JCS Delivery</span>
              <span className="dp-brand-sub">Partner app</span>
            </div>
          </div>

          <div className="dp-topbar-right">
            <span className="dp-city-chip"><MapPin size={14} /> {agentCity}</span>
            <div className="dp-agent">
              <span className="dp-avatar">{agentName.charAt(0).toUpperCase()}</span>
              <span className="dp-agent-name">{agentName}</span>
            </div>
            <button className="dp-icon-btn" onClick={() => loadData(true)} aria-label="Refresh" title="Refresh">
              <RefreshCw size={18} className={refreshing ? "dp-spin" : ""} />
            </button>
            <button className="dp-btn dp-btn-ghost" onClick={handleLogout}>
              <LogOut size={16} /> Logout
            </button>
          </div>
        </div>
      </header>

      <main className="dp-main">

        {/* SUMMARY */}
        <section className="dp-stats">
          <div className="dp-stat">
            <span className="dp-stat-icon blue"><Truck size={20} /></span>
            <div><span className="dp-stat-label">To deliver</span><b>{toDeliver.length}</b></div>
          </div>
          <div className="dp-stat">
            <span className="dp-stat-icon indigo"><Navigation2 size={20} /></span>
            <div><span className="dp-stat-label">Out for delivery</span><b>{outForDelivery.length}</b></div>
          </div>
          <div className="dp-stat">
            <span className="dp-stat-icon green"><CheckCheck size={20} /></span>
            <div><span className="dp-stat-label">Delivered today</span><b>{deliveredToday.length}</b></div>
          </div>
          <div className="dp-stat">
            <span className="dp-stat-icon amber"><Wallet size={20} /></span>
            <div><span className="dp-stat-label">Cash to collect</span><b>{money(cashToCollect)}</b></div>
          </div>
          <div className="dp-stat">
            <span className="dp-stat-icon slate"><CheckCircle2 size={20} /></span>
            <div><span className="dp-stat-label">Success rate</span><b>{successRate === null ? "–" : `${successRate}%`}</b></div>
          </div>
        </section>

        {/* TABS + FILTERS */}
        <section className="dp-toolbar">
          <div className="dp-tabs" role="tablist">
            {tabs.map((t) => (
              <button
                key={t.key}
                role="tab"
                aria-selected={activeTab === t.key}
                className={`dp-tab ${activeTab === t.key ? "active" : ""}`}
                onClick={() => { setActiveTab(t.key); setSelectedId(null); }}
              >
                {t.label} <span>{t.count}</span>
              </button>
            ))}
          </div>

          <div className="dp-filters">
            <div className="dp-segment">
              {[["ALL", "All"], ["COD", "COD"], ["ONLINE", "Prepaid"]].map(([key, label]) => (
                <button key={key} className={paymentFilter === key ? "active" : ""} onClick={() => setPaymentFilter(key)}>
                  {label}
                </button>
              ))}
            </div>

            <label className="dp-search">
              <Search size={18} />
              <input
                type="text"
                placeholder="Search order, customer or pincode"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </label>
          </div>
        </section>

        {/* LIST + DETAIL */}
        <section className="dp-workspace">

          {/* LEFT: order list */}
          <div className="dp-list">
            {loading ? (
              <p className="dp-empty">Loading deliveries…</p>
            ) : displayed.length === 0 ? (
              <div className="dp-empty-box">
                <Inbox size={36} />
                <h3>No orders found</h3>
                <p>There are no matching deliveries for {agentCity} right now.</p>
              </div>
            ) : (
              displayed.map((order) => {
                const id = getId(order);
                const status = getStatus(order);
                const { city, area } = addressParts(order);
                const cod = isCod(order);
                const active = selected && String(getId(selected)) === String(id);

                return (
                  <button
                    key={id}
                    className={`dp-row ${active ? "active" : ""}`}
                    onClick={() => setSelectedId(id)}
                  >
                    <span className={`dp-row-bar ${statusTone(status)}`} />
                    <div className="dp-row-body">
                      <div className="dp-row-top">
                        <b>{orderNo(order)}</b>
                        <span className={`dp-chip ${statusTone(status)}`}>{STATUS_TEXT[status] || status}</span>
                      </div>
                      <span className="dp-row-name"><User size={14} /> {getCustomerName(order)}</span>
                      <span className="dp-row-addr"><MapPin size={14} /> {[area, city].filter(Boolean).join(", ") || "Address missing"}</span>
                      <div className="dp-row-bottom">
                        <span className={`dp-pay ${cod ? "cod" : "paid"}`}>
                          {cod ? <><IndianRupee size={12} /> COD {money(getAmount(order))}</> : <><CreditCard size={12} /> Prepaid</>}
                        </span>
                        <span className="dp-row-time">{formatDateTime(order.createdAt)}</span>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* RIGHT: order detail */}
          <div className={`dp-detail ${selected && !isWide ? "open" : ""}`}>
            {!selected ? (
              <div className="dp-empty-box">
                <Package size={36} />
                <h3>Select an order</h3>
                <p>Choose an order from the list to see its details.</p>
              </div>
            ) : (
              <OrderDetail
                order={selected}
                isWide={isWide}
                updating={updating}
                onClose={() => setSelectedId(null)}
                onStart={() => handleUpdateStatus(selected, "OUT_FOR_DELIVERY")}
                onDeliver={() => setConfirmOrder(selected)}
                onFail={() => setFailedOrder(selected)}
                onRate={() => setFeedbackOrder(selected)}
                onCopy={() => copyAddress(selected)}
              />
            )}
          </div>
        </section>
      </main>

      {/* ---------- MODALS ---------- */}

      {confirmOrder && (
        <div className="dp-modal-bg" onClick={() => setConfirmOrder(null)}>
          <div className="dp-modal" onClick={(e) => e.stopPropagation()}>
            <h3><CheckCircle2 size={24} color="#16a34a" /> Confirm delivery</h3>
            {isCod(confirmOrder) ? (
              <div className="dp-collect">
                <span>Collect cash from the customer</span>
                <b>{money(getAmount(confirmOrder))}</b>
              </div>
            ) : (
              <p className="dp-muted">This order is already paid. Confirm that {getCustomerName(confirmOrder)} received it.</p>
            )}
            <div className="dp-modal-actions">
              <button className="dp-btn dp-btn-outline" onClick={() => setConfirmOrder(null)}>Back</button>
              <button className="dp-btn dp-btn-success" disabled={updating} onClick={() => handleUpdateStatus(confirmOrder, "DELIVERED")}>
                {updating ? "Saving…" : isCod(confirmOrder) ? "Cash collected, delivered" : "Mark delivered"}
              </button>
            </div>
          </div>
        </div>
      )}

      {failedOrder && (
        <div className="dp-modal-bg" onClick={() => setFailedOrder(null)}>
          <div className="dp-modal" onClick={(e) => e.stopPropagation()}>
            <h3><AlertCircle size={24} color="#dc2626" /> Report an issue</h3>
            <p className="dp-muted">Why couldn't you deliver this package?</p>

            <div className="dp-reasons">
              {["Customer not responding", "Wrong address / Not found", "Customer refused to accept", "Cash not available with customer"].map((reason) => (
                <label key={reason} className={failureReason === reason ? "active" : ""}>
                  <input type="radio" name="failReason" value={reason} checked={failureReason === reason} onChange={(e) => setFailureReason(e.target.value)} />
                  {reason}
                </label>
              ))}
            </div>

            <div className="dp-modal-actions">
              <button className="dp-btn dp-btn-outline" onClick={() => { setFailedOrder(null); setFailureReason(""); }}>Cancel</button>
              <button
                className="dp-btn dp-btn-danger"
                disabled={!failureReason || updating}
                onClick={() => handleUpdateStatus(failedOrder, "FAILED", { cancelReason: failureReason })}
              >
                {updating ? "Saving…" : "Confirm"}
              </button>
            </div>
          </div>
        </div>
      )}

      {feedbackOrder && (
        <div className="dp-modal-bg" onClick={() => setFeedbackOrder(null)}>
          <form className="dp-modal" onClick={(e) => e.stopPropagation()} onSubmit={handleSubmitFeedback}>
            <h3 className="dp-center">Rate this delivery</h3>
            <div className="dp-stars">
              {[1, 2, 3, 4, 5].map((star) => (
                <button type="button" key={star} onClick={() => setRating(star)} aria-label={`${star} star`} className={star <= rating ? "on" : ""}>
                  <Star size={40} fill={star <= rating ? "#f59e0b" : "none"} color={star <= rating ? "#f59e0b" : "#cbd5e1"} />
                </button>
              ))}
            </div>
            <textarea placeholder="Any comments? (optional)" value={feedbackText} onChange={(e) => setFeedbackText(e.target.value)} />
            <div className="dp-modal-actions">
              <button type="button" className="dp-btn dp-btn-outline" onClick={() => setFeedbackOrder(null)}>Cancel</button>
              <button type="submit" className="dp-btn dp-btn-success">Submit</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

/* =========================================================
   ORDER DETAIL PANEL
========================================================= */

function OrderDetail({ order, isWide, updating, onClose, onStart, onDeliver, onFail, onRate, onCopy }) {
  const status = getStatus(order);
  const cod = isCod(order);
  const { city, area } = addressParts(order);
  const phone = getPhone(order);
  const items = getItems(order);
  const fullAddress = [area, city].filter(Boolean).join(", ");
  const encoded = encodeURIComponent(fullAddress);

  const isDone = DONE.includes(status);
  const isOut = status === "OUT_FOR_DELIVERY";

  return (
    <div className="dp-detail-inner">

      {!isWide && (
        <button className="dp-back" onClick={onClose}>
          <ArrowLeft size={18} /> Back to orders
        </button>
      )}

      {/* header */}
      <div className="dp-detail-head">
        <div>
          <h2>{orderNo(order)}</h2>
          <span className="dp-muted"><Clock size={13} /> Placed {formatDateTime(order.createdAt)}</span>
        </div>
        <span className={`dp-chip big ${statusTone(status)}`}>{STATUS_TEXT[status] || status}</span>
      </div>

      {/* COD banner */}
      {cod && !isDone && (
        <div className="dp-collect">
          <span><Wallet size={16} /> Cash to collect</span>
          <b>{money(getAmount(order))}</b>
        </div>
      )}

      <div className="dp-cards">

        {/* customer */}
        <div className="dp-card">
          <h4><User size={16} /> Customer</h4>
          <b className="dp-big">{getCustomerName(order)}</b>
          {phone ? (
            <>
              <span className="dp-muted">{phone}</span>
              <div className="dp-btn-pair">
                <a className="dp-btn dp-btn-soft-blue" href={`tel:${phone}`}><Phone size={16} /> Call</a>
                <a className="dp-btn dp-btn-soft-green" href={`https://wa.me/${phone.replace(/\D/g, "")}`} target="_blank" rel="noreferrer">
                  <MessageCircle size={16} /> WhatsApp
                </a>
              </div>
            </>
          ) : (
            <span className="dp-muted">No phone number on this order</span>
          )}
        </div>

        {/* address */}
        <div className="dp-card">
          <h4><MapPin size={16} /> Delivery address</h4>
          <b className="dp-big">{city || "City missing"}</b>
          <span className="dp-muted">{area || "Address missing"}</span>
          <div className="dp-btn-pair">
            <a
              className="dp-btn dp-btn-soft-blue"
              href={`https://www.google.com/maps/dir/?api=1&destination=${encoded}`}
              target="_blank"
              rel="noreferrer"
            >
              <Navigation2 size={16} /> Navigate
            </a>
            <button className="dp-btn dp-btn-outline" onClick={onCopy}><Copy size={16} /> Copy</button>
          </div>
        </div>

        {/* payment */}
        <div className="dp-card">
          <h4>{cod ? <IndianRupee size={16} /> : <CreditCard size={16} />} Payment</h4>
          <b className="dp-big">{cod ? "Cash on delivery" : "Prepaid"}</b>
          <span className="dp-muted">
            {cod ? "Collect the full amount before handing over the package." : "Payment is complete. Nothing to collect."}
          </span>
          <b className="dp-total">{money(getAmount(order))}</b>
        </div>

        {/* items */}
        <div className="dp-card">
          <h4><Package size={16} /> Items</h4>
          {items.length === 0 ? (
            <span className="dp-muted">Item details are not available for this order.</span>
          ) : (
            <ul className="dp-items">
              {items.map((item, i) => (
                <li key={i}><span>{item.name}</span><b>× {item.qty}</b></li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* map */}
      {!isDone && fullAddress && (
        <div className="dp-map">
          <iframe
            title="Delivery location"
            loading="lazy"
            allowFullScreen
            referrerPolicy="no-referrer-when-downgrade"
            src={`https://maps.google.com/maps?q=${encoded}&t=&z=14&ie=UTF8&iwloc=&output=embed`}
          />
        </div>
      )}

      {/* failure reason for failed orders */}
      {status === "FAILED" && order.cancelReason && (
        <div className="dp-fail-note"><AlertCircle size={16} /> {order.cancelReason}</div>
      )}

      {/* action bar */}
      <div className="dp-actions">
        {isDone ? (
          <>
            <button className="dp-btn dp-btn-disabled dp-grow" disabled>
              {status === "DELIVERED" ? "Delivery completed" : "Delivery not completed"}
            </button>
            {status === "DELIVERED" && !order.deliveryRating && (
              <button className="dp-btn dp-btn-amber" onClick={onRate}><Star size={16} /> Add rating</button>
            )}
          </>
        ) : !isOut ? (
          <button className="dp-btn dp-btn-primary dp-grow dp-lg" disabled={updating} onClick={onStart}>
            <Navigation2 size={20} /> {updating ? "Starting…" : "Start delivery"}
          </button>
        ) : (
          <>
            <button className="dp-btn dp-btn-danger-soft dp-lg" onClick={onFail} aria-label="Report an issue" title="Report an issue">
              <AlertCircle size={22} />
            </button>
            <button className={`dp-btn dp-grow dp-lg ${cod ? "dp-btn-amber-solid" : "dp-btn-success"}`} onClick={onDeliver}>
              <CheckCircle2 size={20} /> {cod ? `Collect ${money(getAmount(order))}` : "Mark as delivered"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}