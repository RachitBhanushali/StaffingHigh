# StaffingHigh – Staffing and Payroll Management Backend

A Node.js and Express-based backend for a staffing and payroll agency. StaffingHigh allows customers to explore services, manage a cart, create orders, calculate GST, generate invoices, and record refunds.

## Project Overview

StaffingHigh is developed as a backend foundation project with a server-rendered public services page.

The project focuses on secure authentication, relational database management, order processing, GST calculations, invoice generation, and refund handling.

## Key Features

- **User Authentication:** User registration and login using hashed passwords and JWT-based authentication.
- **Service Management:** Displays available staffing and payroll services.
- **Cart Management:** Allows authenticated users to add services and quantities to their cart.
- **Order Management:** Creates orders from cart items and manages order status.
- **Order State Machine:** Supports valid transitions between Pending, Paid, Partially Refunded, Refunded, and Cancelled.
- **GST Calculation:** Calculates CGST, SGST, and IGST based on the supplier state and place of supply.
- **GST Invoices:** Generates unique invoice numbers and stores invoice tax breakdowns.
- **Refund Handling:** Records partial and full refunds and prevents refunds exceeding the order total.
- **Database Migrations:** Automatically applies SQL migrations when the application starts.
- **Seed Data:** Provides sample services and a demo customer for testing.
- **Server-Side Rendering:** Uses EJS to render the public services page on the server.

## Technology Stack

| Technology | Purpose |
|---|---|
| Node.js | JavaScript runtime |
| Express.js | REST API and server |
| SQLite | Relational database |
| better-sqlite3 | SQLite database connection |
| EJS | Server-side rendering |
| JWT | Authentication |
| bcryptjs | Password hashing |
| Zod | Request validation |
| Vitest | Automated testing |
| Supertest | API testing |

## Project Structure

```text
StaffingHigh/
│
├── migrations/
│   ├── 001_initial.sql
│   └── 002_assignment_requirements.sql
│
├── public/
│   └── styles.css
│
├── src/
│   ├── app.js
│   ├── database.js
│   └── seed.js
│
├── tests/
│   └── app.test.js
│
├── views/
│   └── index.ejs
│
├── .env.example
├── .gitignore
├── ER-Diagram.png
├── package.json
├── package-lock.json
└── README.md
```

## Database Design

The application uses SQLite with relational tables connected through primary keys and foreign keys.

Main database tables:

- **users:** Stores customer details and hashed passwords.
- **services:** Stores staffing and payroll services, prices, and GST rates.
- **carts:** Stores customer carts.
- **cart_items:** Stores services and quantities added to carts.
- **orders:** Stores order details, status, totals, and GST breakdown.
- **order_items:** Stores individual items belonging to an order.
- **invoices:** Stores invoice numbers, taxable amounts, and tax details.
- **refunds:** Stores refund amounts, reasons, and statuses.

### Entity Relationship Diagram

![StaffingHigh ER Diagram](ER-Diagram.png)

## Installation and Setup

### 1. Clone the repository

```bash
git clone https://github.com/RachitBhanushali/StaffingHigh.git
```

### 2. Open the project folder

```bash
cd StaffingHigh
```

### 3. Install dependencies

```bash
npm install
```

### 4. Configure environment variables

Create a `.env` file in the project root using `.env.example` as a reference.

```env
JWT_SECRET=your-long-random-secret
SUPPLIER_STATE_CODE=24
```

Replace the JWT secret with a strong random value. Set the supplier state code to the correct two-digit GST state code for the supplier.

### 5. Insert sample data

```bash
npm run seed
```

### 6. Start the application

```bash
npm start
```

The application runs at:

```text
http://localhost:3000
```

Database migrations are applied automatically when the application starts.

## API Endpoints

All API endpoints use JSON request and response bodies unless otherwise specified.

### Authentication

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/auth/register` | Register a new user |
| POST | `/api/auth/login` | Log in a user |

### Services

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/services` | Get available services |

### Cart

These endpoints require authentication.

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/cart` | View the user's cart |
| POST | `/api/cart` | Add a service to the cart |

### Orders

These endpoints require authentication.

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/orders` | Create an order from the cart |
| GET | `/api/orders` | View the user's orders |
| POST | `/api/orders/:id/pay` | Record payment and generate invoice |
| POST | `/api/orders/:id/cancel` | Cancel a pending order |
| POST | `/api/orders/:id/refund` | Record a partial or full refund |
| GET | `/api/orders/:id/invoice` | Retrieve an issued invoice |

Authentication is handled using an HTTP-only JWT cookie.

## GST Calculation

The application calculates GST using the supplier's state code and the customer's place-of-supply state code.

- **Intra-state transaction:** GST is divided into CGST and SGST.
- **Inter-state transaction:** GST is calculated as IGST.

Tax amounts are stored in paise to avoid floating-point currency calculations.

Invoice numbers follow this format:

```text
SH/YYYY/000001
```

## Order State Machine

The application supports the following order transitions:

| Current Status | Allowed Next Status |
|---|---|
| PENDING | PAID, CANCELLED |
| PAID | PARTIALLY_REFUNDED, REFUNDED |
| PARTIALLY_REFUNDED | PARTIALLY_REFUNDED, REFUNDED |
| REFUNDED | No further transition |
| CANCELLED | No further transition |

Invalid order transitions are rejected by the API.

## Refund Handling

- Refunds can be recorded for paid orders.
- Partial refunds are supported.
- Multiple refunds can be recorded until the order total is refunded.
- Refunds exceeding the remaining balance are rejected.
- The order status is updated according to the refunded amount.

## Running Automated Tests

Run the test suite using:

```bash
npm test
```

The tests use Vitest and Supertest to verify application routes and backend functionality.

Test coverage includes:

- Server-rendered public services page
- Registration validation and authentication
- Cart authentication and service addition
- Order creation and GST calculation
- Payment recording and invoice generation
- Order state transitions
- Cancellation
- Partial refunds and refund-limit validation

## Test Results

The backend test suite was executed successfully using Vitest.

![StaffingHigh Test Results](screenshots/test-results.png)

## Project Deliverables

- Relational database schema and SQL migrations
- Authenticated REST API with request validation
- Order state machine
- GST invoice numbering and tax breakdown
- Refund handling
- Seed data
- Automated tests
- Entity Relationship Diagram

## Author

**Rachit Bhanushali**

GitHub: [RachitBhanushali](https://github.com/RachitBhanushali)

Project Repository: [StaffingHigh](https://github.com/RachitBhanushali/StaffingHigh)