// Use the disposable Wrangler database already created by dev-reset.sh.
// Opening the CLI for each fixture can cost more than the whole phone flow.
import { DatabaseSync } from "node:sqlite";
import { globSync } from "node:fs";

export function sql(statement) {
  const files = globSync(".wrangler/state/v3/d1/miniflare-D1DatabaseObject/*.sqlite")
    .filter(path => /\/[0-9a-f]{64}\.sqlite$/.test(path));
  if (files.length !== 1) throw new Error("Expected one local D1 database. Run scripts/dev-reset.sh first.");
  const db = new DatabaseSync(files[0]);
  try {
    db.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON");
    db.prepare("SELECT id FROM threads LIMIT 1").get();
    if (/^\s*SELECT\b/i.test(statement)) return db.prepare(statement).all();
    db.exec(statement);
  } finally {
    db.close();
  }
}
