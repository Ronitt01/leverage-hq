"use server";
import { revalidatePath } from "next/cache";
import { loginEmail, requireMe } from "@/lib/auth";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { audit, run, str, type ActionState } from "@/lib/server";

const PHOTO_MAX = 1024 * 1024; // the browser sends a 512 px JPEG, usually under 100 KB

/** Sets the member's card photo. The browser has already cropped it square and re-encoded it as JPEG. */
export async function uploadPhoto(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const file = fd.get("photo");
    if (!(file instanceof File) || !file.size) throw new Error("Choose a photo first.");
    if (file.size > PHOTO_MAX) throw new Error("That photo is too large. Try a smaller one.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw new Error("That file isn’t a photo we can use. Try a JPEG, PNG or WebP.");

    const admin = createAdminClient();
    const path = `${me.id}/${Date.now()}.jpg`; // a new name each time, so no cache keeps showing the old photo
    const up = await admin.storage.from("photos").upload(path, bytes, { contentType: "image/jpeg" });
    if (up.error) throw new Error("Couldn’t upload the photo. Try again.");
    const { data: old } = await admin.from("profiles").select("photo_path").eq("id", me.id).single();
    const { error } = await admin.from("profiles").update({ photo_path: path }).eq("id", me.id);
    if (error) {
      await admin.storage.from("photos").remove([path]);
      throw new Error("Couldn’t save the photo. Try again.");
    }
    if (old?.photo_path) await admin.storage.from("photos").remove([old.photo_path]);
    revalidatePath("/profile");
    return "Photo updated.";
  });
}

export async function removePhoto(): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const admin = createAdminClient();
    const { data } = await admin.from("profiles").select("photo_path").eq("id", me.id).single();
    if (!data?.photo_path) return "No photo to remove.";
    const { error } = await admin.from("profiles").update({ photo_path: null }).eq("id", me.id);
    if (error) throw new Error("Couldn’t remove the photo. Try again.");
    await admin.storage.from("photos").remove([data.photo_path]);
    revalidatePath("/profile");
    return "Photo removed.";
  });
}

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
