import Link from "next/link";
import type { Metadata } from "next";
import { requireMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ActionForm } from "@/components/form";
import { Button, Empty, PageHeader, Tag, cx } from "@/components/ui";
import { LocalTime } from "@/components/local-time";
import { markAllRead, markRead } from "./actions";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const me = await requireMe();
  const db = await createClient();
  const { data } = await db
    .from("notifications")
    .select("id, title, body, link, read_at, created_at")
    .eq("user_id", me.id)
    .order("created_at", { ascending: false })
    .limit(100);
  const rows = data ?? [];
  const unread = rows.filter((n) => !n.read_at).length;

  return (
    <div>
      <PageHeader eyebrow={unread ? `${unread} unread` : "Inbox"} title="Notifications">
        {unread > 0 && <ActionForm action={markAllRead} submit="Mark all read" variant="secondary" small quiet className="flex" />}
      </PageHeader>

      {rows.length ? (
        <ol className="divide-y divide-line border-y border-line">
          {rows.map((n) => (
            <li key={n.id} className={cx("flex flex-col gap-3 border-l-2 py-4 pl-4 sm:flex-row sm:items-start sm:justify-between", n.read_at ? "border-transparent" : "border-orange")}>
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2">
                  {!n.read_at && <Tag tone="orange">New</Tag>}
                  <span className={cx(n.read_at ? "text-muted" : "font-semibold")}>{n.title}</span>
                </p>
                {n.body && <p className="mt-1 line-clamp-2 break-words text-sm text-muted">{n.body}</p>}
                <LocalTime iso={n.created_at} format="relative" className="label mt-1 block" />
              </div>
              <div className="flex shrink-0 gap-2">
                {n.link && (
                  <Link href={`/notifications/${n.id}/open`} prefetch={false} className="label inline-flex min-h-9 items-center border border-line px-3 text-bone hover:border-bone">
                    Open
                  </Link>
                )}
                {!n.read_at && (
                  <form action={markRead}>
                    <input type="hidden" name="id" value={n.id} />
                    <Button variant="ghost" small>Mark read</Button>
                  </form>
                )}
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <Empty title="No notifications yet">Announcements, mentions, task assignments and new events will show up here and in your email.</Empty>
      )}
    </div>
  );
}
