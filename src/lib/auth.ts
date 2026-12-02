import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type Role = "super_admin" | "admin" | "group_lead" | "content_editor" | "trading_moderator" | "member";
export type Me = { id: string; username: string; display_name: string; role: Role; bio: string };

export const ROLE_LABEL: Record<Role, string> = {
  super_admin: "Super Admin",
  admin: "Admin",
  group_lead: "Group Lead",
  content_editor: "Content Editor",
  trading_moderator: "Trading Moderator",
  member: "Member",
};

// Usernames are the sign-in ID. Supabase Auth needs an email, so each username maps to an
// internal address that is never mailed. Real emails live in profiles.email (notifications only).
export const LOGIN_DOMAIN = "members.leverage-hq.local";
export const loginEmail = (username: string) => `${username.trim().toLowerCase()}@${LOGIN_DOMAIN}`;

/** The signed-in, active member, or null. Cached per request. */
export const getMe = cache(async (): Promise<Me | null> => {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const uid = claims?.claims?.sub;
  if (!uid) return null;
  const { data } = await supabase
    .from("profiles")
    .select("id, username, display_name, role, bio, status")
    .eq("id", uid)
    .maybeSingle();
  if (!data || data.status !== "active") return null;
  return data as Me;
});

export async function requireMe(): Promise<Me> {
  const me = await getMe();
  if (!me) redirect("/login?reason=signed-out");
  return me;
}

export const isAdmin = (me: Me) => me.role === "super_admin" || me.role === "admin";
export const can = (me: Me, roles: Role[]) => isAdmin(me) || roles.includes(me.role);

/** For server actions: returns the member if they hold one of the roles (admins always pass). */
export async function requireRole(roles: Role[] = []): Promise<Me> {
  const me = await requireMe();
  if (!can(me, roles)) throw new Error("You do not have permission to do that.");
  return me;
}
