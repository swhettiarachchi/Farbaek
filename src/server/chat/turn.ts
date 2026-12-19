/**
 * One turn of Farbaek Chat on the server (stage 199, ADR 0213), in two parts so the browser hears a refusal before any stream
 * opens:
 *
 * - prepareTurn checks the request against the person's own conversation, picks the model the plan allows, builds what the model
 *   will read, reserves usage for it (operation chat, or image_generation for a picture), and only then writes the question and
 *   an empty answer. A refusal here writes nothing and costs nothing.
 * - run streams the answer: text as it comes, saved every few seconds and at the end, so a stopped or interrupted answer keeps
 *   what it had. Usage settles to the real cost; a failed answer is refunded, and a stopped one pays only for what was written.
 *   The first answer of a new conversation also gets the AI's short name for it.
 */
import { createHash } from "node:crypto";
import { approxTokens, reserveUnits } from "@/core/billing/rate-card";
import { modelIdForName, modelName } from "@/core/billing/model-names";
import { imageSize } from "@/core/chat/files";
import { mayFallBack, planChatRoute, readQuestion, type ChatCandidate, type ProviderHealth, type RouteSetup } from "@/core/chat/intelligence";
import { CHAT_LIMITS, cleanTitle, titleFrom, type ChatFile, type ChatMessage, type TurnEvent, type TurnRequest } from "@/core/chat/protocol";
import { sniffImage } from "@/core/workspace/images";
import type { ProviderUsage } from "@/server/ai/contract-drafter";
import { CHAT_SYSTEM_PROMPT, TITLE_OUTPUT_TOKENS, type ChatInputMessage, type ChatModel, type ChatOutcome, type ChatPart } from "@/server/ai/chat-model";
import { languageNote, planLanguage } from "@/core/chat/language-plan";
import { modelAt } from "@/core/chat/ladder";
import { computerNote, readAction } from "@/core/chat/intent";
import { memoryNote, memoryOutcomeNote, MEMORY_OFF_NOTE, readRememberRequest, type MemoryOutcome } from "@/core/chat/memory";
import { projectBrief, projectKnownLine, projectLabel, type ProjectFacts } from "@/core/chat/project-brief";
import { offeredChoices } from "@/core/chat/markdown";
import { cleanSummary, newestSummary, summaryContext, summaryDue, summaryInput, SUMMARY_PROMPT, type SavedSummary, type SummaryMessage } from "@/core/chat/summary";
import { checkCitations } from "@/core/web/citations";
import { oneLine, sourceOf, webFailureNote, webNotNeededNote, webOffNote, type WebDoc } from "@/core/web/context";
import { readSearchNeed, soundsLikeRoundup, type NeedReading } from "@/core/web/intent";
import { GAP_PROMPT, PLANNER_PROMPT, plansLocally, searchSkip } from "@/core/web/plan";
import { fitSearchMeta, type SearchMeta } from "@/core/web/sources";
import { GAP_OUTPUT_TOKENS, PLANNER_OUTPUT_TOKENS } from "@/server/web/planner";
import type { ResearchInput, ResearchResult } from "@/server/web/research";
import { IMAGE_OUTPUT_TOKENS, type AspectRatio, type ImageGenerator } from "@/server/ai/gemini-image";
import { log } from "@/server/observability/log";
import { refundUsage, reserveRoom, reserveUsage, resolvePlan, settleUsage, type AiUsageDeps, type ResolvedPlan, type UsageContext } from "@/server/workspace/ai-usage";
import { MESSAGES, codeFromDatabaseError } from "@/server/workspace/use-cases";
import type { ChatWrites, StoredFile } from "./store";

export interface ChatReads {
  path(conversationId: string, leaf: string | null, limit: number): Promise<ChatMessage[] | null>;
  files(ids: string[]): Promise<StoredFile[]>;
  pendingFiles(ids: string[]): Promise<{ id: string; kind: ChatFile["kind"]; size: number; messageId: string | null; conversationId: string | null; generated: boolean }[]>;
  conversation(id: string): Promise<{ id: string; titled: boolean; title: string; projectId: string | null } | null>;
  projectExists(id: string): Promise<boolean>;
  /** The saved summaries of these messages, by message (stage 207). Null when they couldn't be read: then none is used and none is made. */
  summaries?(ids: string[]): Promise<Map<string, SavedSummary> | null>;
  /** What the person asked Farbaek to remember in this workspace, newest first (stage 207). Missing: nothing. */
  memories?(): Promise<string[]>;
  /** The project a conversation is filed under, by name and state (stage 282). Missing or null: the chat is told nothing of it. */
  project?(id: string): Promise<ProjectFacts | null>;
}

export interface TurnDeps {
  /** Metering for Claude: the workspace's own key's log when it has one, otherwise its allowance. */
  claudeUsage: UsageContext & AiUsageDeps;
  /** Metering on Farbaek's keys (OpenAI and images): always the workspace's allowance. */
  usage: UsageContext & AiUsageDeps;
  writes: ChatWrites;
  reads: ChatReads;
  claude: ChatModel | null;
  openai: ChatModel | null;
  images: ImageGenerator | null;
  /** Why images can't be made here, when they can't. */
  imagesOff: string | null;
  openaiConnected: boolean;
  /** The workspace answers on its own Claude key (ADR 0125): its questions stay on that key. */
  claudeOwnKey?: boolean;
  /** Which providers are answering right now, and a way to report each answer's result (provider-health.ts). */
  health?: () => ProviderHealth;
  recordHealth?: (provider: ChatCandidate["provider"], ok: boolean) => void;
  overrides?: RouteSetup["overrides"];
  /** Checks the live web before an answer (stage 205, server/web/research.ts). Missing: every answer says the web couldn't be checked. */
  research?: (input: ResearchInput) => Promise<ResearchResult>;
  /** Runs work after the answer has been sent (a summary of a long conversation, stage 207), so nobody waits for it. Missing: it runs on its own. */
  later?: (work: () => Promise<void>) => void;
  now(): number;
}

export type TurnFailure = { ok: false; status: number; message: string };

export interface PreparedTurn {
  ok: true;
  conversationId: string;
  run(emit: (e: TurnEvent) => void, signal: AbortSignal): Promise<void>;
}

const MANUAL = "Earlier answers in your chats stay readable.";
/** The most an answer may write, thinking included: Claude Sonnet always thinks a little first, so Quick has room for that too. */
const MAX_OUTPUT = { quick: 6_000, balanced: 16_000, thorough: 32_000 } as const;
/**
 * What an answer reserves for when its full length doesn't fit in what's left, longest first (ADR 0377). On Free a full Balanced
 * answer reserves about a third of the month at Claude Sonnet's price, and almost never writes it. An answer that reaches its limit
 * says so and can be continued. One given less room also thinks little, so that its thinking leaves room for the answer.
 */
const SHORTER_ANSWERS = [8_000, 4_096] as const;
/** A roundup is eight stories with their specifics and a reading of the day: more than a quick answer's room, in any script. */
const ROUNDUP_OUTPUT = 9_000;
/** The most a turn waits to read its chat's project (stage 282): after that the answer starts without the brief. */
const PROJECT_READ_MS = 2_500;

/** The work's result, or null when it took longer than `ms`. The work is left to finish by itself. */
function within<T>(ms: number, work: Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}
/** What the model reads at most, estimated: older messages drop off first. */
const CONTEXT_TOKENS = 120_000;
/** Messages read from the branch for context. */
const CONTEXT_MESSAGES = 80;
/** User messages back whose files the model still reads; older files are named only. */
const FILE_TURNS = 3;
const SAVE_EVERY_MS = 3_000;
/** Web text an answer may read, by tier (stage 205): a little for an everyday question, more where an answer is worth more. */
const WEB_TOKENS = { fast: 3_000, standard: 6_000, strong: 8_000, frontier: 8_000 } as const;
/** A deep task reads more, on every tier (stage 206): up to twelve sources in two rounds. */
const DEEP_WEB_TOKENS = 12_000;
/** The web block's own lines beyond the page text: markers, header, up to ten numbered sources, and how a roundup is written (stage 278). */
const WEB_FRAME_TOKENS = 1_000;
/** The planner's instructions and the conversation it reads, at most. What it and a deep task's second call may write is the planner's own. */
const PLANNER_INPUT_TOKENS = 1_500;
/** A deep task's second small call: the task, the searches run and the titles found. */
const GAP_INPUT_TOKENS = 1_200;
/** A summary of a long conversation's earlier part (stage 207): at most about 350 words, with room to think first, which counts. */
const SUMMARY_OUTPUT_TOKENS = 2_500;

/** What a turn answers when its conversation can't take another message. A run with no person there to start a new chat reads it. */
export const CONVERSATION_FULL = "This conversation is as long as a conversation can be. Start a new chat to carry on.";

const CHAT_ERRORS: Record<string, { status: number; message: string }> = {
  CHAT_LIMIT: { status: 409, message: CONVERSATION_FULL },
  FILE_NOT_FOUND: { status: 404, message: "One of the attached files isn't available anymore. Remove it and attach it again." },
  TOO_MANY_FILES: { status: 409, message: "That's more files than a chat can hold at once. Remove some, then try again." },
  INVALID_MESSAGE: { status: 400, message: "Write a message or attach a file first." },
  CANNOT_CONTINUE: { status: 409, message: "Only the last answer, when it stopped part-way, can be continued." },
  ALREADY_ENDED: { status: 409, message: "That answer has already ended." },
  STORAGE_FULL: { status: 409, message: "Your chat files in this workspace have reached 300 MB. Delete older chats with files to make room." },
};

/** A database refusal as the person reads it. */
export function chatFailure(error: string): TurnFailure {
  const known = Object.keys(CHAT_ERRORS).find((code) => error.includes(code));
  if (known) return { ok: false, ...CHAT_ERRORS[known]! };
  const code = codeFromDatabaseError(error);
  const status = code === "NOT_FOUND" ? 404 : code === "FORBIDDEN" || code === "WORKSPACE_SUSPENDED" ? 403 : code === "PAUSED_BY_FARBAEK" ? 503 : 409;
  return { ok: false, status, message: code === "NOT_FOUND" ? "That conversation doesn't exist or isn't yours." : MESSAGES[code] };
}

const refused = (status: number, message: string): TurnFailure => ({ ok: false, status, message });

const FAILED_TEXT: Record<string, string> = {
  REFUSED: "The AI declined to answer that, so it wasn't counted.",
  INCOMPLETE: "The answer didn't finish, so it wasn't counted. If you attached a file, try again without it.",
  NO_ROOM: "The answer used all its room before it began, so it wasn't counted. Try again with Quick, or ask for less at once.",
  PROVIDER_BUSY: "The AI is busy right now, so this wasn't counted. Try again in a minute.",
  PROVIDER_ERROR: "The answer didn't finish, so it wasn't counted. Try again.",
};
const FAILED_IMAGE: Record<string, string> = {
  REFUSED: "The image service declined to make that picture, so it wasn't counted. Reword the description and try again.",
  INCOMPLETE: "No picture came back, so it wasn't counted. Try again, or reword the description.",
  PROVIDER_BUSY: "The image service is busy, so this wasn't counted. Try again in a minute.",
  PROVIDER_ERROR: "The picture wasn't made, so it wasn't counted. Try again in a minute.",
};

function fileTokens(f: { kind: ChatFile["kind"]; size: number }): number {
  if (f.kind === "image") return 1_600;
  if (f.kind === "pdf") return Math.min(100_000, Math.ceil(f.size * 0.08));
  return Math.ceil(f.size / 3);
}

function messageTokens(m: { content: string; files: { kind: ChatFile["kind"]; size: number }[] }, withFiles: boolean): number {
  return approxTokens(m.content) + 8 + (withFiles ? m.files.reduce((n, f) => n + fileTokens(f), 0) : m.files.length * 12);
}

interface ContextMessage {
  id: string;
  role: "user" | "assistant";
  kind: "text" | "image";
  content: string;
  status: ChatMessage["status"];
  files: { id: string; name: string; kind: ChatFile["kind"]; size: number; generated: boolean }[];
}

/** The messages the model reads: the branch, newest last, trimmed to fit, with files for the last few questions only. */
export function fitContext(messages: ContextMessage[], budget: number = CONTEXT_TOKENS): { kept: ContextMessage[]; withFiles: Set<string>; tokens: number } {
  const withFiles = new Set<string>();
  let turns = 0;
  for (let i = messages.length - 1; i >= 0 && turns < FILE_TURNS; i--) {
    const m = messages[i]!;
    if (m.role === "user" && m.files.length > 0) {
      withFiles.add(m.id);
      turns++;
    }
  }
  const kept: ContextMessage[] = [];
  let tokens = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!;
    const cost = messageTokens(m, withFiles.has(m.id));
    if (kept.length > 0 && tokens + cost > budget) break;
    kept.unshift(m);
    tokens += cost;
  }
  // The model's conversation starts with a question.
  while (kept.length > 1 && kept[0]!.role !== "user") kept.shift();
  return { kept, withFiles, tokens };
}

/** Adds this turn's web results after the person's latest message, for the model only (stage 205). */
function withContext(messages: ChatInputMessage[], text: string): void {
  const last = [...messages].reverse().find((m) => m.role === "user");
  if (last) last.parts.push({ type: "context", text });
}

/** When this server has no live web search set up: the answer says so, honestly. */
function noResearch(now: number): ResearchResult {
  const at = new Date(now);
  const reason = "live web search isn't set up on this server";
  return { context: webFailureNote(reason, at), meta: { at: at.toISOString(), status: "failed", queries: [], reason, sources: [] }, plannerUsage: null, docs: [] };
}

/** Turns the kept messages into the model's input, reading file contents for the ones that carry them. */
async function toModelInput(reads: ChatReads, context: { kept: ContextMessage[]; withFiles: Set<string> }): Promise<ChatInputMessage[]> {
  const ids = context.kept.filter((m) => context.withFiles.has(m.id)).flatMap((m) => m.files.map((f) => f.id));
  const contents = new Map((await reads.files(ids)).map((f) => [f.id, f]));
  const out: ChatInputMessage[] = [];
  for (const m of context.kept) {
    const parts: ChatPart[] = [];
    if (m.role === "user") {
      for (const f of m.files) {
        const stored = context.withFiles.has(m.id) ? contents.get(f.id) : undefined;
        if (!stored) {
          parts.push({ type: "text", text: `[${f.name} was attached earlier in the conversation.]` });
          continue;
        }
        if (stored.kind === "image") parts.push({ type: "image", mime: stored.mime, data: stored.content });
        else if (stored.kind === "pdf") parts.push({ type: "pdf", name: stored.name, data: stored.content });
        else parts.push({ type: "document", name: stored.name, text: Buffer.from(stored.content, "base64").toString("utf8") });
      }
      parts.push({ type: "text", text: m.content });
    } else if (m.kind === "image") {
      parts.push({ type: "text", text: m.status === "complete" ? "[An image was made for this request with Farbaek's image tool.]" : "[The image wasn't made.]" });
    } else {
      parts.push({ type: "text", text: m.content || "(no answer)" });
    }
    // Two messages from the same side in a row are joined, as the providers expect turns to alternate.
    const last = out[out.length - 1];
    if (last && last.role === m.role) last.parts.push(...parts);
    else out.push({ role: m.role, parts });
  }
  return out;
}

const asContext = (m: ChatMessage): ContextMessage => ({ id: m.id, role: m.role, kind: m.kind, content: m.content, status: m.status, files: m.files.map((f) => ({ id: f.id, name: f.name, kind: f.kind, size: f.size, generated: f.generated })) });

/**
 * The longest note Farbaek's own server may put beside a message. An agent's run carries its notes from earlier runs there
 * (`AGENT_RUN_NOTE_MAX`, ADR 0282), and a run started from a link is told there how the caller's text is marked (ADR 0284): cut
 * shorter, a run would be told it has notes and be given none of them. It is counted in the turn's reservation like the rest of
 * what the model reads.
 */
export const SERVER_NOTE_MAX = 6_000;
/**
 * The most text from outside Farbaek that the server may put beside a message: what another app sent through a task's link
 * (`LINK_PAYLOAD_MAX` and its two marking lines). It travels as a part of its own, after the note and never joined to it, so
 * nothing in it sits in the same block as the server's own words.
 */
export const SERVER_DATA_MAX = 2_200;

/** Checks the turn, reserves usage and writes the question and an empty answer. Nothing is written when it fails. */
export async function prepareTurn(deps: TurnDeps, input: { orgId: string; userId: string; request: TurnRequest; note?: string; data?: string }): Promise<TurnFailure | PreparedTurn> {
  const { orgId, userId, request } = input;
  // A note from Farbaek's own server beside the person's message, for the model only: a scheduled run says it is one (ADR 0280).
  // Never from a browser: the turn's route doesn't pass it.
  const serverNote = input.note?.trim() ? input.note.trim().slice(0, SERVER_NOTE_MAX) : null;
  // Text from outside that the server vouches for only as data (a call to a task's link): its own part, after the note.
  const serverData = input.data?.trim() ? input.data.trim().slice(0, SERVER_DATA_MAX) : null;
  const actor = userId;

  // 1. What the turn builds on.
  const conversationId: string | null = request.conversationId;
  let questionParent: string | null = null;
  let base: ChatMessage[] = [];
  let questionText: string | null = null;
  let questionFiles: string[] = [];
  let existingQuestion: ChatMessage | null = null;
  let continuing: ChatMessage | null = null;
  let conversationTitled = false;
  let conversationProject: string | null = null;

  if (conversationId) {
    const conversation = await deps.reads.conversation(conversationId);
    if (!conversation) return refused(404, "That conversation doesn't exist or isn't yours.");
    // Named by the person; the question's first words are only a stand-in until the AI names it.
    conversationTitled = conversation.titled;
    conversationProject = conversation.projectId;
  }

  if (request.action === "send") {
    questionText = request.text;
    questionFiles = request.files;
    questionParent = request.parentId;
    if (request.parentId) {
      if (!conversationId) return refused(400, "That message isn't in a conversation.");
      const path = await deps.reads.path(conversationId, request.parentId, CONTEXT_MESSAGES);
      if (!path || path.length === 0 || path[path.length - 1]!.role !== "assistant") return refused(404, "That conversation doesn't exist or isn't yours.");
      if (path[path.length - 1]!.status === "streaming") return refused(409, "Wait for the answer to finish, or stop it, before asking again.");
      base = path;
    } else if (conversationId) {
      return refused(400, "That message isn't in this conversation.");
    }
    if (request.projectId && !conversationId && !(await deps.reads.projectExists(request.projectId))) return refused(404, "That project doesn't exist or isn't in this workspace.");
  } else {
    const path = await deps.reads.path(conversationId!, request.messageId, CONTEXT_MESSAGES);
    const target = path?.[path.length - 1];
    if (!path || !target || target.id !== request.messageId) return refused(404, "That message doesn't exist or isn't yours.");
    if (request.action === "edit") {
      if (target.role !== "user") return refused(400, "Only your own messages can be edited.");
      questionText = request.text;
      questionFiles = request.files;
      questionParent = target.parentId;
      base = path.slice(0, -1);
    } else if (request.action === "regenerate") {
      if (target.role !== "user") return refused(400, "Choose the question to answer again.");
      existingQuestion = target;
      base = path;
    } else {
      if (target.role !== "assistant" || target.kind !== "text" || (target.status !== "stopped" && !(target.status === "complete" && target.meta.stop === "length"))) {
        return refused(409, "Only an answer that stopped part-way can be continued.");
      }
      continuing = target;
      base = path;
    }
  }

  const mode = request.action === "continue" ? "text" : request.mode;
  if (questionText !== null) {
    const trimmed = questionText.trim();
    if (!trimmed && questionFiles.length === 0) return refused(400, "Write a message or attach a file first.");
    if (mode === "image" && (trimmed.length < 3 || trimmed.length > CHAT_LIMITS.imagePrompt)) return refused(400, `Describe the image in 3 to ${CHAT_LIMITS.imagePrompt.toLocaleString("en-US")} characters.`);
  }
  if (mode === "image" && existingQuestion && (existingQuestion.content.trim().length < 3 || existingQuestion.content.length > CHAT_LIMITS.imagePrompt)) {
    return refused(400, `Describe the image in 3 to ${CHAT_LIMITS.imagePrompt.toLocaleString("en-US")} characters.`);
  }

  // Files on a new question: the person's own, either waiting to be sent or (when editing) on this conversation's messages.
  const pending = await deps.reads.pendingFiles(questionFiles);
  if (pending.length !== new Set(questionFiles).size) return refused(404, "One of the attached files isn't available anymore. Remove it and attach it again.");
  if (pending.some((f) => f.messageId !== null && f.conversationId !== conversationId)) return refused(404, "One of the attached files isn't available anymore. Remove it and attach it again.");
  // A picture the AI made in this conversation is a starting point for a new one ("Change it"), never attached to the question.
  const made = pending.filter((f) => f.generated);
  if (made.length > 0 && (mode !== "image" || made.some((f) => f.kind !== "image" || f.conversationId !== conversationId))) {
    return refused(400, "A picture made here can be changed with Create an image switched on. To ask about it, download it and attach it.");
  }
  const madeIds = made.map((f) => f.id);
  questionFiles = pending.filter((f) => !f.generated).map((f) => f.id);

  // 2. The plan, and the model or image tool that answers.
  const plan = await resolvePlan(deps.usage, orgId);
  if (!plan.ok) return refused(503, plan.message);

  const newQuestion: ContextMessage | null =
    questionText !== null
      ? {
          id: "new",
          role: "user",
          kind: "text",
          content: questionText,
          status: "complete",
          files: pending.filter((f) => !f.generated).map((f) => ({ id: f.id, name: "file", kind: f.kind, size: f.size, generated: false })),
        }
      : null;

  if (mode === "image") return prepareImage(deps, { orgId, actor, plan: plan.value, request, conversationId, questionParent, base, questionText, questionFiles, madeIds, newQuestion, existingQuestion, conversationTitled });

  // Farbaek AI's route (ADR 0215): the model best placed for this question, and one from the other provider standing by.
  const setup: RouteSetup = { plan: plan.value.plan, claude: deps.claude !== null, openai: deps.openai !== null && deps.openaiConnected, overrides: deps.overrides, claudeOwnKey: deps.claudeOwnKey ?? false };
  const asked = newQuestion ?? existingQuestion;
  const askedFiles = newQuestion?.files ?? existingQuestion?.files ?? [];
  const questionWords = questionText ?? existingQuestion?.content ?? continuing?.content ?? "";
  const plainRead = readQuestion({
    text: questionWords,
    images: askedFiles.filter((f) => f.kind === "image").length,
    documents: asked ? askedFiles.filter((f) => f.kind !== "image").length : 0,
  });
  // The language to answer in (stage 204, ADR 0221): read from the person's own words in this branch, never stored, and sent as a
  // short note beside the system prompt. The messages themselves go to the model unchanged. Asked again or continued, the question
  // is the last one the person wrote.
  const userTexts = base.filter((m) => m.role === "user").map((m) => m.content);
  const asking = questionText ?? userTexts.pop() ?? "";
  const languagePlan = planLanguage({ message: asking, earlier: userTexts, preference: request.language });
  // What the person asked Farbaek to remember (stage 207, ADR 0224): a short note beside the language note, unless they
  // switched memory off in this browser. Reading it never stops a turn.
  const useMemory = !("memory" in request) || request.memory !== false;
  const remembered = useMemory && deps.reads.memories ? await deps.reads.memories().catch(() => [] as string[]) : [];
  const guidance = languageNote(languagePlan) ?? undefined;
  // It goes beside the person's message, like web results, with no more authority than their own words: never in the instructions.
  const rememberedNote = memoryNote(remembered);
  // The project this chat is filed under (stage 282, ADR 0290): a short brief of it, by name and state, beside the message. A
  // chat started inside a project has it from its first question. It is read as the person, never stops a turn, and they can
  // switch it off in this browser.
  const useProject = !("project" in request) || request.project !== false;
  const briefOf = conversationProject ?? (request.action === "send" && !conversationId ? request.projectId : null);
  const projectFacts = useProject && briefOf && deps.reads.project ? await within(PROJECT_READ_MS, deps.reads.project(briefOf)).catch(() => null) : null;
  const projectNote = projectBrief(projectFacts);
  // What an answer's details say it was told about. A continued answer still says what it was told when it began.
  const toldProject = (projectFacts && projectNote ? projectLabel(projectFacts.name) : null) ?? continuing?.meta.project ?? null;
  // Something to remember in this message: only in a message the person typed, never when one is asked again, and never a
  // choice the model offered and the person tapped (those are the model's words).
  const requested = questionText !== null ? readRememberRequest(questionText) : null;
  const offered = requested ? ([...base].reverse().find((m) => m.role === "assistant" && m.kind === "text")?.content ?? "") : "";
  const spaced = (text: string) => text.replace(/\s+/g, " ").trim();
  const tapped = requested !== null && offeredChoices(offered).some((choice) => spaced(choice) === spaced(questionText ?? ""));
  const remember = tapped ? null : requested;
  const toRemember = remember?.thing ?? null;
  // Live web search (stage 205, ADR 0222): every text question checks the web first, unless it's continuing an answer, only an
  // acknowledgement, or the person switched it off. (Pictures returned earlier.)
  const skip = searchSkip({ action: request.action, mode, text: asking, webOn: "web" in request ? (request.web ?? true) : true });
  // Whether the message needs the web at all (stage 206, ADR 0223), read from its own words: a greeting, a poem or the person's
  // own text to rewrite starts at once; "latest", a price or a request to search is searched; anything unclear is the planner
  // model's to decide. "Check the web" on an answer asks for a search whatever the words look like.
  const forced = "research" in request && request.research === "search";
  // A request to do something on the person's computer (stage 206): Chat can't, and the model is told so in so many words.
  const action = skip ? null : readAction(asking);
  const read0 = skip ? null : readSearchNeed({ text: asking, files: askedFiles.length, year: new Date(deps.now()).getUTCFullYear() });
  // A request to act never outranks words that ask for the web ("open my browser and check today's news" is still searched).
  // A message that only asks for something to be remembered has nothing to look up either.
  const actsOnly = read0 !== null && ((action !== null && (read0.need === "none" || read0.need === "unsure")) || (remember !== null && remember.whole && !read0.explicit));
  const worded: NeedReading | null = !read0 ? null : forced ? { need: read0.need === "deep" ? "deep" : "search", explicit: true, why: "asked to check the web" } : actsOnly ? { need: "none", explicit: false, why: action ? "a request to act on the computer" : "a request to remember something" } : read0;
  // A chat that has its project's record (stage 282): "current", "latest" and "right now" are most often about the project
  // itself, which no search can answer. Unless the person asked for the web in so many words, the planner decides, and is told
  // the record exists.
  const need: NeedReading | null = worded && projectNote && worded.need === "search" && !worded.explicit ? { ...worded, need: "unsure", why: "it may be about the chat's own project" } : worded;
  const notNeeded = need?.need === "none";
  // A roundup of news (stage 280, ADR 0288) is seven or eight stories read from several newsrooms, each with its specifics, and a
  // reading of the day. Its words are few and plain ("tech news today"), so by its words alone it would get a quick answer's
  // room. It is one only when the message is going to the web: "Proofread this: good news, the updates are ready" has the words
  // and is the person's own text to work on, and with the web off there is nothing to round up.
  const roundupAsked = need !== null && !notNeeded && request.action !== "continue" && plainRead.kind !== "code" && soundsLikeRoundup(asking);
  // On a paid plan it is read as analysis that is hard, so it thinks and reads a little more. On Free it doesn't: a roundup is what
  // people ask for daily, and its allowance is small.
  const stepsUp = roundupAsked && plan.value.plan.planId !== "free";
  const read: typeof plainRead = stepsUp ? { ...plainRead, kind: "analysis", difficulty: "hard" } : plainRead;
  // The conversation the search planner may read: the turns before this question.
  const earlierTurns = base.filter((m) => m.kind === "text" && m.content).map((m) => ({ role: m.role, text: m.content }));
  if (questionText === null && earlierTurns.at(-1)?.role === "user") earlierTurns.pop();
  // What the route needs from earlier (stage 203): the answer before this question, and whether this question is being asked again.
  const before = [...base].reverse().find((m) => m.role === "assistant" && m.kind === "text");
  const previous = before ? { model: modelIdForName(before.modelName), tier: before.meta.tier, rating: before.rating } : null;
  // An answer that's continued keeps the model that started it and its reason, when the plan still allows that model.
  const keep = continuing ? { model: modelIdForName(continuing.modelName), reason: continuing.meta.why, tier: continuing.meta.tier } : null;
  const routed = planChatRoute(setup, request.model, request.effort, read, deps.health?.() ?? { anthropic: true, openai: true }, { previous, again: request.action === "regenerate", keep });
  if (!routed) return refused(503, "AI isn't connected on this server yet. Earlier answers in your chats stay readable.");
  const choice = { ...routed.candidates[0]!, note: routed.note };
  const modelFor = (c: ChatCandidate) => (c.provider === "anthropic" ? deps.claude! : deps.openai!);
  // Both candidates meter the same way: a second provider only stands by on Farbaek's own keys (intelligence.ts).
  const meter = choice.provider === "anthropic" ? deps.claudeUsage : deps.usage;

  // A long conversation's earlier part (stage 207). Null when the summaries couldn't be read: then none is used, and none is
  // made, so a failed read never ends in a summary that forgets what an earlier one held.
  const savedSummaries = base.length >= 8 && deps.reads.summaries ? await deps.reads.summaries(base.map((m) => m.id)).catch(() => null) : null;
  const summaryText = savedSummaries ? newestSummary(base, savedSummaries) : null;
  const contextMessages = [...base.map(asContext), ...(newQuestion ? [newQuestion] : [])];
  if (continuing) contextMessages[contextMessages.length - 1] = asContext(continuing);
  // The search planner runs unless the message plainly needs the web and is a short, self-contained English first question,
  // which is planned without a model. It may turn a question into a deep task, so the room for one is kept whenever it runs.
  const searching = !skip && !notNeeded && need !== null;
  // A roundup (stage 278) is the planner's to write even when the message is short and plain: it is searched in three parts.
  const plansHere = searching && need.need === "search" && plansLocally(asking, userTexts.length) && !soundsLikeRoundup(asking) && !projectNote;
  const wantsPlanner = searching && !plansHere && Boolean(modelFor(choice).complete);
  // The web text this answer may read comes out of the conversation's room, and goes into the reservation.
  const webTokens = !searching ? 0 : (wantsPlanner ? Math.max(DEEP_WEB_TOKENS, WEB_TOKENS[choice.tier]) : WEB_TOKENS[choice.tier]) + WEB_FRAME_TOKENS;
  const memoryTokens = (rememberedNote ? approxTokens(rememberedNote) + 8 : 0) + (projectNote ? approxTokens(projectNote) + 8 : 0);
  const summaryRoom = summaryText ? approxTokens(summaryContext(summaryText)) + 8 : 0;
  const context = fitContext(contextMessages, CONTEXT_TOKENS - webTokens - summaryRoom - memoryTokens);
  // The summary is read only when messages have dropped out of what the model reads: the branch is longer than a turn loads, or
  // some didn't fit. It never replaces a message that is still there.
  const dropped = base.length >= CONTEXT_MESSAGES || context.kept.length < contextMessages.length;
  const summaryHead = summaryText && dropped ? summaryContext(summaryText) : null;
  const summaryTokens = summaryHead ? summaryRoom : 0;
  const fullOutput = Math.max(MAX_OUTPUT[request.effort], roundupAsked ? ROUNDUP_OUTPUT : 0);
  // The AI names a chat with its first answer that finishes: a first answer that failed leaves it to the next.
  const needsTitle = !conversationId || (!conversationTitled && !base.some((m) => m.role === "assistant" && m.status === "complete"));
  const readTokens = context.tokens + webTokens + summaryTokens + memoryTokens + approxTokens(CHAT_SYSTEM_PROMPT) + approxTokens(guidance ?? "") + approxTokens(serverNote ?? "") + approxTokens(serverData ?? "") + (needsTitle ? 1_400 : 200);
  // Enough for whichever candidate answers: the one standing by may cost more per word.
  const unitsFor = (among: readonly ChatCandidate[]) => (outputTokens: number) => Math.max(...among.map((c) => reserveUnits(c.model, readTokens, outputTokens + (needsTitle ? TITLE_OUTPUT_TOKENS : 0))));
  const rooms = [fullOutput, ...SHORTER_ANSWERS.filter((tokens) => tokens < fullOutput)];
  const reserveFor = (among: readonly ChatCandidate[], tried: readonly number[]) => reserveRoom(meter, { orgId, userId, taskId: null, operation: "chat", units: unitsFor(among), manual: MANUAL, billing: plan.value }, tried);
  let candidates: readonly ChatCandidate[] = routed.candidates;
  // Someone who picked a model that costs less than the one standing by for it keeps its full answer when only that fits: the one
  // standing by is dropped before the answer is shortened.
  const alone = candidates.slice(0, 1);
  const cheaperAlone = unitsFor(alone)(fullOutput) < unitsFor(candidates)(fullOutput);
  let reserved = await reserveFor(candidates, cheaperAlone ? [fullOutput] : rooms);
  if (!reserved.ok && cheaperAlone && (reserved.code === "QUOTA_EXCEEDED" || reserved.code === "TRIAL_CAP_REACHED")) {
    candidates = alone;
    reserved = await reserveFor(candidates, rooms);
  }
  if (!reserved.ok) return refused(reserved.code === "QUOTA_EXCEEDED" || reserved.code === "TRIAL_CAP_REACHED" ? 402 : reserved.code === "PLATFORM_DAILY_LIMIT" ? 429 : 503, reserved.message);
  const { entryId: answerEntry, outputTokens: maxOutput } = reserved.value;
  if (maxOutput < fullOutput) candidates = candidates.map((c) => ({ ...c, thinking: "low" as const }));
  const refund = (reason: "failed" | "stopped", usage: ProviderUsage | null = null) => refundUsage(meter, { orgId, entryId: answerEntry, usage, reason });

  // The search planner: the answering provider's everyday model decides whether the web is needed and writes the searches, on its
  // own small reservation (with room for a deep task's second small call). If that can't be reserved, the plan is made locally.
  let planner: { model: string; entryId: string } | null = null;
  if (wantsPlanner) {
    const plannerModel = modelAt(choice.provider, "fast", read.kind, false, deps.overrides);
    const units = reserveUnits(plannerModel, approxTokens(PLANNER_PROMPT) + PLANNER_INPUT_TOKENS + approxTokens(GAP_PROMPT) + GAP_INPUT_TOKENS, PLANNER_OUTPUT_TOKENS + GAP_OUTPUT_TOKENS);
    const held = await reserveUsage(meter, { orgId, userId, taskId: null, operation: "chat", units, manual: MANUAL, billing: plan.value });
    if (held.ok) planner = { model: plannerModel, entryId: held.value.entryId };
  }
  const settlePlanner = async (usage: ProviderUsage | null) => {
    if (!planner) return;
    if (usage) await settleUsage(meter, { orgId, entryId: planner.entryId, usage });
    else await refundUsage(meter, { orgId, entryId: planner.entryId, usage: null, reason: "failed" });
  };

  // 3. The writes: the conversation, the question and an empty answer.
  const written = await writeQuestionAndAnswer(deps, { orgId, actor, request, conversationId, questionParent, questionText, questionFiles, existingQuestion, continuing, kind: "text", model: choice.model });
  if (!written.ok) {
    await refund("failed");
    await settlePlanner(null);
    return written;
  }
  const { conversationId: convId, question, answerId, created } = written;

  // What the person asked to be remembered is saved now, in their own words, and the model is told what came of it.
  let memoryOutcome: MemoryOutcome | null = null;
  if (toRemember !== null && useMemory) {
    const kept = await deps.writes.remember({ orgId, actor, content: toRemember }).catch(() => ({ ok: false as const, error: "UNKNOWN" }));
    memoryOutcome = kept.ok ? "saved" : kept.error.includes("MEMORY_FULL") ? "full" : "failed";
  }
  const memoryContext = toRemember === null ? null : memoryOutcome ? memoryOutcomeNote(memoryOutcome) : MEMORY_OFF_NOTE;

  const keptMessages = context.kept.map((m) => (m.id === "new" ? { ...m, id: question?.id ?? m.id, files: question?.files.map((f) => ({ id: f.id, name: f.name, kind: f.kind, size: f.size, generated: f.generated })) ?? m.files } : m));
  const withFiles = new Set([...context.withFiles].map((id) => (id === "new" ? (question?.id ?? id) : id)));
  /** The summary of the earlier part goes at the head of the conversation, where it stays the same from turn to turn. */
  const headed = (input: ChatInputMessage[]): ChatInputMessage[] => {
    if (summaryHead && input[0]?.role === "user") input[0].parts.unshift({ type: "text", text: summaryHead });
    return input;
  };
  const modelInput = headed(await toModelInput(deps.reads, { kept: keptMessages, withFiles }));
  const prior = continuing?.content ?? "";
  if (continuing) {
    // A continued answer doesn't search again: it keeps citing the sources it started with (stage 205).
    const sources = continuing.meta.search?.sources ?? [];
    const parts: ChatPart[] = [{ type: "text", text: "Continue your previous answer from exactly where it stopped. Don't repeat anything you already wrote, and don't comment on continuing." }];
    if (sources.length > 0) parts.push({ type: "context", text: `The web sources that answer was using, to keep citing as before:\n${sources.map((s) => `[${s.n}] ${oneLine(s.title)} | ${oneLine(s.site, 120)} | ${s.url}`).join("\n")}` });
    modelInput.push({ role: "user", parts });
  }

  const answer: ChatMessage = {
    id: answerId,
    parentId: continuing ? continuing.parentId : (question?.id ?? existingQuestion!.id),
    role: "assistant",
    kind: "text",
    content: prior,
    status: "streaming",
    modelName: modelName(choice.model),
    error: null,
    rating: null,
    thinkingMs: null,
    // A continued answer keeps showing its sources while it carries on.
    meta: { why: routed.reason, ...(continuing?.meta.search ? { search: continuing.meta.search } : {}), ...(toldProject ? { project: toldProject } : {}) },
    createdAt: continuing?.createdAt ?? new Date(deps.now()).toISOString(),
    siblings: continuing?.siblings ?? [answerId],
    files: [],
  };

  return {
    ok: true,
    conversationId: convId,
    async run(emit, signal) {
      emit({ type: "start", conversationId: convId, created, question, answer, note: choice.note });
      let text = prior;
      let added = "";
      let thinkingAt: number | null = null;
      let thinkingMs: number | null = null;
      let thoughtChars = 0;
      let lastSave = deps.now();
      let saving: Promise<unknown> = Promise.resolve();
      let answering: ChatCandidate = candidates[0]!;
      let fellBack = false;
      const save = (status: "streaming" | "complete" | "stopped" | "failed", error: string | null, meta: Record<string, unknown> | null) =>
        deps.writes.writeReply({ orgId, actor, messageId: answerId, content: text, status, model: fellBack ? answering.model : null, error, thinkingMs, meta });
      // Saved every few seconds while it streams and while the model thinks, so a live answer is never taken for an abandoned one.
      const heartbeat = () => {
        if (deps.now() - lastSave <= SAVE_EVERY_MS) return;
        lastSave = deps.now();
        // One save at a time; a slow save never holds up the stream.
        saving = saving.then(() => save("streaming", null, null)).catch(() => undefined);
      };
      const handlers = {
        onThinking(summary: string) {
          if (thinkingAt === null) thinkingAt = deps.now();
          thoughtChars += summary.length;
          emit({ type: "thinking", v: summary });
          heartbeat();
        },
        onText(delta: string) {
          if (thinkingAt !== null && thinkingMs === null) thinkingMs = deps.now() - thinkingAt;
          if (text.length + delta.length > 190_000) return;
          text += delta;
          added += delta;
          emit({ type: "text", v: delta });
          heartbeat();
        },
      };
      const askOnce = async (messages: ChatInputMessage[]): Promise<ChatOutcome> => {
        try {
          return await modelFor(answering).stream({ model: answering.model, thinking: answering.thinking, system: CHAT_SYSTEM_PROMPT, guidance, messages, maxOutputTokens: maxOutput }, handlers, signal);
        } catch {
          return { ok: false, failure: "PROVIDER_ERROR", usage: null, aborted: signal.aborted };
        }
      };
      // Each candidate in turn: when one fails before writing a word, the next takes the question, and the person is told.
      // A workspace's own Claude key failing says nothing about Anthropic for everyone else: it isn't recorded.
      const record = (provider: ChatCandidate["provider"], ok: boolean) => {
        if (provider === "anthropic" && deps.claudeOwnKey) return;
        deps.recordHealth?.(provider, ok);
      };
      const ask = async (messages: ChatInputMessage[]): Promise<ChatOutcome> => {
        let result = await askOnce(messages);
        for (const next of candidates.slice(candidates.indexOf(answering) + 1)) {
          if (result.ok || !mayFallBack(result.failure, result.aborted, added.length > 0)) break;
          record(answering.provider, false);
          answering = next;
          fellBack = true;
          thinkingAt = null;
          thoughtChars = 0;
          try {
            emit({
            type: "route",
            modelName: modelName(next.model),
            note: "That model didn't answer, so Farbaek AI asked another.",
          });
          } catch {
            // Gone.
          }
          result = await askOnce(messages);
        }
        if (result.ok) record(answering.provider, true);
        else if (!result.aborted && (result.failure === "PROVIDER_BUSY" || result.failure === "PROVIDER_ERROR")) record(answering.provider, false);
        return result;
      };

      // Live web search (stage 205, ADR 0222), before the model is asked, with its progress on screen. The results go after the
      // question for this answer only: the question as saved stays the person's own words. A continued answer keeps its sources.
      const tell = (e: TurnEvent) => {
        try {
          emit(e);
        } catch {
          // The browser has gone; the answer carries on and is saved.
        }
      };
      let searchMeta: SearchMeta | null = continuing?.meta.search ?? null;
      let webContext: string | null = null;
      // The pages as the model read them, kept only to check this answer's citations against.
      let webDocs: WebDoc[] = [];
      if (searching && need) {
        const result = deps.research
          ? await deps.research({
              question: asking,
              earlier: earlierTurns,
              need,
              known: projectFacts && projectNote ? projectKnownLine(projectFacts.name) : undefined,
              local: planner === null,
              plannerModel: planner ? modelFor(choice) : null,
              plannerModelId: planner?.model ?? null,
              budgetChars: WEB_TOKENS[choice.tier] * 3,
              deepBudgetChars: Math.max(DEEP_WEB_TOKENS, WEB_TOKENS[choice.tier]) * 3,
              signal,
              onStage: (s) => {
                // A deep task can take half a minute before the first word: the answer is kept marked as live meanwhile.
                heartbeat();
                tell({ type: "search", ...s });
              },
            })
          : noResearch(deps.now());
        await settlePlanner(result.plannerUsage);
        webContext = result.context;
        searchMeta = result.meta;
        webDocs = result.docs;
        tell({ type: "search", stage: result.meta.status === "done" ? "done" : result.meta.status === "skipped" ? "skipped" : "failed", search: result.meta });
      } else if (skip === "off") {
        const at = new Date(deps.now());
        webContext = webOffNote(at);
        searchMeta = { at: at.toISOString(), status: "off", queries: [], sources: [] };
        tell({ type: "search", stage: "off", search: searchMeta });
      } else if (notNeeded) {
        // Nothing to look up: the answer starts at once, and the model knows the web wasn't checked.
        const at = new Date(deps.now());
        webContext = action ? `${computerNote(action)}\n${webNotNeededNote(at)}` : webNotNeededNote(at);
        searchMeta = { at: at.toISOString(), status: "skipped", queries: [], reason: action ? "this was a request to act on the computer" : "this message didn't need current information", sources: [] };
        tell({ type: "search", stage: "skipped", search: searchMeta });
      }
      // A request to act on the computer that was searched anyway (the person asked for a search) still carries its note.
      if (action && searching && webContext) webContext = `${computerNote(action)}\n${webContext}`;
      if (serverNote) withContext(modelInput, serverNote);
      if (serverData) withContext(modelInput, serverData);
      if (rememberedNote) withContext(modelInput, rememberedNote);
      if (projectNote) withContext(modelInput, projectNote);
      if (memoryContext) withContext(modelInput, memoryContext);
      if (webContext) withContext(modelInput, webContext);

      let outcome = await ask(modelInput);
      // A file the provider can't read (too large, locked, damaged) would fail every later question too. Asked once more without the
      // files of earlier questions, so one bad file doesn't break the conversation.
      const newest = [...keptMessages].reverse().find((m) => m.role === "user")?.id;
      const older = [...withFiles].filter((id) => id !== newest);
      if (!outcome.ok && !outcome.aborted && outcome.failure === "INCOMPLETE" && !added && thinkingAt === null && older.length > 0) {
        const lean = headed(await toModelInput(deps.reads, { kept: keptMessages, withFiles: new Set(newest && withFiles.has(newest) ? [newest] : []) }));
        if (serverNote) withContext(lean, serverNote);
        if (serverData) withContext(lean, serverData);
        if (rememberedNote) withContext(lean, rememberedNote);
        if (projectNote) withContext(lean, projectNote);
        if (memoryContext) withContext(lean, memoryContext);
        if (webContext) withContext(lean, webContext);
        outcome = await ask(continuing ? [...lean, ...modelInput.slice(-1)] : lean);
      }
      await saving;
      if (thinkingAt !== null && thinkingMs === null) thinkingMs = deps.now() - thinkingAt;

      let status: "complete" | "stopped" | "failed";
      let error: string | null = null;
      let stop: "length" | "refusal" | null = null;
      if (outcome.ok) {
        stop = outcome.stop === "end" ? null : outcome.stop;
        status = outcome.stop === "refusal" && !added.trim() ? "failed" : "complete";
        if (status === "failed") error = FAILED_TEXT.REFUSED!;
        // Thinking counts toward an answer's limit. One that used it all and wrote nothing isn't an answer, and isn't charged.
        if (outcome.stop === "length" && !added.trim()) {
          status = "failed";
          error = FAILED_TEXT.NO_ROOM!;
          stop = null;
        }
      } else if (outcome.aborted) {
        status = "stopped";
      } else {
        status = "failed";
        error = FAILED_TEXT[outcome.failure] ?? FAILED_TEXT.PROVIDER_ERROR!;
      }
      // The answer's citations (stage 206): which sources it cites, and whether the names and numbers of each cited sentence are
      // on the page it cites. A hint for the reader, saved with the sources and sent to the screen before the answer ends.
      if (searchMeta?.status === "done" && (searchMeta.sources.length > 0 || webDocs.length > 0) && text.trim()) {
        // Against every page the model was given, not only the ones that fitted in the saved list: a source it read and cites
        // is kept, and one it doesn't cite goes first when there isn't room (fitSearchMeta).
        const given = webDocs.length > 0 ? webDocs.map(sourceOf) : searchMeta.sources;
        const checked = checkCitations(text, given, webDocs);
        searchMeta = fitSearchMeta({ ...searchMeta, sources: checked.sources, checks: checked.checks });
        if (checked.checks.invalid > 0 || checked.checks.unmatched > 0) log("info", "chat.citations", checked.checks);
        tell({ type: "search", stage: "done", search: searchMeta });
      }
      // The answer's own facts, written whole: a continued answer no longer says it reached its length limit.
      // The route's facts are kept with the answer: the next question reads its tier and provider, and ratings can later be read by kind.
      const route = { why: routed.reason, kind: routed.kind, difficulty: routed.difficulty, tier: answering.tier, provider: answering.provider, ...(fellBack ? { fallback: true } : {}) };
      const finalSave = await save(status, error, { ...(stop ? { stop } : {}), route, ...(searchMeta ? { search: searchMeta } : {}), ...((memoryOutcome ?? continuing?.meta.memory) ? { memory: memoryOutcome ?? continuing?.meta.memory } : {}), ...(toldProject ? { project: toldProject } : {}) });
      if (!finalSave.ok) log("error", "chat.save_failed", { status, reason: finalSave.error.slice(0, 120) });
      try {
        emit({ type: "done", status, error, thinkingMs, modelName: modelName(outcome.usage?.model ?? answering.model), stop });
      } catch {
        // The browser has gone; what was written is saved.
      }

      // The conversation's name, from its first answer; shown only when it was used (the person may have named it meanwhile).
      let usage = outcome.usage;
      if (needsTitle && status === "complete" && added.trim()) {
        const named = await modelFor(answering).title({ model: answering.model, question: questionText ?? "", answer: text }, AbortSignal.timeout(20_000));
        const title = named.title ? cleanTitle(named.title) : null;
        if (title) {
          const applied = await deps.writes.autoTitle({ orgId, actor, conversationId: convId, title });
          if (applied.ok && applied.value) {
            try {
              emit({ type: "title", title });
            } catch {
              // Gone.
            }
          }
        }
        if (usage && named.usage && named.usage.model === usage.model) {
          usage = {
            ...usage,
            inputTokens: usage.inputTokens + named.usage.inputTokens,
            outputTokens: usage.outputTokens + named.usage.outputTokens,
            cacheWriteTokens: (usage.cacheWriteTokens ?? 0) + (named.usage.cacheWriteTokens ?? 0),
            cacheReadTokens: (usage.cacheReadTokens ?? 0) + (named.usage.cacheReadTokens ?? 0),
          };
        }
      }

      // Settling: what was answered is paid for, a failure isn't, and a stopped answer pays for what it read, thought and wrote. A
      // provider reports little for a stopped call, so thinking is counted from its summary and how long it lasted.
      if (status === "complete") {
        if (usage) await settleUsage(meter, { orgId, entryId: answerEntry, usage });
        else await refund("failed");
      } else if (status === "stopped") {
        const thought = thinkingAt === null ? 0 : Math.min(maxOutput, Math.max(thoughtChars, Math.round(((thinkingMs ?? 0) / 1_000) * 30)));
        const wrote = approxTokens(added) + thought;
        if (wrote > 0) {
          const reported = usage && usage.inputTokens + (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0) > 0 ? usage : null;
          const spent: ProviderUsage = reported
            ? { ...reported, outputTokens: Math.max(reported.outputTokens, wrote) }
            : { model: usage?.model ?? answering.model, inputTokens: context.tokens + summaryTokens + memoryTokens + approxTokens(CHAT_SYSTEM_PROMPT) + approxTokens(guidance ?? "") + approxTokens(memoryContext ?? "") + approxTokens(webContext ?? ""), outputTokens: Math.max(usage?.outputTokens ?? 0, wrote), cacheWriteTokens: 0, cacheReadTokens: 0 };
          await settleUsage(meter, { orgId, entryId: answerEntry, usage: spent });
        } else await refund("stopped", usage);
      } else await refund("failed", usage);

      // A summary of the conversation's earlier part (stage 207), once enough has been said since the last one. It is made after
      // the answer has been delivered and paid for, on its own small reservation: nobody waits for it, and if it fails nothing is lost.
      if (status === "complete" && savedSummaries !== null) {
        const branch: SummaryMessage[] = base.map((m) => ({ id: m.id, role: m.role, content: m.kind === "text" ? m.content : "" }));
        if (question) branch.push({ id: question.id, role: "user", content: question.content });
        if (continuing) branch.pop();
        branch.push({ id: answerId, role: "assistant", content: text });
        const job = summaryDue(branch, savedSummaries);
        const summariser = modelFor(answering);
        if (job && summariser.complete) {
          const work = async () => {
            const model = modelAt(answering.provider, "fast", read.kind, false, deps.overrides);
            const input = summaryInput(job);
            const held = await reserveUsage(meter, { orgId, userId, taskId: null, operation: "chat", units: reserveUnits(model, approxTokens(SUMMARY_PROMPT) + approxTokens(input), SUMMARY_OUTPUT_TOKENS), manual: MANUAL, billing: plan.value });
            if (!held.ok) return;
            const reply = await summariser.complete!({ model, system: SUMMARY_PROMPT, input, maxOutputTokens: SUMMARY_OUTPUT_TOKENS }, AbortSignal.timeout(30_000)).catch(() => ({ text: null, usage: null }));
            const summary = cleanSummary(reply.text);
            const stored = summary ? await deps.writes.saveSummary({ orgId, actor, messageId: job.messageId, summary, covers: job.covers, model }) : null;
            if (reply.usage && stored?.ok) await settleUsage(meter, { orgId, entryId: held.value.entryId, usage: reply.usage });
            else await refundUsage(meter, { orgId, entryId: held.value.entryId, usage: reply.usage, reason: "failed" });
            if (stored && !stored.ok) log("warn", "chat.summary_not_saved", { reason: stored.error.slice(0, 120) });
          };
          const guarded = () => work().catch(() => undefined);
          if (deps.later) deps.later(guarded);
          else void guarded();
        }
      }
    },
  };
}

interface Written {
  ok: true;
  conversationId: string;
  question: ChatMessage | null;
  answerId: string;
  created: boolean;
}

async function writeQuestionAndAnswer(
  deps: TurnDeps,
  i: {
    orgId: string;
    actor: string;
    request: TurnRequest;
    conversationId: string | null;
    questionParent: string | null;
    questionText: string | null;
    questionFiles: string[];
    existingQuestion: ChatMessage | null;
    continuing: ChatMessage | null;
    kind: "text" | "image";
    model: string;
  },
): Promise<Written | TurnFailure> {
  if (i.continuing) {
    const reopened = await deps.writes.reopenReply({ orgId: i.orgId, actor: i.actor, messageId: i.continuing.id });
    if (!reopened.ok) return chatFailure(reopened.error);
    return { ok: true, conversationId: i.conversationId!, question: null, answerId: i.continuing.id, created: false };
  }

  // A question and its empty answer in one transaction (and the conversation, when it's new): a refusal part-way leaves nothing.
  if (i.questionText !== null) {
    const projectId = !i.conversationId && i.request.action === "send" ? i.request.projectId : null;
    const began = await deps.writes.beginTurn({
      orgId: i.orgId,
      actor: i.actor,
      conversationId: i.conversationId,
      projectId,
      title: titleFrom(i.questionText),
      parentId: i.questionParent,
      content: i.questionText,
      files: i.questionFiles,
      kind: i.kind,
      model: i.model,
    });
    if (!began.ok) return chatFailure(began.error);
    const { conversation, question: questionId, answer } = began.value;
    const read = await deps.reads.path(conversation, questionId, 1);
    const question: ChatMessage = read?.[0] ?? {
      id: questionId,
      parentId: i.questionParent,
      role: "user",
      kind: "text",
      content: i.questionText,
      status: "complete",
      modelName: null,
      error: null,
      rating: null,
      thinkingMs: null,
      meta: {},
      createdAt: new Date(deps.now()).toISOString(),
      siblings: [questionId],
      files: [],
    };
    return { ok: true, conversationId: conversation, question, answerId: answer, created: i.conversationId === null };
  }

  const began = await deps.writes.beginReply({ orgId: i.orgId, actor: i.actor, conversationId: i.conversationId!, parentId: i.existingQuestion!.id, kind: i.kind, model: i.model });
  if (!began.ok) return chatFailure(began.error);
  return { ok: true, conversationId: i.conversationId!, question: null, answerId: began.value, created: false };
}

async function prepareImage(
  deps: TurnDeps,
  i: {
    orgId: string;
    actor: string;
    plan: ResolvedPlan;
    request: TurnRequest;
    conversationId: string | null;
    questionParent: string | null;
    base: ChatMessage[];
    questionText: string | null;
    questionFiles: string[];
    /** Pictures the AI made in this conversation, to start from. */
    madeIds: string[];
    newQuestion: ContextMessage | null;
    existingQuestion: ChatMessage | null;
    conversationTitled: boolean;
  },
): Promise<TurnFailure | PreparedTurn> {
  if (!deps.images) return refused(503, deps.imagesOff ?? "Image generation isn't connected on this server yet.");
  const generator = deps.images;
  const request = i.request;
  if (request.action === "continue") return refused(400, "Only an answer that stopped part-way can be continued.");
  const aspect = request.aspect as AspectRatio;
  const prompt = (i.questionText ?? i.existingQuestion?.content ?? "").trim().replace(/\s+/g, " ");

  // Pictures to work from: the ones attached to this question, or else the last picture made in this conversation (so "make it
  // brighter" edits it).
  const questionImages = i.questionText !== null ? await deps.reads.pendingFiles(i.questionFiles) : [];
  let referenceIds = [...i.madeIds, ...(i.questionText !== null ? i.questionFiles.filter((id) => questionImages.find((f) => f.id === id)?.kind === "image") : (i.existingQuestion?.files.filter((f) => f.kind === "image").map((f) => f.id) ?? []))].slice(0, 3);
  if (referenceIds.length === 0) {
    const lastMade = [...i.base].reverse().find((m) => m.role === "assistant" && m.kind === "image" && m.files.some((f) => f.generated));
    if (lastMade) referenceIds = [lastMade.files.find((f) => f.generated)!.id];
  }

  const units = reserveUnits(generator.model, approxTokens(prompt) + 20 + referenceIds.length * 1_300, Math.ceil(IMAGE_OUTPUT_TOKENS * 1.25));
  const reserved = await reserveUsage(deps.usage, { orgId: i.orgId, userId: i.actor, taskId: null, operation: "image_generation", units, manual: MANUAL, billing: i.plan });
  if (!reserved.ok) return refused(reserved.code === "QUOTA_EXCEEDED" || reserved.code === "TRIAL_CAP_REACHED" ? 402 : reserved.code === "PLATFORM_DAILY_LIMIT" ? 429 : 503, reserved.message);
  const entry = { orgId: i.orgId, entryId: reserved.value.entryId };

  const written = await writeQuestionAndAnswer(deps, {
    orgId: i.orgId,
    actor: i.actor,
    request,
    conversationId: i.conversationId,
    questionParent: i.questionParent,
    questionText: i.questionText,
    questionFiles: i.questionFiles,
    existingQuestion: i.existingQuestion,
    continuing: null,
    kind: "image",
    model: generator.model,
  });
  if (!written.ok) {
    await refundUsage(deps.usage, { ...entry, usage: null, reason: "failed" });
    return written;
  }
  const { conversationId, question, answerId, created } = written;
  const references = (await deps.reads.files(referenceIds)).filter((f) => f.kind === "image").map((f) => ({ mimeType: f.mime, data: f.content }));
  const answer: ChatMessage = {
    id: answerId,
    parentId: question?.id ?? i.existingQuestion!.id,
    role: "assistant",
    kind: "image",
    content: "",
    status: "streaming",
    modelName: modelName(generator.model),
    error: null,
    rating: null,
    thinkingMs: null,
    meta: { aspect, prompt: prompt.slice(0, 1_000) },
    createdAt: new Date(deps.now()).toISOString(),
    siblings: [answerId],
    files: [],
  };

  return {
    ok: true,
    conversationId,
    async run(emit, signal) {
      emit({ type: "start", conversationId, created, question, answer, note: null });
      const meta = { aspect, prompt: prompt.slice(0, 1_000) };
      const end = async (status: "complete" | "failed" | "stopped", error: string | null) => {
        await deps.writes.writeReply({ orgId: i.orgId, actor: i.actor, messageId: answerId, content: "", status, model: null, error, thinkingMs: null, meta });
        try {
          emit({ type: "done", status, error, thinkingMs: null, modelName: modelName(generator.model), stop: null });
        } catch {
          // Gone.
        }
      };

      const wording = references.length > 0 ? `Use the attached picture${references.length > 1 ? "s" : ""} as the starting point. ${prompt}` : prompt;
      let outcome;
      try {
        outcome = await generator.generate({ prompt: wording, aspectRatio: aspect, references }, signal);
      } catch {
        outcome = { ok: false as const, failure: "PROVIDER_ERROR" as const, usage: null };
      }
      if (!outcome.ok) {
        await refundUsage(deps.usage, { ...entry, usage: outcome.usage, reason: signal.aborted ? "stopped" : "failed" });
        await end(signal.aborted ? "stopped" : "failed", signal.aborted ? null : (FAILED_IMAGE[outcome.failure] ?? FAILED_IMAGE.PROVIDER_ERROR!));
        return;
      }
      const kind = sniffImage(outcome.bytes);
      const mime = kind === "png" ? "image/png" : kind === "jpeg" ? "image/jpeg" : kind === "webp" ? "image/webp" : null;
      if (!mime || outcome.bytes.length > CHAT_LIMITS.fileBytes) {
        await refundUsage(deps.usage, { ...entry, usage: outcome.usage, reason: "failed" });
        await end("failed", FAILED_IMAGE.INCOMPLETE!);
        return;
      }
      const size = imageSize(outcome.bytes);
      const sha256 = createHash("sha256").update(outcome.bytes).digest("hex");
      const name = `farbaek-image-${sha256.slice(0, 8)}.${kind === "jpeg" ? "jpg" : kind}`;
      const saved = await deps.writes.saveFile({
        orgId: i.orgId,
        actor: i.actor,
        messageId: answerId,
        name,
        kind: "image",
        mime,
        size: outcome.bytes.length,
        sha256,
        content: Buffer.from(outcome.bytes).toString("base64"),
        width: size?.width ?? null,
        height: size?.height ?? null,
      });
      if (!saved.ok) {
        await refundUsage(deps.usage, { ...entry, usage: outcome.usage, reason: "failed" });
        await end("failed", "The picture was made but couldn't be saved, so it wasn't counted. Try again.");
        return;
      }
      try {
        emit({ type: "image", file: { id: saved.value, name, kind: "image", mime, size: outcome.bytes.length, width: size?.width ?? null, height: size?.height ?? null, generated: true } });
      } catch {
        // Gone; it's saved.
      }
      await end("complete", null);
      await settleUsage(deps.usage, { ...entry, usage: outcome.usage });
    },
  };
}
