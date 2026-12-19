/** A made-up classic sheet with every kind of words on it, for the lettering tests. SYNTHETIC, like the survey it's drawn from. */
import { crsById } from "../crs";
import type { SurveyDocument } from "../document";
import { SAMPLE_POINTS, sampleDocument } from "../fixtures";
import { computeLots } from "../lots";
import { composeSheet, type ComposedSheet } from "../sheet/compose";
import { withFieldPoints } from "../sheet/field-points";
import type { SceneText } from "../sheet/scene";
import { SRI_LANKA_CADASTRAL_V1 } from "../sheet/template";
import type { PlanInput } from "../view";
import type { Lettering } from "./style";

export const SYNTHETIC_SURVEYOR = { name: "Test Surveyor", designation: "Licensed Surveyor & Leveller", registration: "Reg. 1", address: "1 Sample Road, Testville, Colombo", contact: "000" };

export function letteredDocument(lettering?: Lettering, settings: Partial<SurveyDocument["settings"]> = {}): SurveyDocument {
  const d = sampleDocument();
  const ids = SAMPLE_POINTS.map((p) => p.id);
  const lot = d.lots[0]!;
  return {
    ...d,
    settings: { ...d.settings, template: "classic", orientation: "portrait", paper: "A4", faceDimensions: true, slant: true, ...settings },
    notes: ["A sample note."],
    texts: [{ id: "t2", at: ids[0]!, along: ids[1]!, text: "Drain to the stream" }],
    dimensions: [{ id: "d1", from: ids[0]!, to: ids[1]!, offset: 6 }],
    adjoining: [...d.adjoining, { id: "a9", lot: lot.id, from: lot.points[0]!, to: lot.points[1]!, text: "Land claimed by A. Sample" }],
    fieldPoints: { shown: true, label: "number", hidden: [] },
    ...(lettering ? { lettering } : {}),
  } as SurveyDocument;
}

export function letteredSheet(d: SurveyDocument): ComposedSheet {
  const sheet = composeSheet({
    template: SRI_LANKA_CADASTRAL_V1,
    document: d,
    points: SAMPLE_POINTS,
    lots: computeLots(SAMPLE_POINTS, d.lots),
    crs: crsById("EPSG:5235"),
    crsConfirmation: "Confirmed by Test Person on 2026-12-19",
    surveyor: SYNTHETIC_SURVEYOR,
    approval: null,
  });
  return withFieldPoints(sheet, d, SAMPLE_POINTS, new Set()).sheet;
}

export const textsOf = (s: ComposedSheet): SceneText[] => s.pages.flatMap((p) => p.items.filter((i): i is SceneText => i.kind === "text"));
export const ofRole = (s: ComposedSheet, role: string): SceneText[] => textsOf(s).filter((t) => t.role === role);

/** The same made-up plan as the editor gives it to be drawn. */
export const sampleInput = (lettering?: Lettering): PlanInput => ({
  points: SAMPLE_POINTS,
  document: letteredDocument(lettering),
  crsId: "EPSG:5235",
  crsConfirmation: "Confirmed by Test Person on 2026-12-19",
  surveyor: SYNTHETIC_SURVEYOR,
  approval: null,
});
