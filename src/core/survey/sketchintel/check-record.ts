/**
 * What's kept of an independent check of the plan against the sketch (stage 263, ADR 0271), with the sketch's record: its own module,
 * with nothing but its schema, so the plan document can hold it without importing the check itself.
 */
import { z } from "zod";

/** The most items one check asks about, and the most missing lines it keeps: far more than a sketch draws. */
export const CHECK_LIMITS = { items: 120, missing: 40, note: 200, places: 120 } as const;

const text = (max: number) => z.string().max(max);

export const sketchCheckSchema = z.object({
  model: text(80),
  at: text(40),
  items: z
    .array(z.object({ key: text(80), points: z.array(text(32)).max(500), verdict: z.enum(["drawn", "not_drawn", "unsure"]), note: text(CHECK_LIMITS.note) }))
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
        x: z.number().int().min(0).max(1000),
        y: z.number().int().min(0).max(1000),
        seen: z.enum(["number", "other_number", "mark", "nothing", "unsure"]),
        written: text(32),
        note: text(CHECK_LIMITS.note),
        /** Whether the plan drew the point when it was checked. */
        used: z.boolean().optional(),
      }),
    )
    .max(CHECK_LIMITS.places)
    .optional(),
});
export type SketchCheck = z.infer<typeof sketchCheckSchema>;
