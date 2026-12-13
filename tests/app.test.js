const path = require("path");
const os = require("os");
const fs = require("fs");

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-secret-for-automated-tests";
process.env.SUPPLIER_STATE_CODE = "24";
process.env.DATABASE_PATH = path.join(os.tmpdir(), `staffinghigh-test-${process.pid}.db`);

const request = require("supertest");
const app = require("../src/app");
const db = require("../src/database");

let agent;
let orderId;

beforeAll(() => {
  db.prepare(`INSERT INTO services (name, description, price_paise, gst_rate, active)
    VALUES (?, ?, ?, ?, 1)`).run("Test Staffing Service", "Test service", 100000, 18);
  agent = request.agent(app);
});

afterAll(() => {
  db.close();
  for (const suffix of ["", "-shm", "-wal"]) {
    const file = process.env.DATABASE_PATH + suffix;
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
});

describe("Required staffing order and invoice API", () => {
  it("renders the public services page on the server", async () => {
    const response = await request(app).get("/");
    expect(response.status).toBe(200);
    expect(response.text).toContain("Test Staffing Service");
  });

  it("rejects invalid registration data", async () => {
    const response = await request(app).post("/api/auth/register").send({
      name: "A", email: "not-an-email", password: "123"
    });
    expect(response.status).toBe(400);
  });

  it("registers a user and authenticates the user", async () => {
    const registration = await agent.post("/api/auth/register").send({
      name: "Test Customer", email: "test@example.com", password: "Password123"
    });
    expect(registration.status).toBe(201);

    const login = await agent.post("/api/auth/login").send({
      email: "test@example.com", password: "Password123"
    });
    expect(login.status).toBe(200);
  });

  it("protects the cart endpoint", async () => {
    const response = await request(app).get("/api/cart");
    expect(response.status).toBe(401);
  });

  it("adds a service to the authenticated user's cart", async () => {
    const response = await agent.post("/api/cart").send({ serviceId: 1, quantity: 1 });
    expect(response.status).toBe(201);
  });

  it("creates an order from the cart and calculates intra-state GST", async () => {
    const response = await agent.post("/api/orders").send({ placeOfSupplyState: "24" });
    expect(response.status).toBe(201);
    expect(response.body.status).toBe("PENDING");
    expect(response.body.subtotalPaise).toBe(100000);
    expect(response.body.cgstPaise).toBe(9000);
    expect(response.body.sgstPaise).toBe(9000);
    expect(response.body.igstPaise).toBe(0);
    orderId = response.body.orderId;
  });

  it("records payment and creates a GST invoice", async () => {
    const payment = await agent.post(`/api/orders/${orderId}/pay`);
    expect(payment.status).toBe(200);
    expect(payment.body.invoiceNumber).toMatch(/^SH\/\d{4}\/\d{6}$/);

    const invoice = await agent.get(`/api/orders/${orderId}/invoice`);
    expect(invoice.status).toBe(200);
    expect(invoice.body.invoice.cgst_paise).toBe(9000);
    expect(invoice.body.invoice.sgst_paise).toBe(9000);
    expect(invoice.body.invoice.total_paise).toBe(118000);
  });

  it("rejects an invalid order transition", async () => {
    const response = await agent.post(`/api/orders/${orderId}/cancel`);
    expect(response.status).toBe(400);
  });

  it("calculates inter-state GST and allows cancellation of a pending order", async () => {
    await agent.post("/api/cart").send({ serviceId: 1, quantity: 1 });
    const created = await agent.post("/api/orders").send({ placeOfSupplyState: "27" });
    expect(created.status).toBe(201);
    expect(created.body.cgstPaise).toBe(0);
    expect(created.body.sgstPaise).toBe(0);
    expect(created.body.igstPaise).toBe(18000);

    const cancelled = await agent.post(`/api/orders/${created.body.orderId}/cancel`);
    expect(cancelled.status).toBe(200);
    const repeated = await agent.post(`/api/orders/${created.body.orderId}/cancel`);
    expect(repeated.status).toBe(400);
  });

  it("records a partial refund and prevents refunds above the order total", async () => {
    const partial = await agent.post(`/api/orders/${orderId}/refund`).send({
      amountPaise: 20000, reason: "Partial service refund"
    });
    expect(partial.status).toBe(201);
    expect(partial.body.status).toBe("PARTIALLY_REFUNDED");

    const excessive = await agent.post(`/api/orders/${orderId}/refund`).send({
      amountPaise: 1000000, reason: "Excess refund"
    });
    expect(excessive.status).toBe(400);
  });
});
