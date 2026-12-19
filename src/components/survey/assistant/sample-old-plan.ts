import { sampleOldPlanSvg, sampleRawRead } from "@/core/survey/oldplan/sample";

/** The sample old plan with its picture, for this screen only. Loaded when it's asked for. */
export function sampleOldPlan() {
  const raw = sampleRawRead(new Date());
  const url = URL.createObjectURL(new Blob([sampleOldPlanSvg()], { type: "image/svg+xml" }));
  return { raw, pictures: new Map(raw.sources.map((s) => [s.sha256, url])) };
}
