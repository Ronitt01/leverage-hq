// Local demo data. Run: npm run seed  (or npm run db:reset to wipe and reseed)
// Demo sign-ins (local development only): every account below uses DEMO_PASSWORD.
import { createClient } from "@supabase/supabase-js";

const DEMO_PASSWORD = "leverage-demo-2026";
const DOMAIN = "members.leverage-hq.local";
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const ins = (table, rows) => db.from(table).insert(rows, { defaultToNull: false });
const must = ({ data, error }, what) => { if (error) throw new Error(`${what}: ${error.message}`); return data; };
const day = (n, h = 18) => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(h, 0, 0, 0); return d.toISOString(); };

const PEOPLE = [
  ["admin", "Club Admin", "super_admin", ["Operations"]],
  ["aarav.k", "Aarav Kapoor", "admin", ["Events", "Operations"]],
  ["meera.s", "Meera Sharma", "group_lead", ["Research"]],
  ["dev.p", "Dev Patel", "content_editor", ["Content"]],
  ["tanvi.r", "Tanvi Rao", "trading_moderator", ["Research"]],
  ["kabir.m", "Kabir Mehta", "member", ["Research", "Content"]],
  ["ananya.i", "Ananya Iyer", "member", ["Content"]],
  ["rohan.g", "Rohan Gupta", "member", ["Operations"]],
  ["isha.n", "Isha Nair", "member", ["Events"]],
  ["vikram.j", "Vikram Joshi", "member", ["Research"]],
];

async function main() {
  const existing = must(await db.from("profiles").select("id").eq("username", "admin"), "check");
  if (existing.length) { console.log("Already seeded. Run `npm run db:reset` to start fresh."); return; }

  const ids = {};
  for (const [username, name, role] of PEOPLE) {
    const { user } = must(await db.auth.admin.createUser({ email: `${username}@${DOMAIN}`, password: DEMO_PASSWORD, email_confirm: true }), `user ${username}`);
    must(await ins("profiles", { id: user.id, username, display_name: name, role, email: `${username.replace(".", "")}@example.com` }), `profile ${username}`);
    ids[username] = user.id;
  }

  const groups = must(await ins("groups", [
    { name: "Research", description: "Equity research, company deep-dives and pitch preparation.", lead_id: ids["meera.s"] },
    { name: "Content", description: "Newsletters, explainers and the club’s published work." },
    { name: "Operations", description: "Logistics, scheduling and member onboarding." },
    { name: "Events", description: "Workshops, guest talks and competitions." },
  ]).select("id, name"), "groups");
  const gid = Object.fromEntries(groups.map((g) => [g.name, g.id]));
  must(await ins("group_members", PEOPLE.flatMap(([u, , , gs]) => gs.map((g) => ({ group_id: gid[g], user_id: ids[u] })))), "memberships");

  const channels = must(await db.from("channels").select("id, name, kind, group_id"), "channels");
  const ch = (name) => channels.find((c) => c.name === name).id;
  must(await ins("messages", [
    { channel_id: ch("announcements"), author_id: ids.admin, body: "Welcome to Leverage HQ. Everything the club does now lives here: channels, the Knowledge Hub, the Skill League and projects. This week’s Market IQ quiz is open until Sunday.", pinned: true },
    { channel_id: ch("general"), author_id: ids["kabir.m"], body: "Anyone else watching the Fed minutes on Wednesday? Curious how the market reads the rate path." },
    { channel_id: ch("general"), author_id: ids["meera.s"], body: "Yes. Research will post a one-page macro note before the Thursday session." },
    { channel_id: ch("general"), author_id: ids["ananya.i"], body: "Content can turn that note into the newsletter lead if it lands by Friday." },
    { channel_id: ch("research"), author_id: ids["meera.s"], body: "Pitch shortlist for next week: two consumer names and one semiconductor. Claim one in the project board." },
    { channel_id: ch("learning-resources"), author_id: ids["dev.p"], body: "New in the Knowledge Hub: DCF primer with a worked example. Start there before the Valuation Challenge." },
  ].map((m, i, all) => ({ ...m, created_at: new Date(Date.now() - (all.length - i) * 7 * 60000).toISOString() }))), "messages"); // stagger so they read in order

  must(await ins("documents", [
    { title: "DCF primer with a worked example", summary: "Free cash flow, WACC and terminal value, step by step, on a simple consumer company.", category: "Valuation", owner_id: ids["dev.p"], status: "published", tags: ["dcf", "beginner"] },
    { title: "Reading a 10-K in 30 minutes", summary: "Where to look first, what to skip and the five numbers that matter.", category: "Equity Research", owner_id: ids["meera.s"], status: "published", tags: ["filings"] },
    { title: "Rates, inflation and equity multiples", summary: "How the discount rate moves valuations, with three recent examples.", category: "Macroeconomics", owner_id: ids["dev.p"], status: "published" },
    { title: "Club pitch template", summary: "Slide order and the questions every pitch must answer.", category: "Club Publications", owner_id: ids.admin, status: "published", group_id: gid.Research },
    { title: "Position sizing basics", summary: "Draft for review: why concentration matters even in paper trading.", category: "Trading & Risk", owner_id: ids["dev.p"], status: "review" },
  ]), "documents");

  const projects = must(await ins("projects", [
    { name: "Semiconductor sector pitch", purpose: "Research pitch for the end-of-month session.", owner_id: ids["meera.s"], group_id: gid.Research, target_date: day(18).slice(0, 10) },
    { name: "Monthly newsletter", purpose: "Research findings turned into the club newsletter.", owner_id: ids.admin, group_id: gid.Content, target_date: day(10).slice(0, 10) },
    { name: "Guest talk logistics", purpose: "Venue, speaker brief and RSVPs for the alumni talk.", owner_id: ids["aarav.k"], group_id: gid.Events, target_date: day(12).slice(0, 10) },
  ]).select("id, name"), "projects");
  const pid = Object.fromEntries(projects.map((p) => [p.name, p.id]));
  must(await ins("tasks", [
    { project_id: pid["Semiconductor sector pitch"], title: "Build revenue model", assignee_id: ids["kabir.m"], creator_id: ids["meera.s"], priority: "high", status: "in_progress", due_date: day(5).slice(0, 10) },
    { project_id: pid["Semiconductor sector pitch"], title: "Competitor comparison table", assignee_id: ids["vikram.j"], creator_id: ids["meera.s"], status: "todo", due_date: day(7).slice(0, 10) },
    { project_id: pid["Semiconductor sector pitch"], title: "Draft risk section", assignee_id: ids["tanvi.r"], creator_id: ids["meera.s"], status: "backlog", due_date: day(9).slice(0, 10) },
    { project_id: pid["Monthly newsletter"], title: "Edit macro note into lead story", assignee_id: ids["ananya.i"], creator_id: ids.admin, priority: "high", status: "review", due_date: day(3).slice(0, 10) },
    { project_id: pid["Monthly newsletter"], title: "Collect member highlights", assignee_id: ids["dev.p"], creator_id: ids.admin, status: "done", due_date: day(-1).slice(0, 10) },
    { project_id: pid["Guest talk logistics"], title: "Confirm venue booking", assignee_id: ids["isha.n"], creator_id: ids["aarav.k"], priority: "high", status: "todo", due_date: day(2).slice(0, 10) },
    { project_id: pid["Guest talk logistics"], title: "Send speaker brief", assignee_id: ids["rohan.g"], creator_id: ids["aarav.k"], status: "in_progress", due_date: day(4).slice(0, 10) },
  ]), "tasks");

  const events = must(await ins("events", [
    { title: "Weekly club meeting", description: "Market recap, Skill League results and project check-ins.", starts_at: day(2, 17), ends_at: day(2, 18), location: "Room 204", created_by: ids.admin },
    { title: "Valuation workshop", description: "Hands-on DCF session. Bring a laptop.", starts_at: day(5, 16), ends_at: day(5, 18), location: "Lab 3", capacity: 30, created_by: ids["aarav.k"] },
    { title: "Alumni guest talk: life on a sell-side desk", description: "Q&A with a former club president.", starts_at: day(12, 18), ends_at: day(12, 19), location: "Auditorium", capacity: 80, created_by: ids["aarav.k"] },
    { title: "Research pitch night", description: "Three pitches, ten minutes each, judged on the club rubric.", starts_at: day(18, 17), ends_at: day(18, 19), location: "Room 204", created_by: ids.admin },
  ]).select("id"), "events");
  must(await ins("rsvps", ["kabir.m", "meera.s", "ananya.i", "rohan.g"].map((u) => ({ event_id: events[0].id, user_id: ids[u], status: "going" }))), "rsvps");

  const ch_ = must(await ins("challenges", [
    { title: "Market IQ · Week 1", type: "market_iq", instructions: "Ten minutes, one attempt. Markets, rates and corporate finance basics.", max_points: 40, opens_at: day(-2, 0), closes_at: day(5, 23), created_by: ids.admin },
    { title: "Company Detective: the mystery retailer", type: "company_detective", instructions: "A retailer’s revenue grew 12% while operating cash flow fell 30%. Using the clues below, explain what is happening and whether it is a warning sign.\n\nClues: inventory up 45%, receivables flat, payables down 20%, new store count +15%.", rubric: "Interpretation 30 · Ratios 30 · Risk awareness 20 · Conclusion 20", max_points: 100, opens_at: day(-1, 0), closes_at: day(6, 23), created_by: ids.admin },
    { title: "Valuation Challenge: steady-state DCF", type: "valuation", instructions: "A company will generate free cash flow of $120m next year, growing 3% forever. The discount rate is 9%. Value the company, then explain which assumption matters most.", rubric: "Numerical answer within 2% · Assumption reasoning", max_points: 60, opens_at: day(-1, 0), closes_at: day(6, 23), created_by: ids.admin },
    { title: "Macro & News Impact: a surprise rate hike", type: "macro", instructions: "The central bank raises rates 50bp against a 25bp consensus. Explain the likely channels to equities, the currency and bank margins.", rubric: "Mechanism 35 · Evidence 25 · Uncertainty 20 · Risk 20", max_points: 100, opens_at: day(0, 0), closes_at: day(7, 23), created_by: ids.admin },
    { title: "Research Pitch: one stock, one page", type: "research_pitch", instructions: "Pitch one US-listed stock in under 400 words: thesis, valuation, catalysts, risks.", rubric: "Financial analysis 25 · Valuation 25 · Thesis 20 · Risks 15 · Presentation 15", max_points: 100, opens_at: day(0, 0), closes_at: day(13, 23), created_by: ids.admin },
  ]).select("id, type"), "challenges");
  const cid = Object.fromEntries(ch_.map((c) => [c.type, c.id]));
  must(await ins("questions", [
    { challenge_id: cid.market_iq, position: 1, kind: "single", prompt: "If bond yields rise, what usually happens to existing bond prices?", options: ["They rise", "They fall", "They stay the same", "They become callable"], correct: 1, points: 10 },
    { challenge_id: cid.market_iq, position: 2, kind: "single", prompt: "What does P/E stand for?", options: ["Price to equity", "Profit to earnings", "Price to earnings", "Payout to equity"], correct: 2, points: 10 },
    { challenge_id: cid.market_iq, position: 3, kind: "multi", prompt: "Which of these appear on a balance sheet? Select all that apply.", options: ["Inventory", "Revenue", "Retained earnings", "Accounts payable"], correct: [0, 2, 3], points: 10 },
    { challenge_id: cid.market_iq, position: 4, kind: "numeric", prompt: "A stock pays a $2 annual dividend and trades at $50. What is the dividend yield in %?", correct: 4, tolerance: 0.01, points: 10 },
    { challenge_id: cid.valuation, position: 1, kind: "numeric", prompt: "Enterprise value in $m (Gordon growth: FCF ÷ (r − g)).", correct: 2000, tolerance: 0.02, points: 30 },
    { challenge_id: cid.valuation, position: 2, kind: "text", prompt: "Which assumption matters most, and why?", points: 30 },
  ]), "questions");

  const scored = [["kabir.m", 40, 3], ["meera.s", 30, 2], ["ananya.i", 30, 1], ["vikram.j", 20, 2], ["rohan.g", 10, 4], ["tanvi.r", 40, 2]];
  must(await ins("submissions", scored.map(([u, s, d]) => ({
    challenge_id: cid.market_iq, user_id: ids[u], answers: {}, auto_score: s, final_score: s, status: "scored", submitted_at: day(-d, 12), scored_at: day(-d, 12),
  }))), "submissions");
  must(await ins("user_badges", [{ user_id: ids["kabir.m"], badge: "market_analyst", awarded_by: ids.admin }, { user_id: ids["meera.s"], badge: "research_master", awarded_by: ids.admin }]), "badges");

  must(await ins("news_links", [
    { title: "Fed calendar and statements", url: "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm", note: "Official FOMC meeting dates", created_by: ids.admin },
    { title: "SEC EDGAR full-text search", url: "https://efts.sec.gov/LATEST/search-index?q=&dateRange=custom", note: "Find any US filing", created_by: ids.admin },
  ]), "links");

  console.log(`Seeded ${PEOPLE.length} members. Sign in as "admin" with the demo password in scripts/seed.mjs.`);
}

main().catch((e) => { console.error(e); process.exit(1); });
