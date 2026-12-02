"use server";
import { revalidatePath } from "next/cache";
import { loginEmail, requireMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { audit, run, str, type ActionState } from "@/lib/server";

export async function updateProfile(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const display_name = str(fd, "display_name");
    const bio = str(fd, "bio");
    if (!display_name || display_name.length > 60) throw new Error("Display name must be 1–60 characters.");
    if (bio.length > 500) throw new Error("Bio must be 500 characters or fewer.");
    const db = await createClient(); // RLS + column grants: own row, display_name/bio only
    const { error } = await db.from("profiles").update({ display_name, bio }).eq("id", me.id);
    if (error) throw new Error("Couldn’t save your profile.");
    revalidatePath("/", "layout");
    return "Profile saved.";
  });
}

export async function changePassword(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const current = String(fd.get("current") ?? "");
    const next = String(fd.get("password") ?? "");
    if (next.length < 8) throw new Error("New password must be at least 8 characters.");
    if (next.length > 72) throw new Error("New password must be 72 characters or fewer.");
    if (next !== String(fd.get("confirm") ?? "")) throw new Error("New passwords don’t match.");
    if (next === current) throw new Error("New password must differ from the current one.");
    const db = await createClient();
    const { error: authError } = await db.auth.signInWithPassword({ email: loginEmail(me.username), password: current });
    if (authError) throw new Error("Current password is incorrect.");
    const { error } = await db.auth.updateUser({ password: next });
    if (error) throw new Error("Couldn’t change your password. Try a different one.");
    await audit(me.id, "password.change");
    return "Password changed.";
  });
}
