"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireMe, isAdmin, can, type Me } from "@/lib/auth";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import { run, str, need, audit, notify, memberIds, type ActionState } from "@/lib/server";
import { CATEGORIES } from "./categories";

const MAX_BYTES = 25 * 1024 * 1024;
const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
};

/** Validates an uploaded file; returns null when no file was chosen. */
function readFile(fd: FormData) {
  const f = fd.get("file");
  if (!(f instanceof File) || f.size === 0) return null;
  const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
  if (!TYPES[ext]) throw new Error("File must be PDF, DOCX, XLSX, PPTX, PNG or JPG.");
  if (f.size > MAX_BYTES) throw new Error("File is larger than 25 MB.");
  return { file: f, ext, name: f.name.replace(/[^\w.-]+/g, "_").slice(-100) };
}

async function upload(docId: string, version: number, f: NonNullable<ReturnType<typeof readFile>>) {
  const path = `${docId}/v${version}-${f.name}`;
  const { error } = await createAdminClient().storage.from("documents")
    .upload(path, await f.file.arrayBuffer(), { contentType: TYPES[f.ext], upsert: true });
  if (error) throw new Error(`Upload failed: ${error.message}`);
  return path;
}

function fields(fd: FormData) {
  const category = need(fd, "category", "Category");
  if (!CATEGORIES.includes(category as (typeof CATEGORIES)[number])) throw new Error("Choose a category from the list.");
  const title = need(fd, "title", "Title");
  if (title.length < 2 || title.length > 120) throw new Error("Title must be 2–120 characters.");
  const tags = str(fd, "tags").split(",").map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 10);
  return { title, summary: str(fd, "summary").slice(0, 2000), category, tags, group_id: str(fd, "group_id") || null };
}

async function announce(me: Me, doc: { id: string; title: string; group_id: string | null }) {
  const ids = (await memberIds(doc.group_id)).filter((id) => id !== me.id);
  await notify(ids, { title: `New in the Knowledge Hub: ${doc.title}`, body: "A resource was just published.", link: `/knowledge/${doc.id}` });
}

export async function createDocument(_: ActionState, fd: FormData): Promise<ActionState> {
  let id = "";
  const res = await run(async () => {
    const me = await requireMe();
    if (!can(me, ["content_editor"])) throw new Error("Only admins and content editors can add resources.");
    const status = str(fd, "status") || "draft";
    if (!["draft", "review", "published"].includes(status) || (status === "published" && !isAdmin(me)))
      throw new Error("Only admins can publish.");
    const file = readFile(fd);
    const db = await createClient();
    const { data, error } = await db.from("documents").insert({ ...fields(fd), owner_id: me.id, status }).select("id, title, group_id").single();
    if (error) throw new Error(error.message);
    id = data.id;
    if (file) {
      const path = await upload(id, 1, file);
      await createAdminClient().from("documents").update({ storage_path: path, file_name: file.file.name }).eq("id", id);
    }
    if (status === "published") {
      await audit(me.id, "document.publish", { type: "document", id });
      await announce(me, data);
    }
    revalidatePath("/knowledge");
  });
  if (res?.error) return res;
  redirect(`/knowledge/${id}`);
}

/** Loads a document the member can see and works out whether they may edit it (mirrors the RLS update policy). */
async function editable(id: string) {
  const me = await requireMe();
  const db = await createClient();
  const { data: doc } = await db.from("documents").select("id, title, owner_id, status, version, storage_path, group_id").eq("id", id).maybeSingle();
  if (!doc) throw new Error("Resource not found.");
  const ok = isAdmin(me) || (doc.owner_id === me.id && me.role === "content_editor" && ["draft", "review"].includes(doc.status));
  if (!ok) throw new Error("You can’t edit this resource.");
  return { me, db, doc };
}

export async function updateDocument(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { db, doc } = await editable(need(fd, "id"));
    const file = readFile(fd);
    const patch: Record<string, unknown> = { ...fields(fd), updated_at: new Date().toISOString() };
    let newPath: string | null = null;
    if (file) {
      newPath = await upload(doc.id, doc.version + 1, file);
      Object.assign(patch, { storage_path: newPath, file_name: file.file.name, version: doc.version + 1 });
    }
    const { data, error } = await db.from("documents").update(patch).eq("id", doc.id).select("id");
    if (error || !data?.length) {
      if (newPath) await createAdminClient().storage.from("documents").remove([newPath]);
      throw new Error(error?.message ?? "You can’t edit this resource.");
    }
    if (newPath && doc.storage_path) await createAdminClient().storage.from("documents").remove([doc.storage_path]);
    revalidatePath(`/knowledge/${doc.id}`);
    revalidatePath("/knowledge");
    return file ? `Saved as version ${doc.version + 1}.` : "Saved.";
  });
}

const MOVES: Record<string, { to: string; admin: boolean; label: string }> = {
  submit: { to: "review", admin: false, label: "Submitted for review." },
  draft: { to: "draft", admin: false, label: "Moved back to draft." },
  publish: { to: "published", admin: true, label: "Published." },
  archive: { to: "archived", admin: true, label: "Archived." },
};

export async function moveDocument(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const move = MOVES[str(fd, "move")];
    if (!move) throw new Error("Unknown action.");
    const { me, db, doc } = await editable(need(fd, "id"));
    if (move.admin && !isAdmin(me)) throw new Error("Only admins can publish or archive.");
    const { data, error } = await db.from("documents").update({ status: move.to, updated_at: new Date().toISOString() }).eq("id", doc.id).select("id");
    if (error || !data?.length) throw new Error(error?.message ?? "You can’t change this resource.");
    if (move.admin || move.to === "draft") await audit(me.id, `document.${move.to}`, { type: "document", id: doc.id });
    if (move.to === "published" && doc.status !== "published") await announce(me, doc);
    revalidatePath(`/knowledge/${doc.id}`);
    revalidatePath("/knowledge");
    return move.label;
  });
}

export async function deleteDocument(_: ActionState, fd: FormData): Promise<ActionState> {
  const res = await run(async () => {
    const me = await requireMe();
    if (!isAdmin(me)) throw new Error("Only admins can delete resources.");
    const db = await createClient();
    const { data, error } = await db.from("documents").delete().eq("id", need(fd, "id")).select("id, title, storage_path");
    if (error || !data?.length) throw new Error(error?.message ?? "Resource not found.");
    if (data[0].storage_path) await createAdminClient().storage.from("documents").remove([data[0].storage_path]);
    await audit(me.id, "document.delete", { type: "document", id: data[0].id }, undefined, { title: data[0].title });
    revalidatePath("/knowledge");
  });
  if (res?.error) return res;
  redirect("/knowledge");
}
