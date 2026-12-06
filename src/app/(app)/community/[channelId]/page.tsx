import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { requireMe, isAdmin, can, type Me } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ActionForm } from "@/components/form";
import { Avatar, Button, Empty, Field, Notice, Tag, Textarea, cx } from "@/components/ui";
import { LocalTime } from "@/components/local-time";
import { ChannelSelect, Live, ScrollToEnd } from "@/components/community-client";
import { postMessage, toggleReaction, togglePin, deleteMessage } from "../actions";

export const metadata: Metadata = { title: "Community" };

type Channel = { id: string; name: string; kind: "general" | "announcements" | "resources" | "group"; group_id: string | null; archived: boolean };
type Msg = {
  id: string; body: string; created_at: string; author_id: string | null; parent_id: string | null; pinned: boolean;
  attachment_name: string | null; attachment_path: string | null;
  profiles: { display_name: string; username: string } | null;
};
type Reaction = { message_id: string; user_id: string; kind: string };

const SEL = "id, body, created_at, author_id, parent_id, pinned, attachment_name, attachment_path, profiles:author_id(display_name, username)";
const REACTIONS = [["agree", "Agree"], ["sharp", "Sharp"], ["question", "Question"]] as const;
const KIND_NOTE: Record<Channel["kind"], string> = {
  general: "Everyone can post",
  announcements: "Admins post · everyone can reply",
  resources: "Admins and content editors post · everyone can reply",
  group: "Private to group members",
};

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function ChannelPage({ params, searchParams }: PageProps<"/community/[channelId]">) {
  const { channelId } = await params;
  const sp = await searchParams;
  const thread = one(sp.thread);
  const q = one(sp.q).trim().slice(0, 100);

  const me = await requireMe();
  const admin = isAdmin(me);
  const db = await createClient();

  const [{ data: chans }, { data: mine }] = await Promise.all([
    db.from("channels").select("id, name, kind, group_id, archived").order("position").order("name"),
    db.from("group_members").select("group_id").eq("user_id", me.id),
  ]);
  const channels = (chans ?? []) as Channel[];
  const channel = channels.find((c) => c.id === channelId);
  if (!channel) notFound();

  const myGroups = new Set((mine ?? []).map((g) => g.group_id as string));
  const canPost = !channel.archived && (
    channel.kind === "general" ||
    (channel.kind === "announcements" && admin) ||
    (channel.kind === "resources" && can(me, ["content_editor"])) ||
    (channel.kind === "group" && (admin || (!!channel.group_id && myGroups.has(channel.group_id))))
  );
  const canReply = !channel.archived;

  const active = channels.filter((c) => !c.archived);
  const archived = channels.filter((c) => c.archived);

  return (
    <div className="grid gap-8 md:grid-cols-[13rem_1fr]">
      <ChannelSelect current={channelId} channels={channels.map((c) => ({ id: c.id, label: `# ${c.name}${c.archived ? " (archived)" : ""}` }))} />
      <ChannelNav active={active} archived={archived} current={channelId} />

      <section className="min-w-0" aria-labelledby="channel-title">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-4 border-b border-line pb-4">
          <div>
            <p className="label">{channel.archived ? "Archived · read only" : KIND_NOTE[channel.kind]}</p>
            <h1 id="channel-title" className="mt-1 text-2xl md:text-3xl"><span className="text-orange" aria-hidden># </span>{channel.name}</h1>
          </div>
          <form role="search" action={`/community/${channelId}`} className="flex w-full gap-2 sm:w-auto">
            <label htmlFor="q" className="sr-only">Search messages in all your channels</label>
            <input id="q" name="q" type="search" defaultValue={q} placeholder="Search messages" className="field sm:w-64" />
            <Button variant="secondary" small type="submit">Search</Button>
          </form>
        </header>

        {q ? (
          <SearchResults q={q} channelId={channelId} />
        ) : (
          <ChannelBody channel={channel} me={me} admin={admin} thread={thread} canPost={canPost} canReply={canReply} />
        )}
      </section>
      <Live channelId={channelId} />
    </div>
  );
}

function ChannelNav({ active, archived, current }: { active: Channel[]; archived: Channel[]; current: string }) {
  const link = (c: Channel) => (
    <li key={c.id}>
      <Link
        href={`/community/${c.id}`}
        aria-current={c.id === current ? "page" : undefined}
        className={cx("block border-l-2 px-3 py-1.5 transition-colors duration-150", c.id === current ? "border-orange text-orange" : "border-transparent text-muted hover:text-bone")}
      >
        # {c.name}
      </Link>
    </li>
  );
  const club = active.filter((c) => c.kind !== "group");
  const groups = active.filter((c) => c.kind === "group");
  return (
    <nav aria-label="Channels" className="hidden md:block">
      <p className="label mb-2 px-3">Club</p>
      <ul>{club.map(link)}</ul>
      <p className="label mb-2 mt-6 px-3">Your groups</p>
      {groups.length ? <ul>{groups.map(link)}</ul> : <p className="px-3 text-sm text-muted">You’re not in a group yet.</p>}
      {archived.length > 0 && (
        <details className="mt-6">
          <summary className="label cursor-pointer px-3 hover:text-bone">Archived ({archived.length})</summary>
          <ul className="mt-2">{archived.map(link)}</ul>
        </details>
      )}
    </nav>
  );
}

async function ChannelBody({ channel, me, admin, thread, canPost, canReply }: { channel: Channel; me: Me; admin: boolean; thread: string; canPost: boolean; canReply: boolean }) {
  const db = await createClient();
  const [{ data: recent }, { data: pinnedRows }, { data: parentRow }] = await Promise.all([
    db.from("messages").select(SEL).eq("channel_id", channel.id).is("parent_id", null).order("created_at", { ascending: false }).limit(50),
    db.from("messages").select("id, body").eq("channel_id", channel.id).eq("pinned", true).order("created_at", { ascending: false }).limit(5),
    thread ? db.from("messages").select(SEL).eq("id", thread).eq("channel_id", channel.id).is("parent_id", null).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const top = ((recent ?? []) as unknown as Msg[]).reverse();
  const parent = parentRow as unknown as Msg | null;
  const replies = parent ? (((await db.from("messages").select(SEL).eq("parent_id", parent.id).order("created_at")).data ?? []) as unknown as Msg[]) : [];

  const ids = [...top, ...replies, ...(parent ? [parent] : [])].map((m) => m.id);
  const [{ data: replyRows }, { data: reactRows }] = await Promise.all([
    top.length ? db.from("messages").select("parent_id").in("parent_id", top.map((m) => m.id)) : Promise.resolve({ data: [] }),
    ids.length ? db.from("reactions").select("message_id, user_id, kind").in("message_id", ids) : Promise.resolve({ data: [] }),
  ]);
  const replyCount = new Map<string, number>();
  (replyRows ?? []).forEach((r) => replyCount.set(r.parent_id as string, (replyCount.get(r.parent_id as string) ?? 0) + 1));
  const reactions = (reactRows ?? []) as Reaction[];
  const item = (m: Msg, inThread = false) => (
    <MessageItem key={m.id} m={m} me={me} admin={admin} channelId={channel.id} reactions={reactions} replies={inThread ? undefined : replyCount.get(m.id) ?? 0} canReply={canReply && !inThread} />
  );

  return (
    <div className={cx(parent && "xl:grid xl:grid-cols-[1fr_22rem] xl:gap-6")}>
      <div className={cx("min-w-0", parent && "hidden xl:block")}>
        {channel.archived && <div className="mb-4"><Notice tone="info">This channel’s group was deleted, so the channel is archived and read only.</Notice></div>}
        {pinnedRows && pinnedRows.length > 0 && (
          <section aria-label="Pinned messages" className="mb-4 border-l-2 border-orange bg-raise px-4 py-3">
            <p className="label text-bone">Pinned</p>
            <ul className="mt-1">
              {pinnedRows.map((p) => (
                <li key={p.id}><a href={`#m-${p.id}`} className="line-clamp-1 text-sm text-muted hover:text-bone">{p.body}</a></li>
              ))}
            </ul>
          </section>
        )}

        {top.length ? (
          <ScrollToEnd watch={`${top.length}:${top.at(-1)?.id}`} label={`Messages in #${channel.name}`} className="max-h-[60dvh] overflow-y-auto pr-2">
            <ol className="divide-y divide-line">{top.map((m) => item(m))}</ol>
          </ScrollToEnd>
        ) : (
          <Empty title="No messages yet">{canPost ? "Start the conversation." : "Nothing has been posted here yet."}</Empty>
        )}

        {canPost ? (
          <Composer channelId={channel.id} label={`Message #${channel.name}`} />
        ) : (
          !channel.archived && <p className="mt-6 border-t border-line pt-4 text-sm text-muted">Only {channel.kind === "announcements" ? "admins" : channel.kind === "resources" ? "admins and content editors" : "group members"} can start posts here. You can reply to any post.</p>
        )}
      </div>

      {parent && (
        <aside aria-labelledby="thread-title" className="min-w-0 xl:border-l xl:border-line xl:pl-6">
          <div className="mb-3 flex items-center justify-between gap-4">
            <h2 id="thread-title" className="label text-bone">Thread</h2>
            <Link href={`/community/${channel.id}`} scroll={false} className="label hover:text-bone">
              <span className="xl:hidden">Back to #{channel.name}</span><span className="hidden xl:inline">Close</span>
            </Link>
          </div>
          <ol className="divide-y divide-line">{item(parent, true)}</ol>
          <p className="label mt-4 border-t border-line pt-3">{replies.length} {replies.length === 1 ? "reply" : "replies"}</p>
          {replies.length > 0 && <ol className="divide-y divide-line pl-4">{replies.map((r) => item(r, true))}</ol>}
          {canReply && <Composer channelId={channel.id} parentId={parent.id} label="Reply in thread" />}
        </aside>
      )}
    </div>
  );
}

function Composer({ channelId, parentId, label }: { channelId: string; parentId?: string; label: string }) {
  const name = parentId ? "reply-body" : "body";
  return (
    <ActionForm action={postMessage} submit={parentId ? "Reply" : "Send"} quiet className="mt-6 flex flex-col gap-3 border-t border-line pt-4">
      <input type="hidden" name="channel_id" value={channelId} />
      {parentId && <input type="hidden" name="parent_id" value={parentId} />}
      <Field label={label} name={name} hint="Mention someone with @username. Files up to 25 MB.">
        <Textarea name="body" id={name} rows={3} maxLength={4000} aria-describedby={`${name}-hint`} placeholder="Write a message" />
      </Field>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${name}-file`} className="label">Attach a file (optional)</label>
        <input
          id={`${name}-file`}
          name="file"
          type="file"
          accept=".pdf,.docx,.xlsx,.pptx,.png,.jpg,.jpeg"
          className="text-sm text-muted file:mr-3 file:cursor-pointer file:border file:border-line file:bg-night file:px-3 file:py-1.5 file:font-display file:text-xs file:font-semibold file:uppercase file:tracking-[0.08em] file:text-bone hover:file:border-bone"
        />
      </div>
    </ActionForm>
  );
}

function Body({ text }: { text: string }) {
  return text.split(/(@[a-z0-9_.-]{3,32})/gi).map((part, i) => (i % 2 ? <strong key={i} className="font-semibold">{part}</strong> : part));
}

function MessageItem({ m, me, admin, channelId, reactions, replies, canReply }: { m: Msg; me: Me; admin: boolean; channelId: string; reactions: Reaction[]; replies?: number; canReply: boolean }) {
  const name = m.profiles?.display_name ?? (m.author_id ? "Former member" : "Floor desk");
  const mine = reactions.filter((r) => r.message_id === m.id);
  const small = "font-display text-[0.6875rem] font-semibold uppercase tracking-[0.08em]";
  return (
    <li id={`m-${m.id}`} className="flex scroll-mt-24 gap-3 py-4">
      <Avatar name={name} />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="font-semibold">{name}</span>
          {m.profiles && <span className="text-sm text-muted">@{m.profiles.username}</span>}
          <LocalTime iso={m.created_at} format="relative" className="text-sm text-muted" />
          {m.pinned && <Tag tone="orange">Pinned</Tag>}
        </p>
        <p className="mt-1 whitespace-pre-wrap break-words"><Body text={m.body} /></p>
        {m.attachment_path && (
          <a href={`/api/attachments/${m.id}`} className="mt-2 inline-flex max-w-full items-center gap-3 border border-line px-3 py-2 text-sm transition-colors duration-150 hover:border-bone">
            <span className="label text-bone">File</span>
            <span className="truncate">{m.attachment_name}</span>
          </a>
        )}

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {REACTIONS.map(([kind, label]) => {
            const count = mine.filter((r) => r.kind === kind).length;
            const pressed = mine.some((r) => r.kind === kind && r.user_id === me.id);
            return (
              <form key={kind} action={toggleReaction}>
                <input type="hidden" name="message_id" value={m.id} />
                <input type="hidden" name="channel_id" value={channelId} />
                <input type="hidden" name="kind" value={kind} />
                <button
                  aria-pressed={pressed}
                  aria-label={`${label}${count ? `, ${count}` : ""}${pressed ? ", you reacted" : ""}`}
                  className={cx("min-h-8 border px-2 py-0.5 transition-colors duration-150", small, pressed ? "border-orange text-orange" : "border-line text-muted hover:text-bone")}
                >
                  {label}{count > 0 && <span className="num ml-1.5">{count}</span>}
                </button>
              </form>
            );
          })}
          {replies !== undefined && (canReply || replies > 0) && (
            <Link href={`/community/${channelId}?thread=${m.id}`} scroll={false} className={cx("inline-flex min-h-8 items-center px-2 text-muted hover:text-bone", small)}>
              {replies ? `${replies} ${replies === 1 ? "reply" : "replies"}` : "Reply"}
            </Link>
          )}
          {(admin || m.author_id === me.id) && (
            <details className="group">
              <summary className={cx("inline-flex min-h-8 cursor-pointer list-none items-center px-2 text-muted hover:text-bone", small)}>More</summary>
              <div className="mt-2 flex flex-wrap gap-2">
                {admin && (
                  <form action={togglePin}>
                    <input type="hidden" name="message_id" value={m.id} />
                    <Button variant="secondary" small>{m.pinned ? "Unpin" : "Pin"}</Button>
                  </form>
                )}
                <form action={deleteMessage}>
                  <input type="hidden" name="message_id" value={m.id} />
                  <Button variant="danger" small>Delete message</Button>
                </form>
              </div>
            </details>
          )}
        </div>
      </div>
    </li>
  );
}

async function SearchResults({ q, channelId }: { q: string; channelId: string }) {
  const db = await createClient();
  const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const { data } = await db
    .from("messages")
    .select("id, body, created_at, channel_id, parent_id, profiles:author_id(display_name), channels(name)")
    .ilike("body", pattern)
    .order("created_at", { ascending: false })
    .limit(30);
  const rows = (data ?? []) as unknown as { id: string; body: string; created_at: string; channel_id: string; parent_id: string | null; profiles: { display_name: string } | null; channels: { name: string } | null }[];
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
        <p><span className="num">{rows.length}</span> {rows.length === 1 ? "result" : "results"} for “{q}” across your channels</p>
        <Link href={`/community/${channelId}`} className="label hover:text-bone">Clear search</Link>
      </div>
      {rows.length ? (
        <ol className="divide-y divide-line border-y border-line">
          {rows.map((r) => (
            <li key={r.id}>
              <Link href={`/community/${r.channel_id}${r.parent_id ? `?thread=${r.parent_id}` : ""}#m-${r.id}`} className="block py-3 hover:text-orange">
                <span className="label">#{r.channels?.name} · {r.profiles?.display_name ?? "Former member"} · <LocalTime iso={r.created_at} format="date" /></span>
                <span className="mt-1 line-clamp-2 block">{r.body}</span>
              </Link>
            </li>
          ))}
        </ol>
      ) : (
        <Empty title="No messages match">Try a shorter word or a name. Search covers only channels you can read.</Empty>
      )}
    </div>
  );
}
