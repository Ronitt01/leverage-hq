// Timestamps: render with <LocalTime> (components/local-time) so they show in the viewer's timezone.
// Date-only values (YYYY-MM-DD, e.g. due dates) have no timezone, so they are formatted as UTC.
const dateOnly = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", timeZone: "UTC" });

export const fmtDate = (ymd: string) => dateOnly.format(new Date(ymd.slice(0, 10)));
export const fmtMoney = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);
export const fmtNum = (n: number, digits = 2) => new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(n);

export const CHALLENGE_LABEL = {
  market_iq: "Market IQ",
  company_detective: "Company Detective",
  valuation: "Valuation Challenge",
  macro: "Macro & News Impact",
  research_pitch: "Research Pitch",
} as const;

export const BADGE_LABEL = {
  research_master: "Research Master",
  valuation_expert: "Valuation Expert",
  market_analyst: "Market Analyst",
  consistency_champion: "Consistency Champion",
} as const;
