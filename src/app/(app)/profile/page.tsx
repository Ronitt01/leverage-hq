import type { Metadata } from "next";
import { ROLE_LABEL, requireMe } from "@/lib/auth";
import { BADGE_LABEL } from "@/lib/format";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { ActionForm } from "@/components/form";
import { PhotoForm } from "./photo-form";
import { changePassword, updateProfile } from "./actions";
import { Field, Input, PageHeader, Panel, SectionTitle, Tag, Textarea } from "@/components/ui";
import { MemberCard } from "@/components/member-card";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  const me = await requireMe();
  const db = await createClient();
  const admin = createAdminClient(); // photo_path isn't granted to members; the photo bucket is private
  const [{ data: groups }, { data: badges }, { data: own }] = await Promise.all([
    db.from("group_members").select("groups(id, name)").eq("user_id", me.id),
    db.from("user_badges").select("badge, awarded_at").eq("user_id", me.id).order("awarded_at"),
    admin.from("profiles").select("photo_path").eq("id", me.id).single(),
  ]);
  const photo = own?.photo_path ? (await admin.storage.from("photos").createSignedUrl(own.photo_path, 3600)).data?.signedUrl : undefined;
  const groupNames = (groups ?? []).flatMap((g) => [g.groups ?? []].flat().map((x: { name: string }) => x.name)).sort();

  return (
    <div>
      <PageHeader eyebrow="Account" title="Profile" />
      <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
        <div className="flex flex-col gap-10">
          <section aria-labelledby="details-h">
            <SectionTitle id="details-h">Details</SectionTitle>
            <ActionForm action={updateProfile} submit="Save profile" reset={false} className="flex max-w-xl flex-col gap-4">
              <Field label="Display name" name="display_name">
                <Input id="display_name" name="display_name" required maxLength={60} defaultValue={me.display_name} autoComplete="name" />
              </Field>
              <Field label="Bio" name="bio" hint="Up to 500 characters. Visible to members.">
                <Textarea id="bio" name="bio" rows={4} maxLength={500} defaultValue={me.bio ?? ""} />
              </Field>
            </ActionForm>
          </section>

          <section aria-labelledby="password-h">
            <SectionTitle id="password-h">Password</SectionTitle>
            <ActionForm action={changePassword} submit="Change password" className="flex max-w-xl flex-col gap-4">
              <input type="text" name="username" value={me.username} autoComplete="username" readOnly hidden />
              <Field label="Current password" name="current">
                <Input id="current" name="current" type="password" required autoComplete="current-password" />
              </Field>
              <Field label="New password" name="password" hint="At least 8 characters.">
                <Input id="password" name="password" type="password" required minLength={8} maxLength={72} autoComplete="new-password" />
              </Field>
              <Field label="Confirm new password" name="confirm">
                <Input id="confirm" name="confirm" type="password" required minLength={8} maxLength={72} autoComplete="new-password" />
              </Field>
            </ActionForm>
          </section>
        </div>

        <div className="order-first flex h-fit flex-col gap-6 lg:order-none">
        <MemberCard name={me.display_name} role={ROLE_LABEL[me.role]} username={me.username} photo={photo} />
        <PhotoForm hasPhoto={!!own?.photo_path} />
        <Panel as="div" className="flex flex-col gap-6">
          <dl className="flex flex-col gap-4">
            <div>
              <dt className="label">Role</dt>
              <dd className="mt-1">{ROLE_LABEL[me.role]}</dd>
            </div>
            <div>
              <dt className="label">Groups</dt>
              <dd className="mt-2 flex flex-wrap gap-2">
                {groupNames.length ? groupNames.map((n) => <Tag key={n}>{n}</Tag>) : <span className="text-sm text-muted">Not in any group yet.</span>}
              </dd>
            </div>
            <div>
              <dt className="label">Badges</dt>
              <dd className="mt-2 flex flex-wrap gap-2">
                {badges?.length ? (
                  badges.map((b) => <Tag key={b.badge} tone="gold">{BADGE_LABEL[b.badge as keyof typeof BADGE_LABEL] ?? b.badge}</Tag>)
                ) : (
                  <span className="text-sm text-muted">No badges yet. Admins award them for Skill League work.</span>
                )}
              </dd>
            </div>
          </dl>
        </Panel>
        </div>
      </div>
    </div>
  );
}
