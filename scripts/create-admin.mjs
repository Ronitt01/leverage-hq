// Creates the first Super Admin on a fresh database (there is no self-signup).
// Usage (PowerShell):  $env:ADMIN_PASSWORD = "<a strong password>"; node --env-file=.env.production.local scripts/create-admin.mjs <member-id> "<Full name>"
// The password comes from an env var so it never lands in shell history as an argument.
import { createClient } from "@supabase/supabase-js";

const [username, name] = process.argv.slice(2);
const password = process.env.ADMIN_PASSWORD;
if (!/^[a-z0-9_.-]{3,32}$/.test(username ?? "") || !name) throw new Error('Usage: node scripts/create-admin.mjs <member-id> "<Full name>"');
if (!password || password.length < 12) throw new Error("Set ADMIN_PASSWORD (12+ characters) first.");

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data, error } = await db.auth.admin.createUser({ email: `${username}@members.leverage-hq.local`, password, email_confirm: true });
if (error) throw new Error(`Could not create the sign-in: ${error.message}`);
const { error: pErr } = await db.from("profiles").insert({ id: data.user.id, username, display_name: name, role: "super_admin" });
if (pErr) {
  await db.auth.admin.deleteUser(data.user.id); // don't leave a sign-in without a profile
  throw new Error(`Could not create the profile: ${pErr.message}`);
}
console.log(`Super Admin "${username}" created. Sign in, then add everyone else from Admin → Members.`);
