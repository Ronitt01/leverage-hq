import { isAdmin, requireMe } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { ActionForm } from "@/components/form";
import { Empty, Field, Input, SectionTitle, Select, Tag, cx } from "@/components/ui";
import { getInstruments, getNow } from "@/lib/market/data";
import { latestSeason, picks, standings } from "@/lib/market/tycoon";
import { signed } from "@/lib/market/format";
import { GAMES_OPEN } from "@/lib/market/games-pure";
import { ComingSoon } from "../coming-soon";
import { createSeason, pickSector } from "../games-actions";

export const metadata = { title: "Tycoon · Market" };

export default async function Tycoon() {
  const me = await requireMe();
  if (!GAMES_OPEN) return <ComingSoon name="Tycoon" />;
  const admin = createAdminClient();
  const [season, { now }, insts, groups, people] = await Promise.all([
    latestSeason(), getNow(), getInstruments(),
    admin.from("groups").select("id, name, group_members(user_id)").order("name"),
    admin.from("profiles").select("id, display_name").eq("status", "active"),
  ]);
  const name = new Map((people.data ?? []).map((p) => [p.id as string, p.display_name as string]));
  const sectors = [...new Set(insts.map((i) => i.sector))].sort();
  const count = (s: string) => insts.filter((i) => i.sector === s).length;
  const taken = season ? await picks(season.id) : [];
  const sectorOf = new Map(taken.map((p) => [p.group_id as string, p.sector as string]));
  const open = !!season && now.completed < season.start_day;
  const ended = !!season && now.completed >= season.end_day;
  const myGroups = (groups.data ?? []).filter((g) => g.group_members.some((m) => m.user_id === me.id));
  const members = new Map((groups.data ?? []).filter((g) => sectorOf.has(g.id)).map((g) => [g.id, g.group_members.map((m) => m.user_id).filter((id) => name.has(id))]));
  const { end, pnl } = season ? await standings(season, members, sectorOf) : { end: 0, pnl: new Map<string, number>() };

  // groups: average over every active member; anyone who didn't trade the sector counts as 0, so size gives no edge
  const table = [...members].map(([id, ids]) => ({
    id, name: (groups.data ?? []).find((g) => g.id === id)!.name, sector: sectorOf.get(id)!, size: ids.length,
    avg: ids.length ? ids.reduce((s, u) => s + (pnl.get(u) ?? 0), 0) / ids.length : 0,
    best: ids.filter((u) => pnl.has(u)).sort((a, b) => pnl.get(b)! - pnl.get(a)!)[0],
    mine: ids.includes(me.id),
  })).sort((a, b) => b.avg - a.avg);

  return (
    <div className="flex flex-col gap-12">
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div className="flex max-w-3xl flex-col gap-2">
          <h1 className="text-2xl md:text-3xl">{season ? season.name : "Tycoon"}</h1>
          <p className="text-muted">
            Each group claims one sector before the season starts, first come. During the season your group scores its members’
            average profit on that sector’s stocks, delivery and intraday. Everyone in the group counts, so get the whole group trading.
          </p>
        </div>
        {season && (
          <p className="flex flex-col">
            <span className="label">{open ? "Starts" : ended ? "Finished" : "Running"}</span>
            <span className="num font-display text-2xl font-bold">Day {season.start_day}–{season.end_day}</span>
            {!open && !ended && <span className="text-sm text-muted">Scored up to Day {end}</span>}
          </p>
        )}
      </header>

      {!season ? (
        <Empty title="No season yet">An admin starts a season here. Groups then pick their sectors before it begins.</Empty>
      ) : (
        <div className="grid gap-10 lg:grid-cols-[2fr_1fr] [&>*]:min-w-0">
          <section aria-labelledby="table">
            <SectionTitle id="table">{open ? "Claimed sectors" : "Standings"}</SectionTitle>
            {table.length ? (
              <ol className="divide-y divide-line border-y border-line">
                {table.map((t, i) => (
                  <li key={t.id} className={cx("grid grid-cols-[2.5rem_1fr_auto] items-center gap-3 py-3", t.mine && "bg-raise")}>
                    <span className={cx("num text-center text-xl font-bold", !open && i < 3 ? "text-orange" : "text-muted")}>{open ? "·" : i + 1}</span>
                    <span className="min-w-0">
                      <span className="block truncate">{t.name}{t.mine && <span className="text-muted"> (your group)</span>}</span>
                      <span className="flex flex-wrap items-center gap-2 text-sm text-muted">
                        <Tag>{t.sector}</Tag>
                        {!open && t.best && <span>Top trader {name.get(t.best)} {signed(pnl.get(t.best)!)}</span>}
                      </span>
                    </span>
                    <span className="text-right">
                      {open ? <span className="text-sm text-muted">{t.size} member{t.size === 1 ? "" : "s"}</span> : (
                        <>
                          <span className={cx("num block text-lg", t.avg < 0 && "text-red")}>{signed(Math.round(t.avg))}</span>
                          <span className="text-sm text-muted">avg of {t.size}</span>
                        </>
                      )}
                    </span>
                  </li>
                ))}
              </ol>
            ) : <Empty title="No sector claimed yet">{open ? "Be first: pick your group’s sector." : "No group picked a sector for this season."}</Empty>}
          </section>

          <section aria-labelledby="pick">
            <SectionTitle id="pick">Your group</SectionTitle>
            {!myGroups.length ? (
              <p className="text-muted">You’re not in a group yet. Ask an admin to add you to one.</p>
            ) : (
              <ul className="flex flex-col gap-6">
                {myGroups.map((g) => {
                  const mine = sectorOf.get(g.id);
                  const free = sectors.filter((s) => !taken.some((p) => p.sector === s));
                  return (
                    <li key={g.id} className="flex flex-col gap-3">
                      <span className="font-semibold">{g.name}</span>
                      {mine ? (
                        <p className="text-sm">Plays <span className="text-orange">{mine}</span>{taken.find((p) => p.group_id === g.id)?.picked_by && <span className="text-muted">, picked by {name.get(taken.find((p) => p.group_id === g.id)!.picked_by!) ?? "a former member"}</span>}.</p>
                      ) : open ? (
                        <ActionForm action={pickSector} submit="Claim sector" confirm="Claim this sector for your whole group? It can’t be changed." className="flex flex-col gap-3">
                          <input type="hidden" name="group_id" value={g.id} />
                          <Field label="Sector" name={`sector-${g.id}`}>
                            <Select name="sector" id={`sector-${g.id}`} required defaultValue="">
                              <option value="" disabled>Choose a sector</option>
                              {free.map((s) => <option key={s} value={s}>{s} ({count(s)} stocks)</option>)}
                            </Select>
                          </Field>
                        </ActionForm>
                      ) : <p className="text-sm text-muted">Didn’t pick a sector in time, so it sits this season out.</p>}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}

      {isAdmin(me) && (!season || ended || open) && (
        <section aria-labelledby="new" className="max-w-xl">
          <SectionTitle id="new">{season && open ? "Replace with a new season" : "Start a season"}</SectionTitle>
          <ActionForm action={createSeason} submit="Start season" className="flex flex-col gap-4">
            <Field label="Name" name="name"><Input name="name" required minLength={2} maxLength={60} placeholder="Season 1" /></Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="First replay day" name="start_day" hint={`Day ${now.completed} is the last finished day.`}>
                <Input name="start_day" type="number" required min={now.completed + 1} defaultValue={now.completed + (now.status === "open" ? 2 : 1)} />
              </Field>
              <Field label="Length in replay days" name="length" hint="4 replay days pass each real day.">
                <Input name="length" type="number" required min={5} max={200} defaultValue={40} />
              </Field>
            </div>
          </ActionForm>
        </section>
      )}
    </div>
  );
}
