"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loginEmail } from "@/lib/auth";
import type { ActionState } from "@/lib/server";

export async function signIn(_: ActionState, fd: FormData): Promise<ActionState> {
  const username = String(fd.get("username") ?? "").trim().toLowerCase();
  const password = String(fd.get("password") ?? "");
  if (!username || !password) return { error: "Enter your member ID and password." };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email: loginEmail(username), password });
  if (error || !data.user) return { error: "That member ID and password don’t match. Ask an admin if you’re locked out." };

  const { data: profile } = await supabase.from("profiles").select("status").eq("id", data.user.id).maybeSingle();
  if (profile?.status !== "active") {
    await supabase.auth.signOut();
    return { error: "This account is deactivated. Contact a club admin." };
  }
  redirect("/");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
