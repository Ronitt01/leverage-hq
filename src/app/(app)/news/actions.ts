"use server";
import { revalidatePath, updateTag } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { audit, need, run, str, type ActionState } from "@/lib/server";

export async function addNewsLink(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole();
    const title = need(fd, "title", "Title");
    if (title.length < 2 || title.length > 140) throw new Error("Title must be 2–140 characters.");
    const url = need(fd, "url", "Link");
    let parsed: URL;
    try { parsed = new URL(url); } catch { throw new Error("Enter a full link starting with https://"); }
    if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("Only http and https links are allowed.");
    const note = str(fd, "note").slice(0, 500);
    const { data, error } = await createAdminClient().from("news_links").insert({ title, url: parsed.href, note, created_by: me.id }).select("id").single();
    if (error) throw new Error("Could not save the link.");
    await audit(me.id, "news_link.create", { type: "news_link", id: data.id });
    revalidatePath("/news");
    return "Link added.";
  });
}

export async function deleteNewsLink(id: string): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole();
    const { error } = await createAdminClient().from("news_links").delete().eq("id", id);
    if (error) throw new Error("Could not delete the link.");
    await audit(me.id, "news_link.delete", { type: "news_link", id });
    revalidatePath("/news");
  });
}

/** Fetches the calendar and headlines again now instead of waiting for the 4-hour refresh. */
export async function refreshFeeds(): Promise<ActionState> {
  return run(async () => {
    await requireRole();
    updateTag("news-feeds");
    return "Calendar and headlines refreshed.";
  });
}
