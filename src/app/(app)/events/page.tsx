import { requireMe, isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Empty, PageHeader, SectionTitle, Tag } from "@/components/ui";
import { ActionForm } from "@/components/form";
import { LocalTime } from "@/components/local-time";
import { createEvent, deleteEvent, updateEvent } from "./actions";
import { EventFields } from "./event-fields";
import { RsvpButtons } from "./rsvp-buttons";

export const metadata = { title: "Events" };

const SELECT = "id, title, description, location, starts_at, ends_at, capacity, rsvps(status, user_id, profiles(display_name))";
type Rsvp = { status: string; user_id: string; profiles: { display_name: string } | null };

// shortcut: months are grouped in UTC on the server, so an event near midnight on the 1st can land in the neighbouring month; move grouping client-side if that confuses anyone
const monthKey = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

export default async function Events() {
  const me = await requireMe();
  const admin = isAdmin(me);
  const db = await createClient();
  const now = new Date().toISOString();
  const [{ data: upcoming, error }, { data: past, error: pastError }] = await Promise.all([
    db.from("events").select(SELECT).gte("ends_at", now).order("starts_at"),
    db.from("events").select(SELECT).lt("ends_at", now).order("starts_at", { ascending: false }).limit(20),
  ]);
  if (error || pastError) throw new Error((error ?? pastError)!.message);

  type Ev = (typeof upcoming)[number];

  const list = (events: Ev[], isPast: boolean) => {
    const months = new Map<string, Ev[]>();
    for (const e of events) months.set(monthKey(e.starts_at), [...(months.get(monthKey(e.starts_at)) ?? []), e]);
    return [...months].map(([month, evs]) => (
      <section key={month} aria-label={month} className="mb-8">
        <h3 className="label mb-3 border-b border-line pb-2 text-bone">{month}</h3>
        <ul className="flex flex-col gap-4">
          {evs.map((e) => {
            const rsvps = (e.rsvps ?? []) as unknown as Rsvp[];
            const by = (s: string) => rsvps.filter((r) => r.status === s);
            const going = by("going").length;
            const full = !!e.capacity && going >= e.capacity;
            const mine = rsvps.find((r) => r.user_id === me.id)?.status ?? null;
            return (
              <li key={e.id} id={`e-${e.id}`} className="chamfer grid gap-4 p-5 md:grid-cols-[9rem_1fr] md:p-6">
                <div className="flex gap-3 md:flex-col md:gap-1">
                  <LocalTime iso={e.starts_at} format="date" className="font-display text-lg font-semibold" />
                  <span className="num text-sm text-muted"><LocalTime iso={e.starts_at} format="time" />–<LocalTime iso={e.ends_at} format="time" /></span>
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <h4 className="text-xl">{e.title}</h4>
                    {full && !isPast && <Tag tone="red">Full</Tag>}
                  </div>
                  {e.location && <p className="mt-1 text-sm text-muted">{e.location}</p>}
                  {e.description && <p className="mt-3 max-w-prose whitespace-pre-line">{e.description}</p>}

                  <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-1 text-sm">
                    <div className="flex gap-2"><dt className="label">Going</dt><dd className="num text-bone">{going}{e.capacity ? <span className="text-muted"> / {e.capacity}</span> : null}</dd></div>
                    <div className="flex gap-2"><dt className="label">Maybe</dt><dd className="num text-bone">{by("maybe").length}</dd></div>
                    <div className="flex gap-2"><dt className="label">Not going</dt><dd className="num text-bone">{by("not_going").length}</dd></div>
                  </dl>

                  <div className="mt-4">
                    {isPast ? (
                      <p className="text-sm text-muted">{mine === "going" ? "You went." : "This event has ended."}</p>
                    ) : (
                      <RsvpButtons eventId={e.id} current={mine} full={full} title={e.title} />
                    )}
                  </div>

                  {admin && (
                    <div className="mt-4 flex flex-col gap-3 border-t border-line pt-4">
                      <details>
                        <summary className="label cursor-pointer hover:text-bone">Attendees (<span className="num">{rsvps.length}</span>)</summary>
                        {rsvps.length ? (
                          <ul className="mt-3 grid gap-1 text-sm sm:grid-cols-2">
                            {rsvps.map((r) => (
                              <li key={r.user_id} className="flex justify-between gap-3 border-b border-line py-1">
                                <span className="truncate">{r.profiles?.display_name ?? "Former member"}</span>
                                <span className="text-muted">{r.status === "not_going" ? "Not going" : r.status === "going" ? "Going" : "Maybe"}</span>
                              </li>
                            ))}
                          </ul>
                        ) : <p className="mt-3 text-sm text-muted">No responses yet.</p>}
                        {/* plain <a>: a route handler, not a page */}
                        <a href={`/api/events/${e.id}/attendees`} className="label mt-3 inline-block text-orange underline-offset-4 hover:underline">Download CSV</a>
                      </details>
                      <details>
                        <summary className="label cursor-pointer hover:text-bone">Edit event</summary>
                        <div className="mt-4 flex max-w-2xl flex-col gap-4">
                          <ActionForm action={updateEvent} submit="Save event" reset={false}>
                            <input type="hidden" name="id" value={e.id} />
                            <EventFields uid={e.id} ev={e} />
                          </ActionForm>
                          <ActionForm action={deleteEvent} submit="Delete event" variant="danger" small confirm={`Delete “${e.title}” and all its RSVPs?`}>
                            <input type="hidden" name="id" value={e.id} />
                          </ActionForm>
                        </div>
                      </details>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    ));
  };

  return (
    <div>
      <PageHeader eyebrow="Events" title="What’s on" />

      {admin && (
        <details className="mb-10 border-y border-line py-4">
          <summary className="label cursor-pointer text-bone">New event</summary>
          <div className="mt-6 max-w-2xl">
            <ActionForm action={createEvent} submit="Create and notify members">
              <EventFields uid="new" />
            </ActionForm>
          </div>
        </details>
      )}

      <SectionTitle>Upcoming</SectionTitle>
      {upcoming.length ? list(upcoming, false) : (
        <div className="mb-10"><Empty title="Nothing scheduled">{admin ? "Create an event above; every active member gets a notification." : "New events show up here, and you’ll get a notification."}</Empty></div>
      )}

      {past.length > 0 && (
        <div className="mt-12">
          <SectionTitle>Past</SectionTitle>
          {list(past, true)}
        </div>
      )}
    </div>
  );
}
