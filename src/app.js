require("dotenv").config();

const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const cookieParser = require("cookie-parser");
const { z } = require("zod");
const db = require("./database");

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use(express.static("public"));
app.set("view engine", "ejs");
app.set("views", "views");

const JWT_SECRET = process.env.JWT_SECRET;
const SUPPLIER_STATE_CODE = process.env.SUPPLIER_STATE_CODE;
if (!JWT_SECRET) throw new Error("JWT_SECRET is missing in .env");

const orderTransitions = {
  PENDING: ["PAID", "CANCELLED"],
  PAID: ["PARTIALLY_REFUNDED", "REFUNDED"],
  PARTIALLY_REFUNDED: ["PARTIALLY_REFUNDED", "REFUNDED"],
  REFUNDED: [],
  CANCELLED: []
};

function auth(req, res, next) {
  const token = req.cookies.token;
  if (!token) return res.status(401).json({ error: "Authentication required" });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}

function validateTransition(current, next) {
  return orderTransitions[current]?.includes(next) || false;
}

function getOrder(orderId, userId) {
  return db.prepare("SELECT * FROM orders WHERE id = ? AND user_id = ?").get(orderId, userId);
}

function createInvoice(order) {
  const year = new Date().getFullYear();
  const invoiceNumber = `SH/${year}/${String(order.id).padStart(6, "0")}`;
  db.prepare(`
    INSERT INTO invoices (
      invoice_number, order_id, taxable_amount_paise,
      cgst_paise, sgst_paise, igst_paise, total_paise,
      place_of_supply_state
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    invoiceNumber, order.id, order.subtotal_paise,
    order.cgst_paise, order.sgst_paise, order.igst_paise,
    order.total_paise, order.place_of_supply_state
  );
  return invoiceNumber;
}

app.get("/", (req, res) => {
  const services = db.prepare("SELECT * FROM services WHERE active = 1 ORDER BY id").all();
  res.render("index", { services });
});

app.post("/api/auth/register", (req, res) => {
  const schema = z.object({
    name: z.string().trim().min(2),
    email: z.string().trim().email(),
    password: z.string().min(8)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid registration details" });

  const { name, email, password } = parsed.data;
  try {
    const result = db.prepare(
      "INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)"
    ).run(name, email.toLowerCase(), bcrypt.hashSync(password, 12));
    db.prepare("INSERT INTO carts (user_id) VALUES (?)").run(result.lastInsertRowid);
    return res.status(201).json({ message: "Registration successful" });
  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
      return res.status(409).json({ error: "Email already registered" });
    }
    throw error;
  }
});

app.post("/api/auth/login", (req, res) => {
  const schema = z.object({ email: z.string().email(), password: z.string().min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Email and password are required" });

  const user = db.prepare("SELECT * FROM users WHERE email = ?").get(parsed.data.email.toLowerCase());
  if (!user || !bcrypt.compareSync(parsed.data.password, user.password_hash)) {
    return res.status(401).json({ error: "Invalid email or password" });
  }

  const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: "1d" });
  res.cookie("token", token, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    maxAge: 24 * 60 * 60 * 1000
  });
  return res.json({ message: "Login successful" });
});

app.get("/api/services", (req, res) => {
  const services = db.prepare("SELECT id, name, description, price_paise, gst_rate FROM services WHERE active = 1 ORDER BY id").all();
  res.json(services);
});

app.post("/api/cart", auth, (req, res) => {
  const schema = z.object({ serviceId: z.number().int().positive(), quantity: z.number().int().positive() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid service or quantity" });

  const service = db.prepare("SELECT id FROM services WHERE id = ? AND active = 1").get(parsed.data.serviceId);
  if (!service) return res.status(404).json({ error: "Service not found" });
  const cart = db.prepare("SELECT id FROM carts WHERE user_id = ?").get(req.user.id);

  db.prepare(`
    INSERT INTO cart_items (cart_id, service_id, quantity) VALUES (?, ?, ?)
    ON CONFLICT(cart_id, service_id) DO UPDATE SET quantity = quantity + excluded.quantity
  `).run(cart.id, parsed.data.serviceId, parsed.data.quantity);
  return res.status(201).json({ message: "Service added to cart" });
});

app.get("/api/cart", auth, (req, res) => {
  const cart = db.prepare("SELECT id FROM carts WHERE user_id = ?").get(req.user.id);
  const items = db.prepare(`
    SELECT s.id AS service_id, s.name, s.price_paise, s.gst_rate, ci.quantity
    FROM cart_items ci JOIN services s ON s.id = ci.service_id
    WHERE ci.cart_id = ? AND s.active = 1 ORDER BY ci.id
  `).all(cart.id);
  res.json(items);
});

app.post("/api/orders", auth, (req, res) => {
  const schema = z.object({ placeOfSupplyState: z.string().regex(/^\d{2}$/) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "A valid two-digit place-of-supply state code is required" });
  if (!/^\d{2}$/.test(SUPPLIER_STATE_CODE || "")) {
    return res.status(500).json({ error: "SUPPLIER_STATE_CODE must be configured in .env" });
  }

  const cart = db.prepare("SELECT id FROM carts WHERE user_id = ?").get(req.user.id);
  const items = db.prepare(`
    SELECT s.id AS service_id, s.name, s.price_paise, s.gst_rate, ci.quantity
    FROM cart_items ci JOIN services s ON s.id = ci.service_id
    WHERE ci.cart_id = ? AND s.active = 1
  `).all(cart.id);
  if (!items.length) return res.status(400).json({ error: "Cart is empty" });

  const subtotal = items.reduce((sum, item) => sum + item.price_paise * item.quantity, 0);
  const gst = items.reduce((sum, item) => sum + Math.round(item.price_paise * item.quantity * item.gst_rate / 100), 0);
  const interState = parsed.data.placeOfSupplyState !== SUPPLIER_STATE_CODE;
  const cgst = interState ? 0 : Math.floor(gst / 2);
  const sgst = interState ? 0 : gst - cgst;
  const igst = interState ? gst : 0;
  const total = subtotal + gst;

  const createOrder = db.transaction(() => {
    const result = db.prepare(`
      INSERT INTO orders (user_id, status, subtotal_paise, cgst_paise, sgst_paise,
        igst_paise, total_paise, place_of_supply_state)
      VALUES (?, 'PENDING', ?, ?, ?, ?, ?, ?)
    `).run(req.user.id, subtotal, cgst, sgst, igst, total, parsed.data.placeOfSupplyState);
    const orderId = result.lastInsertRowid;
    const insertItem = db.prepare(`
      INSERT INTO order_items (order_id, service_id, service_name, quantity, unit_price_paise, gst_rate)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    for (const item of items) {
      insertItem.run(orderId, item.service_id, item.name, item.quantity, item.price_paise, item.gst_rate);
    }
    db.prepare("DELETE FROM cart_items WHERE cart_id = ?").run(cart.id);
    return orderId;
  });

  const orderId = createOrder();
  return res.status(201).json({ orderId, status: "PENDING", subtotalPaise: subtotal,
    cgstPaise: cgst, sgstPaise: sgst, igstPaise: igst, totalPaise: total });
});

app.get("/api/orders", auth, (req, res) => {
  res.json(db.prepare("SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC").all(req.user.id));
});

app.post("/api/orders/:id/pay", auth, (req, res) => {
  const orderId = Number(req.params.id);
  if (!Number.isSafeInteger(orderId) || orderId < 1) return res.status(400).json({ error: "Invalid order ID" });
  const order = getOrder(orderId, req.user.id);
  if (!order) return res.status(404).json({ error: "Order not found" });
  if (!validateTransition(order.status, "PAID")) return res.status(400).json({ error: "Invalid order status transition" });

  const invoiceNumber = db.transaction(() => {
    db.prepare("UPDATE orders SET status = 'PAID' WHERE id = ? AND status = 'PENDING'").run(orderId);
    return createInvoice(order);
  })();
  return res.json({ message: "Payment recorded", invoiceNumber, status: "PAID" });
});

app.post("/api/orders/:id/cancel", auth, (req, res) => {
  const orderId = Number(req.params.id);
  if (!Number.isSafeInteger(orderId) || orderId < 1) return res.status(400).json({ error: "Invalid order ID" });
  const order = getOrder(orderId, req.user.id);
  if (!order) return res.status(404).json({ error: "Order not found" });
  if (!validateTransition(order.status, "CANCELLED")) return res.status(400).json({ error: "Invalid order status transition" });
  db.prepare("UPDATE orders SET status = 'CANCELLED' WHERE id = ? AND status = 'PENDING'").run(orderId);
  return res.json({ message: "Order cancelled", status: "CANCELLED" });
});

app.post("/api/orders/:id/refund", auth, (req, res) => {
  const schema = z.object({ amountPaise: z.number().int().positive(), reason: z.string().trim().min(3) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid refund details" });

  const orderId = Number(req.params.id);
  if (!Number.isSafeInteger(orderId) || orderId < 1) return res.status(400).json({ error: "Invalid order ID" });
  const order = getOrder(orderId, req.user.id);
  if (!order) return res.status(404).json({ error: "Order not found" });
  if (!validateTransition(order.status, "PARTIALLY_REFUNDED") && !validateTransition(order.status, "REFUNDED")) {
    return res.status(400).json({ error: "Order is not eligible for a refund" });
  }

  const result = db.transaction(() => {
    const refunded = db.prepare(`SELECT COALESCE(SUM(amount_paise), 0) AS total
      FROM refunds WHERE order_id = ? AND status = 'COMPLETED'`).get(orderId).total;
    const newRefunded = refunded + parsed.data.amountPaise;
    if (newRefunded > order.total_paise) throw new Error("REFUND_EXCEEDS_BALANCE");
    const status = newRefunded === order.total_paise ? "REFUNDED" : "PARTIALLY_REFUNDED";
    if (!validateTransition(order.status, status)) throw new Error("INVALID_TRANSITION");
    db.prepare("INSERT INTO refunds (order_id, amount_paise, reason, status) VALUES (?, ?, ?, 'COMPLETED')")
      .run(orderId, parsed.data.amountPaise, parsed.data.reason);
    db.prepare("UPDATE orders SET status = ? WHERE id = ?").run(status, orderId);
    return status;
  });

  try {
    const status = result();
    return res.status(201).json({ message: "Refund recorded", status });
  } catch (error) {
    if (error.message === "REFUND_EXCEEDS_BALANCE") return res.status(400).json({ error: "Refund exceeds remaining balance" });
    if (error.message === "INVALID_TRANSITION") return res.status(400).json({ error: "Invalid order status transition" });
    throw error;
  }
});

app.get("/api/orders/:id/invoice", auth, (req, res) => {
  const orderId = Number(req.params.id);
  if (!Number.isSafeInteger(orderId) || orderId < 1) return res.status(400).json({ error: "Invalid order ID" });
  const order = getOrder(orderId, req.user.id);
  if (!order) return res.status(404).json({ error: "Order not found" });
  const invoice = db.prepare("SELECT * FROM invoices WHERE order_id = ?").get(orderId);
  if (!invoice) return res.status(404).json({ error: "Invoice not issued" });
  const items = db.prepare("SELECT service_name, quantity, unit_price_paise, gst_rate FROM order_items WHERE order_id = ?").all(orderId);
  return res.json({ invoice, items });
});

if (require.main === module) {
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`Backend running on port ${port}`));
}

module.exports = app;
