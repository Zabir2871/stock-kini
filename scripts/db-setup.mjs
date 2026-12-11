// Creates the tables and the superuser in the database named by DATABASE_URL.
// The app does this by itself on first use, so running this is optional; it is handy to check the connection.
//   node --env-file=.env scripts/db-setup.mjs
import { readFileSync } from "node:fs";
import pg from "pg";
import bcrypt from "bcryptjs";

const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
if (!url) {
  console.error("DATABASE_URL is not set. Copy .env.example to .env and fill it in.");
  process.exit(1);
}
const local = /localhost|127\.0\.0\.1/.test(url);
const client = new pg.Client({ connectionString: url, ssl: process.env.DATABASE_SSL === "0" || local ? false : { rejectUnauthorized: false } });
await client.connect();
const sql = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");
await client.query(sql);
const name = process.env.SUPERUSER_NAME || "Zabir";
const pass = process.env.SUPERUSER_PASSWORD || "54105410";
const r = await client.query("SELECT id FROM users WHERE lower(username) = lower($1)", [name]);
if (!r.rowCount) {
  await client.query("INSERT INTO users (username, display_name, password_hash, role) VALUES ($1,$1,$2,'admin')", [name, await bcrypt.hash(pass, 10)]);
  console.log(`Superuser "${name}" created.`);
} else {
  await client.query("UPDATE users SET role = 'admin' WHERE id = $1", [r.rows[0].id]);
  console.log(`Superuser "${name}" already exists.`);
}
await client.end();
console.log("Database ready.");
