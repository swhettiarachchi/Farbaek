/**
 * The form an answer from Claude must fit (stage 364, ADR 0372), built from a zod schema and kept small enough for Claude to accept.
 *
 * Claude compiles the form before it reads the request and turns the request away when the result is too large. Two of Survey Studio's
 * were, on 2026-12-19: the assistant's twenty operations, and the old plan reader's details since they say where each was read. The
 * SDK's own helper made both worse. It shares repeated pieces through references, which cost more than the pieces written out (the
 * reader's form is refused with them and accepted without), and it turns every list of allowed words into a description, so nothing
 * held the model to the list.
 *
 * So this writes every piece out, keeps the lists as lists, and refuses at once, here and in the tests, what is known to make a form
 * grow: optional parts, unions and references. `answer-format.test.ts` measures every form Survey Studio sends.
 */
import { AnthropicError } from "@anthropic-ai/sdk";
import { z } from "zod";

type Json = Record<string, unknown>;

function strict(node: unknown, at: string): Json {
  const s = node as Json;
  const out: Json = {};
  if (typeof s.$ref === "string") throw new Error(`An answer's form can't use a reference (${at}).`);
  for (const union of ["anyOf", "oneOf", "allOf"]) if (union in s) throw new Error(`An answer's form can't use a union (${at}). Give every case one shape, as src/core/survey/assistant/wire.ts does.`);
  if (typeof s.description === "string") out.description = s.description;
  if (Array.isArray(s.enum)) return { ...out, type: s.type ?? "string", enum: s.enum };
  out.type = s.type;
  if (s.type === "object") {
    const props = (s.properties ?? {}) as Json;
    const keys = Object.keys(props);
    const optional = keys.filter((k) => !((s.required as string[] | undefined) ?? []).includes(k));
    if (optional.length) throw new Error(`An answer's form can't have optional parts (${at}: ${optional.join(", ")}). Ask for an empty value instead.`);
    out.properties = Object.fromEntries(keys.map((k) => [k, strict(props[k], `${at}.${k}`)]));
    out.required = keys;
    out.additionalProperties = false;
  } else if (s.type === "array") out.items = strict(s.items, `${at}[]`);
  return out;
}

/** The schema as it is sent: written out whole, its lists kept, every part required. Throws on anything known to make it grow. */
export function answerSchema(schema: z.ZodType): Json {
  return strict(z.toJSONSchema(schema, { reused: "inline" }), "answer");
}

/** The form for `output_config.format`; the SDK reads the answer with `parse`, so `parsed_output` is the typed answer. */
export function answerFormat<S extends z.ZodType>(schema: S) {
  return {
    type: "json_schema" as const,
    schema: answerSchema(schema),
    parse(content: string): z.infer<S> {
      const read = schema.safeParse(JSON.parse(content));
      if (!read.success) throw new AnthropicError(`The answer didn't fit its form: ${read.error.issues.map((i) => `${i.path.join(".")} ${i.code}`).slice(0, 5).join("; ")}`);
      return read.data;
    },
  };
}

/** What makes a form costly to compile, for the tests that keep each one small. */
export function formSize(schema: unknown): { bytes: number; objects: number; parts: number; lists: number; choices: number } {
  const n = { bytes: JSON.stringify(schema).length, objects: 0, parts: 0, lists: 0, choices: 0 };
  const walk = (node: unknown): void => {
    if (!node || typeof node !== "object") return;
    const s = node as Json;
    if (Array.isArray(s.enum)) n.choices += s.enum.length;
    if (s.type === "array") {
      n.lists += 1;
      walk(s.items);
    }
    if (s.type === "object") {
      const parts = Object.values((s.properties ?? {}) as Json);
      n.objects += 1;
      n.parts += parts.length;
      parts.forEach(walk);
    }
  };
  walk(schema);
  return n;
}
