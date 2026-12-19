/** Which of the files given to a plan are taken, and which stay after an update (stage 369, ADR 0378): see use-add-files.ts. */

/** The files there is room for, in the order given, and what is said about the rest. */
export function takeFiles<T>(given: readonly T[], here: number, coming: number, most: number): { taken: readonly T[]; over: string | null } {
  const taken = given.slice(0, Math.max(0, most - here - coming));
  return { taken, over: leftOut(given.length - taken.length, most) };
}

export const leftOut = (n: number, most: number): string | null =>
  n > 0 ? `${n} more ${n === 1 ? "file was" : "files were"} left out: Farbaek takes ${most} at a time. Update the plan with these first, then add the rest.` : null;

interface Given {
  key: string;
  kind: "data" | "photo" | "unread";
}

/**
 * What stays when an update ends: a file given while it ran, which it never saw, and a photo it couldn't read. `gone` are the ones it is
 * done with. The say-so to send photos stands only for the photos it was given for (`agreed`), so any other asks again.
 */
export function whatStays<T extends Given>(items: readonly T[], gone: ReadonlySet<string>, agreed: ReadonlySet<string>): { stay: T[]; consent: boolean } {
  const stay = items.filter((x) => !gone.has(x.key));
  const photos = stay.filter((x) => x.kind === "photo");
  return { stay, consent: photos.length > 0 && photos.every((x) => agreed.has(x.key)) };
}
