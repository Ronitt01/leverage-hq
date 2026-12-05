"use client";
import { useState } from "react";
import { Button } from "@/components/ui";

type Card = { name: string; no: string; role: string; since: string; medals: number };
const W = 800, H = 1200, PAD = 56; // the card at 2×

function img(src: string) {
  return new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
}

/** Draws the still card (plate + type) to a PNG. Same layout as the card on screen. */
async function cardPng(c: Card) {
  await document.fonts.ready;
  const css = getComputedStyle(document.documentElement);
  const display = css.getPropertyValue("--font-display").trim() || "sans-serif";
  const v = (n: string) => css.getPropertyValue(n).trim();
  const plate = await img("/art/paddy-card.webp");
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const g = cv.getContext("2d")!;
  const s = Math.max(W / plate.width, H / plate.height);
  g.drawImage(plate, (W - plate.width * s) / 2, (H - plate.height * s) / 2, plate.width * s, plate.height * s);
  // shade the foot so the name reads
  const fade = g.createLinearGradient(0, H * 0.55, 0, H);
  fade.addColorStop(0, "rgba(17,14,12,0)"); fade.addColorStop(1, "rgba(17,14,12,.92)");
  g.fillStyle = fade; g.fillRect(0, 0, W, H);
  // LEVERAGE tag
  g.save(); g.translate(PAD, PAD); g.rotate(-4 * Math.PI / 180);
  g.font = `700 26px ${display}`; g.letterSpacing = "7px";
  const tw = g.measureText("LEVERAGE").width;
  g.fillStyle = v("--color-orange"); g.fillRect(0, 0, tw + 36, 46);
  g.fillStyle = v("--color-bone"); g.textBaseline = "middle"; g.fillText("LEVERAGE", 24, 24);
  g.restore();
  g.letterSpacing = "2px"; g.font = `600 24px ${display}`; g.textAlign = "right"; g.textBaseline = "top";
  g.fillStyle = v("--color-bone"); g.fillText(`Nº ${c.no}`, W - PAD, PAD + 6);
  // foot
  g.textAlign = "left"; g.textBaseline = "alphabetic";
  g.fillStyle = v("--color-gold"); g.fillText(c.role.toUpperCase(), PAD, H - 236);
  g.letterSpacing = "0px"; g.font = `700 96px ${display}`; g.fillStyle = v("--color-bone");
  g.fillText(c.name, PAD, H - 136, W - PAD * 2);
  g.fillStyle = v("--color-line-strong"); g.fillRect(PAD, H - 104, W - PAD * 2, 2);
  g.letterSpacing = "2px"; g.font = `600 22px ${display}`; g.fillStyle = v("--color-ember-text");
  g.fillText(`MEMBER SINCE ${c.since.toUpperCase()}`, PAD, H - 60);
  g.textAlign = "right"; g.fillText(`${c.medals} MEDAL${c.medals === 1 ? "" : "S"}`, W - PAD, H - 60);
  return new Promise<Blob>((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error("encode"))), "image/png"));
}

function save(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Download the card as a PNG, or hand it to the phone's share sheet. */
export function CardActions(c: Card) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const file = `leverage-card-${c.no}.png`;
  const go = (share: boolean) => async () => {
    setBusy(true); setNote("");
    try {
      const blob = await cardPng(c);
      const f = new File([blob], file, { type: "image/png" });
      if (share && navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f], title: "My Leverage card" });
      else { save(blob, file); setNote(share ? "Your browser can’t share images, so the card was downloaded instead." : "Card downloaded."); }
    } catch (e) {
      if ((e as Error).name !== "AbortError") setNote("Couldn’t make the card image. Try again.");
    } finally { setBusy(false); }
  };
  return (
    <div className="mt-5">
      <div className="flex gap-2">
        <Button type="button" variant="secondary" small disabled={busy} onClick={go(false)}>Download card</Button>
        <Button type="button" variant="secondary" small disabled={busy} onClick={go(true)}>Share</Button>
      </div>
      <p role="status" className="mt-2 min-h-5 text-sm text-muted">{note}</p>
    </div>
  );
}
