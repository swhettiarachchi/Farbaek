/**
 * Saving the plan on the screen (stage 369, ADR 0378): what the save's answer means, in words that say what to do. The browser's part is
 * src/components/survey/save-drawing.ts, and the address it saves to stays the same when Farbaek is updated, so a page left open can
 * still save what was drawn on it.
 */

/** As large as a server action may be here (next.config.ts): a plan with a long old plan read into it is under it. */
export const SAVE_MAX_CHARS = 6_000_000;

export const SAVE_WORDS = {
  /** Nothing answered: the connection, or the server between two versions. */
  unreachable: "The plan couldn't be saved: Farbaek couldn't be reached. Your changes are still here. Check the connection, then save again.",
  /** Something answered that isn't Farbaek's own save: its server is restarting. */
  restarting: "The plan isn't saved yet: Farbaek is being updated. Your changes are still here. Wait a minute, then save again.",
  /** Farbaek answered, and something went wrong there. */
  failed: "The plan couldn't be saved: something went wrong at Farbaek. Your changes are still here. Wait a moment, then save again.",
  signedOut: "You're signed out, so the plan isn't saved. Your changes are still here: sign in in another tab, then save again.",
  tooLarge: "This plan is too large to save in one go. Take an old plan you no longer need off it, then save again.",
  unread: "The plan couldn't be saved: some of its settings aren't valid. Reload and try again.",
} as const;

/** `unsent`: no answer of Farbaek's came back, so whether it was saved isn't known. */
export type Saved = { status: "done"; message: string; version?: number } | { status: "error"; message: string; version?: undefined; unsent?: true };

/** The answer to a save, from its HTTP status and what it said (null when that wasn't JSON). */
export function savedFrom(status: number, body: unknown): Saved {
  const b = body !== null && typeof body === "object" ? (body as Record<string, unknown>) : null;
  const message = typeof b?.message === "string" && b.message.trim() ? b.message : null;
  if (status === 200 && b?.status === "done" && message) return { status: "done", message, ...(typeof b.version === "number" && Number.isInteger(b.version) ? { version: b.version } : {}) };
  // Farbaek's own refusal, in its own words.
  if (b?.status === "error" && message) return { status: "error", message };
  if (status === 401) return { status: "error", message: SAVE_WORDS.signedOut };
  if (status === 413) return { status: "error", message: SAVE_WORDS.tooLarge };
  // What stands in front of Farbaek answers for it while a new version starts; its own address is missing only on an older one.
  return { status: "error", message: [404, 502, 503, 504].includes(status) ? SAVE_WORDS.restarting : SAVE_WORDS.failed, unsent: true };
}
