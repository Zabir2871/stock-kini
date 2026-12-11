// Copies db/schema.sql into src/lib/schema.ts so the app can create its own tables on first run.
import { readFileSync, writeFileSync } from "node:fs";
const sql = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");
const out = `// Generated from db/schema.sql by scripts/gen-schema.mjs. Edit the .sql file, not this one.\nexport const SCHEMA_SQL = ${JSON.stringify(sql)};\nexport const SCHEMA_VERSION = ${JSON.stringify(String(sql.length))};\n`;
writeFileSync(new URL("../src/lib/schema.ts", import.meta.url), out);
console.log("schema.ts written");
