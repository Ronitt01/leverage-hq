"use server";
import { revalidatePath } from "next/cache";
import { requireMe, requireRole } from "@/lib/auth";
import { audit, run, str, type ActionState } from "@/lib/server";
import { getInstruments, getNow } from "@/lib/market/data";
import { cosign, postThesis } from "@/lib/market/theses";
import { applyForLicence, decide, grantLicence, invest, launchFund, revokeLicence, withdraw, type Licence } from "@/lib/market/funds";
import { createBot, retireBot } from "@/lib/market/bots";
import { parseRules } from "@/lib/market/club";

const rupeesToPaise = (s: string) => Math.round(Number(s.replace(/[,₹\s]/g, "")) * 100);

export async function postThesisAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const msg = await postThesis(me.id, {
      instrument_id: Number(str(fd, "instrument_id")), stop: rupeesToPaise(str(fd, "stop")), target: rupeesToPaise(str(fd, "target")),
      days: Number(str(fd, "days")), reason: str(fd, "reason"),
    });
    revalidatePath("/market/theses");
    return msg;
  });
}

export async function cosignAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const msg = await cosign(me.id, Number(str(fd, "id")), (await getNow()).now);
    revalidatePath("/market/theses");
    return msg;
  });
}

export async function launchFundAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const msg = await launchFund(me.id, str(fd, "name"), Number(str(fd, "fee")));
    revalidatePath("/market/funds");
    return msg;
  });
}

export async function investAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const msg = await invest(me.id, Number(str(fd, "fund_id")), rupeesToPaise(str(fd, "amount")));
    revalidatePath("/market", "layout");
    return msg;
  });
}

export async function withdrawAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const msg = await withdraw(me.id, Number(str(fd, "fund_id")));
    revalidatePath("/market", "layout");
    return msg;
  });
}

export async function applyAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const msg = await applyForLicence(me.id, str(fd, "pitch"));
    revalidatePath("/market/funds");
    return msg;
  });
}

/** Admins and trading moderators decide fund manager applications. */
export async function decideAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole(["trading_moderator"]);
    const userId = str(fd, "user_id"), approve = str(fd, "decision") === "approve";
    await decide(userId, approve, me.id);
    await audit(me.id, approve ? "market.fund_licence.approve" : "market.fund_licence.reject", { type: "profile", id: userId });
    revalidatePath("/market/funds");
    return approve ? "Approved. They can launch a fund now." : "Application turned down.";
  });
}

/** Admins and trading moderators hand out and take back special access. */
export async function licenceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole(["trading_moderator"]);
    const userId = str(fd, "user_id"), kind = str(fd, "kind") as Licence, grant = str(fd, "op") === "grant";
    if (!userId) throw new Error("Pick a member.");
    if (kind !== "bot_builder" && kind !== "fund_manager") throw new Error("Unknown licence.");
    if (grant) await grantLicence(userId, kind, me.id);
    else await revokeLicence(userId, kind);
    await audit(me.id, `market.licence.${grant ? "grant" : "revoke"}`, { type: "profile", id: userId }, undefined, { kind });
    revalidatePath("/market", "layout");
    return grant ? "Access granted." : "Access taken back.";
  });
}

export async function createBotAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const codes = str(fd, "universe").toUpperCase().split(/[\s,]+/).filter(Boolean);
    const insts = await getInstruments();
    const unknown = codes.filter((c) => !insts.some((i) => i.code === c));
    if (unknown.length) throw new Error(`No stock with the code ${unknown.join(", ")}.`);
    const kind = str(fd, "entry");
    const rules = parseRules({
      universe: codes.map((c) => insts.find((i) => i.code === c)!.id),
      entry: { kind, fast: str(fd, "fast"), slow: str(fd, "slow"), below: str(fd, "below"), days: str(fd, "days"), pct: str(fd, "pct") },
      stop: str(fd, "stop"), target: str(fd, "target"), hold: str(fd, "hold"), size: str(fd, "size"),
    });
    const msg = await createBot(me.id, str(fd, "name"), rules, (await getNow()).now);
    revalidatePath("/market/bots");
    return msg;
  });
}

export async function retireBotAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const msg = await retireBot(me.id, Number(str(fd, "id")), (await getNow()).now);
    revalidatePath("/market/bots");
    return msg;
  });
}
