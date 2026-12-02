"use server";
import { revalidatePath } from "next/cache";
import { requireMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { run, str, type ActionState } from "@/lib/server";

export async function markRead(fd: FormData) {
  await requireMe();
  const db = await createClient(); // RLS: only the owner's rows match
  await db.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", str(fd, "id")).is("read_at", null);
  revalidatePath("/", "layout");
}

export async function markAllRead(): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const db = await createClient();
    const { error } = await db.from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", me.id).is("read_at", null);
    if (error) throw new Error("Couldn’t update notifications.");
    revalidatePath("/", "layout");
    return "All caught up.";
  });
}
