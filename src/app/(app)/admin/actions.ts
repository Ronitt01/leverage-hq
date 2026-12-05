"use server";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";
import { loginEmail, requireRole, type Role } from "@/lib/auth";
import { audit, need, run, str, type ActionState } from "@/lib/server";

const ROLES: Role[] = ["super_admin", "admin", "group_lead", "content_editor", "trading_moderator", "member"];
const USERNAME = /^[a-z0-9_.-]{3,32}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseRole(fd: FormData, actorRole: Role): Role {
  const role = str(fd, "role") as Role;
  if (!ROLES.includes(role)) throw new Error("Choose a valid role.");
  if ((role === "super_admin" || role === "admin") && actorRole !== "super_admin") throw new Error("Only a Super Admin can grant admin roles.");
  return role;
}
function parseEmail(fd: FormData) {
  const email = str(fd, "email").toLowerCase();
  if (email && !EMAIL.test(email)) throw new Error("That email address doesn’t look right.");
  return email || null;
}
function parsePassword(fd: FormData) {
  const pw = String(fd.get("password") ?? "");
  if (pw.length < 8) throw new Error("Passwords need at least 8 characters.");
  return pw;
}
const groupIds = (fd: FormData) => fd.getAll("groups").map(String).filter(Boolean);

async function guardAdminTarget(actorRole: Role, targetId: string) {
  const { data } = await createAdminClient().from("profiles").select("role").eq("id", targetId).single();
  if (!data) throw new Error("Member not found.");
  if ((data.role === "super_admin" || data.role === "admin") && actorRole !== "super_admin") throw new Error("Only a Super Admin can change another admin.");
  return data.role as Role;
}

async function superAdminCount() {
  const { count } = await createAdminClient().from("profiles").select("id", { count: "exact", head: true }).eq("role", "super_admin").eq("status", "active");
  return count ?? 0;
}

export async function createMember(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole();
    const username = need(fd, "username", "Member ID").toLowerCase();
    if (!USERNAME.test(username)) throw new Error("Member IDs use 3–32 lowercase letters, numbers, dots, dashes or underscores.");
    const display_name = need(fd, "display_name", "Name").slice(0, 60);
    const role = parseRole(fd, me.role);
    const email = parseEmail(fd);
    const password = parsePassword(fd);

    const db = createAdminClient();
    const { data: taken } = await db.from("profiles").select("id").eq("username", username).maybeSingle();
    if (taken) throw new Error(`The member ID “${username}” is taken.`);

    const { data, error } = await db.auth.admin.createUser({ email: loginEmail(username), password, email_confirm: true });
    if (error || !data.user) throw new Error(error?.message ?? "Could not create the account.");
    const { error: pErr } = await db.from("profiles").insert({ id: data.user.id, username, display_name, role, email });
    if (pErr) {
      await db.auth.admin.deleteUser(data.user.id); // don't leave a login without a profile
      throw new Error(pErr.message);
    }
    const groups = groupIds(fd);
    if (groups.length) await db.from("group_members").insert(groups.map((group_id) => ({ group_id, user_id: data.user.id })));
    await audit(me.id, "member.create", { type: "profile", id: data.user.id }, undefined, { username, role });
    revalidatePath("/admin/members");
    return `${display_name} can now sign in as “${username}”. Share the password privately.`;
  });
}

export type BulkState = { error?: string; created?: { name: string; username: string; password: string }[]; failed?: { line: string; reason: string }[] } | null;

const PW_CHARS = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no look-alikes (0/O, 1/l/I)
const newPassword = () => Array.from(crypto.getRandomValues(new Uint32Array(14)), (b) => PW_CHARS[b % PW_CHARS.length]).join("");
/** "Aarav Shah" -> "aarav.shah" */
function idFromName(name: string) {
  const id = name.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, ".").replace(/^\.+|\.+$/g, "").slice(0, 28).replace(/\.+$/, "");
  return id.length >= 3 ? id : `${id || "member"}.${id ? "member" : "1"}`.slice(0, 28);
}

/** One account per line: "Full name", optionally followed by a member ID and an email, comma or tab separated. */
export async function bulkCreateMembers(_: BulkState, fd: FormData): Promise<BulkState> {
  try {
    const me = await requireRole();
    const role = parseRole(fd, me.role);
    const groups = groupIds(fd);
    const lines = str(fd, "people").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return { error: "Add at least one name, one per line." };
    if (lines.length > 100) return { error: "Add up to 100 people at a time." };

    const db = createAdminClient();
    const { data: existing, error } = await db.from("profiles").select("username");
    if (error) throw error;
    const taken = new Set((existing ?? []).map((p) => p.username));
    const created: NonNullable<BulkState>["created"] = [];
    const failed: NonNullable<BulkState>["failed"] = [];

    for (const line of lines) {
      const [rawName, rawId = "", rawEmail = ""] = line.split(/\t|,/).map((s) => s.trim());
      const name = rawName.slice(0, 60);
      const email = rawEmail.toLowerCase() || null;
      if (!name) { failed.push({ line, reason: "No name." }); continue; }
      if (email && !EMAIL.test(email)) { failed.push({ line, reason: "That email address doesn’t look right." }); continue; }
      let username = rawId.toLowerCase();
      if (username) {
        // an ID the admin chose is used as given, never changed behind their back
        if (!USERNAME.test(username)) { failed.push({ line, reason: "Member IDs use 3–32 lowercase letters, numbers, dots, dashes or underscores." }); continue; }
        if (taken.has(username)) { failed.push({ line, reason: `The member ID “${username}” is taken.` }); continue; }
      } else {
        const base = idFromName(name);
        username = base;
        for (let n = 2; taken.has(username); n++) username = `${base}${n}`;
      }
      const password = newPassword();
      const { data, error: authErr } = await db.auth.admin.createUser({ email: loginEmail(username), password, email_confirm: true });
      if (authErr || !data.user) { failed.push({ line, reason: authErr?.message ?? "Could not create the account." }); continue; }
      const { error: pErr } = await db.from("profiles").insert({ id: data.user.id, username, display_name: name, role, email });
      if (pErr) {
        await db.auth.admin.deleteUser(data.user.id); // don't leave a login without a profile
        failed.push({ line, reason: pErr.message });
        continue;
      }
      if (groups.length) await db.from("group_members").insert(groups.map((group_id) => ({ group_id, user_id: data.user.id })));
      await audit(me.id, "member.create", { type: "profile", id: data.user.id }, undefined, { username, role, bulk: true });
      taken.add(username);
      created.push({ name, username, password });
    }
    revalidatePath("/admin/members");
    return { created, failed };
  } catch (e) {
    console.error("[action]", e);
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

export async function updateMember(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole();
    const id = need(fd, "id");
    const current = await guardAdminTarget(me.role, id);
    const role = parseRole(fd, me.role);
    if (current === "super_admin" && role !== "super_admin" && (await superAdminCount()) <= 1) throw new Error("Keep at least one Super Admin.");
    const db = createAdminClient();
    const { error } = await db.from("profiles").update({ display_name: need(fd, "display_name", "Name").slice(0, 60), email: parseEmail(fd), role }).eq("id", id);
    if (error) throw new Error(error.message);

    await db.from("group_members").delete().eq("user_id", id);
    const groups = groupIds(fd);
    if (groups.length) await db.from("group_members").insert(groups.map((group_id) => ({ group_id, user_id: id })));
    await audit(me.id, "member.update", { type: "profile", id }, undefined, { role, groups });
    revalidatePath("/admin/members");
    return "Member updated.";
  });
}

export async function changeRole(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole();
    const id = need(fd, "id");
    const current = await guardAdminTarget(me.role, id);
    const role = parseRole(fd, me.role);
    if (role === current) return "No change.";
    if (current === "super_admin" && (await superAdminCount()) <= 1) throw new Error("Keep at least one Super Admin.");
    const { error } = await createAdminClient().from("profiles").update({ role }).eq("id", id);
    if (error) throw new Error(error.message);
    await audit(me.id, "member.role", { type: "profile", id }, undefined, { from: current, to: role });
    revalidatePath("/admin/members");
    return "Role updated.";
  });
}

export async function resetPassword(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole();
    const id = need(fd, "id");
    await guardAdminTarget(me.role, id);
    const { error } = await createAdminClient().auth.admin.updateUserById(id, { password: parsePassword(fd) });
    if (error) throw new Error(error.message);
    await audit(me.id, "member.password_reset", { type: "profile", id });
    return "Password reset. Share it with the member privately.";
  });
}

export async function setMemberStatus(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole();
    const id = need(fd, "id");
    const status = str(fd, "status") === "deactivated" ? "deactivated" : "active";
    if (id === me.id) throw new Error("You can’t deactivate your own account.");
    const role = await guardAdminTarget(me.role, id);
    if (status === "deactivated" && role === "super_admin" && (await superAdminCount()) <= 1) throw new Error("Keep at least one Super Admin.");
    const db = createAdminClient();
    await db.from("profiles").update({ status }).eq("id", id);
    // the ban stops new sessions; RLS (is_active) already blocks data for any session still open
    await db.auth.admin.updateUserById(id, { ban_duration: status === "deactivated" ? "876000h" : "none" });
    await audit(me.id, `member.${status === "active" ? "reinstate" : "deactivate"}`, { type: "profile", id }, str(fd, "reason") || undefined);
    revalidatePath("/admin/members");
    return status === "active" ? "Member reinstated." : "Member deactivated and signed out.";
  });
}

// ------------------------------------------------------------ groups
export async function saveGroup(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole();
    const id = str(fd, "id");
    const name = need(fd, "name", "Group name");
    if (name.length < 2 || name.length > 40) throw new Error("Group names are 2–40 characters.");
    const row = { name, description: str(fd, "description").slice(0, 300), lead_id: str(fd, "lead_id") || null };
    const db = createAdminClient();
    const { data, error } = id
      ? await db.from("groups").update(row).eq("id", id).select("id").single()
      : await db.from("groups").insert(row).select("id").single();
    if (error) throw new Error(error.code === "23505" ? "A group with that name already exists." : error.message);
    if (row.lead_id) await db.from("group_members").upsert({ group_id: data.id, user_id: row.lead_id }, { onConflict: "group_id,user_id" });
    await audit(me.id, id ? "group.update" : "group.create", { type: "group", id: data.id }, undefined, { name });
    revalidatePath("/admin/groups");
    revalidatePath("/community", "layout");
    return id ? "Group saved." : `Group “${name}” created with its own channel.`;
  });
}

export async function deleteGroup(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole();
    const id = need(fd, "id");
    const db = createAdminClient();
    const { data: g } = await db.from("groups").select("name").eq("id", id).single();
    const { error } = await db.from("groups").delete().eq("id", id);
    if (error) throw new Error(error.message);
    await audit(me.id, "group.delete", { type: "group", id }, undefined, { name: g?.name });
    revalidatePath("/admin/groups");
    revalidatePath("/community", "layout");
    return "Group deleted. Its channel is archived and still visible to admins.";
  });
}

export async function setGroupMembers(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole();
    const id = need(fd, "id");
    const members = fd.getAll("members").map(String).filter(Boolean);
    const db = createAdminClient();
    await db.from("group_members").delete().eq("group_id", id);
    if (members.length) await db.from("group_members").insert(members.map((user_id) => ({ group_id: id, user_id })));
    await audit(me.id, "group.members", { type: "group", id }, undefined, { count: members.length });
    revalidatePath("/admin/groups");
    return `Members saved (${members.length}).`;
  });
}

