import { describe, expect, it } from "vitest";
import { PROMPT_STORAGE_KEY } from "@/core/agent/prompt-start";
import { SURVEY_HANDOFF_KEY } from "@/core/survey/from-chat";
import { HANDOFF_MAX, handOffPlan, suggestHandOffs } from "./handoff";
import { STUDIO_PROMPT_KEY } from "./protocol";

const talk = [
  { role: "user", content: "Plan a launch week for a bakery." },
  { role: "assistant", content: "Here is a week of posts." },
  { role: "user", content: "  Make the Friday post warmer.  " },
  { role: "assistant", content: "Done." },
];

describe("an answer's hand-off", () => {
  it("opens each space at its own page", () => {
    expect(handOffPlan("images", talk).href).toBe("/app/images");
    expect(handOffPlan("video", talk).href).toBe("/app/video");
    expect(handOffPlan("build", talk).href).toBe("/app/build");
  });

  it("carries the last thing the person asked, trimmed, never the answer", () => {
    expect(handOffPlan("images", talk).text).toBe("Make the Friday post warmer.");
  });

  it("uses the studios' key for pictures and video, and the build box's own key for Build", () => {
    expect(handOffPlan("images", talk).key).toBe(STUDIO_PROMPT_KEY);
    expect(handOffPlan("video", talk).key).toBe(STUDIO_PROMPT_KEY);
    expect(handOffPlan("build", talk).key).toBe(PROMPT_STORAGE_KEY);
  });

  it("cuts a long request to what the boxes take", () => {
    const long = [{ role: "user", content: "a".repeat(HANDOFF_MAX + 500) }];
    expect(handOffPlan("video", long).text).toHaveLength(HANDOFF_MAX);
  });

  it("skips a message that was only files, and carries nothing when nothing was asked", () => {
    expect(handOffPlan("build", [{ role: "user", content: "Draw a logo" }, { role: "user", content: "   " }]).text).toBe("Draw a logo");
    expect(handOffPlan("build", [{ role: "assistant", content: "Hello" }]).text).toBe("");
  });

  it("never puts the request in the address", () => {
    for (const to of ["images", "video", "build", "survey"] as const) expect(handOffPlan(to, talk).href).not.toMatch(/[?#]/);
  });

  it("opens Survey Studio's start screen for a survey plan, carrying no words: its data is worked out apart (stage 359)", () => {
    expect(handOffPlan("survey", talk)).toEqual({ href: "/app/survey/new", key: SURVEY_HANDOFF_KEY, text: "" });
  });
});

describe("offering Survey Studio under an answer (stage 359, ADR 0364)", () => {
  it("is for a request about a land survey's plan, however it is put", () => {
    for (const asked of [
      "Generate a survey plan from this data",
      "generate a SURVEY PLAN from these points:\n1,700000,450000\n2,700000,450020\n3,700020,450020",
      "Can you make survey plans for a land survey I did?",
      "I have a closed traverse, bearings and distances below. Draw it.",
      "Here are the eastings and northings of my land",
      "I need a cadastral plan of lot 4",
      "mata survey plan ekak hadanna one",
      "මගේ ඉඩමේ මැනුම් පිඹුර අඳින්න",
      "මිනින්දෝරු පිඹුරක් හදන්න",
      "මේ ඛණ්ඩාංක වලින් මැනුම් පිඹුරු දෙකක් ඕන",
      "මැනුම් සැලැස්මක් අඳින්න පුළුවන්ද?",
      // The rows first, the request under them: past the first 600 characters.
      `${Array.from({ length: 60 }, (_, i) => `${i + 1},7000${10 + i}.000,4500${10 + i}.000,PEG`).join("\n")}\nGenerate a survey plan from this data`,
    ])
      expect(suggestHandOffs(asked), asked).toContain("survey");
  });

  it("is never for a questionnaire, a plan of something else, or a word that only looks alike", () => {
    for (const asked of [
      "Write a customer satisfaction survey with 10 questions",
      "Analyse this survey data: 12, 15, 9, 22",
      "Summarise the survey results for my boss",
      "Plan my week",
      "Make a floor plan for my house",
      "How do I traverse a linked list in Python?",
      "What does northeasting mean?",
      "Write a business plan for a surveying company",
      "survey the latest news on AI",
      "මැනුම් කටයුතු ගැන කියන්න",
      "මගේ ගෙදර සැලැස්ම අඳින්න",
      // A long message about something else, with the word in its middle only.
      `${"We talked about many things. ".repeat(30)} a survey plan was mentioned once. ${"And then we went on to other things. ".repeat(30)}`,
    ])
      expect(suggestHandOffs(asked), asked).not.toContain("survey");
  });

  it("comes after the spaces and before the desktop app, and alone for a plain request", () => {
    expect(suggestHandOffs("Generate a survey plan from this data")).toEqual(["survey"]);
    expect(suggestHandOffs("a website about my land survey business")).toEqual(["build", "survey"]);
  });
});
