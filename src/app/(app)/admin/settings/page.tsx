import { notFound } from "next/navigation";
import { requireMe, isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Field, Notice, SectionTitle, Textarea } from "@/components/ui";
import { ActionForm } from "@/components/form";
import { saveSettings } from "../actions";

export const metadata = { title: "Settings · Admin" };

export default async function Settings() {
  if (!isAdmin(await requireMe())) notFound();
  const { data } = await (await createClient()).from("app_settings").select("key, value");
  const get = (k: string) => data?.find((r) => r.key === k)?.value;
  const trading = get("trading_enabled") === true;
  const blocklist = (get("stock_blocklist") as string[] | undefined) ?? [];

  return (
    <div className="max-w-2xl">
      <SectionTitle>Trading Lab</SectionTitle>
      <div className="mb-6">
        <Notice tone="info">Keep the Trading Lab closed until Alpaca has approved the Connect application and answered the data-use questions in writing. Admins can always open it to demo.</Notice>
      </div>
      <ActionForm action={saveSettings} submit="Save settings" reset={false}>
        <label className="flex items-start gap-3 border border-line p-4">
          <input type="checkbox" name="trading_enabled" defaultChecked={trading} className="mt-1 size-5 accent-orange" />
          <span>
            <span className="block font-display font-semibold uppercase tracking-[0.08em]">Open the Trading Lab to members</span>
            <span className="text-sm text-muted">Currently {trading ? "open" : "closed"}. When closed, members see a “coming soon” page.</span>
          </span>
        </label>
        <Field label="Blocked symbols" name="stock_blocklist" hint="One symbol per line or comma-separated. Use it for ETFs or funds that slip past the automatic checks.">
          <Textarea name="stock_blocklist" defaultValue={blocklist.join("\n")} rows={5} className="num uppercase" spellCheck={false} />
        </Field>
      </ActionForm>
    </div>
  );
}
