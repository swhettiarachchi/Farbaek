import { PROMPT_STORAGE_KEY } from "@/core/agent/prompt-start";
import { readAction } from "./intent";
import { SURVEY_HANDOFF_KEY } from "@/core/survey/from-chat";
import { STUDIO_PROMPT_KEY, type HandOff } from "./protocol";

/** The most a hand-off carries: what the shortest of the three boxes takes. */
export const HANDOFF_MAX = 2_000;

/**
 * Where an answer's chip goes and what it carries (stage 202): the last thing the person asked in this conversation, cut to
 * what the box there takes. The text waits in this browser's storage under `key`, never in the address, and the space puts it
 * in its box for the person to edit. Nothing is made or charged until they press that space's own button. The desktop entry
 * (stage 206) only opens the page for the desktop app: nothing is carried, because nothing in Farbaek sends a request to it.
 * Survey Studio (stage 359, ADR 0364) is handed the person's survey data, not their words: what is carried is worked out apart
 * (src/core/survey/from-chat.ts), so this gives only where it goes and the key it waits under.
 */
export function handOffPlan(to: HandOff, messages: readonly { role: string; content: string }[]): { href: string; key: string; text: string } {
  if (to === "desktop") return { href: "/app/agents", key: STUDIO_PROMPT_KEY, text: "" };
  if (to === "survey") return { href: "/app/survey/new", key: SURVEY_HANDOFF_KEY, text: "" };
  const asked = [...messages].reverse().find((m) => m.role === "user" && m.content.trim())?.content.trim().slice(0, HANDOFF_MAX) ?? "";
  return {
    href: to === "images" ? "/app/images" : to === "video" ? "/app/video" : "/app/build",
    key: to === "build" ? PROMPT_STORAGE_KEY : STUDIO_PROMPT_KEY,
    text: asked,
  };
}

const edge = (list: string) => new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${list})(?![\\p{L}\\p{M}\\p{N}])`, "iu");

/**
 * Words that mean a land survey and nothing else (stage 359). "Survey" alone is a questionnaire as often as a land survey, and "plan"
 * and "traverse" mean many things, so none of them offers Survey Studio by itself.
 */
const SURVEY_WORDS =
  "survey plan|survey plans|survey drawing|survey sheet|land survey|land surveying|land surveyor|cadastral|cadastral plan|closed traverse|traverse closure|traverse survey|bearings and distances|bearing and distance|easting|eastings|northing|northings|boundary survey|plan of survey|survey plan ekak|" +
  // Sinhala: "surveyor's", "survey" or "measurement" and then "plan", in any of its endings (පිඹුරක්, පිඹුරු, සැලැස්මක්, සැලසුම්).
  "(?:මිනින්දෝරු|මැනුම්|මිනුම්) (?:පිඹුර|සැලැස්ම|සැලසුම)[\\p{L}\\p{M}]*";

const WANTS: { to: Exclude<HandOff, "desktop">; re: RegExp }[] = [
  {
    to: "images",
    re: edge("image|images|picture|pictures|photo|logo|poster|illustration|drawing|icon|wallpaper|banner|thumbnail|avatar|sticker|artwork|flyer|pinthurayak|pinthura|pinthure|photo ekak|logo ekak|poster ekak|image ekak|පින්තූරයක්|පින්තූර|ඡායාරූපයක්|ලෝගෝ එකක්|පෝස්ටරයක්"),
  },
  { to: "video", re: edge("video|videos|clip|animation|reel|trailer|short film|intro video|video ekak|clip ekak|වීඩියෝ|වීඩියෝවක්") },
  {
    to: "build",
    re: edge("website|web site|landing page|web app|webapp|web page|webpage|portfolio site|online store|online shop|blog site|dashboard|website ekak|web site ekak|site ekak|web app ekak|වෙබ් අඩවියක්|වෙබ් අඩවි|වෙබ්සයිට්|වෙබ්සයිට් එකක්"),
  },
  { to: "survey", re: edge(SURVEY_WORDS) },
];

/**
 * The places worth offering under an answer (stage 206, ADR 0223), read from what the person asked: a request about a picture
 * offers Images, one about a site offers Build, one about a land survey's plan offers Survey Studio (stage 359), a request to act
 * on the computer offers the desktop app's page. A question about anything else offers none, so an answer about the news isn't
 * followed by "Build a website".
 */
export function suggestHandOffs(question: string): HandOff[] {
  const whole = question.normalize("NFC");
  const text = whole.slice(0, 600);
  // A survey's rows are often pasted first and the request typed under them, so its words are looked for at the end as well.
  const ends = whole.length > 1200 ? `${text}\n${whole.slice(-600)}` : whole;
  const out: HandOff[] = WANTS.filter((w) => w.re.test(w.to === "survey" ? ends : text)).map((w) => w.to);
  if (readAction(question)) out.push("desktop");
  return out;
}
