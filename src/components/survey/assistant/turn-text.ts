/**
 * A reply as plain words (stage 364): to copy, and to read aloud. Everything in it is already on the screen; nothing is added, and a
 * figure is copied exactly as the plan's engine wrote it.
 */
import { EXPLAINED_BY } from "@/core/survey/assistant/explain";
import { SECTION_WORDS, reportRowText } from "@/core/survey/oldplan/import-report";
import type { Turn } from "./assistant-context";

type Reply = Pick<Turn, "say" | "explain" | "answers" | "outcome" | "message" | "changed" | "after" | "dropped" | "question" | "report" | "help" | "added">;

/** The reply as lines, as the conversation shows it. */
export function replyText(t: Reply): string {
  const lines: string[] = [];
  if (t.outcome === "failed") lines.push(t.message);
  else {
    if (t.say) lines.push(t.say);
    if (t.help) lines.push(...t.help.points.map((p) => `- ${p}`));
    if (t.added) lines.push(...t.added.said, ...t.added.kept, ...t.added.failed);
    if (t.explain) lines.push(t.explain, EXPLAINED_BY);
    if (t.question) lines.push(t.question.text);
    for (const a of t.answers) {
      lines.push(a.title, ...a.rows.map(([role, value]) => `${role}: ${value}`));
      if (a.note) lines.push(a.note);
    }
    if (t.changed?.length) lines.push(...t.changed);
    else if (t.message) lines.push(t.message);
    if (t.after) lines.push(t.after);
    for (const d of t.dropped) lines.push(`Left out: ${d.what}. ${d.why}`);
    if (t.report) {
      lines.push(t.report.verdict, t.report.read, t.report.gap ?? "", ...t.report.figures);
      for (const s of t.report.sections) lines.push(`${SECTION_WORDS[s.id]} (${s.rows.length})`, ...s.rows.map((r) => `- ${reportRowText(r)}`));
    }
  }
  return lines.map((l) => l.trim()).filter(Boolean).join("\n");
}

/** The reply as short sentences to say: an answer's own spoken line, never its whole table of figures. */
export function replySpoken(t: Reply): string[] {
  if (t.outcome === "failed") return [t.message].filter(Boolean);
  return [t.say, t.explain ?? "", t.question?.text ?? "", ...t.answers.map((a) => a.speak), ...(t.changed ?? []), t.changed?.length ? "" : t.message, t.after ?? "", t.added?.said[0] ?? "", t.report?.verdict ?? ""].map((l) => l.trim()).filter(Boolean);
}
