/**
 * The lettering of a plan, as a surveyor sets it (stage 371, ADR 0379): how each kind of words looks, what is different about single
 * pieces, words put on the paper by hand, and the faces the surveyor brought. It says how words look and nothing about what they say:
 * a figure's value is worked out from the survey whatever it's lettered in.
 *
 * Kept in the plan's document as `lettering`, absent until something is set, so a plan nobody styled is composed exactly as before.
 * The same styles kept by name are a lettering profile (profile.ts), applied to any plan.
 */
import { z } from "zod";
import { BUILT_IN_FACES, builtInFace, isBuiltInFace, parsePath, type Face } from "./face";

/**
 * Every kind of words on a plan that takes a style, in the order they're listed: the title block from the top, then the drawing. The
 * names are the surveyor's words for them.
 */
export const LETTER_ROLES = [
  { id: "surveyor-name", name: "Surveyor's name", group: "sheet", hint: "Top left, as the details under it unless set" },
  { id: "surveyor", name: "Surveyor's details", group: "sheet", hint: "Designation and address, top left" },
  { id: "plan-number", name: "Plan number", group: "sheet", hint: "Top right" },
  { id: "heading", name: "Main heading", group: "sheet", hint: "PLAN" },
  { id: "subheading", name: "Small headings", group: "sheet", hint: "Reference, Entire land bounded as follows" },
  { id: "title", name: "Title", group: "sheet", hint: "The sentence that describes the land" },
  { id: "region", name: "District and province", group: "sheet", hint: "" },
  { id: "bounded", name: "Land description", group: "sheet", hint: "Bounded as follows: north, east, south, west" },
  { id: "extent", name: "Extent", group: "sheet", hint: "Hectares, acres, roods and perches" },
  { id: "dates", name: "Dates", group: "sheet", hint: "Surveyed on, partitioned on" },
  { id: "statement", name: "Statement", group: "sheet", hint: "Bottom left" },
  { id: "signature", name: "Signature block", group: "sheet", hint: "Name, designation and date, bottom right" },
  { id: "reference", name: "Reference", group: "sheet", hint: "The list of codes and their meanings" },
  { id: "notes", name: "Notes", group: "sheet", hint: "" },
  { id: "scale", name: "Scale", group: "sheet", hint: "The scale, its bar and the print note" },
  { id: "schedule", name: "Coordinates and schedule", group: "sheet", hint: "The tables overleaf" },
  { id: "points", name: "Point numbers", group: "drawing", hint: "" },
  { id: "codes", name: "Codes", group: "drawing", hint: "MW, WF, CP and other short forms" },
  { id: "bearings", name: "Bearings and distances", group: "drawing", hint: "Along the lot's sides" },
  { id: "dimensions", name: "Dimensions", group: "drawing", hint: "The figures on dimension lines" },
  { id: "lots", name: "Lot numbers", group: "drawing", hint: "" },
  { id: "adjoining", name: "Boundary notes", group: "drawing", hint: "Land claimed by, and other neighbours" },
  { id: "roads", name: "Road names", group: "drawing", hint: "Names, widths and where they lead" },
  { id: "words", name: "Other words", group: "drawing", hint: "Drains, gates and words you add" },
] as const;
export type LetterRole = (typeof LETTER_ROLES)[number]["id"];
const ROLE_IDS = LETTER_ROLES.map((r) => r.id) as [LetterRole, ...LetterRole[]];
export const roleName = (id: string): string => LETTER_ROLES.find((r) => r.id === id)?.name ?? "Words";
export const isLetterRole = (id: string): id is LetterRole => (ROLE_IDS as readonly string[]).includes(id);

/**
 * Words that identify something on the ground or in a record, or measure it: a point, a code, a lot, a plan's number, a distance. Their
 * capitals are part of what they say ("St" is not "ST", "m" is not "M"), so capitals are never changed on them.
 */
export const EXACT_ROLES: ReadonlySet<string> = new Set(["points", "codes", "lots", "plan-number", "schedule", "bearings", "dimensions", "scale"]);

/** Pieces of several lines that can be lined up; the rest are columns, or one line. */
export const LINED_ROLES: ReadonlySet<string> = new Set(["surveyor", "title", "region", "statement", "signature", "dates", "notes", "adjoining", "roads"]);

/**
 * Kinds that are a part of another kind's piece: they take that kind's style, and their own over it. A surveyor who letters the details
 * at the top left one way finds the name lettered the same until the name is set apart.
 */
export const PART_OF: Readonly<Partial<Record<LetterRole, LetterRole>>> = { "surveyor-name": "surveyor" };

/** The widest and narrowest a surveyor may set, so nothing can be set that can't be read or that fills the sheet. */
export const STYLE_LIMITS = { scale: [0.4, 3], wide: [0.5, 2], track: [-0.08, 0.6], pen: [0.1, 1.2], slant: [-30, 30], gap: [0.8, 2.5], hand: [0, 1], turn: [-180, 180] } as const;
const within = ([min, max]: readonly [number, number]) => z.number().min(min).max(max);

export const CASES = ["typed", "upper", "start"] as const;
export const textStyleSchema = z
  .object({
    /** "sheet" is the sheet's own font, "mono" its figures font, else a face by its id. */
    face: z.string().min(1).max(60).optional(),
    /** Height, as a share of the sheet's own for these words. */
    scale: within(STYLE_LIMITS.scale).optional(),
    wide: within(STYLE_LIMITS.wide).optional(),
    track: within(STYLE_LIMITS.track).optional(),
    pen: within(STYLE_LIMITS.pen).optional(),
    weight: z.enum(["regular", "bold"]).optional(),
    /** Degrees the letters lean, right positive. */
    slant: within(STYLE_LIMITS.slant).optional(),
    case: z.enum(CASES).optional(),
    under: z.boolean().optional(),
    color: z.enum(["ink", "muted", "faint", "red"]).optional(),
    /** Space between lines, as a share of the sheet's own. */
    gap: within(STYLE_LIMITS.gap).optional(),
    hand: within(STYLE_LIMITS.hand).optional(),
    /** How a piece's lines stand under one another. */
    align: z.enum(["start", "middle", "end"]).optional(),
  })
  .strict();
export type TextStyle = z.infer<typeof textStyleSchema>;
export const STYLE_KEYS = Object.keys(textStyleSchema.shape) as (keyof TextStyle)[];

/** One piece of words with something of its own: its look, the angle it's turned to, or that it isn't printed. */
const itemStyleSchema = textStyleSchema.extend({ turn: within(STYLE_LIMITS.turn).optional(), hidden: z.literal(true).optional() }).strict();
export type ItemStyle = z.infer<typeof itemStyleSchema>;

/** A face the surveyor brought from a font file: its letters' outlines, kept with the plan so it never opens in another font. */
export const FACE_MAX_CHARS = 45_000;
export const FACES_MAX = 2;
/** The most lines and curves in one letter, and how far from its origin a point of one may be: more than any real letter has. */
export const LETTER_PARTS_MAX = 1000;
const LETTER_REACH = 99_999;
/** Whether a letter's path is one a font could have: read to its end, each part drawn, nothing closed twice, nothing out of reach. */
function letterReads(d: string): boolean {
  if (d === "") return true;
  const parts = parsePath(d);
  return (
    d.startsWith("M") &&
    parts.length === (d.match(/[MLQCZ]/g) ?? []).length &&
    parts.length <= LETTER_PARTS_MAX &&
    parts.every((c, i) => (c[0] !== "Z" || (i > 0 && parts[i - 1]![0] !== "Z" && parts[i - 1]![0] !== "M")) && c.slice(1).every((n) => Math.abs(n as number) <= LETTER_REACH))
  );
}
const faceSchema = z
  .object({
    id: z.string().regex(/^own:[a-z0-9]{6,20}$/),
    name: z.string().min(1).max(60),
    kind: z.enum(["stroke", "outline"]),
    cap: z.number().min(10).max(4096),
    glyphs: z.record(z.string().min(1).max(2), z.tuple([z.number().min(0).max(8192), z.string().max(4000).regex(/^[MLQCZ0-9. -]*$/)])),
  })
  .strict()
  .refine((f) => JSON.stringify(f.glyphs).length <= FACE_MAX_CHARS, "The font has too much detail to keep with a plan.")
  .refine((f) => Object.keys(f.glyphs).length <= 200, "The font has too many letters.")
  .refine((f) => Object.values(f.glyphs).every(([, d]) => letterReads(d)), "A letter of the font can't be read.");

/** Words put on the paper by hand, at a place on the sheet: shares of the frame, so they keep their place on another paper. */
const ownWordsSchema = z.object({ id: z.string().regex(/^[a-z0-9]{4,24}$/), x: z.number().min(0).max(1), y: z.number().min(0).max(1), text: z.string().min(1).max(400) }).strict();
export type OwnWords = z.infer<typeof ownWordsSchema>;
export const OWN_WORDS_MAX = 60;
export const ITEMS_MAX = 600;

export const letteringSchema = z
  .object({
    /** The profile its styles came from, by name, for the record. */
    from: z.object({ id: z.string().max(60), name: z.string().max(80) }).strict().optional(),
    /** What every word takes unless its kind says otherwise. */
    base: textStyleSchema.optional(),
    roles: z.partialRecord(z.enum(ROLE_IDS), textStyleSchema).optional(),
    items: z.record(z.string().min(1).max(160), itemStyleSchema).refine((i) => Object.keys(i).length <= ITEMS_MAX, "Too many pieces have a style of their own.").optional(),
    words: z.array(ownWordsSchema).max(OWN_WORDS_MAX).optional(),
    faces: z.array(faceSchema).max(FACES_MAX).optional(),
  })
  .strict();
export type Lettering = z.infer<typeof letteringSchema>;

/** The styles on their own, as a profile keeps them: no single piece, no added words, since those belong to one plan. */
export const letteringStylesSchema = letteringSchema.pick({ base: true, roles: true, faces: true });
export type LetteringStyles = z.infer<typeof letteringStylesSchema>;

/** A copy without some of its parts. */
export function omit<T extends object, K extends keyof T>(from: T, ...parts: K[]): Omit<T, K> {
  const out = { ...from };
  for (const k of parts) delete out[k];
  return out;
}

/** Every face a plan can use: the built-in ones, then its own. */
export function facesOf(l: Pick<Lettering, "faces"> | undefined): { id: string; name: string }[] {
  return [...BUILT_IN_FACES.map((id) => ({ id, name: builtInFace(id).name })), ...(l?.faces ?? []).map((f) => ({ id: f.id, name: f.name }))];
}
/** A face by its id, or null for the sheet's own font or one the plan doesn't have. */
export function faceById(l: Pick<Lettering, "faces"> | undefined, id: string | undefined): Face | null {
  if (!id || id === "sheet" || id === "mono") return null;
  if (isBuiltInFace(id)) return builtInFace(id);
  return l?.faces?.find((f) => f.id === id) ?? null;
}

/** One style over another: what the second says wins. */
export const over = (a: TextStyle | undefined, b: TextStyle | undefined): TextStyle => ({ ...a, ...(b ? Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined)) : {}) });

/** A lettering with nothing in it is none at all, so a plan whose styles were all taken off is as it was before they were set. */
export function tidy(l: Lettering): Lettering | undefined {
  const full = <T extends object>(o: T | undefined) => (o && Object.keys(o).length > 0 ? o : undefined);
  const each = <T extends object>(o: Record<string, T | undefined> | undefined) => full(Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => full(v as object | undefined))) as Record<string, T>);
  const out: Lettering = {};
  if (full(l.base)) out.base = l.base;
  const roles = each(l.roles as Record<string, TextStyle>);
  if (roles) out.roles = roles as Lettering["roles"];
  const items = each(l.items as Record<string, ItemStyle>);
  if (items) out.items = items;
  if (l.words?.length) out.words = l.words;
  // A face nothing uses isn't kept: it would only weigh the plan down.
  const used = new Set([l.base?.face, ...Object.values(out.roles ?? {}).map((r) => r?.face), ...Object.values(out.items ?? {}).map((r) => r?.face)]);
  const faces = (l.faces ?? []).filter((f) => used.has(f.id));
  if (faces.length) out.faces = faces;
  if (Object.keys(out).length === 0) return undefined;
  if (l.from && (out.base || out.roles)) out.from = l.from;
  return out;
}
