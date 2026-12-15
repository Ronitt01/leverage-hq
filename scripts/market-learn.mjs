// Loads the newcomer data built by market-data/4-learn.mjs: stock profiles and history lesson bars.
// Usage (local):      node --env-file=.env.local scripts/market-learn.mjs C:/tmp/leverage-data/out
// Usage (production): node --env-file=.env.production.local scripts/market-learn.mjs C:/tmp/leverage-data/out
// Never reads secret.json.
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const dir = process.argv[2];
if (!dir || !fs.existsSync(path.join(dir, "about.json"))) throw new Error("Pass the build output folder (the one with about.json).");
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
console.log(`Target: ${process.env.NEXT_PUBLIC_SUPABASE_URL}`);
const must = async (p, what) => { const { error } = await p; if (error) throw new Error(`${what}: ${error.message}`); };

const about = JSON.parse(fs.readFileSync(path.join(dir, "about.json"), "utf8"));
for (const [id, text] of Object.entries(about)) await must(db.from("market_instruments").update({ about: text }).eq("id", Number(id)), `about ${id}`);
console.log(`profiles: ${Object.keys(about).length}`);

const bars = JSON.parse(fs.readFileSync(path.join(dir, "history.json"), "utf8"));
for (let i = 0; i < bars.length; i += 2000) await must(db.from("market_history_bars").upsert(bars.slice(i, i + 2000), { onConflict: "episode,sym,d" }), "market_history_bars");
console.log(`history bars: ${bars.length}`);
