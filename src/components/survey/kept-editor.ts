/** Which plan editor stays open when the page draws again after a save (stage 365, ADR 0373): see PlanEditorHost. */
export interface KeptEditor {
  /** Which editor this is: a new number is a new editor. */
  n: number;
  versions: readonly number[];
  point: string | null;
}

/** The editor to show for the page's version: the one that's open when the version is its own, else a new one. */
export function keptFor(kept: KeptEditor, version: number, point: string | null): KeptEditor {
  return kept.point === point && kept.versions.includes(version) ? kept : { n: kept.n + 1, versions: [version], point };
}
