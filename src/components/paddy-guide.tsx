"use client";

import { useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";

type Line = { kind: string; text: string };

// What Paddy says on each part of HQ: the next move first, then things to think over.
const LINES: Record<string, Line[]> = {
  "/": [
    {
      "kind": "Next move",
      "text": "Pull the lever on this week’s call. Your best scored attempt counts."
    },
    {
      "kind": "Think it over",
      "text": "A lever adds no force. It moves where your force lands. Spend yours on the call that moves the most."
    },
    {
      "kind": "Think it over",
      "text": "Write down why before you trade. Read it again after the bell."
    },
    {
      "kind": "Think it over",
      "text": "“Give me a lever long enough and a place to stand, and I will move the world.” Archimedes"
    }
  ],
  "/market": [
    {
      "kind": "Next move",
      "text": "Find a stock, size the trade, then place it before the closing bell."
    },
    {
      "kind": "Think it over",
      "text": "Price is the last trade. Value is your homework."
    },
    {
      "kind": "Think it over",
      "text": "Size the position before you fall for the idea."
    }
  ],
  "/league": [
    {
      "kind": "Next move",
      "text": "Your best scored attempt counts, so a retry can only help."
    },
    {
      "kind": "Think it over",
      "text": "Medals are struck, not given."
    },
    {
      "kind": "Think it over",
      "text": "Compounding looks slow for a long time. Then it doesn't."
    }
  ],
  "/profile": [
    {
      "kind": "Think it over",
      "text": "“Give me a lever long enough and a place to stand, and I will move the world.” Archimedes"
    },
    {
      "kind": "Next move",
      "text": "Strike your first medal in the Skill League. It lands on this card."
    }
  ]
};

const KEY = "paddy-tucked";
function readTucked() { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } }
function subscribe(cb: () => void) {
  window.addEventListener("storage", cb); window.addEventListener(KEY, cb);
  return () => { window.removeEventListener("storage", cb); window.removeEventListener(KEY, cb); };
}
// on phones the bubble would sit over the page's main button, so there Paddy only speaks when tapped
const PHONE = "(max-width: 767px)";
function subPhone(cb: () => void) { const m = matchMedia(PHONE); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); }

/** Paddy, peeking up from the bottom corner with one line at a time. "Another thought" moves on; the cross tucks him away (remembered); tapping his ears brings him back. */
export function PaddyGuide() {
  const path = usePathname();
  const section = Object.keys(LINES).filter((k) => k === "/" ? path === "/" : path.startsWith(k)).pop() ?? "/";
  const lines = LINES[section];
  const [at, setAt] = useState({ section, i: 0 });
  const i = at.section === section ? at.i : 0;               // a new section starts at its next move
  const open = !useSyncExternalStore(subscribe, readTucked, () => false);
  const set = (v: boolean) => { try { localStorage.setItem(KEY, v ? "0" : "1"); } catch {} window.dispatchEvent(new Event(KEY)); };
  // the bubble speaks up on the first visit to each section; after that Paddy just peeks and a tap opens it,
  // so he isn't sitting over the page every time
  const phone = useSyncExternalStore(subPhone, () => matchMedia(PHONE).matches, () => false);
  const [say, setSay] = useState({ cur: section, done: [] as string[], talk: true, auto: true });
  if (say.cur !== section) setSay({ cur: section, done: [...say.done, say.cur], talk: !say.done.includes(section), auto: true });
  const talk = open && say.talk && !(phone && say.auto);
  const line = lines[i % lines.length];
  return (
    <aside className={open ? "guide" : "guide guide-tucked"} aria-label="Paddy">
      {talk && (
        <div className="guide-edge" key={`${section}-${i}`}>
          <div className="guide-bubble" aria-live="polite">
            <span className="guide-kind">{line.kind}</span>
            <p className="guide-text">{line.text}</p>
            <div className="guide-row">
              <button type="button" className="guide-btn" onClick={() => setAt({ section, i: i + 1 })}>ANOTHER THOUGHT</button>
              <button type="button" className="guide-btn" aria-label="Tuck Paddy away" onClick={() => set(false)}>
                <svg aria-hidden width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M2 2l10 10M12 2L2 12" /></svg>
              </button>
            </div>
          </div>
          <span className="guide-tail" />
        </div>
      )}
      <button type="button" className="guide-paddy" aria-label={!open ? "Bring Paddy back" : talk ? "Hide what Paddy says" : "What does Paddy say?"} aria-expanded={open ? talk : undefined}
        onClick={() => { if (!open) set(true); setSay({ ...say, talk: !open || !talk, auto: false }); }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/art/paddy-guide.webp" alt="" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/art/paddy-guide-look.webp" alt="" />
      </button>
    </aside>
  );
}
