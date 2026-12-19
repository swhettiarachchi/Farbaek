/**
 * What the assistant answers by itself when the words aren't about the plan (stage 369, ADR 0378): a hello, a thank you, what it can do, how
 * to give it a file, and "print it" or "download the plan", which press those controls.
 *
 * These are read by tested rules, so they are answered at once, cost nothing and work with the AI off. Each reads the whole message: a
 * word it doesn't know leaves everything to the model, so nothing about the plan is ever answered with small talk. A hello in Sinhala or
 * Tamil script goes to the model too, which answers in that language.
 */
import { lettersApart } from "./questions";

export type HelpKind = "hello" | "thanks" | "fine" | "bye" | "can" | "files" | "print" | "download";

/** A button under a reply. */
export type HelpPress = "add_file" | "ready" | "print" | "download" | "export";

export interface HelpAsk {
  kind: HelpKind;
  /** Asked how it is done, rather than asked to do it: the way is said, with its button, and nothing is pressed for them. */
  how?: true;
}

const list = (s: string) => new Set(s.split(" "));

/** The words plainly: lower case, no marks, and "hiii" as "hi". */
function plain(original: string): string {
  return original
    .normalize("NFKC")
    .replace(/[’‘]/g, "'")
    .toLowerCase()
    .replace(/'(?=s\b|re\b|m\b|ll\b|d\b|ve\b|t\b)/g, "")
    .replace(/[^\p{L}\p{N}\p{M}?]+/gu, " ")
    .replace(/\?/g, " ")
    .replace(/([a-z])\1{2,}/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

const CALLED = "(?: (?:there|farbaek|assistant|sir|madam|miss|bro|brother|dear|friend|machan|again|all|everyone|buddy))*";
const HOW_ARE = "(?:how (?:are|r) (?:you|u)(?: (?:doing|today|now))*|hows it going|kohomada)";
const HELLO = new RegExp(`^(?:(?:hi+|hy+|he+y+|helo+|hello+|hallo|hullo|hola|yo|gm|greetings|good (?:morning|afternoon|evening|day)|ayubowan|ayubovan|vanakkam)${CALLED}(?: ${HOW_ARE})?${CALLED}|${HOW_ARE}${CALLED})$`);
const THANKS = new RegExp(`^(?:(?:ok|okay|great|good|nice|perfect|super|well|many) )*(?:thanks|thank you|thank u|thankyou|thx|tnx|tks|ty|sthuthi|sthuthiyi|bohoma sthuthi|istuti|nandri)(?: (?:so much|very much|a lot|you|for (?:the|your) help))*${CALLED}$`);
const FINE = /^(?:(?:ok|okay|okey|k|kk|great|good|nice|perfect|super|cool|fine|excellent|awesome|alright|all right|understood|got it|sure|noted|hari|well done|good job|good work|nice work|very good|very nice)(?: |$))+$/;
const BYE = new RegExp(`^(?:bye|bye bye|goodbye|good bye|good night|see you|see you later|see you tomorrow)${CALLED}$`);
const CAN =
  /^(?:help|help me|please help|please help me|i need help|can you help|can you help me|who are you|what are you|whats your name|what is your name|what (?:can|could) (?:you|u|this|it|the assistant) do(?: (?:for me|here|now))*|what do you do|what (?:can|should|do) i (?:ask|say|type|do)(?: (?:you|here|now|to you))*|how (?:do|does|can|to|should) (?:i |we )?(?:use|work with) (?:you|this|it|the assistant|this assistant)|how (?:do|does) (?:you|this|it|the assistant) work|what are your (?:features|functions|options)|menu|options|commands|start)$/;

// ---- A file to give it ---------------------------------------------------------------------------------------------------------------------

/** Words that mean a file's way in by themselves. */
const SURELY = list("upload uploading attach attaching");
/** Words that mean it beside a file: "add a photo", "import the survey file". */
const GIVE = list("add adding import importing put insert load browse");
/** Words that mean it only when asked how, or of a file with no name: "how do I send a photo", "choose a file". */
const PERHAPS = list("send give drop paste choose select bring scan");
const FILE = list(
  "file files csv txt excel xlsx xls spreadsheet workbook sdr gsi dxf dwg geojson landxml jobxml jxl xml dat pdf document documents photo photos picture pictures image images pic pics scan scans sketch sketches deed deeds jpg jpeg png folder attachment attachments data survey points point plan paper instrument leica sokkia trimble topcon",
);
/** What names a file by itself: "survey", "points" and "plan" only do beside an upload. */
const SURELY_FILE = list("file files csv excel xlsx xls spreadsheet workbook sdr gsi dxf dwg geojson landxml jobxml jxl pdf document documents photo photos picture pictures image images pic pics scan scans sketch sketches deed deeds jpg jpeg png attachment attachments");
const AROUND = list(
  "how where can could do does i we you u it a an the to in into on onto here this that these those my our your for from of is are there any way button option please want need would like new more another other old older previous field book total station farbaek assistant chat also and or with what which type types kind kinds format formats supported accept accepts take takes read reads must should now first again me show tell about get not work working see cant cannot able",
);
/** A misspelt "upload", the word people ask with: "uplod", "uplode", "aplod". Never "uploaded": that is about a file given already. */
const isUpload = (w: string) => !w.endsWith("ed") && w.length >= 5 && w.length <= 8 && /^[au]p/.test(w) && lettersApart(w, "upload", 2) <= 2;

const ASKS_HOW = /^(?:please )?(?:how|where|can i|could i|can we|show me how|tell me how)\b/;
/** What a paper or a file holds, or a place in it: "the points from the sketch", "what is in the deed". That is about the plan. */
const WHAT_IT_HOLDS = new RegExp(`\\b(?:from|in|of|on) (?:(?:the|this|that|these|those|my|our|your|a|an|old|older|previous|new|field|survey) )*(?:${[...SURELY_FILE].join("|")})\\b`);
/** "Choose a file", "send photos": a kind of file and nothing else. "The" one is a file already spoken of. */
const ANY_FILE = /^(?:please )?(?:send|drop|paste|choose|select|scan|bring)(?: (?:a|my|another|new|survey|csv|excel|field))* (?:files?|photos?|pictures?|images?|documents?|sketch(?:es)?)$/;
const WHICH_FILES = /^(?:which|what)(?: (?:kinds?|types?))?(?: of)?(?: (?:survey|the))? (?:files?|formats?|documents?|photos?|pictures?)\b.*\b(?:supported|accepts?|takes?|reads?|give|add)\b/;

function filesAsked(words: readonly string[]): boolean {
  if (words.length === 0 || words.length > 18) return false;
  const all = words.map((w) => (SURELY.has(w) || GIVE.has(w) || PERHAPS.has(w) || FILE.has(w) || AROUND.has(w) ? w : isUpload(w) ? "upload" : null));
  if (all.some((w) => w === null)) return false;
  const known = all as string[];
  const said = known.join(" ");
  const surely = known.some((w) => SURELY.has(w));
  const how = ASKS_HOW.test(said);
  // Points are the plan's: adding them, choosing them or asking after them is an instruction, whatever they were read from.
  if (/\bpoints?\b/.test(said) && !/\bpoints? files?\b/.test(said) && !(surely && (how || !WHAT_IT_HOLDS.test(said)))) return false;
  if (surely) return true;
  if (WHICH_FILES.test(said)) return true;
  // "Give me the file" asks for one, and what a file holds is the plan's business.
  if (!known.some((w) => SURELY_FILE.has(w)) || /\bme\b/.test(said.replace(/^(?:show|tell) me how/, "")) || WHAT_IT_HOLDS.test(said)) return false;
  return known.some((w) => GIVE.has(w)) || ANY_FILE.test(said) || (how && known.some((w) => PERHAPS.has(w)) && !known.includes("pdf"));
}

const SKETCH_WORDS = list("this these it its they them here is are a an the my our your field hand rough survey surveyors sketch sketches photo photos picture pictures image images page pages of please read add use upload take as and to on onto into plan put");

/**
 * Words given with photos that say the photos are a field sketch, and nothing else: "this is my field sketch", "read the sketch", "add this
 * sketch to the plan". Any other word ("compare", "not", "old") means something more is asked, and the photos stay what they were.
 */
export function saysSketch(original: string): boolean {
  const words = plain(original).split(" ");
  return words.length <= 14 && words.some((w) => w === "sketch" || w === "sketches") && words.every((w) => SKETCH_WORDS.has(w));
}

// ---- Print and download ------------------------------------------------------------------------------------------------------------------

const ASKING = "(?:please |now |ok |just |can you |could you |you can |i want to |i want |i need to |i need |id like to |let me |lets |go and )*";
const THE_PLAN = "(?: (?:it|this|that|the|my|our|a|plan|survey|sheet|drawing|copy|out|off|for me|now|please|immediately|today|quickly|again))*";
const PRINT_IT = new RegExp(`^${ASKING}print${THE_PLAN}$`);
const AS_PDF = "(?: (?:as|to|in|into)(?: a| an| the)? pdf(?: file| format)?)?";
const DOWNLOAD_IT = new RegExp(
  `^${ASKING}(?:download${THE_PLAN}(?: pdf(?: file)?)?${AS_PDF}${THE_PLAN}|(?:save|export|make|create|get|give me|send me)${THE_PLAN}(?: pdf(?: file)?| (?:as|to|in|into)(?: a| an| the)? pdf(?: file| format)?)${THE_PLAN}|pdf)$`,
);
const HOW_TO = /^(?:how (?:do|can|could|should|to|shall) (?:i |we |you )?|where (?:do|can) (?:i |we )|where is (?:the )?)/;

/** What the words ask of the assistant itself, or null when they are about the plan, or beyond these rules. */
export function helpAsked(original: string): HelpAsk | null {
  const t = plain(original);
  if (!t || t.length > 160) return null;
  if (HELLO.test(t)) return { kind: "hello" };
  if (THANKS.test(t)) return { kind: "thanks" };
  if (FINE.test(t)) return { kind: "fine" };
  if (BYE.test(t)) return { kind: "bye" };
  if (CAN.test(t)) return { kind: "can" };
  if (PRINT_IT.test(t)) return { kind: "print" };
  if (DOWNLOAD_IT.test(t)) return { kind: "download" };
  const how = HOW_TO.exec(t);
  if (how) {
    const rest = t.slice(how[0].length);
    if (PRINT_IT.test(rest)) return { kind: "print", how: true };
    if (DOWNLOAD_IT.test(rest)) return { kind: "download", how: true };
  }
  return filesAsked(t.split(" ")) ? { kind: "files" } : null;
}

/** Asked to press Print or Download, read before anything else: the reader's own rules only say whether the plan is ready. */
export const pressesAsked = (original: string): HelpAsk | null => {
  const a = helpAsked(original);
  return a && (a.kind === "print" || a.kind === "download") ? a : null;
};

// ---- What it says --------------------------------------------------------------------------------------------------------------------------

export interface HelpWhere {
  points: number;
  lots: number;
  /** Checks that mark a print "Not finished". */
  open: number;
  /** There is nothing on the sheet, so nothing can be printed. */
  nothing: boolean;
  /** Something waits for the surveyor's press in the conversation. */
  waiting: boolean;
  /** Why no file can be given here, or null. */
  noFiles: string | null;
  /** Print or Download was pressed for them, just now. */
  pressed: boolean;
  /** It couldn't be pressed: the plan is still being saved, or made ready from the press before. */
  busy?: boolean;
}

export interface HelpReply {
  say: string;
  points: string[];
  presses: HelpPress[];
}

/** A press of Print or Download while an earlier one, or a save, is still being seen to. */
export const STILL_READYING = "The plan is still being saved or made ready from the last press. Ask again when that's done.";

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** How the plan stands, in a sentence. */
function standing(w: HelpWhere): string {
  if (w.points === 0) return "This plan has no surveyed points yet: the survey file comes first.";
  if (w.lots === 0) return `This plan has ${count(w.points, "surveyed point", "surveyed points")}, and no lot is drawn through them yet.`;
  return `This plan has ${count(w.lots, "lot", "lots")}${w.open === 0 ? " and is ready to print" : `, and ${count(w.open, "check is", "checks are")} still open`}.`;
}

/** What a file can be, said in one place: the reply, the empty conversation and the drop area all mean the same. */
export const FILE_KINDS = [
  "A survey file: CSV, text, Excel, SDR, GSI, JobXML, LandXML, GeoJSON or DXF. Its points are read here and counted against the plan's.",
  "An old plan: a photo, a scan or a PDF. What this plan doesn't have is set beside it, for you to choose from.",
  "A field sketch: a photo. It is read against the surveyed points.",
  "The deed: a photo or a PDF. What it says goes into the title, for you to confirm.",
] as const;

const marked = (w: HelpWhere) => (w.open > 0 ? ` Every page is marked "Not finished", because ${count(w.open, "check is", "checks are")} still open. The note under Print says which.` : "");

export function helpReply(ask: HelpAsk, w: HelpWhere): HelpReply {
  const add: HelpPress[] = w.noFiles ? [] : ["add_file"];
  switch (ask.kind) {
    case "hello":
      return { say: `Hello. ${standing(w)} Ask me about it, say what to change, or give me a file.`, points: [], presses: [...add, "ready"] };
    case "thanks":
      return { say: w.waiting ? "You're welcome. Something above still waits for your answer." : "You're welcome.", points: [], presses: [] };
    case "fine":
      // "OK" beside a waiting change could mean either, so it never applies one.
      return { say: w.waiting ? 'Something above still waits for you. Press its button, or say "apply" to put it on or "discard" to leave it.' : "Good. Say what's next when you're ready.", points: [], presses: [] };
    case "bye":
      return { say: "Goodbye. Press Save version before you leave if you changed the plan: what you said here is kept with the project.", points: [], presses: [] };
    case "can":
      return {
        say: "I'm the drafting assistant for this plan. Type or talk, in English, Sinhala or Tamil. I can:",
        points: [
          "Answer from the plan: its areas, what is missing, what the checks say, what a short form means.",
          "Change how the sheet looks: the paper, the scale, the layers, where a label sits, and how words are lettered. That is done at once, and you can undo it.",
          "Change what the plan says: the village, a date, a name, a new lot from its points. You see it before it goes on.",
          ...(w.noFiles ? [] : ["Read a file you give me: a survey file, an old plan, a field sketch or the deed."]),
          "Print the plan, or save it as a PDF.",
        ],
        presses: [...add, "ready"],
      };
    case "files":
      if (w.noFiles) return { say: `Files can't be added here. ${w.noFiles}`, points: [], presses: [] };
      return { say: "Press Add a file, under the message box. You can also drop the file on this panel, or paste a photo into the box. It can be:", points: [...FILE_KINDS], presses: ["add_file"] };
    case "print":
      if (w.nothing) return { say: "There is nothing on this plan to print yet.", points: [], presses: add };
      if (w.busy) return { say: STILL_READYING, points: [], presses: [] };
      if (w.pressed) return { say: `I've pressed Print, above the sheet. Choose Actual size or 100% in the print window, never Fit to page.${marked(w)}`, points: [], presses: [] };
      return { say: `Press Print here, or above the sheet. Choose Actual size or 100% in the print window, never Fit to page.${marked(w)}`, points: [], presses: ["print", "download"] };
    case "download":
      if (w.nothing) return { say: "There is nothing on this plan to download yet.", points: [], presses: add };
      if (w.busy) return { say: STILL_READYING, points: [], presses: [] };
      if (w.pressed) return { say: `I've pressed Download PDF: the file goes to your downloads.${marked(w)}`, points: [], presses: [] };
      return { say: `Press Download PDF here, or above the sheet.${marked(w)}`, points: [], presses: ["download", "print"] };
  }
}
