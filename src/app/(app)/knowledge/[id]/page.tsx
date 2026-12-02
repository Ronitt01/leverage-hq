import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMe, isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PageHeader, SectionTitle, Tag } from "@/components/ui";
import { ActionForm } from "@/components/form";
import { LocalTime } from "@/components/local-time";
import { deleteDocument, moveDocument, updateDocument } from "../actions";
import { DocFields } from "../doc-fields";

export default async function DocumentPage({ params }: PageProps<"/knowledge/[id]">) {
  const { id } = await params;
  const me = await requireMe();
  const db = await createClient();
  const { data: d } = await db
    .from("documents")
    .select("id, title, summary, category, tags, status, version, file_name, storage_path, owner_id, group_id, created_at, updated_at, owner:profiles(display_name), groups(name)")
    .eq("id", id)
    .maybeSingle();
  if (!d) notFound();

  const admin = isAdmin(me);
  const canEdit = admin || (d.owner_id === me.id && me.role === "content_editor" && ["draft", "review"].includes(d.status));
  const { data: groups } = canEdit ? await db.from("groups").select("id, name").order("name") : { data: [] };
  const owner = (d.owner as unknown as { display_name: string } | null)?.display_name;
  const group = (d.groups as unknown as { name: string } | null)?.name;

  const moves = [
    d.status === "draft" && { move: "submit", label: "Submit for review" },
    admin && d.status !== "published" && { move: "publish", label: "Publish" },
    d.status !== "draft" && (admin || d.status === "review") && { move: "draft", label: "Back to draft" },
    admin && d.status !== "archived" && { move: "archive", label: "Archive" },
  ].filter(Boolean) as { move: string; label: string }[];

  return (
    <div className="max-w-3xl">
      <Link href="/knowledge" className="label hover:text-bone">← Knowledge Hub</Link>
      <div className="mt-4">
        <PageHeader eyebrow={d.category} title={d.title} />
      </div>

      <div className="-mt-4 mb-8 flex flex-wrap items-center gap-2">
        {d.status !== "published" && <Tag tone={d.status === "review" ? "orange" : "default"}>{d.status}</Tag>}
        <Tag>{group ? `${group} group only` : "Whole club"}</Tag>
        {d.tags.map((t: string) => <Tag key={t}>#{t}</Tag>)}
      </div>

      {d.summary && <p className="mb-8 max-w-prose text-lg leading-relaxed">{d.summary}</p>}

      <dl className="mb-8 grid grid-cols-2 gap-px border border-line bg-line sm:grid-cols-4">
        {[
          ["Owner", owner],
          ["Updated", <LocalTime key="u" iso={d.updated_at} format="date" />],
          ["Version", <span key="v" className="num">v{d.version}</span>],
          ["File", d.file_name ?? "No file yet"],
        ].map(([k, v]) => (
          <div key={k as string} className="min-w-0 bg-night p-4">
            <dt className="label">{k}</dt>
            <dd className="mt-1 truncate">{v}</dd>
          </div>
        ))}
      </dl>

      {d.storage_path ? (
        // plain anchor: the route handler redirects to a short-lived signed URL
        <a
          href={`/api/documents/${d.id}`}
          className="chamfer chamfer-sm inline-flex min-h-11 items-center px-5 font-display text-sm font-semibold uppercase tracking-[0.08em] text-ink [--edge:var(--color-orange)] [--fill:var(--color-orange)] hover:[--edge:var(--color-bone)] hover:[--fill:var(--color-bone)]"
        >
          Download {d.file_name?.split(".").pop()?.toUpperCase()}
        </a>
      ) : (
        <p className="text-muted">No file attached yet.</p>
      )}

      {canEdit && (
        <section aria-labelledby="manage" className="mt-14">
          <SectionTitle id="manage">Manage</SectionTitle>
          {moves.length > 0 && (
            <div className="mb-8 flex flex-wrap items-start gap-3">
              {moves.map((m) => (
                <ActionForm key={m.move} action={moveDocument} submit={m.label} variant={m.move === "publish" ? "primary" : "secondary"} small className="flex flex-col gap-2">
                  <input type="hidden" name="id" value={d.id} />
                  <input type="hidden" name="move" value={m.move} />
                </ActionForm>
              ))}
            </div>
          )}

          <details className="border-y border-line py-4">
            <summary className="label cursor-pointer text-bone">Edit details or replace file</summary>
            <div className="mt-6">
              <ActionForm action={updateDocument} submit="Save changes" reset={false}>
                <input type="hidden" name="id" value={d.id} />
                <DocFields doc={d} groups={groups ?? []} />
              </ActionForm>
            </div>
          </details>

          {admin && (
            <div className="mt-8">
              <ActionForm action={deleteDocument} submit="Delete resource" variant="danger" small confirm={`Delete “${d.title}” and its file? This cannot be undone.`}>
                <input type="hidden" name="id" value={d.id} />
                <p className="text-sm text-muted">Deleting removes the resource and its file for everyone. Archive instead to keep a record.</p>
              </ActionForm>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

export async function generateMetadata({ params }: PageProps<"/knowledge/[id]">) {
  const { data } = await (await createClient()).from("documents").select("title").eq("id", (await params).id).maybeSingle();
  return { title: data?.title ?? "Resource" };
}
