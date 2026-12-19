/**
 * A surveyor's lettering, saved by name (stage 371, ADR 0379): how they letter each kind of words, used on any plan. A workspace keeps as
 * many as its surveyors need, and each surveyor says which one their new plans start with.
 *
 * Kept where office profiles are (survey_office_profiles, v105), told apart by `kind`: the same reading rules, versions, limits and audit
 * record, and each side leaves the other's rows out because they don't fit its shape. It holds how words look and nothing else: no
 * words, no place on a sheet, nothing about a piece of land.
 */
import { z } from "zod";
import type { SurveyDocument } from "../document";
import { applyStyles } from "./edit";
import { styleWords } from "./say";
import { letteringStylesSchema, roleName, isLetterRole, type LetteringStyles } from "./style";

/** The table's own limit on a profile's body is 100,000 bytes: a little under it, so the reason is said here and not by the database. */
export const LETTERING_PROFILE_MAX_BYTES = 96_000;

export const letteringProfileBodySchema = z
  .object({
    kind: z.literal("lettering"),
    styles: letteringStylesSchema,
    /** Where it came from, in the surveyor's words or "from an old plan". */
    about: z.string().max(200),
    /** The surveyors whose new plans start with it. */
    usedBy: z.array(z.string().uuid()).max(200),
  })
  .strict()
  .refine((b) => new TextEncoder().encode(JSON.stringify(b)).length <= LETTERING_PROFILE_MAX_BYTES, "The fonts in this style are too large to save together: save it with one font of your own.");
export type LetteringProfileBody = z.infer<typeof letteringProfileBodySchema>;

export interface LetteringProfile {
  id: string;
  name: string;
  version: number;
  styles: LetteringStyles;
  about: string;
  usedBy: string[];
  updatedAt: string;
}

/** A saved style as stored, read defensively: a row of another kind, or one that doesn't fit, is left out. */
export function readLetteringProfile(row: { id: unknown; name: unknown; version: unknown; body: unknown; updated_at: unknown }): LetteringProfile | null {
  if ((row.body as { kind?: unknown } | null)?.kind !== "lettering") return null;
  const body = letteringProfileBodySchema.safeParse(row.body);
  if (!body.success || typeof row.id !== "string" || typeof row.name !== "string" || typeof row.version !== "number") return null;
  return { id: row.id, name: row.name, version: row.version, styles: body.data.styles, about: body.data.about, usedBy: body.data.usedBy, updatedAt: typeof row.updated_at === "string" ? row.updated_at : "" };
}

/** The style this surveyor's new plans start with, or null: the newest saved, if two were ever marked at once. */
export const preferredLettering = (profiles: readonly LetteringProfile[], userId: string): LetteringProfile | null => profiles.find((p) => p.usedBy.includes(userId)) ?? null;

/** A new plan lettered as the surveyor likes. A plan that already has a lettering keeps it. */
export function withPreferredLettering(doc: SurveyDocument, profile: LetteringProfile | null): SurveyDocument {
  if (!profile || doc.lettering?.base || doc.lettering?.roles) return doc;
  return applyStyles(doc, profile.styles, { id: profile.id, name: profile.name }).document;
}

/** What a saved style holds, a line a kind, for the list: at most a few, then how many more. */
export function letteringSummary(styles: LetteringStyles, most = 4): string[] {
  const out = styles.base ? [`Every word: ${styleWords(styles.base, styles)}.`] : [];
  const kinds = Object.entries(styles.roles ?? {}).filter(([r, s]) => isLetterRole(r) && s && Object.keys(s).length > 0);
  for (const [r, s] of kinds.slice(0, most)) out.push(`${roleName(r)}: ${styleWords(s!, styles)}.`);
  if (kinds.length > most) out.push(`And ${kinds.length - most} more kinds of words.`);
  return out;
}
