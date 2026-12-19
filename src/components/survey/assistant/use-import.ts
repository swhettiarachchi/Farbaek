"use client";

/**
 * Putting an old plan on the open one from the conversation (stage 366, ADR 0374): which request is about an old plan, the list while it
 * waits, what the sheet shows meanwhile, putting it on as one change, and taking that change back. Every decision is tested code
 * (ask.ts, merge.ts, choose.ts, take-back.ts); this only carries them between the conversation and the editor.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { aftermath } from "@/core/survey/assistant/proactive";
import type { SurveyDocument } from "@/core/survey/document";
import { againstKey, againstPlan } from "@/core/survey/oldplan/against-plan";
import { oldPlanAsk, type OldPlanAsk } from "@/core/survey/oldplan/ask";
import { cantKeep, choiceAs, choiceFor, choiceNow, importMarks, partOfChoice } from "@/core/survey/oldplan/choose";
import { oldPlanReport } from "@/core/survey/oldplan/import-report";
import { GROUP_WORDS, mergeInto, mergePlan, startChoice, type MergeChoice, type MergeGroup, type MergePlan, type Merged } from "@/core/survey/oldplan/merge";
import { importPatch, takeBackImport } from "@/core/survey/oldplan/take-back";
import { bareTurn, type Turn } from "./assistant-context";
import type { EditorBridge } from "./assistant-panel";
import type { OldPlanReads } from "./use-old-plan";

/** What a scan sent with no words of its own asks for. */
export const SCAN_WORDS = "Read this old plan and put what my plan doesn't have on it";
/** The words the empty conversation and the ready messages send about an old plan. */
export const OLD_PLAN_WORDS = { bring: "Import all the details from the old plan", check: "Check everything again against the old plan" } as const;

type Method = "voice" | "typed";
const newId = () => `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
/** A new turn's own name and time. */
const stamped = () => ({ id: newId(), at: Date.now() });
const namesOf = (list: readonly { name: string }[]) => (list.length === 1 ? list[0]!.name : `${list.length} scans`);

export interface ImportInPlay {
  turn: Turn;
  plan: MergePlan;
  choice: MergeChoice;
  merged: Merged;
  comparing: boolean;
  setComparing(on: boolean): void;
  setChoice(next: MergeChoice): void;
  setAs(as: NonNullable<MergeChoice["as"]>): void;
  showAll(): void;
  stand: { kept: boolean; changed: boolean; set(on: boolean): void } | null;
  put(): void;
  later(): void;
}

export interface ImportWays {
  /** The list waiting now, or null. */
  card: ImportInPlay | null;
  /** Sends the attached scans to be read, with the words. False when they can't go yet: the reason is said beside them. */
  send(words: string, method: Method): boolean;
  /** Words with no scan: true when they were about an old plan and dealt with here. */
  said(words: string, method: Method): boolean;
  /** Takes an import back, and only it. */
  takeBack(t: Turn): void;
  /** Counts a last look again from the plan as it is now. */
  lookAgain(t: Turn): void;
  trySample(words?: string): void;
  /** Opens the list of the last read again, with its ticks; null when no read is at hand. */
  openAgain: (() => void) | null;
}

interface Uses {
  turns: readonly Turn[];
  addTurn(t: Turn): void;
  updateTurn(id: string, change: Partial<Turn>): void;
  notice(text: string): void;
}

export function useImport(bridge: EditorBridge, reads: OldPlanReads | null, { turns, addTurn, updateTurn, notice }: Uses): ImportWays {
  const [comparing, setComparing] = useState(false);
  // The surveyor's word, while the list is open, that their survey's figures stand where the two plans' figures differ.
  const [stands, setStands] = useState<Readonly<Record<string, boolean>>>({});
  // Scans the plan was read from before are read again only on a second press.
  const told = useRef("");

  const hand = reads?.inHand ?? null;
  const turn = useMemo(() => [...turns].reverse().find((t) => t.open && t.oldPlan === true) ?? null, [turns]);
  const open = turn !== null && hand !== null && hand.open;
  const raw = open ? hand.raw : null;
  const as = hand?.choice?.as;
  const plan = useMemo(() => (raw ? mergePlan({ document: bridge.doc, points: bridge.points, raw, ...(as ? { as } : {}) }) : null), [raw, bridge.doc, bridge.points, as]);
  const choice = useMemo(() => (plan && hand ? (hand.choice ? choiceNow(plan, hand.choice) : startChoice(plan, hand.groups)) : null), [plan, hand]);
  const merged = useMemo(() => (raw && choice ? mergeInto({ document: bridge.doc, points: bridge.points, raw }, choice) : null), [raw, choice, bridge.doc, bridge.points]);
  // Their word is asked only on the differences the plan would keep: this read's figures may be left for the ones it has already.
  const key = useMemo(() => {
    const mark = plan?.against?.mark ?? "";
    return mark !== "" && merged && againstPlan(merged.document, bridge.points)?.mark === mark ? againstKey({ mark }) : null;
  }, [plan, merged, bridge.points]);
  const stood = key === null ? false : (stands[key] ?? bridge.doc.kept.includes(key));

  // The sheet shows the plan with them on while the list is open; "Show the plan without them" compares.
  const { setWhole } = bridge;
  useEffect(() => {
    setWhole(merged && !comparing && merged.put.length > 0 ? { doc: merged.document, marks: importMarks(merged.document, merged.put) } : null);
  }, [setWhole, merged, comparing]);

  const reportOf = (doc: SurveyDocument): Partial<Turn> | null => {
    const v = bridge.planOf(doc);
    const report = oldPlanReport({ doc, transfer: v.transfer, against: v.against, findings: v.findings });
    return report ? { report, reportOf: doc } : null;
  };

  const put = (t: Turn, only: readonly MergeGroup[] | null = null, asked: Pick<Turn, "words" | "inputMethod"> | null = null) => {
    if (!reads || !raw || !choice || !plan) return;
    // "Apply the confirmed dates": the ticks of that part go on, and the others stay in hand.
    const parts = only ? partOfChoice(plan, choice, only) : { now: choice, rest: { ...choice, taken: new Map<string, string>() } };
    if (only && parts.now.taken.size === 0) return notice(`Nothing is ticked under ${only.map((g) => GROUP_WORDS[g]).join(", ")}, so nothing was put on.`);
    // Worked out again from the plan as it is at the press, so nothing changed meanwhile is written over.
    const before = bridge.current();
    const r = mergeInto({ document: before, points: bridge.points, raw }, parts.now);
    const kept = key === null || before.kept.includes(key) === stood ? r.document.kept : stood ? [...r.document.kept, key] : r.document.kept.filter((k) => k !== key);
    const after = kept === r.document.kept ? r.document : { ...r.document, kept };
    // Read from these scans before, and nothing chosen: there is nothing to put on, so the plan and its history are left alone.
    if (r.put.length === 0 && plan.again.length > 0 && !plan.asChanged && (key === null || before.kept.includes(key) === stood)) return notice(r.undone.length > 0 ? `Nothing was put on. ${r.undone[0]!.label}: ${r.undone[0]!.why}` : "Nothing is ticked, so nothing was put on. Tick what you want, or choose between the two where they differ.");
    const no = cantKeep(after);
    const done = no ? ({ ok: false, error: no } as const) : bridge.replace(after);
    if (!done.ok) return notice(done.error);
    // Its ticks are done with: kept, they would stand again in the next list as soon as this import is taken back.
    reads.change({ open: false, choice: parts.rest });
    bridge.setWhole(null);
    bridge.setMarks(importMarks(after, r.put));
    // What an earlier read put on and this plan doesn't carry came off in the same press.
    const off = r.put.filter((x) => x.now === "").length;
    const n = r.put.length - off;
    const offSaid = off > 0 ? `${off === 1 ? "1 that isn't" : `${off} that aren't`} for this kind of plan came off` : "";
    const left = parts.rest.taken.size;
    const names = namesOf(raw.sources);
    const effect = aftermath(bridge.checksOf(before), bridge.checksOf(after));
    const result: Partial<Turn> = {
      open: false,
      outcome: "applied",
      imported: importPatch(before, after, raw.sources),
      message: `${n > 0 ? `${n === 1 ? "1 detail" : `${n} details`} from ${names} put on your plan${offSaid ? `, and ${offSaid}` : ""}` : offSaid || (plan.asChanged ? `Your plan is kept as ${plan.as === "same" ? "the same plan made again" : "a new survey of this land"}; nothing else was changed` : `Nothing was put on; what ${names} says is kept with your plan to check against`)}.${left > 0 ? ` ${left === 1 ? "1 other ticked thing is" : `${left} other ticked things are`} still in the list: open it again to put ${left === 1 ? "it" : "them"} on.` : ""}${r.undecided > 0 ? ` ${r.undecided === 1 ? "1 difference isn't" : `${r.undecided} differences aren't`} settled, so your plan keeps its own there.` : ""}`,
      dropped: r.undone.map((u) => ({ what: u.label, why: u.why })),
      ...(effect ? { after: effect } : {}),
      ...reportOf(after),
    };
    if (!asked) return updateTurn(t.id, result);
    // Asked for in words: the answer stands under those words, and the list they were said over is put away.
    updateTurn(t.id, { open: false, outcome: "answered", say: "The list is closed: what came of it is below." });
    addTurn(bareTurn({ ...stamped(), ...asked, lang: "en", oldPlan: true, ...result }));
  };

  const later = (t: Turn) => {
    reads?.change({ open: false, ...(choice ? { choice } : {}) });
    bridge.setWhole(null);
    updateTurn(t.id, { open: false, outcome: "discarded", message: "The list is put away, and nothing was put on your plan. Ask to import from the old plan and the list opens again, with your ticks, without another read." });
  };

  const reopen = (ask: OldPlanAsk, words: string, method: Method, say?: string) => {
    if (!reads || !hand) return;
    const p = mergePlan({ document: bridge.current(), points: bridge.points, raw: hand.raw, ...(as ? { as } : {}) });
    setComparing(false);
    reads.reopen({ words, method, ask, ...(say ? { say } : {}) }, { choice: choiceFor(p, hand.choice, ask) });
  };

  const send = (said: string, method: Method): boolean => {
    if (!reads || (reads.scans.length === 0 && !reads.preparing)) return false;
    const { scans, setup, setProblem } = reads;
    const words = said.trim() || SCAN_WORDS;
    const no = bridge.readOnly ?? setup.off ?? (reads.reading ? "An old plan is being read already. Wait for it, or stop it, then send this one." : reads.preparing ? "One moment: the scans are still being got ready." : null);
    if (no) {
      setProblem(no);
      return false;
    }
    const ask = oldPlanAsk(words, { attached: true, read: true, open })!;
    const all = (list: readonly { sha256: string }[]) => scans.every((s) => s.sha256 !== null && list.some((x) => x.sha256 === s.sha256));
    // The scan just read, sent again: its list opens, and nothing is sent or counted.
    if (hand && all(hand.raw.sources)) {
      reads.clear();
      reopen(ask, words, method, `${scans.length === 1 ? "That scan was" : "Those scans were"} read already, so nothing was sent again.`);
      return true;
    }
    const mark = scans.map((s) => s.sha256).join();
    if (all(bridge.current().detailsRead?.sources ?? []) && told.current !== mark) {
      told.current = mark;
      setProblem(`Your plan was read from ${scans.length === 1 ? "this scan" : "these scans"} before. To read ${scans.length === 1 ? "it" : "them"} once more, press Send again: nothing is put on twice.`);
      return false;
    }
    told.current = "";
    setComparing(false);
    reads.start({ words, method, ask, document: bridge.current() });
    return true;
  };

  const trySample = (words = SCAN_WORDS) => {
    if (!reads?.setup.sample) return;
    void import("./sample-old-plan").then(
      (m) => {
        const s = m.sampleOldPlan();
        setComparing(false);
        reads.take(s.raw, { words, method: "typed", ask: oldPlanAsk(words, { attached: true, read: true, open: false })! }, s.pictures);
      },
      () => notice("The sample old plan couldn't be loaded. Check the connection, then try again."),
    );
  };

  const said = (words: string, method: Method): boolean => {
    if (!reads) return false;
    const doc = bridge.current();
    const recorded = Boolean(doc.detailsRead?.sources?.length || doc.detailsRead?.inventory?.length || doc.detailsRead?.figures);
    const ask = oldPlanAsk(words, { attached: false, read: hand !== null || recorded, open });
    // "Don't import the old plan" with none read yet is the assistant's to answer.
    if (!ask || (ask.refused && (!hand || bridge.readOnly))) return false;
    const base = { ...stamped(), words, inputMethod: method, lang: "en" as const };
    if (ask.do === "apply") {
      if (turn && open && !bridge.readOnly) {
        put(turn, ask.groups, { words, inputMethod: method });
        return true;
      }
      if (hand) {
        reopen({ do: "bring", groups: ask.groups }, words, method);
        return true;
      }
    }
    if (ask.do === "bring" || ask.do === "compare") {
      if (hand && !bridge.readOnly) {
        reopen(ask, words, method);
        return true;
      }
      if (!recorded) {
        addTurn(bareTurn({ ...base, outcome: "answered", needsScan: true }));
        return true;
      }
    }
    // The last look; and, when the scan itself isn't at hand any more, what the plan's own record of it says.
    const look = reportOf(doc);
    if (!look) {
      if (!ask.asked || recorded) return false;
      addTurn(bareTurn({ ...base, outcome: "answered", needsScan: true }));
      return true;
    }
    addTurn(bareTurn({ ...base, outcome: "answered", ...look, say: ask.do === "check" ? "" : "The read itself isn't at hand on this device any more. This is what your plan has and hasn't taken from the old plan. To bring more over, add the scan again." }));
    return true;
  };

  const takeBack = (t: Turn) => {
    if (!t.imported) return;
    // The visit's other imports: what came from the same scan in one of them keeps the scan with the plan.
    const at = turns.findIndex((x) => x.id === t.id);
    const others = turns.flatMap((x, i) => (x.imported && x.id !== t.id ? [{ id: x.id, patch: x.imported, stands: x.outcome === "applied" || x.outcome === "done", later: i > at }] : []));
    const r = takeBackImport(bridge.current(), t.imported, others);
    const done = bridge.replace(r.document);
    if (!done.ok) return notice(done.error);
    bridge.setMarks([]);
    others.forEach((o, i) => updateTurn(o.id, { imported: r.others[i]! }));
    const left = `${r.left.length > 0 ? ` Left as you have it, because you changed it since: ${r.left.join("; ")}.` : ""}${r.said.map((s) => ` ${s}`).join("")}`;
    updateTurn(t.id, { outcome: "reverted", message: `What this put on your plan is off it again.${left}`, dropped: [], after: "", report: undefined, reportOf: undefined });
  };

  return {
    card:
      open && turn && plan && choice && merged && reads
        ? {
            turn,
            plan,
            choice,
            merged,
            comparing,
            setComparing,
            setChoice: (next) => reads.change({ choice: { ...next, ...(as ? { as } : {}) } }),
            // Another kind of plan: its own ticks, with what the surveyor settled kept.
            setAs: (next) => {
              const p = mergePlan({ document: bridge.doc, points: bridge.points, raw: hand!.raw, as: next });
              reads.change({ choice: choiceAs(plan, p, hand!.choice, hand!.groups, next) });
            },
            showAll: () => reads.change({ groups: null, choice: choice }),
            stand: key === null ? null : { kept: stood, changed: stood !== bridge.doc.kept.includes(key), set: (on) => setStands((all) => ({ ...all, [key]: on })) },
            put: () => put(turn),
            later: () => later(turn),
          }
        : null,
    send,
    said,
    takeBack,
    lookAgain: (t) => {
      const look = reportOf(bridge.current());
      if (look) updateTurn(t.id, look);
      else updateTurn(t.id, { report: undefined, reportOf: undefined, message: "Your plan has nothing of an old plan on it now." });
    },
    trySample,
    openAgain: hand && !open && !bridge.readOnly ? () => reopen({ do: "bring", groups: null }, OLD_PLAN_WORDS.bring, "typed") : null,
  };
}
