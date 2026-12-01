/**
 * What's kept of an independent check of the plan against the sketch (stage 263, ADR 0271), with the sketch's record: its own module,
 * with nothing but its schema, so the plan document can hold it without importing the check itself.
 */
import { z } from "zod";

/**
 * The largest place on a photo Farbaek keeps, in the photo's own pixels (stage 316): Claude gives where writing is in the pixels of the
 * photo as it sees it, not on a 0 to 1000 scale, so a tall photo's lower part runs past 1000. Far beyond any photo Farbaek sends.
 */
export const PHOTO_MAX = 10_000;

/** The most items one check asks about, and the most missing lines it keeps: far more than a sketch draws. */
export const CHECK_LIMITS = { items: 120, missing: 40, note: 200, places: 120 } as const;

const text = (max: number) => z.string().max(max);

/** What a mark at a point looks like to the check (stage 339): a post's box, a box with a dot (a stone), a circle (a well), another mark. */
export const CHECK_MARKS = ["box", "box_dot", "circle", "other", "none", "unsure"] as const;
/** An S mark on a line, to the check (stage 339): the whole S across it, half an S on one side, or unclear. */
export const CHECK_CLITCH_KINDS = ["full", "half", "unsure"] as const;
/** Which side of the land a half is on, or which stroke of a double wall a whole S is on; unsure when it can't tell. */
export const CHECK_CLITCH_SIDES = ["inside", "outside", "across", "unsure"] as const;

export const sketchCheckSchema = z.object({
  model: text(80),
  at: text(40),
  items: z
    .array(
      z.object({
        key: text(80),
        points: z.array(text(32)).max(500),
        verdict: z.enum(["drawn", "not_drawn", "unsure"]),
        note: text(CHECK_LIMITS.note),
        /** The writing the check reads along the line, letter by letter (stage 339): absent on checks from before it. */
        written: text(120).optional(),
        /**
         * The writing read the right way up at each place it's written along this item's line, on close-ups turned along it (stage 349), in
         * the order the places were sent; empty where the check couldn't tell which way up. Absent when none was, and on checks from before it.
         */
        uprights: z.array(text(120)).min(1).max(4).optional(),
        /** The S marks the check sees on the line (stage 339): absent on checks from before it. */
        clitches: z.array(z.object({ kind: z.enum(CHECK_CLITCH_KINDS), side: z.enum(CHECK_CLITCH_SIDES) })).max(6).optional(),
      }),
    )
    .max(CHECK_LIMITS.items),
  missing: z.array(z.object({ file: text(200), points: z.array(text(32).pipe(z.string().min(1))).min(2).max(60), label: text(120) })).max(CHECK_LIMITS.missing),
  /**
   * What the sketch has where Farbaek puts each surveyed point on the photo (stage 315, ADR 0319): its own number, another number, a mark
   * whose number can't be read, nothing, or unsure. Absent on checks from before it.
   */
  places: z
    .array(
      z.object({
        point: text(32).pipe(z.string().min(1)),
        file: text(200),
        x: z.number().int().min(0).max(PHOTO_MAX),
        y: z.number().int().min(0).max(PHOTO_MAX),
        seen: z.enum(["number", "other_number", "mark", "nothing", "unsure"]),
        written: text(32),
        note: text(CHECK_LIMITS.note),
        /** Whether the plan drew the point when it was checked. */
        used: z.boolean().optional(),
        /** What mark the check sees drawn at the point (stage 339), and the writing beside it: absent on checks from before it. */
        mark: z.enum(CHECK_MARKS).optional(),
        markWriting: text(32).optional(),
      }),
    )
    .max(CHECK_LIMITS.places)
    .optional(),
});
export type SketchCheck = z.infer<typeof sketchCheckSchema>;

/** The most lines, and segments in one line, an ink record keeps (stage 347). */
export const INK_LIMITS = { items: 80, segments: 60 } as const;

/**
 * Ink evidence measured on the photos when they were read (stage 347, ADR 0349): for each line the plan drew from the sketch, each segment
 * between consecutive points, whether pen ink runs along it ("ink"), not ("no_ink") or can't be told ("unclear"), the share of the way with
 * ink, whether its ends are clear of every other surveyed point, and whether both are where their own numbers are read written. No model
 * makes it: `ink.ts` measures the photo's pixels.
 */
export const sketchInkSchema = z.object({
  method: text(16),
  at: text(40),
  items: z
    .array(
      z.object({
        key: text(80),
        points: z.array(text(32)).max(500),
        segments: z
          .array(z.object({ from: text(32), to: text(32), verdict: z.enum(["ink", "no_ink", "unclear"]), cover: z.number().min(0).max(1), alone: z.boolean(), read: z.boolean() }))
          .max(INK_LIMITS.segments),
      }),
    )
    .max(INK_LIMITS.items),
});
export type SketchInk = z.infer<typeof sketchInkSchema>;
