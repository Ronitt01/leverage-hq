// Loads the built market data into Supabase: instruments, daily bars, index, demergers, IPOs and the per-day files.
// Usage (local):      node --env-file=.env.local scripts/market-load.mjs C:/tmp/leverage-data/out
// Usage (production): node --env-file=.env.production.local scripts/market-load.mjs C:/tmp/leverage-data/out
// Never reads secret.json: real names, multipliers and dates stay on the build machine.
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const dir = process.argv[2];
if (!dir || !fs.existsSync(path.join(dir, "instruments.csv"))) throw new Error("Pass the build output folder (the one with instruments.csv).");
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
console.log(`Target: ${process.env.NEXT_PUBLIC_SUPABASE_URL}`);

const csv = (file) => {
  const [head, ...lines] = fs.readFileSync(path.join(dir, file), "utf8").trim().split("\n");
  const keys = head.split(",");
  return lines.map((l) => Object.fromEntries(l.split(",").map((v, i) => [keys[i], /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v])));
};
const must = async (p, what) => { const { error } = await p; if (error) throw new Error(`${what}: ${error.message}`); };
async function chunks(table, rows, onConflict, size = 5000) {
  for (let i = 0; i < rows.length; i += size) {
    await must(db.from(table).upsert(rows.slice(i, i + size), { onConflict }), table);
    if (rows.length > size) process.stdout.write(`\r${table} ${Math.min(i + size, rows.length)}/${rows.length}`);
  }
  console.log(`\r${table}: ${rows.length} rows          `);
}

await chunks("market_instruments", csv("instruments.csv"), "id");
await chunks("market_daily", csv("daily.csv"), "instrument_id,day");
await chunks("market_index_daily", csv("index.csv"), "day");
await chunks("market_actions", csv("actions.csv").map(({ day, kind, parent_id, child_id, ratio }) => ({ day, kind, parent_id, child_id, ratio })), "day,parent_id,child_id");
// IPOs: the admin's GMP override and the draw's results are kept when reloading
if (fs.existsSync(path.join(dir, "ipos.csv"))) {
  await chunks("market_ipos", csv("ipos.csv").map((r) => ({ ...r, gmp: String(r.gmp).split(" ").map(Number) })), "instrument_id");
}

const files = fs.readdirSync(path.join(dir, "days")).filter((f) => f.endsWith(".bin.gz")).sort();
const skip = process.argv.includes("--skip-existing")
  ? new Set((await listAll()).map((o) => o.name))
  : new Set();
async function listAll() {
  const out = [];
  for (let off = 0; ; off += 1000) {
    const { data, error } = await db.storage.from("market").list("days", { limit: 1000, offset: off });
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) return out;
  }
}
let done = 0;
const queue = files.filter((f) => !skip.has(f));
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let f; (f = queue.shift()); ) {
    await must(db.storage.from("market").upload(`days/${f}`, fs.readFileSync(path.join(dir, "days", f)), { contentType: "application/gzip", upsert: true }), f);
    if (++done % 100 === 0) process.stdout.write(`\rday files ${done}/${files.length - skip.size}`);
  }
}));
console.log(`\rday files: ${done} uploaded${skip.size ? `, ${skip.size} already there` : ""}          `);

await must(db.from("market_clock").update({ total_days: files.length, updated_at: new Date().toISOString() }).eq("id", true), "market_clock");
console.log(`Clock: ${files.length} trading days available.`);
