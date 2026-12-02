import Link from "next/link";
import { requireMe, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ButtonLink, Button, Empty, Field, Input, PageHeader, Select, Tag } from "@/components/ui";
import { LocalTime } from "@/components/local-time";
import { CATEGORIES } from "./categories";

export const metadata = { title: "Knowledge Hub" };

const STATUSES = ["draft", "review", "published", "archived"] as const;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function Knowledge({ searchParams }: PageProps<"/knowledge">) {
  const me = await requireMe();
  const staff = can(me, ["content_editor"]);
  const sp = await searchParams;
  const q = one(sp.q).replace(/[^\w\s-]/g, " ").trim().slice(0, 60); // keep PostgREST filter syntax safe
  const category = CATEGORIES.find((c) => c === one(sp.category)) ?? "";
  const status = STATUSES.find((s) => s === one(sp.status)) ?? "";

  const db = await createClient();
  let query = db
    .from("documents")
    .select("id, title, summary, category, tags, status, version, updated_at, owner:profiles(display_name), groups(name)")
    .order("updated_at", { ascending: false })
    .limit(100);
  query = status ? query.eq("status", status) : query.neq("status", "archived");
  if (category) query = query.eq("category", category);
  if (q) query = query.or([`title.ilike.%${q}%`, `summary.ilike.%${q}%`, ...(q.includes(" ") ? [] : [`tags.cs.{${q.toLowerCase()}}`])].join(","));
  const { data: docs, error } = await query;
  if (error) throw new Error(error.message);
  const filtered = !!(q || category || status);

  return (
    <div>
      <PageHeader eyebrow="Knowledge Hub" title="Club library">
        {staff && <ButtonLink href="/knowledge/new">Add resource</ButtonLink>}
      </PageHeader>

      <form role="search" className="mb-8 grid gap-4 border-b border-line pb-6 md:grid-cols-[2fr_1fr_auto] md:items-end" action="/knowledge">
        <Field label="Search" name="q">
          <Input name="q" type="search" defaultValue={q} placeholder="Title, summary or tag" />
        </Field>
        <div className={staff ? "grid grid-cols-2 gap-4" : ""}>
          <Field label="Category" name="category">
            <Select name="category" defaultValue={category}>
              <option value="">All categories</option>
              {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </Select>
          </Field>
          {staff && (
            <Field label="Status" name="status">
              <Select name="status" defaultValue={status}>
                <option value="">Active</option>
                {STATUSES.map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
              </Select>
            </Field>
          )}
        </div>
        <div className="flex items-center gap-4">
          <Button type="submit" variant="secondary">Filter</Button>
          {filtered && <Link href="/knowledge" className="label hover:text-bone">Clear</Link>}
        </div>
      </form>

      <p className="label mb-3" aria-live="polite"><span className="num text-bone">{docs.length}</span> {docs.length === 1 ? "resource" : "resources"}</p>

      {docs.length ? (
        <ul className="divide-y divide-line border-y border-line">
          {docs.map((d) => {
            const owner = (d.owner as unknown as { display_name: string } | null)?.display_name;
            const group = (d.groups as unknown as { name: string } | null)?.name;
            return (
              <li key={d.id}>
                <Link href={`/knowledge/${d.id}`} className="group grid gap-2 py-4 md:grid-cols-[1fr_14rem] md:gap-6">
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-lg font-semibold group-hover:text-orange">{d.title}</span>
                      {d.status !== "published" && <Tag tone={d.status === "review" ? "orange" : "default"}>{d.status}</Tag>}
                      {group && <Tag>{group} only</Tag>}
                    </span>
                    {d.summary && <span className="mt-1 line-clamp-2 block text-muted">{d.summary}</span>}
                    {d.tags.length > 0 && <span className="mt-2 block text-sm text-muted">{d.tags.map((t: string) => `#${t}`).join("  ")}</span>}
                  </span>
                  <span className="flex flex-wrap gap-x-4 gap-y-1 text-sm md:flex-col md:items-end md:text-right">
                    <span className="label text-bone">{d.category}</span>
                    <span className="text-muted">{owner} · <LocalTime iso={d.updated_at} format="date" /></span>
                    <span className="num text-muted">v{d.version}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : filtered ? (
        <Empty title="No resources match" action={<ButtonLink href="/knowledge" variant="secondary" small>Clear filters</ButtonLink>}>
          Try a shorter search or a different category.
        </Empty>
      ) : (
        <Empty title="Nothing in the library yet" action={staff ? <ButtonLink href="/knowledge/new" small>Add the first resource</ButtonLink> : undefined}>
          Notes, models, research reports and presentations published by the club appear here.
        </Empty>
      )}
    </div>
  );
}
