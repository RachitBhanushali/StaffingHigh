const Database = require("better-sqlite3");
const fs = require("fs");
const path = require("path");

const databasePath = process.env.DATABASE_PATH || path.join(__dirname, "../staffinghigh.db");
const db = new Database(databasePath);
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS migrations (
    name TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )
`);

const migrationsDir = path.join(__dirname, "../migrations");
const migrations = fs.readdirSync(migrationsDir)
  .filter(file => file.endsWith(".sql"))
  .sort();

for (const name of migrations) {
  const applied = db.prepare("SELECT 1 FROM migrations WHERE name = ?").get(name);
  if (applied) continue;

  const sql = fs.readFileSync(path.join(migrationsDir, name), "utf8");
  db.transaction(() => {
    db.exec(sql);
    db.prepare("INSERT INTO migrations (name) VALUES (?)").run(name);
  })();
}

module.exports = db;
