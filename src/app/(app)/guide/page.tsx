import Link from "next/link";
import { after } from "next/server";
import { isAdmin, requireMe } from "@/lib/auth";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { ButtonLink, PageHeader, SectionTitle, cx } from "@/components/ui";

export const metadata = { title: "Member guide" };

const WEEK = [
  { when: "Day 1", title: "Make your card", text: "Set your password, write a bio and add your photo.", href: "/profile", cta: "Open Profile" },
  { when: "Every visit", title: "Check the Desk", text: "This week’s call, your position, your book of tasks, the tape and the next bell.", href: "/", cta: "Open the Desk" },
  { when: "Every day", title: "Talk to the club", text: "Chat in the general channel and your group’s private channel.", href: "/community", cta: "Open Community" },
  { when: "Every week", title: "Play the Skill League", text: "Pull the lever on the weekly call before it closes and climb the board.", href: "/league", cta: "Open Skill League" },
  { when: "Every day", title: "Trade the market", text: "Trade stocks, IPOs, futures and options in a replayed market with practice money, post your theses, and climb the leaderboard.", href: "/market", cta: "Open the market" },
];

const AREAS = [
  { href: "/community", title: "Community", text: "Live chat. Reply, react, share files and @mention people. Announcements are read-only for members." },
  { href: "/knowledge", title: "Knowledge Hub", text: "Guides, templates and reading lists the club publishes, sorted by category. Most come with a file to download." },
  { href: "/league", title: "Skill League", text: "Quizzes are scored instantly. Written cases are scored by admins, with feedback. Deadlines and attempt limits are firm." },
  { href: "/projects", title: "Projects", text: "Club and group task boards. Admins and group leads hand out tasks; move yours from to-do to doing to done." },
  { href: "/events", title: "Events", text: "Club meets and sessions. RSVP going, maybe or not going. A full event still takes a maybe." },
  { href: "/news", title: "News & Calendar", text: "Indian and international headlines, refreshed every 30 minutes, this week’s economic calendar, and links the admins share." },
  { href: "/fun", title: "Fun Floor", text: "Three short daily games: Chart Call, Higher or Lower and Quick Maths. One go each, new games at midnight IST, a daily board, and play streaks with streak savers that cover a missed day." },
];

const VISIBILITY = [
  ["Name, bio and role", "All club members"],
  ["Messages in your group channel", "Your group and the admins"],
  ["Card photo", "You, on your own profile"],
  ["Skill League points", "Everyone, on the leaderboard"],
  ["Your trades and holdings", "Only you, unless you share a trade"],
  ["Your market net worth", "Everyone, on the market leaderboard"],
  ["Your theses and co-signs", "Everyone, on the Theses tab"],
  ["Your share of the crowd in a stock", "Nobody: only totals across 3 or more members"],
  ["Your history lesson results", "Only you"],
  ["Money you put in a fund", "You; the fund shows only its total and investor count"],
  ["Time spent in the app", "Club admins, as totals only"],
  ["Password", "Nobody, not even admins"],
];

const FAQ = [
  ["I forgot my password", "Ask a club admin. They set a new starting password, and you change it on your Profile."],
  ["How do I know when something’s new?", "Watch Notifications in the menu. You’re told about announcements, new calls and events, @mentions, scores, medals and tasks given to you. Click one to jump to it."],
  ["I can’t see my group’s channel", "Group channels show up once an admin adds you to the group. Ask a club admin which group you’re in."],
  ["Who gives me tasks?", "Admins and group leads assign tasks in Projects. You’ll get a notification, and the task lands in Your book on the Desk."],
  ["Why can’t I post in Announcements?", "It’s for admins, so club news doesn’t get buried. Chat in the general channel or your group’s channel instead."],
  ["I missed a Skill League deadline", "Late answers aren’t accepted. Check the closing time on each call; there’s a new one most weeks."],
  ["Is the trading real?", "No. The market replays real past prices with the company names changed and the prices scaled, so nobody can look up what happens next. All the money is practice money."],
  ["Why can’t I post a thesis?", "A thesis goes only on a trade you’re in right now: a delivery holding, or an intraday position while the market is open. Buy or short first, then post it."],
  ["Why can’t I take my money out of a fund?", "Money put in a fund comes out from the next Monday (IST). If you added money this week, that resets the wait."],
  ["How do I get a fund or bot licence?", "Fund managers apply on the Funds tab after finishing #1 on the weekly board two weeks in a row. Bot builder access is handed out by admins and trading moderators."],
  ["Why did my intraday trade close by itself?", "Intraday positions close automatically at 15:20 market time, with a ₹50 + GST fee, just like at a real broker. Use Delivery to hold overnight."],
];

const ADMIN = [
  ["Members", "Add one member, or many at once with Add many: paste one name per line and the app makes IDs and passwords you can download as a CSV. Share each password privately; members then change it on their Profile."],
  ["Roles", "Change a role straight from the members list: pick it and press Save. Only a Super Admin can make or change admins, and there’s always at least one Super Admin."],
  ["Groups", "Create groups and add members to them. Each group gets a private channel only its members and the admins can see."],
  ["Content", "Post announcements, publish to the Knowledge Hub, create events and Skill League calls, and score written answers with feedback."],
  ["Projects", "Create projects and assign tasks. Members can only move tasks given to them."],
  ["News", "Headlines refresh every 30 minutes and the calendar every 4 hours. Press Refresh now on News & Calendar to fetch them sooner."],
  ["Market", "Start, pause or resume the replay on Admin → Market. Everyone starts with the same practice money when it begins."],
  ["Licences", "Admins and trading moderators approve fund manager applications on the Funds tab and grant or take back bot builder access on the Bot league tab. A member who runs a fund with investors can’t be reset."],
  ["Insider tips", "Admins and trading moderators drop tips on the Insider tips tab. Untick Notify every member to post one quietly."],
];

export default async function Guide() {
  const me = await requireMe();
  const db = await createClient();
  const admin = createAdminClient(); // photo and password history aren't readable by members
  const [own, photo, password] = await Promise.all([
    db.from("profiles").select("guide_seen_at").eq("id", me.id).single(),
    admin.from("profiles").select("photo_path").eq("id", me.id).single(),
    admin.from("audit_logs").select("id").eq("actor_id", me.id).eq("action", "password.change").limit(1),
  ]);
  const firstVisit = !own.data?.guide_seen_at;
  if (firstVisit) {
    // remember the visit after responding, so the Desk stops sending them here
    after(async () => { await admin.from("profiles").update({ guide_seen_at: new Date().toISOString() }).eq("id", me.id).is("guide_seen_at", null); });
  }

  const checklist = [
    { label: "Sign in with the ID and password you were given", done: true, href: null },
    { label: "Change your password to one only you know", done: !!password.data?.length, href: "/profile#password-h" },
    { label: "Write a short bio so members know who you are", done: !!me.bio?.trim(), href: "/profile" },
    { label: "Add your photo to your member card", done: !!photo.data?.photo_path, href: "/profile" },
  ];
  const left = checklist.filter((c) => !c.done).length;
  const first = me.display_name.split(" ")[0];

  return (
    <div className="flex flex-col gap-12">
      <PageHeader eyebrow="Start here" title={firstVisit ? `Welcome to the club, ${first}.` : "How Leverage HQ works"}>
        <p className="max-w-2xl text-lg text-muted">
          Leverage HQ is the club’s private website: chat, weekly calls, projects, events and a practice stock market.
          {firstVisit ? " Here’s how it works. You can come back to this guide any time from Member guide in the menu." : " Here’s everything you need to find your way around."}
        </p>
      </PageHeader>

      {/* focal block: what's left of the first day */}
      <section aria-labelledby="day1" className="grid gap-px border border-line bg-line md:grid-cols-[1fr_2fr]">
        <div className="flex flex-col justify-between gap-6 bg-night p-6 md:p-8">
          <div>
            <p id="day1" className="label text-orange">Your first day</p>
            <h2 className="mt-3 text-2xl md:text-3xl">{left ? `${left} thing${left > 1 ? "s" : ""} left to set up` : "You’re all set up"}</h2>
          </div>
          <p className="text-sm text-muted">It takes about ten minutes, all on your Profile.</p>
        </div>
        <ul className="divide-y divide-line bg-night">
          {checklist.map((c) => (
            <li key={c.label} className="flex items-center justify-between gap-4 px-6 py-4 md:px-8">
              <span className="flex items-center gap-3">
                <span aria-hidden className={cx("grid size-6 shrink-0 place-items-center border text-sm", c.done ? "border-orange bg-orange text-ink" : "border-line")}>{c.done ? "✓" : ""}</span>
                <span className={c.done ? "text-muted line-through decoration-line" : "text-bone"}>{c.label}<span className="sr-only">{c.done ? " (done)" : " (to do)"}</span></span>
              </span>
              {!c.done && c.href && <Link href={c.href} className="label shrink-0 text-bone hover:text-orange">Do it</Link>}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="week-h">
        <SectionTitle id="week-h">Your week, in five stops</SectionTitle>
        <ol className="grid md:grid-cols-5">
          {WEEK.map((s, i) => (
            <li key={s.title} className="relative border-l-2 border-orange pb-8 pl-6 md:border-l-0 md:border-t-2 md:pb-0 md:pl-0 md:pr-5 md:pt-7 last:border-l-transparent last:md:border-t-transparent">
              <span aria-hidden className={cx("absolute -left-[9px] top-0 size-4 rounded-full border-2 border-orange md:-top-[9px] md:left-0", i === 0 ? "bg-orange" : "bg-night")} />
              <p className="label">{s.when}</p>
              <h3 className="mt-1 text-lg">{s.title}</h3>
              <p className="mt-1 text-sm text-muted">{s.text}</p>
              <Link href={s.href} className="label mt-3 inline-block text-bone hover:text-orange">{s.cta}</Link>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="menu-h">
        <SectionTitle id="menu-h">What’s in the menu</SectionTitle>
        <ul className="grid gap-px border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
          {AREAS.map((a) => (
            <li key={a.href} className="bg-night">
              <Link href={a.href} className="block h-full p-5 hover:bg-raise">
                <h3 className="text-lg">{a.title}</h3>
                <p className="mt-2 text-sm text-muted">{a.text}</p>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="market-h" className="grid gap-6 md:grid-cols-[1fr_2fr] md:gap-10">
        <div>
          <SectionTitle id="market-h">The market replays the past</SectionTitle>
          <p className="text-sm text-muted">
            Real prices from years of an Indian stock market, played back with new company names and scaled prices. You can’t look up what happens next. Everyone starts with the same practice money.
          </p>
          <Link href="/market" className="label mt-3 inline-block text-bone hover:text-orange">Open the market</Link>
        </div>
        <ol className="divide-y divide-line border-y border-line">
          {[
            ["The clock", "Four trading days play every day, at 09:00, 12:00, 15:00 and 18:00 IST, weekends too. Each one runs 09:15 to 15:30 market time, squeezed into three hours. Days are numbered, never dated."],
            ["Trade", "Buy with Delivery to hold overnight, or Intraday for 5× leverage that closes at 15:20. Market or limit orders, with an optional stop-loss (it can trail the price) and target that go live once you’re in. Size by risk to set how much a stop-out can cost you. Intraday lets you sell short and buy back later; delivery doesn’t. Big market orders move the price against you, so limit orders pay off. Charges match a real broker’s. Your Portfolio has a trade journal with your win rate and best and worst trades."],
            ["IPOs", "New companies list on the IPOs tab. Apply during the three subscription days; if it’s oversubscribed, a random draw decides who gets a lot. The GMP shows what the grey market expects at listing, and it can be wrong."],
            ["F&O", "Futures and options on Leverage 100 and the bigger stocks, traded in lots on the F&O tab. Futures settle gains and losses into your cash at every close. Options are priced live, with their Greeks shown in the chain. Leverage 100 gets weekly options. You can sell futures and options short, which blocks margin. Whatever is still open at expiry settles at that day’s close."],
            ["Borrow", "Take a loan if you want more firepower, but interest is charged every trading day and compounds. If losses wipe out your net worth, everything is closed, futures and options included, and the cash repays your loan."],
            ["Compete", "Weekly and monthly leaderboards rank growth in net worth after loans. Groups are ranked too, by their members’ average, and anyone who hasn’t traded counts as 0%. Your trades stay private unless you press “Share this trade”, which posts it in #trades."],
            ["Insider tips", "Three tipsters drop calls on stocks. Some know what they’re talking about and some don’t. Every tip is stamped right or wrong once it plays out, so you can learn who to trust."],
            ["The floor", "See where the club is crowded in each stock, long against short, and read the floor report posted in #trades after every day. Only totals across at least 3 members are ever shown."],
            ["Theses", "Once you’re in a trade, post your thesis: stop, target, timeframe and why. The replay scores it, and your record of calls sits apart from your profit. Others can co-sign the ones they back."],
            ["Funds", "Finish #1 on the weekly board two weeks in a row and you can apply for a fund manager’s licence. A fund follows its manager’s own portfolio; members buy units, can take money out from the next week, and pay the manager a cut of any profit."],
            ["Bot league", "Trading rules that run themselves on the replay’s daily prices, ranked against each other. Only members with a bot builder’s licence can put bots on the board."],
            ["Companies", "Every stock’s page says what kind of business it is: a private bank, a cement maker, an IT exporter. Read it before you trade; the sector and the business tell you how a stock tends to react to news."],
            ["History", "Famous moments in the Indian market, like the 2008 crash, with real company names and real dates. Play each one a day at a time with ₹10 lakh of practice money, then read what happened. Nothing to win, and it never affects your market account."],
          ].map(([t, d]) => (
            <li key={t} className="grid gap-1 py-4 sm:grid-cols-[8rem_1fr] sm:gap-6">
              <span className="label text-orange">{t}</span>
              <span>{d}</span>
            </li>
          ))}
        </ol>
      </section>

      {isAdmin(me) && (
        <section aria-labelledby="admin-h" className="grid gap-6 md:grid-cols-[1fr_2fr] md:gap-10">
          <div>
            <SectionTitle id="admin-h">For admins</SectionTitle>
            <p className="text-sm text-muted">Only admins see this part. Everything here lives under Admin in the menu, and every change is written to the audit log.</p>
            <Link href="/admin" className="label mt-3 inline-block text-bone hover:text-orange">Open Admin</Link>
          </div>
          <ol className="divide-y divide-line border-y border-line">
            {ADMIN.map(([t, d]) => (
              <li key={t} className="grid gap-1 py-4 sm:grid-cols-[8rem_1fr] sm:gap-6">
                <span className="label text-orange">{t}</span>
                <span>{d}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      <div className="grid gap-12 lg:grid-cols-2">
        <section aria-labelledby="who-h">
          <SectionTitle id="who-h">Who sees what</SectionTitle>
          <table className="data-table">
            <thead><tr><th>Your…</th><th>Who can see it</th></tr></thead>
            <tbody>
              {VISIBILITY.map(([what, who]) => <tr key={what}><td className="text-bone">{what}</td><td>{who}</td></tr>)}
            </tbody>
          </table>
        </section>
        <section aria-labelledby="faq-h">
          <SectionTitle id="faq-h">Stuck?</SectionTitle>
          <div className="border-t border-line">
            {FAQ.map(([q, a]) => (
              <details key={q} className="group border-b border-line">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 py-3 hover:text-orange">
                  {q}<span aria-hidden className="text-muted transition-transform duration-150 group-open:rotate-45">+</span>
                </summary>
                <p className="pb-4 text-muted">{a}</p>
              </details>
            ))}
          </div>
          <p className="mt-4 text-sm text-muted">Anything else? Ask any club admin, or post in the general channel.</p>
        </section>
      </div>

      <div className="flex flex-wrap items-center gap-4 border-t border-line pt-8">
        <ButtonLink href="/">Go to the Desk</ButtonLink>
        {left > 0 && <ButtonLink href="/profile" variant="secondary">Finish your profile</ButtonLink>}
      </div>
    </div>
  );
}
