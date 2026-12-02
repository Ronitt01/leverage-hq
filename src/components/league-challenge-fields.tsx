import { Field, Input, Select, Textarea } from "@/components/ui";
import { DateTimeInput } from "@/components/league-datetime";
import { CHALLENGE_LABEL } from "@/lib/format";

export type ChallengeDefaults = {
  title?: string; type?: string; instructions?: string | null; rubric?: string | null;
  max_points?: number; max_attempts?: number; opens_at?: string; closes_at?: string;
};

/** Shared create/edit fields for a Skill League challenge (admin only). */
export function ChallengeFields({ d = {} }: { d?: ChallengeDefaults }) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
        <Field label="Title" name="title"><Input name="title" required minLength={2} maxLength={120} defaultValue={d.title} /></Field>
        <Field label="Type" name="type">
          <Select name="type" required defaultValue={d.type ?? "market_iq"}>
            {Object.entries(CHALLENGE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Opens" name="opens_at" hint="Your local time."><DateTimeInput name="opens_at" defaultIso={d.opens_at} required /></Field>
        <Field label="Closes" name="closes_at" hint="Your local time."><DateTimeInput name="closes_at" defaultIso={d.closes_at} required /></Field>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Max points" name="max_points"><Input name="max_points" type="number" min={1} max={1000} required defaultValue={d.max_points ?? 100} /></Field>
        <Field label="Attempts allowed" name="max_attempts"><Input name="max_attempts" type="number" min={1} max={10} required defaultValue={d.max_attempts ?? 1} /></Field>
      </div>
      <Field label="Instructions" name="instructions" hint="What members see as the brief."><Textarea name="instructions" rows={6} maxLength={8000} defaultValue={d.instructions ?? ""} /></Field>
      <Field label="Rubric" name="rubric" hint="How long-form answers are scored."><Textarea name="rubric" rows={4} maxLength={2000} defaultValue={d.rubric ?? ""} /></Field>
    </>
  );
}
