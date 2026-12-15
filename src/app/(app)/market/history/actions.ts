"use server";
import { revalidatePath } from "next/cache";
import { requireMe } from "@/lib/auth";
import { run, str, type ActionState } from "@/lib/server";
import { advance, startRun, trade } from "@/lib/market/history";

const again = (slug: string) => { revalidatePath(`/market/history/${slug}`); revalidatePath("/market/history"); };

export async function startLessonAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const slug = str(fd, "slug");
    await startRun(me.id, slug);
    again(slug);
  });
}

export async function lessonTradeAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const slug = str(fd, "slug");
    const msg = await trade(me.id, slug, str(fd, "sym"), str(fd, "side") === "sell" ? "sell" : "buy", Number(str(fd, "qty")));
    again(slug);
    return msg;
  });
}

export async function nextDayAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const slug = str(fd, "slug");
    await advance(me.id, slug);
    again(slug);
  });
}
