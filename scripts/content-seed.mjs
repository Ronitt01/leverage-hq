// Loads starter content (groups, channel posts, documents, projects, events, quizzes, club picks) into any
// environment. Creates no accounts and no passwords; everything is authored by the first Super Admin.
// Safe to re-run: anything that already exists (matched by name or title) is skipped.
// Usage: node --env-file=.env.local scripts/content-seed.mjs   (or .env.production.local)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { DOCUMENTS, EVENTS, GROUPS, MESSAGES, NEWS_LINKS, PROJECTS, QUIZZES } from "./content/club-content.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const must = ({ data, error }, what) => { if (error) throw new Error(`${what}: ${error.message}`); return data; };
console.log(`Target: ${process.env.NEXT_PUBLIC_SUPABASE_URL}`);

// a date n days from today at hh:mm IST
const IST = 330 * 60_000;
const ist = (n, hm = "18:00") => {
  const today = new Date(Date.now() + IST).toISOString().slice(0, 10);
  return new Date(Date.parse(`${today}T${hm}:00+05:30`) + n * 86_400_000).toISOString();
};
const dateOnly = (n) => ist(n).slice(0, 10);

const [admin] = must(await db.from("profiles").select("id").eq("role", "super_admin").eq("status", "active").order("created_at").limit(1), "super admin");
if (!admin) throw new Error("No active Super Admin to author the content.");
const me = admin.id;
const titles = async (table, col) => new Set(must(await db.from(table).select(col), table).map((r) => r[col]));

// groups (each gets a channel from a trigger)
const haveGroups = await titles("groups", "name");
const newGroups = GROUPS.filter((g) => !haveGroups.has(g.name));
if (newGroups.length) must(await db.from("groups").insert(newGroups), "groups");
const gid = Object.fromEntries(must(await db.from("groups").select("id, name"), "groups").map((g) => [g.name, g.id]));
console.log(`groups: ${newGroups.length} added`);

// channel posts, oldest first; skipped once the welcome post exists
const channels = must(await db.from("channels").select("id, name"), "channels");
const { count: welcomed } = await db.from("messages").select("id", { count: "exact", head: true }).like("body", "Welcome to Leverage HQ, the club’s new home%");
if (!welcomed) {
  const rows = MESSAGES.map((m, i) => ({
    channel_id: channels.find((c) => c.name === m.channel)?.id, author_id: me, body: m.body, pinned: !!m.pinned,
    created_at: new Date(Date.now() - (MESSAGES.length - i) * 5 * 60_000).toISOString(),
  })).filter((m) => m.channel_id);
  must(await db.from("messages").insert(rows), "messages");
  console.log(`messages: ${rows.length} added`);
} else console.log("messages: already there");

// documents, with their Word files
const haveDocs = await titles("documents", "title");
let docs = 0;
for (const d of DOCUMENTS.filter((x) => !haveDocs.has(x.title))) {
  const row = must(await db.from("documents").insert({
    title: d.title, summary: d.summary, category: d.category, tags: d.tags, owner_id: me, status: "published", group_id: d.group ? gid[d.group] : null,
  }).select("id").single(), `document ${d.title}`);
  const file = path.join(here, "content/docs", d.file);
  if (fs.existsSync(file)) {
    const storage_path = `${row.id}/v1-${d.file}`;
    must(await db.storage.from("documents").upload(storage_path, fs.readFileSync(file), {
      contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", upsert: true,
    }), `upload ${d.file}`);
    must(await db.from("documents").update({ storage_path, file_name: d.file }).eq("id", row.id), "document file");
  }
  docs++;
}
console.log(`documents: ${docs} added`);

// projects and their tasks (unassigned, so members pick them up)
const haveProjects = await titles("projects", "name");
let projects = 0;
for (const p of PROJECTS.filter((x) => !haveProjects.has(x.name))) {
  const row = must(await db.from("projects").insert({ name: p.name, purpose: p.purpose, owner_id: me, group_id: gid[p.group] ?? null, target_date: dateOnly(p.in) }).select("id").single(), `project ${p.name}`);
  must(await db.from("tasks").insert(p.tasks.map(([title, priority], i) => ({
    project_id: row.id, title, priority, creator_id: me, status: "todo", due_date: dateOnly(Math.min(p.in, 3 + i)),
  }))), `tasks ${p.name}`);
  projects++;
}
console.log(`projects: ${projects} added`);

// events (title + start, since the weekly meeting repeats)
const haveEvents = new Set(must(await db.from("events").select("title, starts_at"), "events").map((e) => `${e.title}|${new Date(e.starts_at).toISOString()}`));
const newEvents = EVENTS.map((e) => ({ title: e.title, description: e.description, starts_at: ist(e.in, e.start), ends_at: ist(e.in, e.end), location: e.location, capacity: e.capacity ?? null, created_by: me }))
  .filter((e) => !haveEvents.has(`${e.title}|${e.starts_at}`));
if (newEvents.length) must(await db.from("events").insert(newEvents), "events");
console.log(`events: ${newEvents.length} added`);

// Skill League quizzes
const haveQuizzes = await titles("challenges", "title");
let quizzes = 0;
for (const q of QUIZZES.filter((x) => !haveQuizzes.has(x.title))) {
  const points = q.questions.reduce((s, x) => s + (x.points ?? 10), 0);
  const row = must(await db.from("challenges").insert({
    title: q.title, type: q.type, instructions: q.instructions, rubric: q.rubric, max_points: points,
    opens_at: new Date().toISOString(), closes_at: ist(q.closesIn, "23:59"), max_attempts: q.attempts, created_by: me,
  }).select("id").single(), `quiz ${q.title}`);
  must(await db.from("questions").insert(q.questions.map((x, i) => ({
    challenge_id: row.id, position: i, prompt: x.prompt, kind: x.kind, options: x.options ?? [],
    correct: x.kind === "text" ? null : x.correct, tolerance: x.tolerance ?? 0, points: x.points ?? 10,
  }))), `questions ${q.title}`);
  quizzes++;
}
console.log(`quizzes: ${quizzes} added`);

// club picks on News & Calendar
const haveLinks = await titles("news_links", "url");
const newLinks = NEWS_LINKS.filter((l) => !haveLinks.has(l.url)).map((l) => ({ ...l, created_by: me }));
if (newLinks.length) must(await db.from("news_links").insert(newLinks), "news links");
console.log(`club picks: ${newLinks.length} added`);
