// Starter content for Leverage HQ: quizzes, documents, events, projects, channel posts and club picks.
// Loaded by scripts/content-seed.mjs. Everything is authored by the club's Super Admin account; no members are created.
// Days are counted from the day the seed runs; times are IST.

export const GROUPS = [
  { name: "Research", description: "Equity research, company deep-dives and pitch preparation." },
  { name: "Content", description: "Newsletter, explainers and the club’s published work." },
  { name: "Events", description: "Workshops, guest talks and competitions." },
  { name: "Operations", description: "Onboarding, scheduling and keeping Leverage HQ running." },
  { name: "Trading", description: "Market replay, F&O practice and risk discussions." },
];

export const MESSAGES = [
  { channel: "announcements", pinned: true, body: "Welcome to Leverage HQ, the club’s new home. This is a test round: please try every section (Community, Knowledge Hub, Skill League, Projects, Events, News & Calendar and the Market replay) and tell us what breaks or feels wrong. Post feedback in #general. Admins will also assign each of you tasks in the “Leverage HQ test round” project." },
  { channel: "announcements", body: "Skill League is open: five quizzes are live, from a quick Market IQ round to a 200-word research pitch. Points go on the weekly and all-time leaderboards." },
  { channel: "announcements", body: "The market replay is running: four trading days play every day at 09:00, 12:00, 15:00 and 18:00 IST. You start with ₹10 lakh of play money. Stocks, IPOs, futures and options are all live." },
  { channel: "general", body: "Found a bug or something confusing? Reply here with the page, what you did and what you expected. Screenshots help." },
  { channel: "general", body: "Question of the week: if you could own only one sector for the next five years, which one and why?" },
  { channel: "learning-resources", body: "New in the Knowledge Hub: a DCF primer, a guide to reading an annual report, and an F&O basics note that pairs with the market replay. Each has a Word file you can download." },
  { channel: "research", body: "Pitch round is on: tell us which stock you want in this channel, and draft your thesis with the club pitch template from the Knowledge Hub." },
  { channel: "content", body: "January newsletter planning has started. Tasks are on the project board: lead story, market recap and member highlights." },
  { channel: "events", body: "Upcoming: testing kickoff, the valuation workshop and a market replay trading night. RSVP from the Events page so we can plan seats." },
  { channel: "operations", body: "This group owns the test round. Collect feedback from #general into the project board each evening." },
  { channel: "trading", body: "Use this channel to discuss trades from the market replay. Share a trade from your Portfolio page with the “Share this trade” button so others can see the reasoning." },
];

export const NEWS_LINKS = [
  { title: "Zerodha Varsity: free modules on markets, F&O and valuation", url: "https://zerodha.com/varsity/", note: "The best free starting point for Indian markets. Do the F&O module before trading options in the replay." },
  { title: "Damodaran Online: valuation data and classes", url: "https://pages.stern.nyu.edu/~adamodar/", note: "Industry betas, margins and cost of capital, updated every January. Use it for the Valuation sprint." },
  { title: "SEBI investor education portal", url: "https://investor.sebi.gov.in/", note: "Plain-language guides on IPOs, mutual funds and investor rights." },
  { title: "Reserve Bank of India", url: "https://www.rbi.org.in/", note: "Policy statements and the monetary policy report. Useful for the Macro check quiz." },
  { title: "Investopedia: discounted cash flow explained", url: "https://www.investopedia.com/terms/d/dcf.asp", note: "A short refresher before the valuation workshop." },
];

export const EVENTS = [
  { title: "Leverage HQ testing kickoff", in: 2, start: "18:00", end: "19:00", location: "Online (link in #announcements)", description: "A 20-minute walkthrough of every section, then open testing. Bring your feedback questions." },
  { title: "Weekly club meeting", in: 4, start: "17:30", end: "18:30", location: "Room 204", description: "Market recap, Skill League results and project check-ins." },
  { title: "Valuation workshop: build a DCF", in: 7, start: "11:00", end: "13:00", location: "Lab 3", capacity: 30, description: "Hands-on session using the DCF primer from the Knowledge Hub. Bring a laptop with Excel or Google Sheets." },
  { title: "Weekly club meeting", in: 11, start: "17:30", end: "18:30", location: "Room 204", description: "Test-round feedback review and newsletter planning." },
  { title: "Market replay trading night", in: 12, start: "18:00", end: "20:00", location: "Online", capacity: 50, description: "Trade the 18:00 session together. We’ll walk through an options strategy live and review the leaderboard." },
  { title: "Guest talk: a day in equity research", in: 16, start: "17:00", end: "18:30", location: "Seminar Hall", capacity: 80, description: "An alumni analyst on how research gets made, from first read to published note. Q&A at the end." },
];

export const PROJECTS = [
  {
    name: "Leverage HQ test round", group: "Operations", in: 14,
    purpose: "Every section tested by members before the full launch. Admins assign each task to a tester: move yours to In progress when you start and to Review when done, and post what you found in #general.",
    tasks: [
      ["Test Community: post, reply, react and pin", "high"],
      ["Test the Knowledge Hub: open, download and upload a document", "medium"],
      ["Take every Skill League quiz once", "high"],
      ["Market replay: buy and sell stocks, try a limit order", "high"],
      ["Market replay: apply for an IPO when one opens", "medium"],
      ["Market replay: trade one future and one option", "medium"],
      ["Events: RSVP to two events and change one RSVP", "low"],
      ["Projects: move your assigned task across the board", "low"],
      ["Profile and notifications: update your profile, check notifications", "low"],
      ["Check every page on your phone", "medium"],
    ],
  },
  {
    name: "January newsletter", group: "Content", in: 21,
    purpose: "The club’s monthly newsletter: a lead story, a market recap and member highlights.",
    tasks: [["Pick the lead story", "high"], ["Write the market recap", "medium"], ["Collect member highlights", "medium"], ["Design and proofread", "low"]],
  },
  {
    name: "Equity research pitch round", group: "Research", in: 28,
    purpose: "Each researcher pitches one listed company using the club template. Best pitch presents at the guest talk.",
    tasks: [["Shortlist ten candidate companies", "high"], ["Assign one company per researcher", "medium"], ["First drafts due", "medium"], ["Peer review", "low"], ["Final presentations", "low"]],
  },
];

// Answers: single = 0-based option index, multi = array of indexes, numeric = number with a relative tolerance, text = scored by an admin.
export const QUIZZES = [
  {
    title: "Market IQ #1: how markets work", type: "market_iq", closesIn: 14, attempts: 2,
    instructions: "Eight quick questions on market basics. Two attempts; your best one counts.",
    rubric: "",
    questions: [
      { kind: "single", prompt: "If the RBI raises the repo rate, what usually happens to the prices of existing bonds?", options: ["They rise", "They fall", "They stay the same", "They double"], correct: 1 },
      { kind: "single", prompt: "A company trades at a P/E of 25. What does that mean?", options: ["Investors pay ₹25 for every ₹1 of annual earnings", "The share price is ₹25", "Earnings grew 25% last year", "The dividend yield is 25%"], correct: 0 },
      { kind: "multi", prompt: "Which of these are derivatives? Pick all that apply.", options: ["Futures", "Options", "Equity shares", "Swaps", "Fixed deposits"], correct: [0, 1, 3] },
      { kind: "numeric", prompt: "You buy a share at ₹200 and sell it at ₹230. Ignoring charges, what is your return in %?", correct: 15, tolerance: 0.01 },
      { kind: "single", prompt: "What does market capitalisation measure?", options: ["Share price × shares outstanding", "Total revenue", "Total debt", "Profit after tax"], correct: 0 },
      { kind: "single", prompt: "Which body regulates India’s securities markets?", options: ["RBI", "SEBI", "IRDAI", "PFRDA"], correct: 1 },
      { kind: "single", prompt: "Under T+1 settlement, when do shares bought on a Monday reach your demat account (no holidays)?", options: ["Monday", "Tuesday", "Wednesday", "Friday"], correct: 1 },
      { kind: "numeric", prompt: "A stock pays a ₹12 annual dividend and trades at ₹400. What is its dividend yield in %?", correct: 3, tolerance: 0.01 },
    ],
  },
  {
    title: "Valuation sprint: DCF basics", type: "valuation", closesIn: 21, attempts: 2,
    instructions: "Five calculations and one short answer. Use a calculator. Read the DCF primer in the Knowledge Hub first if you’re new to this.",
    rubric: "Short answer (20 points): explains that terminal value captures all cash flows after the forecast period (10), and names at least two checks, e.g. growth below long-run GDP growth, implied exit multiple versus peers, sensitivity to the discount rate (10).",
    questions: [
      { kind: "numeric", points: 15, prompt: "Next year’s free cash flow is ₹100 crore, growing 5% a year forever. The discount rate is 10%. What is the company worth today, in ₹ crore? (Gordon growth formula)", correct: 2000, tolerance: 0.01 },
      { kind: "numeric", prompt: "What is the present value of ₹1,100 received one year from now at a 10% discount rate, in ₹?", correct: 1000, tolerance: 0.005 },
      { kind: "single", prompt: "All else equal, which of these raises a company’s WACC?", options: ["A higher risk-free rate", "A lower beta", "A lower cost of debt", "A higher tax rate"], correct: 0 },
      { kind: "numeric", points: 15, prompt: "Enterprise value is ₹5,000 crore, net debt is ₹1,000 crore and there are 100 crore shares. What is the equity value per share, in ₹?", correct: 40, tolerance: 0.01 },
      { kind: "multi", points: 15, prompt: "Going from EBIT to unlevered free cash flow, which items do you subtract? Pick all that apply.", options: ["Taxes on EBIT", "Depreciation and amortisation", "Capital expenditure", "Increase in net working capital", "Interest expense"], correct: [0, 2, 3] },
      { kind: "text", points: 20, prompt: "In three or four sentences: why is terminal value often more than half of a DCF’s value, and what would you check before trusting it?" },
    ],
  },
  {
    title: "Macro check: rates, inflation and the rupee", type: "macro", closesIn: 14, attempts: 2,
    instructions: "Six questions on how the economy moves markets.",
    rubric: "",
    questions: [
      { kind: "single", prompt: "What does CPI inflation measure?", options: ["The change in prices of a basket of consumer goods and services", "The change in wholesale prices", "GDP growth", "The change in stock prices"], correct: 0 },
      { kind: "single", prompt: "Inflation is 6% and a fixed deposit pays 7%. Roughly what is the real return?", options: ["1%", "13%", "7%", "−1%"], correct: 0 },
      { kind: "single", prompt: "A weaker rupee most directly helps which of these?", options: ["IT services exporters", "Oil marketing companies", "Airlines", "Electronics importers"], correct: 0 },
      { kind: "single", prompt: "Which RBI move injects liquidity into the banking system?", options: ["Cutting the cash reserve ratio (CRR)", "Raising the repo rate", "Selling government bonds in open market operations", "Raising the standing deposit facility rate"], correct: 0 },
      { kind: "numeric", prompt: "Nominal GDP grew 11% and the GDP deflator rose 4%. Approximately what was real GDP growth, in %?", correct: 7, tolerance: 0.02 },
      { kind: "multi", prompt: "Which usually happen when a central bank cuts rates? Pick all that apply.", options: ["Loan EMIs fall", "Bond prices rise", "Savings deposit rates rise", "Equity valuations get support"], correct: [0, 1, 3] },
    ],
  },
  {
    title: "Company Detective: Sarvam Foods", type: "company_detective", closesIn: 21, attempts: 1,
    instructions: "Sarvam Foods is a fictional packaged-food company. This year it reported revenue of ₹1,200 crore (last year ₹1,000 crore), EBITDA of ₹180 crore, net profit of ₹90 crore, total debt of ₹300 crore and cash of ₹60 crore. Receivables rose from ₹100 crore to ₹220 crore, and operating cash flow was only ₹20 crore. Work out the numbers, then find the red flag.",
    rubric: "Short answer (15 points): asks why receivables more than doubled (e.g. channel stuffing, looser credit terms, a large unpaid customer) and why cash flow lags profit; 7–8 points per well-reasoned question.",
    questions: [
      { kind: "numeric", prompt: "What was revenue growth this year, in %?", correct: 20, tolerance: 0.01 },
      { kind: "numeric", prompt: "What is the EBITDA margin, in %?", correct: 15, tolerance: 0.01 },
      { kind: "numeric", prompt: "What is net debt, in ₹ crore?", correct: 240, tolerance: 0.01 },
      { kind: "single", points: 15, prompt: "Which clue is the biggest red flag?", options: ["Receivables more than doubled while operating cash flow is far below profit", "Revenue grew 20%", "The EBITDA margin is 15%", "The company has some debt"], correct: 0 },
      { kind: "text", points: 15, prompt: "What two questions would you ask management first, and why?" },
    ],
  },
  {
    title: "Research Pitch: one stock in 200 words", type: "research_pitch", closesIn: 21, attempts: 1,
    instructions: "Pick any listed company and pitch it in about 200 words: what it does, why it’s mispriced, what it’s worth, and what could go wrong. Use the club pitch template in the Knowledge Hub as a guide.",
    rubric: "Thesis is clear and specific (30). Evidence: numbers and sources support the thesis (30). Valuation: a target price or range with a method (20). Risks: at least two real risks and what would prove the thesis wrong (20).",
    questions: [
      { kind: "text", points: 100, prompt: "Your pitch (about 200 words)." },
    ],
  },
];

// Knowledge Hub documents. `sections` become the downloadable Word file.
export const DOCUMENTS = [
  {
    title: "Getting started with Leverage HQ", category: "Club Publications", tags: ["guide", "start here"], file: "getting-started-with-leverage-hq.docx",
    summary: "A short tour of every section: where to chat, where to learn, how the Skill League scores you, how projects and events work, and how to trade in the market replay. Read this first, then try each section and send feedback.",
    sections: [
      ["Community", "Channels for the whole club (#general, #announcements, #learning-resources, #trades) plus one per group. Reply in threads, react, and pin what matters. Announcements are posted by admins."],
      ["Knowledge Hub", "Notes, templates and reading lists, filed by category. Open a document to read its summary and download the file. Content Editors and admins can publish; anyone can propose a draft."],
      ["Skill League", "Quizzes and challenges with points. Objective questions are scored instantly; written answers are scored by an admin against the rubric. Your best attempt counts, and points feed the weekly and all-time leaderboards."],
      ["Projects", "Each project has a board: Backlog, To do, In progress, Review, Done. Admins and project owners create and assign tasks; when a task is yours, move it across the board as the work progresses."],
      ["Events", "Upcoming meetings, workshops and talks. RSVP Going, Maybe or Not going so organisers can plan seats."],
      ["News & Calendar", "This week’s economic calendar and the latest market headlines, refreshed every four hours, plus links the club recommends."],
      ["Market replay", "A trading game on replayed market data. You start with ₹10 lakh of play money. Trade stocks (delivery or intraday), apply for IPOs, and trade futures and options. Four trading days play every day; leaderboards rank growth in net worth."],
      ["Giving feedback", "Post in #general with the page, what you did, what you expected and what happened. A screenshot helps."],
    ],
  },
  {
    title: "DCF primer with a worked example", category: "Valuation", tags: ["dcf", "beginner"], file: "dcf-primer.docx",
    summary: "Discounted cash flow, step by step: forecast free cash flow, pick a discount rate (WACC), add a terminal value, and discount it all to today. Worked on a simple consumer company with numbers you can follow on a calculator.",
    sections: [
      ["The idea", "A business is worth the cash it will produce in the future, discounted back to today because money later is worth less than money now."],
      ["Step 1: free cash flow", "Unlevered free cash flow = EBIT × (1 − tax rate) + depreciation − capital expenditure − increase in working capital. Forecast it for five years."],
      ["Step 2: discount rate", "WACC blends the cost of equity (risk-free rate + beta × equity risk premium) and the after-tax cost of debt, weighted by market values."],
      ["Step 3: terminal value", "Gordon growth: TV = FCF in year 6 ÷ (WACC − g). Keep g at or below long-run nominal GDP growth."],
      ["Worked example", "FCF for years 1–5: ₹100, 110, 120, 130 and 140 crore. WACC 11%, terminal growth 5%. TV at year 5 = 140 × 1.05 ÷ 0.06 = ₹2,450 crore. The five cash flows are worth ₹436 crore today and the terminal value ₹1,454 crore, so enterprise value is about ₹1,890 crore. Subtract net debt of ₹200 crore and divide by 10 crore shares for about ₹169 a share."],
      ["Checks", "Terminal value is often 60–80% of the total: test it with an exit multiple, and run a sensitivity table on WACC and growth."],
    ],
  },
  {
    title: "Reading an annual report in 30 minutes", category: "Equity Research", tags: ["annual report", "filings"], file: "reading-an-annual-report.docx",
    summary: "Where to look first, what to skip, and the handful of numbers that tell you most of the story: revenue growth, margins, cash conversion, debt and related-party transactions.",
    sections: [
      ["Minutes 0–5: the chairman’s letter and business overview", "What does the company sell, to whom, and what does management say went well or badly?"],
      ["Minutes 5–15: the three statements", "Income statement: revenue growth and operating margin. Balance sheet: debt, cash and receivables. Cash flow statement: is operating cash flow close to net profit?"],
      ["Minutes 15–25: notes and governance", "Related-party transactions, contingent liabilities, auditor’s remarks and promoter pledges."],
      ["Minutes 25–30: write it down", "Three things you learned, two questions for management, one reason the stock could be mispriced."],
    ],
  },
  {
    title: "Rates, inflation and equity valuations", category: "Macroeconomics", tags: ["rates", "inflation"], file: "rates-inflation-valuations.docx",
    summary: "Why interest rates move stock prices: higher rates raise the discount rate and lower the value of distant cash flows, so long-duration growth stocks swing the most. Covers the repo rate, real rates and what to watch on the calendar.",
    sections: [
      ["The discount-rate channel", "Valuations discount future cash flows. A higher risk-free rate raises every company’s cost of capital, so the same cash flows are worth less."],
      ["Duration", "Companies whose profits are far in the future (high-growth tech, new-age platforms) behave like long bonds: most sensitive to rate changes."],
      ["Inflation", "Moderate inflation with pricing power is fine for equities. High, volatile inflation pushes central banks to tighten and compresses multiples."],
      ["What to watch", "RBI policy decisions, CPI releases, the US Federal Reserve and the 10-year government bond yield. The News & Calendar page lists this week’s releases."],
    ],
  },
  {
    title: "Futures and options: the basics", category: "Derivatives Education", tags: ["f&o", "options", "beginner"], file: "futures-and-options-basics.docx",
    summary: "What futures and options are, how lots, margin and expiry work, what the Greeks mean, and why selling options needs care. Pairs with the F&O tab in the market replay.",
    sections: [
      ["Futures", "An agreement to buy or sell at a set price on expiry day. Gains and losses are settled into your cash at every close (mark-to-market). You post margin, not the full value, which is leverage."],
      ["Options", "A call gives the right to buy at the strike; a put the right to sell. Buyers pay a premium and can lose only that. Sellers collect the premium but can lose much more, so they post margin."],
      ["Lots and expiry", "Contracts trade in lots. In the replay, index options expire weekly and monthly; stock F&O monthly. Anything open at expiry settles at that day’s close."],
      ["The Greeks", "Delta: how much the option moves for a ₹1 move in the underlying. Gamma: how fast delta changes. Theta: value lost per day. Vega: sensitivity to volatility."],
      ["Risk", "Size positions so a bad day doesn’t wipe you out. In the replay, if net worth hits zero everything is closed automatically."],
    ],
  },
  {
    title: "Position sizing and risk for paper traders", category: "Trading & Risk", tags: ["risk", "sizing"], file: "position-sizing.docx",
    summary: "Most blow-ups come from position size, not bad picks. Simple rules: risk 1–2% of capital per trade, set the exit before the entry, and be careful with leverage and loans.",
    sections: [
      ["The 1% rule", "Decide where you’re wrong (your stop), then size the position so hitting that stop costs about 1% of your capital."],
      ["Leverage", "Intraday leverage and F&O multiply gains and losses. A 5× position loses 20% of your margin on a 4% move."],
      ["Loans", "In the replay, loans charge 0.5% per trading day, compounding. That is expensive: only borrow for a specific, short trade."],
      ["Keep a journal", "Write why you entered, where you’ll exit and what happened. Share the good ones in #trades."],
    ],
  },
  {
    title: "Club pitch template", category: "Club Publications", tags: ["template", "pitch"], file: "club-pitch-template.docx",
    summary: "The slide order and the questions every club pitch must answer: business, thesis, evidence, valuation, risks and the catalyst that closes the gap.",
    sections: [
      ["1. The business in one slide", "What it sells, to whom, how it makes money, and its market share."],
      ["2. The thesis", "One sentence: why the market is wrong about this stock."],
      ["3. Evidence", "Three data points that back the thesis, with sources."],
      ["4. Valuation", "A target price from at least one method (DCF or multiples) and the upside from today."],
      ["5. Risks", "What would make you wrong, and how likely it is."],
      ["6. Catalyst", "What event in the next 6–12 months makes the market see what you see."],
    ],
  },
];
