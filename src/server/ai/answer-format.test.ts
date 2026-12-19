import { describe, expect, it } from "vitest";
import { z } from "zod";
import { BriefAnswerSchema, ReadAnswerSchema } from "@/core/survey/ai-draft";
import { AssistWireSchema } from "@/core/survey/assistant/wire";
import { FiguresOutputSchema } from "@/core/survey/oldplan/figures";
import { InventoryOutputSchema } from "@/core/survey/oldplan/lines";
import { LetteringReadSchema } from "@/core/survey/lettering/learn";
import { answerFormat, answerSchema, formSize } from "./answer-format";

/**
 * Every form Survey Studio sends Claude through `answerFormat`, with the size each was when it was sent to Claude by hand in the
 * Console's playground on 2026-12-19 and accepted (stage 364). A form may shrink; one that grows past these needs sending again
 * before it ships, because Claude says only then whether it's too large, and a form it refuses fails every request that uses it. The
 * assistant's form, with its lettering words, and the lettering's own were sent and accepted the same day (stage 371).
 */
const ACCEPTED: [string, z.ZodType, { objects: number; parts: number; lists: number; choices: number }][] = [
  ["the assistant's answer", AssistWireSchema, { objects: 3, parts: 7, lists: 2, choices: 65 }],
  ["where an old plan's lettering stands", LetteringReadSchema, { objects: 3, parts: 14, lists: 1, choices: 27 }],
  ["a description's draft", BriefAnswerSchema, { objects: 6, parts: 27, lists: 9, choices: 28 }],
  ["an old plan's details", ReadAnswerSchema, { objects: 5, parts: 30, lists: 4, choices: 73 }],
  ["an old plan's figures", FiguresOutputSchema, { objects: 4, parts: 23, lists: 4, choices: 18 }],
  ["an old plan's writing", InventoryOutputSchema, { objects: 3, parts: 22, lists: 1, choices: 35 }],
];

describe("the forms Claude's answers must fit", () => {
  it.each(ACCEPTED)("%s stays no larger than the form Claude accepted", (_, schema, most) => {
    for (const [k, v] of Object.entries(formSize(answerSchema(schema)))) if (k !== "bytes") expect(v, k).toBeLessThanOrEqual(most[k as keyof typeof most]);
  });

  it("writes every piece out: no references, unions or optional parts", () => {
    for (const [, schema] of ACCEPTED) expect(JSON.stringify(answerSchema(schema))).not.toMatch(/"\$ref"|"\$defs"|"anyOf"|"oneOf"|"allOf"/);
  });

  it("refuses the shapes that were too large, before anything is sent", () => {
    expect(() => answerSchema(z.object({ a: z.object({ b: z.string().optional() }) }))).toThrow(/optional parts \(answer\.a: b\)/);
    expect(() => answerSchema(z.object({ a: z.union([z.string(), z.object({ b: z.string() })]) }))).toThrow(/union/);
  });

  it("keeps a list of allowed words as a list, and reads the answer back as the schema's own type", () => {
    const f = answerFormat(z.object({ side: z.enum(["north", "south"]), all: z.array(z.string()) }));
    expect(f.schema).toEqual({
      type: "object",
      properties: { side: { type: "string", enum: ["north", "south"] }, all: { type: "array", items: { type: "string" } } },
      required: ["side", "all"],
      additionalProperties: false,
    });
    expect(f.parse('{"side":"north","all":["a"]}')).toEqual({ side: "north", all: ["a"] });
    // What went wrong is named, never what was written.
    expect(() => f.parse('{"side":"Amarasiri","all":[]}')).toThrow(/^The answer didn't fit its form: side /);
    expect(() => f.parse('{"side":"Amarasiri","all":[]}')).not.toThrow(/Amarasiri/);
  });
});
