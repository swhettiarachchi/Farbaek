/** The assistant answering for itself (stage 369, ADR 0378): which words are about it, which never are, and what it says. */
import { describe, expect, it } from "vitest";
import { FILE_KINDS, STILL_READYING, helpAsked, helpReply, saysSketch, type HelpAsk, type HelpKind, type HelpWhere } from "./help";
import { NEXT_WORDS } from "./proactive";
import { readyMessages } from "./messages";
import { readCommand } from "./reader";
import { sampleDocument } from "../fixtures";

const kind = (w: string): HelpKind | null => helpAsked(w)?.kind ?? null;

describe("what is said to the assistant itself", () => {
  it("knows a hello, however it's typed", () => {
    for (const w of ["hy", "hi", "Hi!", "hii", "heyy", "Hello", "helloooo", "hello there", "Hi Farbaek", "good morning", "Good Evening sir", "ayubowan", "vanakkam", "hi how are you", "how are you?", "how r u", "hey, how are you doing today?"]) expect(kind(w), w).toBe("hello");
  });

  it("knows a thank you, an OK and a goodbye", () => {
    for (const w of ["thanks", "Thank you", "thank you so much", "ok thanks", "thx bro", "great, thank you for your help", "bohoma sthuthi"]) expect(kind(w), w).toBe("thanks");
    for (const w of ["ok", "OK", "okay good", "nice", "perfect!", "got it", "hari", "good job"]) expect(kind(w), w).toBe("fine");
    for (const w of ["bye", "good night", "see you tomorrow"]) expect(kind(w), w).toBe("bye");
  });

  it("knows being asked what it can do", () => {
    for (const w of ["help", "help me", "what can you do", "What can you do for me?", "who are you?", "what's your name", "how do i use this", "how does this work?", "what can I ask", "how to use the assistant"]) expect(kind(w), w).toBe("can");
  });

  it("knows being asked how to give it a file, misspelt too", () => {
    for (const w of [
      "how survey upload file to assistant",
      "how do i upload a file",
      "How to upload survey files?",
      "upload",
      "upload file",
      "uplod file",
      "where can i upload my csv",
      "add csv file",
      "add a photo",
      "i want to upload a field sketch",
      "can i upload a pdf here",
      "import survey file",
      "where do i add the survey file",
      "which files can you read",
      "what file types are supported",
      "how do I attach the deed",
      "can't upload file",
      "upload survey data",
      "how do i upload the old plan",
      "upload the points file",
      "how do i upload points from total station",
      "add the deed to the plan",
      "put the photo on the plan",
      "choose a file",
      "can i send a photo here",
      "how do i give you a sketch",
      "upload not working",
    ])
      expect(kind(w), w).toBe("files");
  });

  it("never takes an instruction about what a file holds, or a question about one given before, for a file to add", () => {
    for (const w of [
      "add the points from the sketch",
      "add the sketch points to the plan",
      "import the points in the sketch",
      "upload the points from the sketch",
      "add the points from the photo",
      "add points from the deed",
      "add points",
      "drop the sketch points",
      "drop the points from the file",
      "select the points in the sketch",
      "which points are in the file",
      "what is in the deed",
      "how did you read the sketch",
      "is the file uploaded",
      "i uploaded the file",
      "open the pdf",
      "share the pdf",
      "send pdf to me",
      "submit the plan pdf",
      "give me the file",
      "send me the dxf file",
      "where is the file",
      "what is this file",
      "show the sketch",
      "drop the file",
    ])
      expect(kind(w), w).not.toBe("files");
  });

  it("knows photos being called a field sketch, and nothing more than that", () => {
    for (const w of ["this is my field sketch", "It's a sketch", "read the sketch", "here is the field sketch", "add this sketch to the plan", "field sketch", "these are photos of my sketch, please read them"]) expect(saysSketch(w), w).toBe(true);
    for (const w of ["compare this plan with my field sketch", "this is a previous plan, not a sketch", "read it and check the sketch against it", "this is an old plan", "", "the old sketch", "this is not a sketch"]) expect(saysSketch(w), w).toBe(false);
  });

  it("knows print it and download it, and tells asking how from asking to", () => {
    for (const w of ["print", "Print!", "print it", "print the plan", "please print the plan now", "i want to print", "can you print this plan", "print it out"]) expect(helpAsked(w), w).toEqual({ kind: "print" });
    for (const w of ["download", "download the plan", "download pdf", "download it as a pdf", "save as pdf", "save the plan as pdf", "export pdf", "give me the pdf", "make a pdf", "pdf", "i want to download the plan"]) expect(helpAsked(w), w).toEqual({ kind: "download" });
    expect(helpAsked("how do i print the plan")).toEqual({ kind: "print", how: true });
    expect(helpAsked("how can I download it")).toEqual({ kind: "download", how: true });
  });

  it("leaves everything about the plan to the plan's own rules and the model", () => {
    for (const w of [
      "what is missing",
      "is it ready to print",
      "can i print it",
      "what stops printing",
      "print lot details",
      "make the print bigger",
      "prepare for A3 printing",
      "save",
      "save the plan",
      "download the dxf",
      "export it",
      "hello, what is the total area",
      "help me divide the land",
      "add a note saying upload the file tomorrow",
      "add lot 4 from points 1, 2 and 3",
      "add file number 12",
      "village Samplegama",
      "upload the plan to the Survey Department",
      "compare the dates in both plans",
      "import all the details from the old plan",
      "what did the surveyor say",
      "good boundaries",
      "fine line along the fence",
      "thank the land owner in a note",
      "ok hide the point numbers",
      "what is this",
      "ආයුබෝවන්",
      "வணக்கம்",
      "",
      "?",
    ])
      expect(helpAsked(w), w).toBeNull();
  });

  it("never takes a ready message, or the words a question's button sends", () => {
    const sent = [...Object.values(NEXT_WORDS), ...readyMessages({ doc: sampleDocument(), oldPlan: true, canReadOld: true, approved: false, readOnly: false }).flatMap((g) => g.items.map((i) => i.words))];
    // But for the one that is meant to: it presses Print.
    expect(sent.filter((w) => helpAsked(w) !== null)).toEqual(["print the plan"]);
  });

  it("is only a stand-in where the plan's rules have nothing, but for print and download", () => {
    for (const w of ["hy", "thanks", "ok", "good night", "help", "upload file", "how survey upload file to assistant"]) expect(readCommand(w), w).toBeNull();
    // "Bye" ends live talk where it's on; the panel says goodbye where it isn't.
    expect(readCommand("bye")).toEqual({ kind: "control", control: "stop" });
  });
});

describe("what it answers", () => {
  const where = (more: Partial<HelpWhere> = {}): HelpWhere => ({ points: 24, lots: 3, open: 0, nothing: false, waiting: false, noFiles: null, pressed: false, ...more });
  const say = (ask: HelpAsk, more: Partial<HelpWhere> = {}) => helpReply(ask, where(more));

  it("greets with how the plan stands, as a fact counted from it", () => {
    expect(say({ kind: "hello" }).say).toBe("Hello. This plan has 3 lots and is ready to print. Ask me about it, say what to change, or give me a file.");
    expect(say({ kind: "hello" }, { lots: 1, open: 1 }).say).toContain("This plan has 1 lot, and 1 check is still open.");
    expect(say({ kind: "hello" }, { open: 2 }).say).toContain("2 checks are still open.");
    expect(say({ kind: "hello" }, { lots: 0 }).say).toContain("24 surveyed points, and no lot is drawn through them yet.");
    expect(say({ kind: "hello" }, { points: 0, lots: 0 }).say).toContain("no surveyed points yet");
    expect(say({ kind: "hello" }).presses).toEqual(["add_file", "ready"]);
  });

  it("says how to add a file, what each kind is for, and why when none can be added", () => {
    const r = say({ kind: "files" });
    expect(r.say).toMatch(/^Press Add a file/);
    expect(r.points).toEqual([...FILE_KINDS]);
    expect(r.presses).toEqual(["add_file"]);
    expect(say({ kind: "files" }, { noFiles: "You can look at this plan, not change it." })).toEqual({ say: "Files can't be added here. You can look at this plan, not change it.", points: [], presses: [] });
    expect(say({ kind: "can" }, { noFiles: "No." }).points.join(" ")).not.toMatch(/file you give me/);
  });

  it("says a marked copy is marked, and offers the press where it couldn't press for them", () => {
    expect(say({ kind: "print" }, { pressed: true, open: 2 })).toEqual({ say: 'I\'ve pressed Print, above the sheet. Choose Actual size or 100% in the print window, never Fit to page. Every page is marked "Not finished", because 2 checks are still open. The note under Print says which.', points: [], presses: [] });
    expect(say({ kind: "print" })).toMatchObject({ say: expect.not.stringContaining("Not finished"), presses: ["print", "download"] });
    expect(say({ kind: "download" }, { pressed: true }).say).toBe("I've pressed Download PDF: the file goes to your downloads.");
    expect(say({ kind: "print" }, { nothing: true, open: 1 }).say).toBe("There is nothing on this plan to print yet.");
    // Pressed while an earlier press was still being made ready: nothing started, and it says so.
    for (const k of ["print", "download"] as const) expect(say({ kind: k }, { busy: true, open: 2 })).toEqual({ say: STILL_READYING, points: [], presses: [] });
  });

  it("never applies a waiting change on an OK: it says the change waits", () => {
    expect(say({ kind: "fine" }, { waiting: true }).say).toMatch(/still waits for you.*"apply"/);
    expect(say({ kind: "fine" }).say).toBe("Good. Say what's next when you're ready.");
    expect(say({ kind: "thanks" }).say).toBe("You're welcome.");
  });

  it("makes no claim of checking, approving or certifying", () => {
    const all = (["hello", "thanks", "fine", "bye", "can", "files", "print", "download"] as const).flatMap((k) => [say({ kind: k }), say({ kind: k }, { waiting: true, open: 3 })]);
    for (const r of all) expect([r.say, ...r.points].join(" ")).not.toMatch(/verified|certif|guarantee|approved|legal|correct\b/i);
  });
});
