import "server-only";
import nodemailer from "nodemailer";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";

export type ActionState = { error?: string; ok?: string } | null;

/** Wrap a server action body: thrown errors become a friendly form error instead of a crash. */
export async function run(fn: () => Promise<string | void>): Promise<ActionState> {
  try {
    const ok = await fn();
    return { ok: ok || "Saved." };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg === "NEXT_REDIRECT" || (e as { digest?: string })?.digest?.startsWith("NEXT_REDIRECT")) throw e;
    console.error("[action]", e);
    return { error: msg };
  }
}

export const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
export function need(fd: FormData, k: string, label = k) {
  const v = str(fd, k);
  if (!v) throw new Error(`${label} is required.`);
  return v;
}

export async function audit(actorId: string, action: string, target?: { type: string; id: string }, reason?: string, metadata: object = {}) {
  await createAdminClient().from("audit_logs").insert({
    actor_id: actorId, action, target_type: target?.type, target_id: target?.id, reason, metadata,
  });
}

const transporter = process.env.SMTP_HOST
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 465),
      secure: process.env.SMTP_SECURE === "true",
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    })
  : null;

/**
 * In-app notification for each user, plus an email when they have an address on file.
 * Email failures never block the action (Gmail caps at ~500/day); the in-app copy always lands.
 */
export async function notify(userIds: string[], n: { title: string; body?: string; link?: string }) {
  const ids = [...new Set(userIds)].filter(Boolean);
  if (!ids.length) return;
  const db = createAdminClient();
  const { data: rows } = await db
    .from("notifications")
    .insert(ids.map((user_id) => ({ user_id, title: n.title, body: n.body ?? "", link: n.link })))
    .select("id, user_id");
  if (!transporter || !rows?.length) return;

  // emails go out after the response is sent, so forms never wait on SMTP
  after(async () => {
  const { data: people } = await db.from("profiles").select("id, email, display_name").in("id", ids).eq("status", "active");
  const url = n.link ? new URL(n.link, process.env.APP_URL).toString() : process.env.APP_URL;
  await Promise.allSettled(
    (people ?? []).filter((p) => p.email).map(async (p) => {
      await transporter.sendMail({
        from: process.env.SMTP_FROM,
        to: p.email!,
        subject: `Leverage HQ · ${n.title}`,
        text: `${n.title}\n\n${n.body ?? ""}\n\nOpen: ${url}\n\nYou receive this because you are a Leverage HQ member.`,
        html: emailHtml(n.title, n.body ?? "", url!),
      });
      const row = rows.find((r) => r.user_id === p.id);
      if (row) await db.from("notifications").update({ emailed_at: new Date().toISOString() }).eq("id", row.id);
    }),
  ).then((r) => r.forEach((x) => x.status === "rejected" && console.error("[email]", x.reason)));
  });
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const emailHtml = (title: string, body: string, url: string) => `
<div style="background:#0e0d0c;padding:32px 24px;font-family:Arial,sans-serif;color:#f5f3ef">
  <div style="display:inline-block;background:#f2620f;color:#f5f3ef;font-weight:700;letter-spacing:4px;padding:4px 12px;transform:rotate(-4deg)">LEVERAGE</div>
  <h1 style="font-size:20px;margin:28px 0 8px">${esc(title)}</h1>
  <p style="font-size:15px;line-height:1.5;color:#d6d4d0;white-space:pre-line">${esc(body)}</p>
  <p style="margin-top:24px"><a href="${esc(url)}" style="background:#f2620f;color:#111111;padding:10px 18px;text-decoration:none;font-weight:700;letter-spacing:1px">OPEN LEVERAGE HQ</a></p>
</div>`;

/** Active member ids, optionally limited to a group. */
export async function memberIds(groupId?: string | null) {
  const db = createAdminClient();
  if (groupId) {
    const { data } = await db.from("group_members").select("user_id").eq("group_id", groupId);
    return (data ?? []).map((r) => r.user_id as string);
  }
  const { data } = await db.from("profiles").select("id").eq("status", "active");
  return (data ?? []).map((r) => r.id as string);
}
