"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireMe, requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { audit, memberIds, need, notify, run, str, type ActionState } from "@/lib/server";
import { BADGE_LABEL, CHALLENGE_LABEL as CHALLENGE_NAME } from "@/lib/format";
import { scoreAnswers, type Answer, type ScoredQuestion } from "./scoring";

const TYPES = ["market_iq", "company_detective", "valuation", "macro", "research_pitch"] as const;
const BADGES = ["research_master", "valuation_expert", "market_analyst", "consistency_champion"] as const;

const int = (v: string, label: string, min: number, max: number) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${label} must be a whole number from ${min} to ${max}.`);
  return n;
};
const iso = (v: string, label: string) => {
  const t = Date.parse(v);
  if (!v || Number.isNaN(t)) throw new Error(`${label} is not a valid date and time.`);
  return new Date(t).toISOString();
};
const refresh = (id?: string) => {
  revalidatePath("/league");
  if (id) { revalidatePath(`/league/${id}`); revalidatePath(`/league/${id}/manage`); }
  revalidatePath("/");
};

// ------------------------------------------------------------------ members
export async function submitChallenge(challengeId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const db = createAdminClient();
    const { data: c } = await db.from("challenges").select("id, opens_at, closes_at, max_attempts, max_points").eq("id", challengeId).maybeSingle();
    if (!c) throw new Error("This challenge no longer exists.");
    const now = Date.now();
    if (now < Date.parse(c.opens_at)) throw new Error("This challenge is not open yet.");
    if (now >= Date.parse(c.closes_at)) throw new Error("This challenge has closed. Late submissions are not accepted.");

    const { data: prior } = await db.from("submissions").select("final_score").eq("challenge_id", c.id).eq("user_id", me.id);
    const used = prior?.length ?? 0;
    // full marks can't be beaten, so another attempt would only be a free look at the questions
    if (prior?.some((p) => p.final_score != null && Number(p.final_score) >= c.max_points)) throw new Error("You already scored full marks on this call. No more attempts needed.");
    if (used >= c.max_attempts) throw new Error(`You have used all ${c.max_attempts} attempt${c.max_attempts > 1 ? "s" : ""}.`);

    const { data: qs } = await db.from("questions").select("id, kind, correct, tolerance, points, options").eq("challenge_id", c.id);
    const questions = (qs ?? []) as (ScoredQuestion & { options: string[] })[];
    const answers: Record<string, Answer> = {};
    for (const q of questions) {
      const key = `q_${q.id}`;
      if (q.kind === "multi") answers[q.id] = fd.getAll(key).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < q.options.length);
      else if (q.kind === "single") {
        const v = str(fd, key);
        answers[q.id] = v === "" ? null : Number(v);
      } else if (q.kind === "numeric") {
        const v = str(fd, key);
        answers[q.id] = v === "" ? null : Number(v);
      } else answers[q.id] = str(fd, key).slice(0, 8000);
    }
    const response = str(fd, "response").slice(0, 8000);
    if (!questions.length && response.length < 40) throw new Error("Write your full response (at least a few sentences) before submitting.");
    const answered = Object.values(answers).some((a) => a !== null && a !== "" && !(Array.isArray(a) && !a.length));
    if (questions.length && !answered) throw new Error("Answer at least one question before submitting.");

    const { auto, manual } = scoreAnswers(questions, answers);
    const needsReview = manual || !questions.length;
    const capped = Math.min(auto, c.max_points);
    const { error } = await db.from("submissions").insert({
      challenge_id: c.id, user_id: me.id, attempt: used + 1, answers, response,
      auto_score: capped,
      final_score: needsReview ? null : capped,
      status: needsReview ? "submitted" : "scored",
      scored_at: needsReview ? null : new Date().toISOString(),
    });
    if (error?.code === "23505") throw new Error("That attempt was already recorded. Refresh the page.");
    if (error) throw new Error("Could not save your submission. Try again.");
    refresh(c.id);
    return needsReview
      ? "Submitted. An admin will score it against the rubric and you’ll be notified."
      : `Scored ${capped} of ${c.max_points} points.`;
  });
}

// ------------------------------------------------------------------ admins: challenges
function readChallenge(fd: FormData) {
  const type = need(fd, "type", "Type");
  if (!TYPES.includes(type as (typeof TYPES)[number])) throw new Error("Choose a challenge type.");
  const title = need(fd, "title", "Title");
  if (title.length < 2 || title.length > 120) throw new Error("Title must be 2–120 characters.");
  const opens_at = iso(str(fd, "opens_at"), "Opens");
  const closes_at = iso(str(fd, "closes_at"), "Closes");
  if (Date.parse(closes_at) <= Date.parse(opens_at)) throw new Error("Closes must be after Opens.");
  return {
    type, title, opens_at, closes_at,
    instructions: str(fd, "instructions").slice(0, 8000),
    rubric: str(fd, "rubric").slice(0, 2000),
    max_points: int(str(fd, "max_points"), "Max points", 1, 1000),
    max_attempts: int(str(fd, "max_attempts"), "Attempts", 1, 10),
  };
}

export async function createChallenge(_: ActionState, fd: FormData): Promise<ActionState> {
  let id = "";
  const res = await run(async () => {
    const me = await requireRole();
    const row = readChallenge(fd);
    const { data, error } = await createAdminClient().from("challenges").insert({ ...row, created_by: me.id }).select("id").single();
    if (error) throw new Error("Could not create the challenge.");
    id = data.id;
    await audit(me.id, "challenge.create", { type: "challenge", id }, undefined, { title: row.title });
    await notify(await memberIds(), { title: `New challenge: ${row.title}`, body: `${CHALLENGE_NAME[row.type as (typeof TYPES)[number]]} · up to ${row.max_points} points. Open the Skill League to see when it opens and closes.`, link: `/league/${id}` });
    refresh();
  });
  if (res?.error) return res;
  redirect(`/league/${id}/manage`);
}

export async function updateChallenge(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole();
    const row = readChallenge(fd);
    const { error } = await createAdminClient().from("challenges").update(row).eq("id", id);
    if (error) throw new Error("Could not save the challenge.");
    await audit(me.id, "challenge.update", { type: "challenge", id });
    refresh(id);
    return "Challenge saved.";
  });
}

export async function deleteChallenge(id: string): Promise<ActionState> {
  const res = await run(async () => {
    const me = await requireRole();
    const { data: c } = await createAdminClient().from("challenges").delete().eq("id", id).select("title").maybeSingle();
    await audit(me.id, "challenge.delete", { type: "challenge", id }, undefined, { title: c?.title });
    refresh();
  });
  if (res?.error) return res;
  redirect("/league/manage");
}

// ------------------------------------------------------------------ admins: questions
export async function addQuestion(challengeId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole();
    const kind = need(fd, "kind", "Kind");
    if (!["single", "multi", "numeric", "text"].includes(kind)) throw new Error("Choose a question kind.");
    const prompt = need(fd, "prompt", "Question");
    const points = int(str(fd, "points"), "Points", 1, 1000);
    const options = str(fd, "options").split("\n").map((o) => o.trim()).filter(Boolean);
    const rawCorrect = str(fd, "correct");
    let correct: unknown = null;
    let tolerance = 0;

    if (kind === "single" || kind === "multi") {
      if (options.length < 2) throw new Error("Give at least two options, one per line.");
      const picks = rawCorrect.split(/[\s,]+/).filter(Boolean).map(Number);
      if (!picks.length || picks.some((n) => !Number.isInteger(n) || n < 1 || n > options.length))
        throw new Error(`Correct answer must be option number(s) from 1 to ${options.length}.`);
      if (kind === "single" && picks.length !== 1) throw new Error("A single-choice question has exactly one correct option.");
      correct = kind === "single" ? picks[0] - 1 : [...new Set(picks.map((n) => n - 1))];
    } else if (kind === "numeric") {
      const n = Number(rawCorrect);
      if (rawCorrect === "" || !Number.isFinite(n)) throw new Error("Correct answer must be a number.");
      correct = n;
      const pct = Number(str(fd, "tolerance") || "0");
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) throw new Error("Tolerance must be 0–100%.");
      tolerance = pct / 100;
    }

    const db = createAdminClient();
    const { data: last } = await db.from("questions").select("position").eq("challenge_id", challengeId).order("position", { ascending: false }).limit(1).maybeSingle();
    const { error } = await db.from("questions").insert({
      challenge_id: challengeId, kind, prompt, points, correct, tolerance,
      options: kind === "single" || kind === "multi" ? options : [],
      position: (last?.position ?? 0) + 1,
    });
    if (error) throw new Error("Could not add the question.");
    await audit(me.id, "question.add", { type: "challenge", id: challengeId });
    refresh(challengeId);
    return "Question added.";
  });
}

export async function deleteQuestion(challengeId: string, questionId: string): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole();
    await createAdminClient().from("questions").delete().eq("id", questionId).eq("challenge_id", challengeId);
    await audit(me.id, "question.delete", { type: "challenge", id: challengeId });
    refresh(challengeId);
    return "Question removed.";
  });
}

// ------------------------------------------------------------------ admins: scoring
export async function scoreSubmission(submissionId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole();
    const db = createAdminClient();
    const { data: s } = await db.from("submissions").select("id, user_id, challenge_id, status, challenges(title, max_points)").eq("id", submissionId).maybeSingle();
    if (!s) throw new Error("Submission not found.");
    if (s.status === "scored") throw new Error("Already scored. Use a score adjustment with a reason instead.");
    const ch = s.challenges as unknown as { title: string; max_points: number };
    const score = Number(str(fd, "final_score"));
    if (str(fd, "final_score") === "" || !Number.isFinite(score) || score < 0 || score > ch.max_points)
      throw new Error(`Score must be between 0 and ${ch.max_points}.`);
    const feedback = str(fd, "feedback").slice(0, 4000);
    const { error } = await db.from("submissions")
      .update({ final_score: score, feedback, status: "scored", scored_at: new Date().toISOString(), scored_by: me.id })
      .eq("id", s.id).eq("status", "submitted");
    if (error) throw new Error("Could not save the score.");
    await audit(me.id, "submission.score", { type: "submission", id: s.id }, undefined, { score });
    await notify([s.user_id], { title: `Scored: ${ch.title}`, body: `You scored ${score} of ${ch.max_points}.${feedback ? `\n\nFeedback: ${feedback}` : ""}`, link: `/league/${s.challenge_id}` });
    refresh(s.challenge_id);
    return "Score saved and the member notified.";
  });
}

export async function adjustScore(submissionId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole();
    const delta = Number(str(fd, "delta"));
    if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 1000) throw new Error("Adjustment must be a non-zero number of points.");
    const reason = need(fd, "reason", "Reason");
    if (reason.length < 3) throw new Error("Give a reason of at least 3 characters.");
    const db = createAdminClient();
    const { data: s } = await db.from("submissions").select("id, user_id, challenge_id, status, challenges(title)").eq("id", submissionId).maybeSingle();
    if (!s || s.status !== "scored") throw new Error("Only scored submissions can be adjusted.");
    const { error } = await db.from("score_adjustments").insert({ submission_id: s.id, delta, reason, actor_id: me.id });
    if (error) throw new Error("Could not save the adjustment.");
    await audit(me.id, "submission.adjust", { type: "submission", id: s.id }, reason, { delta });
    const title = (s.challenges as unknown as { title: string }).title;
    await notify([s.user_id], { title: `Score adjusted: ${title}`, body: `${delta > 0 ? "+" : ""}${delta} points. Reason: ${reason}`, link: `/league/${s.challenge_id}` });
    refresh(s.challenge_id);
    return "Adjustment recorded.";
  });
}

// ------------------------------------------------------------------ admins: badges
export async function awardBadge(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole();
    const userId = need(fd, "user_id", "Member");
    const badge = need(fd, "badge", "Badge");
    if (!BADGES.includes(badge as (typeof BADGES)[number])) throw new Error("Choose a badge.");
    const { error } = await createAdminClient().from("user_badges").upsert({ user_id: userId, badge, awarded_by: me.id }, { onConflict: "user_id,badge", ignoreDuplicates: true });
    if (error) throw new Error("Could not award the badge.");
    await audit(me.id, "badge.award", { type: "profile", id: userId }, undefined, { badge });
    await notify([userId], { title: "A medal was struck for you", body: `${BADGE_LABEL[badge as keyof typeof BADGE_LABEL]}. It’s on your card now.`, link: "/profile#mint-h" });
    refresh();
    return "Medal struck. The member gets a notification.";
  });
}

export async function removeBadge(userId: string, badge: string): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole();
    await createAdminClient().from("user_badges").delete().eq("user_id", userId).eq("badge", badge);
    await audit(me.id, "badge.remove", { type: "profile", id: userId }, undefined, { badge });
    refresh();
    return "Badge removed.";
  });
}
