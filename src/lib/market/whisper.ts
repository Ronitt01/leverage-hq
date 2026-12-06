// Insider tips: posted by admins and trading moderators, in the voice of one of three tipsters.
// Pure, so the checks can run it.

export type TipsterKey = "rakesh" | "bunty" | "vip";
export const TIPSTERS: { key: TipsterKey; name: string; who: string }[] = [
  { key: "rakesh", name: "Uncle Rakesh", who: "Plays golf with half the boardrooms in town" },
  { key: "bunty", name: "Bunty", who: "Runs the chai stall outside the exchange" },
  { key: "vip", name: "Rocket Profits VIP", who: "A Telegram group with 40,000 members" },
];
export const SPANS = [3, 5, 8] as const; // trading days a tip plays out over

const LINES: Record<TipsterKey, [up: string, down: string][]> = {
  rakesh: [
    ["Beta, buy some {C}. Don't ask me how I know. Just buy.", "Get out of {C} this week. I heard something at the club. That's all I'll say."],
    ["{C} has a big order coming. Their CFO was smiling at dinner.", "The {C} people cancelled their Goa party. Never a good sign."],
    ["My friend on the {C} board just bought a new car. Draw your own conclusions.", "I saw the {C} chairman at the airport looking worried. Sell."],
  ],
  bunty: [
    ["Sir, three brokers drank chai here today and all of them said {C} will fly.", "Everyone at the stall is selling {C}. Even the peon. Something is up."],
    ["{C} is going up, guaranteed. My cousin works in their canteen.", "{C} will fall, sir. I can feel it. Like monsoon."],
    ["A man in a very expensive suit asked for extra sugar and said {C}. Buy.", "The {C} office boy didn't come for chai today. Bad sign, sir."],
  ],
  vip: [
    ["SURE-SHOT CALL: {C} TO THE MOON. Target 2x. Join premium for more.", "URGENT: SELL {C} NOW. Operator exit confirmed. Don't miss."],
    ["{C} breakout loading. 100% accuracy group. Buy before 10 am.", "{C} crash incoming. Our insider never fails. Book profits now."],
    ["JACKPOT ALERT: {C}. Last chance before it flies. Screenshot this.", "RED ALERT: {C} going to zero. Admin has inside news. Exit now."],
  ],
};

/** The tipster's own words for a tip; `n` picks among their lines. */
export const tipLine = (tipster: TipsterKey, up: boolean, code: string, n: number) => {
  const lines = LINES[tipster];
  return lines[Math.abs(Math.trunc(n)) % lines.length][up ? 0 : 1].replaceAll("{C}", code);
};

/** Which way a true or fake tip should point, given the price now and the close it resolves on. Null if it doesn't move. */
export function direction(mode: "true" | "fake", base: number, future: number): boolean | null {
  if (future === base) return null;
  return mode === "true" ? future > base : future < base;
}

/** Posted while trading: today counts as day one. Posted after the close: it starts tomorrow. */
export const resolvesOn = (day: number, trading: boolean, span: number) => (trading ? day + span - 1 : day + span);

/** Right or wrong once the resolving day's close is in; null until then. */
export function stamp(t: { up: boolean; base_price: number; resolves: number }, completed: number, close: number | undefined) {
  if (completed < t.resolves || !close) return { move: null, right: null };
  const move = close / t.base_price - 1;
  return { move, right: move !== 0 && move > 0 === t.up };
}
