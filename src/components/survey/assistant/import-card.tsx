"use client";

/**
 * An old plan set beside the open one (stage 366, ADR 0374): what it says that the plan doesn't have, what the two say differently, what
 * needs a look, and what is there already. The surveyor ticks, chooses, changes the words or looks at the scan, sees the result on the
 * sheet before anything is put on, and puts it on in one press that one press takes back. The lists, the categories and every reason come
 * from tested code (merge.ts); nothing here decides anything.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { CaretDownIcon, CheckIcon, EyeIcon, EyeSlashIcon, MagnifyingGlassPlusIcon, PencilSimpleIcon, SquareSplitHorizontalIcon } from "@/components/icons";
import { buttonClasses } from "@/components/ui/button";
import { inputClasses } from "@/components/ui/field";
import { StatusBadge, StatusGlyph } from "@/components/ui/status-badge";
import { editedValue, type MergeCategory, type MergeChoice, type MergeGroup, type MergeItem, type MergePlan, CATEGORY_WORDS, GROUP_WORDS, MERGE_GROUPS, PLAIN_WHY } from "@/core/survey/oldplan/merge";
import { choose, partAnswers } from "@/core/survey/oldplan/choose";
import type { PlanAs } from "@/core/survey/oldplan/lines";
import { whereOf } from "@/core/survey/oldplan/where";
import { ScanSpot, TrustBadge } from "../old-plan-read";
import { CardShell } from "./cards";

const AS_WORDS: Record<PlanAs, { label: string; said: string }> = {
  resurvey: { label: "A new survey of this land", said: "It cites the old plan, and keeps a number and dates of its own." },
  same: { label: "The same plan made again", said: "It takes the old plan's own number and dates." },
};

const SMALL = buttonClasses("ghost", "sm", "!px-2.5 text-xs");
const TICK = "mt-0.5 size-5 shrink-0 accent-[var(--color-accent)]";

export interface ImportCardProps {
  projectId: string;
  /** The scans of this read, by name. */
  names: readonly string[];
  plan: MergePlan;
  choice: MergeChoice;
  onChoice(next: MergeChoice): void;
  /** The parts asked about, or null for all of it. */
  groups: readonly MergeGroup[] | null;
  onAll(): void;
  onAs(as: PlanAs): void;
  /** This visit's scans by their hash, and whether the scans were kept with the project. */
  urls: ReadonlyMap<string, string>;
  scansKept: boolean | undefined;
  comparing: boolean;
  onCompare(on: boolean): void;
  onSheet: (() => void) | null;
  /** Opens the two plans and this list on the whole screen; null when that is where it is. */
  onWide: (() => void) | null;
  /** There, a detail's place is shown on the scan beside the list. */
  onLook?: (at: NonNullable<MergeItem["at"]>) => void;
  /** How many things the press puts on, and how many lines of the paper's writing would still not be on the plan after it. */
  putting: number;
  missingAfter: number | null;
  onPut(): void;
  onLater(): void;
  readOnly: string | null;
  /** The survey's own figures said to stand (a check the surveyor answers), where the two differ; null when there is nothing to say. */
  stand: { kept: boolean; /** Said or unsaid since the plan was last changed. */ changed: boolean; set(on: boolean): void } | null;
}

/** "3 new, 2 different, 1 to look at": what came of the read, short. */
function tally(counts: Record<MergeCategory, number>): string {
  const said = [
    counts.new > 0 ? `${counts.new} not on your plan yet` : "",
    counts.differs > 0 ? `${counts.differs} different on the two` : "",
    counts.unclear > 0 ? `${counts.unclear} to look at` : "",
    counts.same > 0 ? `${counts.same} on your plan already` : "",
  ].filter(Boolean);
  return said.length === 0 ? "Nothing on it could be set beside your plan." : `${said.join(", ")}.`;
}

export function ImportCard(p: ImportCardProps) {
  const shown = p.groups ? p.plan.items.filter((i) => p.groups!.includes(i.group)) : p.plan.items;
  const rest = p.plan.items.length - shown.length;
  const open = shown.filter((i) => i.category === "differs" || i.category === "unclear" || i.category === "new");
  const undecided = p.plan.items.filter((i) => i.category === "differs" && i.take && !p.choice.taken.has(i.key) && !p.choice.mine.has(i.key)).length;
  const asName = useId();
  const takeable = shown.some((i) => i.take && i.category !== "same" && i.category !== "not_applicable");
  // A plan that was read from these scans before, with nothing ticked, has nothing to be changed by a press.
  const nothing = p.putting === 0 && p.plan.again.length > 0 && !p.stand?.changed && !p.plan.asChanged;
  // Something an earlier read put on comes off with the press, so it isn't only putting on.
  const takesOff = p.plan.items.some((i) => i.take === "replace" && i.old === "" && p.choice.taken.has(i.key));
  return (
    <CardShell label="The old plan beside yours" live="off">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {takeable || !nothing ? <StatusBadge status="approval" label="Check, then put it on" /> : <StatusBadge status="info" label="Compared" />}
        <span className="-mr-1 flex flex-wrap items-center gap-1">
          {p.onSheet ? (
            <button type="button" onClick={p.onSheet} className={SMALL}>
              <EyeIcon size={14} weight="bold" aria-hidden />
              See it on the sheet
            </button>
          ) : null}
          <button type="button" aria-pressed={p.comparing} onClick={() => p.onCompare(!p.comparing)} className={SMALL}>
            {p.comparing ? <EyeIcon size={14} weight="bold" aria-hidden /> : <EyeSlashIcon size={14} weight="bold" aria-hidden />}
            {p.comparing ? "Show it with these" : "Show the plan without them"}
          </button>
        </span>
      </div>
      {p.groups ? (
        <div className="mt-2 grid gap-1">
          {partAnswers(p.plan, p.groups).map((s) => (
            <p key={s} className="break-words text-sm text-ink">
              {s}
            </p>
          ))}
          {rest > 0 ? (
            <p className="flex flex-wrap items-center gap-x-1 text-label text-ink-2">
              <span>
                {rest} more {rest === 1 ? "thing was" : "things were"} read.
              </span>
              <button type="button" onClick={p.onAll} className={SMALL}>
                Show all of it
              </button>
            </p>
          ) : null}
        </div>
      ) : (
        <p className="mt-2 break-words text-sm text-ink">
          {p.names.length === 1 ? p.names[0] : `${p.names.length} scans`} beside your plan: {tally(p.plan.counts)}
        </p>
      )}
      {p.onWide ? (
        <button type="button" onClick={p.onWide} className={buttonClasses("secondary", "sm", "mt-2")}>
          <SquareSplitHorizontalIcon size={16} weight="bold" aria-hidden />
          See the two side by side
        </button>
      ) : null}
      {takeable ? <p className="mt-2 text-label text-ink-2">Ticked things go on your plan when you press the button below. Nothing of yours is changed unless you choose the old plan&apos;s.</p> : null}
      {p.plan.again.length > 0 && takeable ? (
        <p className="mt-2 flex items-start gap-1.5 text-label text-ink-2">
          <span className="mt-0.5 shrink-0">
            <StatusGlyph status="info" size={14} />
          </span>
          <span>Your plan was read from {p.plan.again.map((s) => s.name).join(" and ")} before. What it already has is under &ldquo;{CATEGORY_WORDS.same}&rdquo;, and nothing is put on twice.</span>
        </p>
      ) : null}
      {p.scansKept === false ? (
        <p className="mt-2 flex items-start gap-1.5 text-label text-ink-2">
          <span className="mt-0.5 shrink-0">
            <StatusGlyph status="attention" size={14} />
          </span>
          <span>The scans couldn&apos;t be kept with the project this time, so keep the file or the paper. Each detail still says where on it it was read.</span>
        </p>
      ) : null}

      {p.plan.canChoose && !p.groups ? (
        <fieldset className="mt-3 grid gap-1.5">
          <legend className="text-label font-medium text-ink-2">Your plan is</legend>
          {(["resurvey", "same"] as const).map((as) => (
            <label key={as} className="flex min-h-11 cursor-pointer items-start gap-2.5 rounded-sm px-1 py-1.5 text-sm">
              <input type="radio" name={asName} checked={p.plan.as === as} onChange={() => p.onAs(as)} disabled={Boolean(p.readOnly)} className={TICK} />
              <span className="grid min-w-0">
                <span className="text-ink">{AS_WORDS[as].label}</span>
                <span className="text-label text-ink-3">{AS_WORDS[as].said}</span>
              </span>
            </label>
          ))}
        </fieldset>
      ) : null}

      <Part category="differs" items={shown} {...p} note="Your plan keeps its own until you choose." />
      {p.stand && shown.some((i) => i.category === "differs" && !i.take && (i.group === "measures" || i.group === "points")) ? (
        <label className="mt-2 flex min-h-11 cursor-pointer items-start gap-2.5 rounded-sm bg-canvas-2 px-3 py-2 text-sm ring-1 ring-line">
          <input type="checkbox" checked={p.stand.kept} disabled={Boolean(p.readOnly)} onChange={(e) => p.stand!.set(e.target.checked)} className={TICK} />
          <span className="grid">
            <span className="text-ink">My survey&apos;s figures stand</span>
            <span className="text-label text-ink-3">Old figures are never written over a survey. Until you say this, the difference holds your approval.</span>
          </span>
        </label>
      ) : null}
      <Part category="unclear" items={shown} {...p} note={null} />
      <Part category="new" items={shown} {...p} note={null} />
      {open.length === 0 && !p.groups ? <p className="mt-3 text-sm text-ink-2">Your plan has everything that was read.</p> : null}
      <Folded category="same" items={shown} {...p} />
      <Folded category="not_applicable" items={shown} {...p} />

      <div className="mt-3 grid gap-1 empty:hidden">
        {undecided > 0 && !p.groups ? (
          <p className="text-label text-ink-2">
            {undecided === 1 ? "1 difference isn't settled" : `${undecided} differences aren't settled`}: your plan keeps its own words there, and its checks say so.
          </p>
        ) : null}
        {p.missingAfter !== null && p.putting > 0 ? (
          <p className="text-label text-ink-2">{p.missingAfter === 0 ? "After this, every line read from the paper is on your plan or accounted for." : `After this, ${p.missingAfter} ${p.missingAfter === 1 ? "line" : "lines"} read from the paper still ${p.missingAfter === 1 ? "needs" : "need"} your word.`}</p>
        ) : null}
        {!p.readOnly && p.putting === 0 && p.plan.again.length === 0 ? <p className="text-label text-ink-2">Nothing is ticked. The list of what the paper says is kept with your plan, so it can be checked against it.</p> : null}
      </div>
      <div className="sticky -bottom-3 -mx-3 mt-3 -mb-3 grid gap-1.5 rounded-b-md border-t border-line bg-surface px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          {nothing ? null : (
            <button type="button" disabled={Boolean(p.readOnly)} onClick={p.onPut} className={buttonClasses("primary", "sm")}>
              <CheckIcon size={16} weight="bold" aria-hidden />
              {p.putting > 0 ? (takesOff ? (p.putting === 1 ? "Make 1 change" : `Make ${p.putting} changes`) : p.putting === 1 ? "Put 1 on my plan" : `Put ${p.putting} on my plan`) : p.plan.again.length > 0 ? "Keep what I said" : "Keep the record only"}
            </button>
          )}
          <button type="button" onClick={p.onLater} className={buttonClasses(nothing ? "secondary" : "ghost", "sm")}>
            {nothing ? "Close the list" : "Not now"}
          </button>
        </div>
        {p.readOnly ? <p className="text-label text-ink-3">{p.readOnly}</p> : null}
      </div>
    </CardShell>
  );
}

const byGroup = (items: readonly MergeItem[]) => MERGE_GROUPS.map((g) => ({ g, items: items.filter((i) => i.group === g) })).filter((x) => x.items.length > 0);

function Part({ category, items, note, ...p }: ImportCardProps & { category: "differs" | "unclear" | "new"; items: readonly MergeItem[]; note: string | null }) {
  const mine = items.filter((i) => i.category === category);
  const takeable = mine.filter((i) => i.take);
  if (mine.length === 0) return null;
  const all = takeable.length > 0 && takeable.every((i) => p.choice.taken.has(i.key));
  const tickAll = (on: boolean) => p.onChoice(choose(p.choice, takeable, on ? "take" : "none"));
  return (
    <section aria-label={CATEGORY_WORDS[category]} className="mt-4 grid gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h4 className="text-sm font-medium text-ink">
          {CATEGORY_WORDS[category]} ({mine.length})
        </h4>
        {category === "new" && takeable.length > 1 && !p.readOnly ? (
          <button type="button" onClick={() => tickAll(!all)} className={SMALL}>
            {all ? "Untick all" : "Tick all"}
          </button>
        ) : null}
      </div>
      {note ? <p className="-mt-1 text-label text-ink-3">{note}</p> : null}
      {byGroup(mine).map(({ g, items: list }) => (
        <div key={g} className="grid gap-1.5">
          <h5 className="text-xs font-medium text-ink-3">{GROUP_WORDS[g]}</h5>
          <ul className="grid gap-1.5">
            {list.map((i) => (
              <Row key={i.key} item={i} {...p} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

/** What the plan has already, and what is the old plan's own business: there to read, put away until it's wanted. */
function Folded({ category, items, ...p }: ImportCardProps & { category: "same" | "not_applicable"; items: readonly MergeItem[] }) {
  const mine = items.filter((i) => i.category === category);
  if (mine.length === 0) return null;
  return (
    <details className="group/fold mt-3">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-sm font-medium text-ink focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        <CaretDownIcon size={14} weight="bold" className="shrink-0 text-ink-3 transition-transform duration-150 group-open/fold:rotate-180" aria-hidden />
        {CATEGORY_WORDS[category]} ({mine.length})
      </summary>
      <ul className="grid gap-1.5">
        {mine.map((i) => (
          <Row key={i.key} item={i} {...p} />
        ))}
      </ul>
    </details>
  );
}

const Value = ({ children }: { children: ReactNode }) => <span className="break-words text-sm font-medium text-ink [overflow-wrap:anywhere]">{children}</span>;

function Row({ item: i, ...p }: Omit<ImportCardProps, "plan"> & { plan: MergePlan; item: MergeItem }) {
  const name = useId();
  const [typing, setTyping] = useState<string | null>(null);
  const taken = p.choice.taken.has(i.key);
  const mine = p.choice.mine.has(i.key);
  const edited = p.choice.edits[i.key];
  const value = edited ?? i.old;
  const off = Boolean(p.readOnly);
  const settle = (what: "take" | "mine" | "none") => p.onChoice(choose(p.choice, [i], what));
  // Back to the button that opened the box of words, so the keyboard is where it was.
  const change = useRef<HTMLButtonElement>(null);
  const back = useRef(false);
  useEffect(() => {
    if (typing !== null || !back.current) return;
    back.current = false;
    change.current?.focus();
  }, [typing]);
  const shut = () => {
    back.current = true;
    setTyping(null);
  };
  const confirmed = p.choice.confirmed.has(i.key);
  const confirm = () => {
    const next = new Set(p.choice.confirmed);
    if (confirmed) next.delete(i.key);
    else next.add(i.key);
    p.onChoice({ ...p.choice, confirmed: next });
  };
  const good = typing !== null ? editedValue(i, typing) : null;
  const keepWords = () => {
    if (typing === null || good === null) return;
    const edits = { ...p.choice.edits };
    if (good === i.old) delete edits[i.key];
    else edits[i.key] = good;
    // Words put right are meant for the plan.
    p.onChoice({ ...choose(p.choice, [i], "take"), edits });
    shut();
  };
  const where = i.at ? whereOf(p.plan.sources, i.at) : null;
  // With one scan its name would be on every row.
  const inScan = p.plan.sources.length === 1 && where?.source ? where.said.slice(where.source.name.length + 2) : "";
  const placeSaid = inScan ? inScan[0]!.toUpperCase() + inScan.slice(1) : where?.said;
  const local = where?.source ? p.urls.get(where.source.sha256) : undefined;
  const choice = i.category === "differs" && i.take === "replace";
  const ticks = i.take !== null && !choice;
  return (
    <li className="grid gap-1.5 rounded-sm bg-canvas-2 px-3 py-2 ring-1 ring-line">
      {choice ? (
        <fieldset className="grid gap-1">
          <legend className="text-label font-medium text-ink-2">{i.label}</legend>
          <label className="flex min-h-11 cursor-pointer items-start gap-2.5 py-1">
            <input type="radio" name={name} checked={mine} disabled={off} onChange={() => settle("mine")} className={TICK} />
            <span className="grid min-w-0">
              <span className="text-label text-ink-3">Keep mine</span>
              <Value>{i.now || "Nothing"}</Value>
            </span>
          </label>
          <label className="flex min-h-11 cursor-pointer items-start gap-2.5 py-1">
            <input type="radio" name={name} checked={taken} disabled={off} onChange={() => settle("take")} className={TICK} />
            <span className="grid min-w-0">
              {value ? (
                <>
                  <span className="text-label text-ink-3">Use the old plan&apos;s{edited ? ", as you changed it" : ""}</span>
                  <Value>{value}</Value>
                </>
              ) : (
                <Value>Take it off</Value>
              )}
            </span>
          </label>
        </fieldset>
      ) : ticks ? (
        <label className="flex min-h-11 cursor-pointer items-start gap-2.5">
          <input type="checkbox" checked={taken} disabled={off} onChange={(e) => settle(e.target.checked ? "take" : "none")} className={TICK} />
          <span className="grid min-w-0">
            <span className="text-label font-medium text-ink-2">{i.label}</span>
            <Value>{value}</Value>
            {edited ? <span className="text-label text-ink-3">You changed this from: {i.old}</span> : null}
          </span>
        </label>
      ) : (
        <span className="grid min-w-0 gap-0.5">
          <span className="text-label font-medium text-ink-2">{i.label}</span>
          {i.old && i.now && i.category !== "same" ? (
            <span className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 text-sm">
              <span className="text-ink-3">Old plan</span>
              <Value>{i.old}</Value>
              <span className="text-ink-3">Yours</span>
              <Value>{i.now}</Value>
            </span>
          ) : i.old || i.now ? (
            <Value>{i.old || i.now}</Value>
          ) : null}
        </span>
      )}
      {PLAIN_WHY.has(i.why) ? null : <span className="text-label text-ink-2">{i.why}</span>}
      {i.trust && i.trust.level !== "sure" && i.category !== "same" ? (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-label text-ink-2">
          <TrustBadge trust={i.trust} />
          <span className="min-w-0 break-words">{i.trust.why.join(" ")}</span>
        </span>
      ) : null}
      {where ? (
        <span className="break-words text-label text-ink-3">
          {placeSaid}.{i.words && i.words !== i.old ? ` Printed as: ${i.words}` : ""}
        </span>
      ) : null}
      {typing !== null ? (
        <span className="grid gap-1.5">
          <label className="grid gap-1">
            <span className="text-label font-medium text-ink-2">{i.edit === "date" ? "The date, as you read it" : "Its words"}</span>
            <input
              autoFocus
              value={typing}
              onChange={(e) => setTyping(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") keepWords();
                if (e.key === "Escape") {
                  // Only the box of words: neither the whole-screen view round it nor the editor hears the key.
                  e.preventDefault();
                  e.stopPropagation();
                  shut();
                }
              }}
              className={inputClasses()}
            />
          </label>
          {typing.trim() && good === null ? <span className="text-label text-ink-2">{i.edit === "date" ? "Give the day, the month and the year." : "That is too long for its place on the plan."}</span> : null}
          <span className="flex flex-wrap gap-1">
            <button type="button" disabled={good === null} onClick={keepWords} className={buttonClasses("secondary", "sm")}>
              Use these words
            </button>
            <button type="button" onClick={shut} className={buttonClasses("ghost", "sm")}>
              Cancel
            </button>
          </span>
        </span>
      ) : (
        <span className="-ml-2.5 flex flex-wrap items-start gap-1 empty:hidden">
          {i.edit && i.take && !off ? (
            <button ref={change} type="button" aria-label={`Change the words of ${i.label}`} onClick={() => setTyping(value)} className={SMALL}>
              <PencilSimpleIcon size={14} weight="bold" aria-hidden />
              Change
            </button>
          ) : null}
          {taken && i.take !== "list" && !edited && !off ? (
            <button type="button" aria-pressed={confirmed} onClick={confirm} className={SMALL}>
              <CheckIcon size={14} weight="bold" aria-hidden />
              {confirmed ? "You checked this" : "I checked it on the paper"}
            </button>
          ) : null}
          {where && i.at && p.onLook ? (
            <button type="button" aria-label={`Find ${i.label} on the scan`} onClick={() => p.onLook!(i.at!)} className={SMALL}>
              <MagnifyingGlassPlusIcon size={14} weight="bold" aria-hidden />
              Find it on the scan
            </button>
          ) : where ? <ScanSpot projectId={p.projectId} where={where} kept={p.scansKept === true} {...(local ? { local } : {})} small /> : null}
        </span>
      )}
    </li>
  );
}
