require("dotenv").config();

const bcrypt = require("bcryptjs");
const db = require("./database");

const seed = db.transaction(() => {
  const existing = db.prepare(`
    SELECT id FROM users WHERE email = ?
  `).get("demo@staffinghigh.com");

  if (!existing) {
    const hash = bcrypt.hashSync("Demo@12345", 12);

    const user = db.prepare(`
      INSERT INTO users (name, email, password_hash)
      VALUES (?, ?, ?)
    `).run(
      "Demo Customer",
      "demo@staffinghigh.com",
      hash
    );

    db.prepare(`
      INSERT INTO carts (user_id) VALUES (?)
    `).run(user.lastInsertRowid);
  }

  const count = db.prepare(`
    SELECT COUNT(*) AS total FROM services
  `).get().total;

  if (count === 0) {
    const insert = db.prepare(`
      INSERT INTO services (
        name, description, price_paise, gst_rate
      )
      VALUES (?, ?, ?, ?)
    `);

    insert.run(
      "Recruitment Service",
      "Recruitment and candidate sourcing",
      1000000,
      18
    );

    insert.run(
      "Payroll Management",
      "Monthly payroll processing",
      500000,
      18
    );

    insert.run(
      "HR Consulting",
      "Human resources consulting",
      750000,
      18
    );
  }
});

seed();

console.log("Seed data inserted successfully.");

db.close();