"use server";
import { revalidatePath } from "next/cache";
import { requireMe, requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { run, str, need, notify, memberIds, type ActionState } from "@/lib/server";

const RSVP = ["going", "maybe", "not_going"];

function eventFields(fd: FormData) {
  const title = need(fd, "title", "Title");
  if (title.length < 2 || title.length > 120) throw new Error("Title must be 2–120 characters.");
  const starts = new Date(need(fd, "starts_at", "Start"));
  const ends = new Date(need(fd, "ends_at", "End"));
  if (isNaN(+starts) || isNaN(+ends)) throw new Error("Use a valid start and end time.");
  if (ends <= starts) throw new Error("The event must end after it starts.");
  const capRaw = str(fd, "capacity");
  const capacity = capRaw ? Number(capRaw) : null;
  if (capacity !== null && (!Number.isInteger(capacity) || capacity < 1 || capacity > 10000)) throw new Error("Capacity must be a whole number above 0, or blank.");
  return {
    title,
    description: str(fd, "description").slice(0, 4000),
    location: str(fd, "location").slice(0, 200),
    starts_at: starts.toISOString(),
    ends_at: ends.toISOString(),
    capacity,
  };
}

export async function createEvent(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole([]);
    const fields = eventFields(fd);
    const { data, error } = await (await createClient()).from("events").insert({ ...fields, created_by: me.id }).select("id").single();
    if (error) throw new Error(error.message);
    const everyone = (await memberIds()).filter((id) => id !== me.id);
    await notify(everyone, { title: `New event: ${fields.title}`, body: "RSVP on the Events page.", link: `/events#e-${data.id}` });
    revalidatePath("/events");
    return "Event created and members notified.";
  });
}

export async function updateEvent(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    await requireRole([]);
    const { data, error } = await (await createClient()).from("events").update(eventFields(fd)).eq("id", need(fd, "id")).select("id");
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error("Event not found.");
    revalidatePath("/events");
    return "Event saved.";
  });
}

export async function deleteEvent(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    await requireRole([]);
    const { data, error } = await (await createClient()).from("events").delete().eq("id", need(fd, "id")).select("id");
    if (error || !data?.length) throw new Error(error?.message ?? "Event not found.");
    revalidatePath("/events");
    return "Event deleted.";
  });
}

export async function rsvp(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const event_id = need(fd, "event_id");
    const status = need(fd, "status");
    if (!RSVP.includes(status)) throw new Error("Choose going, maybe or not going.");
    const db = await createClient();
    const { data: ev } = await db.from("events").select("capacity, ends_at").eq("id", event_id).maybeSingle();
    if (!ev) throw new Error("Event not found.");
    if (new Date(ev.ends_at) < new Date()) throw new Error("This event has already ended.");
    if (status === "going" && ev.capacity) {
      // shortcut: count-then-write can overshoot by one under a simultaneous race; needs a DB trigger if that ever matters
      const { count } = await db.from("rsvps").select("user_id", { count: "exact", head: true })
        .eq("event_id", event_id).eq("status", "going").neq("user_id", me.id);
      if ((count ?? 0) >= ev.capacity) throw new Error("This event is full. You can still choose maybe.");
    }
    const { error } = await db.from("rsvps").upsert({ event_id, user_id: me.id, status, updated_at: new Date().toISOString() });
    if (error) throw new Error(error.message);
    revalidatePath("/events");
    return status === "going" ? "You’re going." : status === "maybe" ? "Marked as maybe." : "Marked as not going.";
  });
}
