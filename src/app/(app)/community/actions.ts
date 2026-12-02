"use server";
import { revalidatePath } from "next/cache";
import { requireMe, requireRole, isAdmin } from "@/lib/auth";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import { run, str, audit, notify, memberIds, type ActionState } from "@/lib/server";

const MAX_BYTES = 25 * 1024 * 1024;
const ALLOWED = /\.(pdf|docx|xlsx|pptx|png|jpe?g)$/i;
const KINDS = new Set(["agree", "sharp", "question"]);

type ChannelRef = { name: string; kind: string; group_id: string | null };

export async function postMessage(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const channelId = str(fd, "channel_id");
    const parentId = str(fd, "parent_id") || null;
    const text = str(fd, "body");
    const file = fd.get("file");
    const hasFile = file instanceof File && file.size > 0;

    if (!text && !hasFile) throw new Error("Write a message or attach a file.");
    if (text.length > 4000) throw new Error("Messages are limited to 4,000 characters.");
    if (hasFile && file.size > MAX_BYTES) throw new Error("Files can be up to 25 MB.");
    if (hasFile && !ALLOWED.test(file.name)) throw new Error("Attach a PDF, DOCX, XLSX, PPTX, PNG or JPG file.");

    const db = await createClient();
    if (parentId) {
      const { data: parent } = await db.from("messages").select("id").eq("id", parentId).eq("channel_id", channelId).is("parent_id", null).maybeSingle();
      if (!parent) throw new Error("That thread no longer exists.");
    }

    // RLS decides whether this member may post here (can_post_channel / reply rule).
    const { data: msg, error } = await db
      .from("messages")
      .insert({ channel_id: channelId, parent_id: parentId, author_id: me.id, body: text || `Shared ${(file as File).name}` })
      .select("id, channels(name, kind, group_id)")
      .single();
    if (error || !msg) throw new Error(error?.code === "42501" ? "You can’t post in this channel." : "Couldn’t send the message. Try again.");

    if (hasFile) {
      const admin = createAdminClient();
      const path = `${channelId}/${msg.id}/${file.name.replace(/[^\w.-]+/g, "_").slice(-100)}`;
      const up = await admin.storage.from("attachments").upload(path, file, { contentType: file.type || undefined });
      if (up.error) {
        await admin.from("messages").delete().eq("id", msg.id);
        throw new Error("The file couldn’t be uploaded, so the message wasn’t sent. Try again.");
      }
      await admin.from("messages").update({ attachment_path: path, attachment_name: file.name }).eq("id", msg.id);
    }

    const ch = msg.channels as unknown as ChannelRef;
    const link = `/community/${channelId}${parentId ? `?thread=${parentId}` : ""}`;
    const snippet = (text || (file as File).name).slice(0, 140);

    if (ch.kind === "announcements" && !parentId) {
      await notify((await memberIds()).filter((id) => id !== me.id), { title: "New announcement", body: snippet, link });
    } else {
      const names = [...new Set([...text.matchAll(/@([a-z0-9_.-]{3,32})/gi)].map((m) => m[1].toLowerCase()))];
      if (names.length) {
        const { data: people } = await db.from("profiles").select("id").in("username", names);
        let ids = (people ?? []).map((p) => p.id as string).filter((id) => id !== me.id);
        // never leak a private group's message to someone outside the group
        if (ch.kind === "group") {
          const allowed = new Set(await memberIds(ch.group_id));
          ids = ids.filter((id) => allowed.has(id));
        }
        await notify(ids, { title: `${me.display_name} mentioned you in #${ch.name}`, body: snippet, link });
      }
    }

    revalidatePath(`/community/${channelId}`);
    return parentId ? "Reply sent." : "Sent.";
  });
}

export async function toggleReaction(fd: FormData) {
  const me = await requireMe();
  const messageId = str(fd, "message_id");
  const kind = str(fd, "kind");
  if (!KINDS.has(kind)) throw new Error("Unknown reaction.");
  const db = await createClient();
  const { data: existing } = await db.from("reactions").select("kind").eq("message_id", messageId).eq("user_id", me.id).eq("kind", kind).maybeSingle();
  const { error } = existing
    ? await db.from("reactions").delete().eq("message_id", messageId).eq("user_id", me.id).eq("kind", kind)
    : await db.from("reactions").insert({ message_id: messageId, user_id: me.id, kind });
  if (error) throw new Error("Couldn’t update the reaction.");
  revalidatePath(`/community/${str(fd, "channel_id")}`);
}

export async function togglePin(fd: FormData) {
  await requireRole([]); // admins only
  const id = str(fd, "message_id");
  const db = await createClient();
  const { data: m } = await db.from("messages").select("pinned, channel_id").eq("id", id).maybeSingle();
  if (!m) throw new Error("Message not found.");
  const { error } = await db.from("messages").update({ pinned: !m.pinned }).eq("id", id);
  if (error) throw new Error("Couldn’t change the pin.");
  revalidatePath(`/community/${m.channel_id}`);
}

export async function deleteMessage(fd: FormData) {
  const me = await requireMe();
  const id = str(fd, "message_id");
  const db = await createClient();
  const { data: m } = await db.from("messages").select("id, author_id, channel_id, attachment_path").eq("id", id).maybeSingle();
  if (!m) throw new Error("Message not found.");
  if (m.author_id !== me.id && !isAdmin(me)) throw new Error("You can only delete your own messages.");

  const { data: replies } = await db.from("messages").select("attachment_path").eq("parent_id", id).not("attachment_path", "is", null);
  const { data: gone } = await db.from("messages").delete().eq("id", id).select("id");
  if (!gone?.length) throw new Error("Couldn’t delete the message.");

  const paths = [m.attachment_path, ...(replies ?? []).map((r) => r.attachment_path)].filter(Boolean) as string[];
  if (paths.length) await createAdminClient().storage.from("attachments").remove(paths);
  if (m.author_id !== me.id) await audit(me.id, "message.delete", { type: "message", id });
  revalidatePath(`/community/${m.channel_id}`);
}
