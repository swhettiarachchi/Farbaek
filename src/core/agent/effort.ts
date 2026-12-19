/**
 * How hard a run works, as people choose it. Labels only, so the effort
 * picker in the browser never imports routing.ts, which reads the plans.
 */
export const EFFORTS = ["fast", "balanced", "deep"] as const;
export type Effort = (typeof EFFORTS)[number];

export const EFFORT_LABELS: Record<Effort, { title: string; detail: string }> = {
  fast: { title: "Fast", detail: "The least thinking, for small changes. Stretches your usage furthest." },
  balanced: { title: "Balanced", detail: "Thinks as much as most work needs. Recommended." },
  deep: { title: "Deep", detail: "Thinks hardest, for hard problems. Uses your usage faster." },
};
