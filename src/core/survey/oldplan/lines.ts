/**
 * Everything an old plan writes, line by line as printed (stage 361, ADR 0368). The reader that fills the new plan's fields takes
 * what those fields need; this list is the other half: every piece of writing on the paper, word for word, so that tested code can
 * say of each one whether the new plan carries it, and nothing is left off without anybody knowing.
 *
 * The list holds words, never the survey's figures: a schedule of bearings and distances and a table of coordinates are copied by
 * their own two readers (figures.ts), which check them. Nothing here is measured, and nothing is corrected: an abbreviation stays
 * the abbreviation the paper prints.
 */
import { z } from "zod";
import { CLARITY, PAGE_PARTS, SOURCES_MAX } from "./figures";

/** What a line is, so the report can be read by kind and the new plan's own parts can be set beside it. */
export const LINE_KINDS = ["heading", "title", "plan_number", "date", "surveyor", "lot", "boundary", "neighbour", "road", "feature", "reference", "scale", "north", "extent", "note", "stamp", "other"] as const;
export type LineKind = (typeof LINE_KINDS)[number];

export const LINE_KIND_WORDS: Record<LineKind, string> = {
  heading: "Heading",
  title: "Title",
  plan_number: "Plan number",
  date: "Date",
  surveyor: "Surveyor",
  lot: "Lot",
  boundary: "Boundary",
  neighbour: "Adjoining land",
  road: "Road",
  feature: "On the drawing",
  reference: "Reference",
  scale: "Scale",
  north: "North",
  extent: "Extent",
  note: "Note",
  stamp: "Stamp",
  other: "Other writing",
};

/** How a line is written on the paper. A printed line is the usual one, and isn't marked. */
export const HANDS = ["printed", "handwritten", "stamp"] as const;
export type Hand = (typeof HANDS)[number];

/** How many lines one plan keeps, over every read of it, and how long one may be: a title sentence runs to a few hundred characters. */
export const LINES_MAX = 240;
export const LINE_WORDS_MAX = 400;
/** How many of a plan's details one line can have been put into: a title sentence fills several fields. */
export const LINE_KEYS_MAX = 12;
/** The most places one line is counted in. */
export const TIMES_MAX = 20;

const control = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const text = (max: number) => z.string().max(max).transform((s) => s.replace(control, ""));

/** One line as the plan keeps it. */
export const readLineSchema = z.strictObject({
  /** Its own name within this plan, so the surveyor's word on it stays with it: t1, t2 and on. */
  id: z.string().regex(/^t[1-9]\d{0,3}$/),
  /** The words exactly as printed. */
  words: text(LINE_WORDS_MAX).pipe(z.string().min(1)),
  kind: z.enum(LINE_KINDS),
  hand: z.enum(["handwritten", "stamp"]).optional(),
  clear: z.enum(CLARITY),
  /** The scan it was read from, counted from 1 in the plan's list of scans, its page and the part of the page. */
  file: z.number().int().min(1).max(SOURCES_MAX).optional(),
  page: z.number().int().min(1).max(60).optional(),
  part: z.enum(PAGE_PARTS).optional(),
  /** The details of the new plan the same read filled from these words, by their keys. */
  for: z.array(z.string().min(1).max(80)).max(LINE_KEYS_MAX).optional(),
  /** In how many places the paper writes it, when more than one (two wells, one neighbour's land on two sides). */
  times: z.number().int().min(2).max(TIMES_MAX).optional(),
});
export type ReadLine = z.infer<typeof readLineSchema>;

/**
 * The old plan's own number, dates, surveyor, lot and scale as printed, and the earlier plan its title cites: what the new plan
 * takes when it is the same plan made again, and what it cites when it is a new survey of the land. Text as printed, never worked out.
 */
export const ownFactsSchema = z.strictObject({
  planNumber: text(40).optional(),
  planDate: text(40).optional(),
  surveyedOn: text(40).optional(),
  by: text(80).optional(),
  byDesignation: text(60).optional(),
  lot: text(40).optional(),
  scale: text(40).optional(),
  citedNumber: text(40).optional(),
  citedDate: text(40).optional(),
  citedBy: text(80).optional(),
  citedByDesignation: text(60).optional(),
  citedLots: text(80).optional(),
});
export type OwnFacts = z.infer<typeof ownFactsSchema>;
export const OWN_FACTS = ["planNumber", "planDate", "surveyedOn", "by", "byDesignation", "lot", "scale", "citedNumber", "citedDate", "citedBy", "citedByDesignation", "citedLots"] as const satisfies readonly (keyof OwnFacts)[];

/** What the new plan is, beside the old one: the same plan made again, or a new survey of the land that cites it. */
export const PLAN_AS = ["resurvey", "same"] as const;
export type PlanAs = (typeof PLAN_AS)[number];

/** The surveyor's own word on a line: the plan has it right as it stands, or it is left off the new plan. */
export const SETTLED = ["right", "off"] as const;
export type Settled = (typeof SETTLED)[number];

/*
 * The reader's answer. Every part is required and plain text, so the form stays small for the model; empty words mean "not printed".
 * No length limits here: an answer is checked against this form after it arrives, and limits are applied line by line when it's kept.
 */
export const InventoryOutputSchema = z.object({
  lines: z.array(
    z.object({
      words: z.string().describe("The writing exactly as it is on the paper, character for character: the same spelling, capitals, abbreviations, punctuation and figures. Never expanded, translated, corrected or tidied"),
      kind: z
        .enum(LINE_KINDS)
        .describe(
          "heading: a heading or caption; title: the sentence that describes the land; plan_number: the plan's own number or another plan or file number; date: a date with the words that say what it is for; surveyor: a surveyor's name, title, address or registration; lot: a lot's letter or number; boundary: a line of the bounded-as-follows description; neighbour: land named beside the land; road: a road, path or drain with its direction words; feature: a thing marked on the drawing by a word or code; reference: one row of the Reference, its code and its meaning; scale; north: words at the north arrow; extent: an extent written as words; note: a note, remark, statement or certificate; stamp: a stamp, seal or registration mark; other: anything else",
        ),
      hand: z.enum(HANDS).describe("printed, handwritten (written or corrected by hand) or stamp"),
      file: z.string().describe("Which of the files you were given shows it, as a figure: 1 for the first"),
      page: z.string().describe("The page of that file, as a figure: 1 for a photo"),
      part: z.enum(PAGE_PARTS).describe("Where on that page it is"),
      clear: z.enum(CLARITY).describe("clear: every character is plain to see; partly: a character is faint, smudged or could be another; unclear: you can't be sure of it"),
    }),
  ),
  own: z
    .object({
      planNumber: z.string().describe("The old plan's own number as printed, without the words Plan No., or empty"),
      planDate: z.string().describe("The date of the old plan itself (often under the surveyor's name), as printed, or empty"),
      surveyedOn: z.string().describe("The date printed after Surveyed on, as printed, or empty"),
      by: z.string().describe("The surveyor who made the old plan, as printed, or empty"),
      byDesignation: z.string().describe("That surveyor's title as printed, such as Licensed Surveyor & Leveller, or empty"),
      lot: z.string().describe("The old plan's own lot, its letter or number alone, as in marked lot X: X; empty when it has several or none"),
      scale: z.string().describe("The scale as printed, such as 1:500, or empty"),
      citedNumber: z.string().describe("Only when the old plan's own title says it was a resurvey or subdivision of a lot in an earlier plan: that earlier plan's number, else empty"),
      citedDate: z.string().describe("That earlier plan's date as printed, or empty"),
      citedBy: z.string().describe("The surveyor who made that earlier plan, as printed, or empty"),
      citedByDesignation: z.string().describe("That surveyor's title as printed, or empty"),
      citedLots: z.string().describe("The lot or lots of that earlier plan, without the word lot, as in lot 4C/2: 4C/2; or empty"),
    })
    .describe("The old plan's own facts. All empty for a deed"),
  cut: z.enum(["no", "yes"]).describe("yes when the paper has more writing than you listed, else no"),
});
export type InventoryOutput = z.infer<typeof InventoryOutputSchema>;
