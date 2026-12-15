// History lessons: famous market moments, replayed a day at a time with real names and real dates.
// Pure data, no imports: the data build in market-data/ reads the stocks and dates from here too, and checks
// each new lesson against the replay's secret data before loading it.

export type Episode = {
  slug: string;
  title: string;
  when: string;
  /** first day of chart history shown before you can trade */
  lead: string;
  /** first and last day you trade */
  start: string;
  end: string;
  stocks: { sym: string; name: string; kind: string }[];
  setup: string[];
  after: string[];
};

const S = {
  RELIANCE: { sym: "RELIANCE", name: "Reliance Industries", kind: "Oil & Gas" },
  DLF: { sym: "DLF", name: "DLF", kind: "Realty" },
  TATASTEEL: { sym: "TATASTEEL", name: "Tata Steel", kind: "Metals" },
  ICICIBANK: { sym: "ICICIBANK", name: "ICICI Bank", kind: "Bank" },
  SBIN: { sym: "SBIN", name: "State Bank of India", kind: "Bank" },
  HDFCBANK: { sym: "HDFCBANK", name: "HDFC Bank", kind: "Bank" },
  AXISBANK: { sym: "AXISBANK", name: "Axis Bank", kind: "Bank" },
  INFY: { sym: "INFY", name: "Infosys", kind: "IT" },
  TCS: { sym: "TCS", name: "TCS", kind: "IT" },
  HCLTECH: { sym: "HCLTECH", name: "HCL Technologies", kind: "IT" },
  WIPRO: { sym: "WIPRO", name: "Wipro", kind: "IT" },
  HINDUNILVR: { sym: "HINDUNILVR", name: "Hindustan Unilever", kind: "FMCG" },
  ITC: { sym: "ITC", name: "ITC", kind: "FMCG" },
  LT: { sym: "LT", name: "Larsen & Toubro", kind: "Construction" },
};

export const EPISODES: Episode[] = [
  {
    slug: "january-2008",
    title: "The January crash",
    when: "January 2008",
    lead: "2007-11-15", start: "2008-01-14", end: "2008-02-08",
    stocks: [S.RELIANCE, S.DLF, S.TATASTEEL, S.ICICIBANK, S.SBIN, S.INFY, S.HINDUNILVR, S.ITC],
    setup: [
      "It’s the middle of January 2008, and Indian stocks are near the top of a four-year boom. A few days ago the Sensex touched a record above 21,000. Property, steel and bank shares have led the run, and foreign money is still pouring in.",
      "Reliance Power’s IPO opens this week and is drawing record demand. In the US, losses on bad home loans keep growing, and some say America is heading into a recession.",
      "You have ₹10 lakh. Trade at each day’s close, then move to the next day.",
    ],
    after: [
      "On Monday 21 January, fear of a US recession swept through world markets, and Indian stocks had one of their worst days ever. The next morning the fall was so fast that trading was halted for an hour.",
      "That same day the US Federal Reserve made an emergency rate cut, and prices bounced hard for a few sessions. But the boom was over. The January highs weren’t seen again for nearly three years.",
      "The table shows which kinds of company were hit hardest. The boom’s favourites fell furthest; companies selling everyday products held up better.",
    ],
  },
  {
    slug: "autumn-2008",
    title: "Lehman and the panic",
    when: "September–November 2008",
    lead: "2008-07-15", start: "2008-09-08", end: "2008-11-07",
    stocks: [S.RELIANCE, S.LT, S.TATASTEEL, S.DLF, S.ICICIBANK, S.SBIN, S.INFY, S.HINDUNILVR],
    setup: [
      "It’s September 2008. Indian stocks are already down about a third from January’s peak. Oil has come off its summer record, which should help India.",
      "In the US, the government has just taken over the two giant mortgage companies, and the investment bank Lehman Brothers is hunting for a buyer.",
      "You have ₹10 lakh. Trade at each day’s close, then move to the next day.",
    ],
    after: [
      "Lehman Brothers found no buyer and filed for bankruptcy on 15 September. Over the next six weeks the panic reached every market in the world. Banks stopped lending to each other, foreign investors pulled money out of India and the rupee fell.",
      "ICICI Bank had to calm depositors after rumours sent people to its branches. The RBI cut reserve requirements and interest rates again and again through October. On 24 October the Sensex fell more than 10% in a single day.",
      "Prices bounced sharply at the end of October, but the market didn’t find its real bottom until March 2009. Lesson: in a panic, cheap can get much cheaper.",
    ],
  },
  {
    slug: "may-2009",
    title: "The election-day rally",
    when: "May 2009",
    lead: "2009-03-02", start: "2009-05-04", end: "2009-06-12",
    stocks: [S.SBIN, S.LT, S.DLF, S.ICICIBANK, S.RELIANCE, S.TATASTEEL, S.HINDUNILVR, S.INFY],
    setup: [
      "It’s May 2009. Stocks have climbed off their March lows, but nobody is sure the crisis is over. India is in the middle of a general election, and votes are counted on Saturday 16 May.",
      "Most people expect a weak coalition after the results, the kind that struggles to pass reforms.",
      "You have ₹10 lakh. Trade at each day’s close, then move to the next day.",
    ],
    after: [
      "The ruling UPA alliance won far more seats than expected, so a stable government was coming. On Monday 18 May the market hit its 10% upper circuit at the open. When trading resumed it hit the 20% limit within a minute, and the exchanges closed for the day.",
      "The biggest winners were the companies most tied to growth and government spending: banks, builders and property. Steady consumer companies rose much less.",
      "Lesson: positioning matters. When everyone expects a bad outcome, a good surprise moves prices the most.",
    ],
  },
  {
    slug: "rupee-2013",
    title: "The rupee slide",
    when: "July–September 2013",
    lead: "2013-05-15", start: "2013-07-15", end: "2013-09-13",
    stocks: [S.TCS, S.INFY, S.HCLTECH, S.WIPRO, S.HDFCBANK, S.ICICIBANK, S.AXISBANK, S.SBIN],
    setup: [
      "It’s July 2013. In May, the head of the US Federal Reserve said it might soon slow its bond buying. Since then money has been leaving emerging markets, and the rupee has fallen past 60 to the dollar.",
      "India imports far more than it exports, so a falling rupee feeds on itself. The RBI is under pressure to defend the currency.",
      "You have ₹10 lakh. Trade at each day’s close, then move to the next day.",
    ],
    after: [
      "On the evening of 15 July the RBI squeezed the money supply to defend the rupee, and short-term interest rates shot up overnight. Bank shares fell sharply and kept falling. The rupee slid anyway, to a record low near 69 to the dollar on 28 August.",
      "IT companies earn in dollars and pay most of their costs in rupees, so a weak rupee fattens their profits. Their shares climbed while the banks slumped.",
      "In early September Raghuram Rajan took over as RBI governor with a package of measures, and the rupee and the banks bounced. Lesson: the same news can be bad for one sector and good for another.",
    ],
  },
];

export const START_CASH = 100_000_000; // ₹10 lakh in paise
export const episodeOf = (slug: string) => EPISODES.find((e) => e.slug === slug);
