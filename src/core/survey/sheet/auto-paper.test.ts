/**
 * Stage 362 (ADR 0370): what the automatic paper does, and why it doesn't go to a larger sheet when the sheet's own text doesn't fit.
 * Synthetic sample plans only; the name is made up for its length.
 */
import { describe, expect, it } from "vitest";
import { crsById } from "../crs";
import type { SurveyDocument } from "../document";
import { SAMPLE_POINTS, sampleDocument } from "../fixtures";
import { computeLots } from "../lots";
import { composeSheet, type SurveyorDetails } from "./compose";
import { SRI_LANKA_CADASTRAL_V1 } from "./template";

const surveyor = (name: string): SurveyorDetails => ({ name, designation: "Licensed Surveyor", registration: "", address: "", contact: "" });

function compose(change: (d: SurveyDocument) => void, name = "A. B. Sample") {
  const d = sampleDocument();
  d.settings.template = "classic";
  change(d);
  return composeSheet({ template: SRI_LANKA_CADASTRAL_V1, document: d, points: SAMPLE_POINTS, lots: computeLots(SAMPLE_POINTS, d.lots), crs: crsById("SLD99"), crsConfirmation: "Test", surveyor: surveyor(name), approval: null });
}

const stops = (s: ReturnType<typeof compose>) => s.findings.filter((f) => f.blocks.includes("export"));
const codes = (s: ReturnType<typeof compose>) => stops(s).map((f) => f.code);

/** A name too wide for the header of a portrait sheet. */
const LONG = "Sample Surveyor With A Name Made Long To Test The Width Of The Header";

describe("the automatic paper", () => {
  it("lands on the first paper the drawing fits: the same sheet as asking for that paper by name", () => {
    const auto = compose((d) => void (d.settings.paper = "auto"));
    expect(codes(auto)).toEqual([]);
    expect(auto.paper).toBe("A4");
    const named = compose((d) => void (d.settings.paper = "A4"));
    expect(auto.scale).toBe(named.scale);
    expect(auto.pages).toEqual(named.pages);
  });

  it("gives the same sheet every time", () => {
    expect(compose((d) => void (d.settings.paper = "auto"))).toEqual(compose((d) => void (d.settings.paper = "auto")));
  });

  it("holds a scale the person chose, and goes to the next paper the drawing fits at it", () => {
    const auto = compose((d) => {
      d.settings.paper = "auto";
      d.settings.scale = 250;
    });
    expect(auto.scale).toBe(250);
    // A4 has no room for the sample at 1:250; a larger sheet does, and nothing stops the export.
    expect(auto.paper).not.toBe("A4");
    expect(codes(auto)).toEqual([]);
  });

  // Why the automatic choice doesn't pass over a sheet whose own text is too wide: every text size is a share of the sheet's height, so
  // a larger sheet is the same layout enlarged.
  it("has no larger sheet to offer a line that's too wide: it is too wide on every size", () => {
    for (const paper of ["A4", "A3", "A2", "A1"] as const) {
      const sheet = compose((d) => void (d.settings.paper = paper), LONG);
      expect(codes(sheet), paper).toContain("TEXT_OVERFLOW");
    }
    const auto = compose((d) => void (d.settings.paper = "auto"), LONG);
    expect(auto.paper).toBe("A4");
    expect(codes(auto)).toContain("TEXT_OVERFLOW");
  });

  it("says what does give a wide line room, and it's true: turning the sheet", () => {
    const portrait = compose((d) => void (d.settings.paper = "A4"), LONG);
    const wide = stops(portrait).find((f) => f.code === "TEXT_OVERFLOW")!;
    expect(wide.action).toBe("Shorten the longest word or line, or turn the sheet to landscape.");
    const landscape = compose((d) => {
      d.settings.paper = "A4";
      d.settings.orientation = "landscape";
    }, LONG);
    expect(codes(landscape)).not.toContain("TEXT_OVERFLOW");
  });
});
