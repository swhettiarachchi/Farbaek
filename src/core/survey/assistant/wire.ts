/**
 * How the model writes its answer, and how code reads it back (stage 364, ADR 0372).
 *
 * Claude checks an answer against a form it compiles first, and refuses the request when that form is too large. The assistant's
 * twenty operations, each a form of its own, were: on 2026-12-19 every question that reached the model was refused before a word of
 * it was read ("The compiled grammar is too large"). So the model now writes one small shape for every operation: its name, the words
 * it came from, and a list of parts, each a name and a value.
 *
 * SPEC is the one list of what each operation takes. The instructions the model gets are written from it (`partsGuide`) and its answer
 * is read by it (`readWire`), so the two can't drift apart. An operation whose parts don't read is left out and counted, and the rest
 * stand: one odd word no longer loses the whole answer. What comes out is the same `AssistOutput` as before, checked as before.
 */
import { z } from "zod";
import { FEATURE_LAYERS, LAYER_IDS } from "../document";
import { LETTER_CHANGES } from "../lettering/words";
import { ANSWER_TOPICS, ASSIST_FIELDS, ASSIST_OPS, AssistOpSchema, TODAY_FIELDS, type AssistOp, type AssistOutput } from "./ops";

/** A part's kind: free words, the points' own form, yes or no, several values, or one of a list (with what an unsaid one means). */
type Part = "text" | "points" | "flag" | "list" | { of: readonly string[]; unsaid?: string };
const SIDE: Part = { of: ["north", "east", "south", "west"], unsaid: "" };

export const SPEC: { readonly [K in AssistOp["op"]]: Readonly<Record<string, Part>> } = {
  view: { action: { of: ["zoom_in", "zoom_out", "whole_sheet", "focus", "select", "clear_selection"] }, target: "text", points: "points" },
  history: { action: { of: ["undo", "redo"] } },
  set_layer: { layer: { of: LAYER_IDS }, visible: { of: ["on", "off", "keep"], unsaid: "keep" }, locked: { of: ["on", "off", "keep"], unsaid: "keep" } },
  move_label: { target: "text", direction: { of: ["left", "right", "up", "down", "back"] }, amount: { of: ["slight", "some", "far"], unsaid: "some" } },
  set_lettering: { target: "text", change: { of: LETTER_CHANGES }, amount: { of: ["slight", "some", "far"], unsaid: "some" }, font: "text" },
  copy_lettering: { target: "text" },
  use_lettering: { style: "text", target: "text" },
  learn_lettering: {},
  save_lettering: { name: "text" },
  set_sheet: { setting: { of: ["paper", "orientation", "template", "overleaf", "faceDimensions", "slant", "permitBox"] }, value: "text" },
  set_number: { setting: { of: ["scale", "perchDecimals", "secondDecimals", "distanceDecimals"] } },
  add_lot: { label: "text", corners: "points", note: "text" },
  edit_lot: { target: "text", change: { of: ["label", "note", "corners"] }, label: "text", note: "text", corners: "points" },
  add_road: { name: "text", edgeA: "points", edgeB: "points", width: { of: ["feet", "metres", "none"], unsaid: "none" }, start: "text", end: "text" },
  add_adjoining: { text: "text", lot: "text", side: SIDE, leg: "points" },
  add_feature: { layer: { of: FEATURE_LAYERS }, code: "text", closed: "flag", points: "points" },
  set_field: { field: { of: ASSIST_FIELDS }, value: "text" },
  set_today: { field: { of: TODAY_FIELDS } },
  add_note: { text: "text" },
  remove: { target: "text" },
  answer: { topic: { of: ANSWER_TOPICS }, target: "text" },
  divide: { lot: "text", by: { of: ["area", "width"] }, count: "text", values: "text", unit: { of: ["perch", "m2", "m", "ft"], unsaid: "" }, lines: { of: ["square", "parallel", "through"], unsaid: "" }, side: SIDE },
  enter_measurements: { mode: { of: ["bearings", "coordinates"] } },
  explain: { text: "text" },
  ask: { question: "text", choices: "list" },
  cannot: { reason: { of: ["points", "crs", "approval", "surveyor", "export", "unsupported", "unclear"] } },
};

const PART_NAMES = [...new Set(Object.values(SPEC).flatMap((s) => Object.keys(s)))] as [string, ...string[]];

/** What the model returns. Small on purpose: see `tests` in wire.test.ts and src/server/ai/answer-format.ts, which hold it there. */
export const AssistWireSchema = z.object({
  say: z.string(),
  ops: z.array(z.object({ op: z.enum(ASSIST_OPS), quote: z.string(), parts: z.array(z.object({ name: z.enum(PART_NAMES), value: z.string() })) })),
});
export type AssistWire = z.infer<typeof AssistWireSchema>;

/** The word that says the points are the ones picked on the sheet. */
export const PICKED = "selection";

/** Each operation's parts for the model's instructions, written from SPEC. */
export function partsGuide(): string {
  return ASSIST_OPS.map((op) => {
    const parts = Object.entries(SPEC[op]).map(([name, p]) => (typeof p === "object" ? `${name} (${p.of.join(", ")})` : p === "flag" ? `${name} (yes or no)` : p === "points" ? `${name} (points)` : p === "list" ? `${name} (one part for each)` : name));
    return `- ${op}: ${parts.join("; ")}`;
  }).join("\n");
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.toLowerCase();

/** One operation from its parts, or null when one it needs is missing or isn't on its list. */
function readOp(wire: AssistWire["ops"][number]): AssistOp | null {
  const out: Record<string, unknown> = { op: wire.op, quote: wire.quote };
  for (const [name, part] of Object.entries(SPEC[wire.op])) {
    const said = wire.parts.filter((p) => p.name === name).map((p) => p.value);
    const first = said[0] ?? "";
    if (part === "text") out[name] = first;
    else if (part === "list") out[name] = said.map((s) => s.trim()).filter(Boolean);
    else if (part === "flag") out[name] = /^(?:yes|true|closed)$/i.test(first.trim());
    else if (part === "points") out[name] = !first.trim() || same(first, "none") ? { from: "none", quote: "" } : same(first, PICKED) ? { from: "selection", quote: "" } : { from: "words", quote: first };
    else {
      // Claude doesn't promise an item's capitals, so it is matched without them and the list's own spelling is kept.
      const hit = part.of.find((v) => same(first, v));
      if (hit !== undefined) out[name] = hit;
      else if (part.unsaid !== undefined && (!first.trim() || same(first, "none"))) out[name] = part.unsaid;
      else return null;
    }
  }
  const read = AssistOpSchema.safeParse(out);
  return read.success ? read.data : null;
}

/** The model's answer as operations, and how many didn't read. */
export function readWire(wire: AssistWire): { output: AssistOutput; unread: number } {
  const ops = wire.ops.map(readOp);
  const read = ops.filter((o): o is AssistOp => o !== null);
  return { output: { say: wire.say, ops: read }, unread: ops.length - read.length };
}
