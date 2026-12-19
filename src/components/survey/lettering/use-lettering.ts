"use client";

/**
 * The Text tab's and the text frame's state (stage 371, ADR 0379): what on the sheet is being lettered, how it looks now, and the changes,
 * each put on the plan through the editor's own history. What a change does is in core (lettering/edit.ts), shared with the assistant.
 */
import { useMemo, useRef, useState } from "react";
import type { SurveyDocument } from "@/core/survey/document";
import { pieceFrame } from "@/core/survey/lettering/drawn";
import { roleOfKey, styleKeyOf, styleOf } from "@/core/survey/lettering/dress";
import {
  addWords,
  applyStyles,
  capHeight,
  clearStyle,
  duplicateWords,
  giveFace,
  giveStyle,
  keepPlaces,
  lineUpMoves,
  moveWords,
  setHeight,
  setStyle,
  sheetFrame,
  shiftStyle,
  sizeOfTarget,
  takeStyle,
  type Compose,
  type LetterChange,
  type LetterTarget,
  type LineUp,
  type StylePatch,
  type StyleShift,
  type TakenStyle,
} from "@/core/survey/lettering/edit";
import { isLetterRole, type ItemStyle, type LetterRole, type LetteringStyles } from "@/core/survey/lettering/style";
import { entityBounds } from "@/core/survey/sheet/entities";
import type { SceneItem, SceneText, SheetPage } from "@/core/survey/sheet/scene";

/** What the Text tab changes: the pieces selected on the sheet, one kind of words, or all of them. */
export type Scope = "picked" | "all" | LetterRole;

export interface LetteringOptions {
  doc: SurveyDocument;
  /** The plan as it stands when a press lands, which can be after the last draw. */
  current: () => SurveyDocument;
  /** Everything drawn on every sheet of the plan, and the sheet shown. */
  items: readonly SceneItem[];
  page: SheetPage;
  /** The plan's scale as composed, and whether it's chosen by the sheet. */
  scale: number | null;
  autoScale: boolean;
  compose: Compose;
  /** Whether these words may be moved: a label on an unlocked layer, or a piece of the sheet that moves. */
  canMove: (item: SceneItem) => boolean;
  selected: string | null;
  picked: readonly string[];
  readOnly: boolean;
  update: (change: (d: SurveyDocument) => void, key?: string) => void;
  /** After words are added or copied: they become what's selected. */
  onSelect: (entity: string) => void;
}

/** Puts what a lettering change made on the plan being edited: the lettering and where words stand, and nothing else of it. */
export function take(d: SurveyDocument, next: SurveyDocument): void {
  if (next.lettering) d.lettering = next.lettering;
  else delete d.lettering;
  d.labelOffsets = next.labelOffsets;
}

const newId = () => `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function useLettering(o: LetteringOptions) {
  const [chosen, setScope] = useState<Scope>("picked");
  const [taken, setTaken] = useState<TakenStyle | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  // The plan's scale before the first change that moved it, so larger words that shrink the drawing are said to have.
  const [was, setWas] = useState<number | null>(null);

  // The pieces with words among what's selected, by the key each piece's place and style are kept under.
  const keys = useMemo(() => {
    const entities = new Set(o.picked.length > 0 ? o.picked : o.selected ? [o.selected] : []);
    if (entities.size === 0) return [];
    const out = new Set<string>();
    for (const i of o.items) {
      if (i.kind !== "text" || !i.entity || !entities.has(i.entity)) continue;
      const key = styleKeyOf(i);
      if (key && roleOfKey(key)) out.add(key);
    }
    return [...out];
  }, [o.items, o.picked, o.selected]);

  const scope: Scope = chosen === "picked" && keys.length === 0 ? "all" : chosen;
  const targets = useMemo<LetterTarget[]>(() => (scope === "picked" ? keys.map((key) => ({ kind: "item", key })) : scope === "all" ? [{ kind: "all" }] : [{ kind: "role", role: scope }]), [scope, keys]);
  const first = useMemo<LetterTarget>(() => targets[0] ?? { kind: "all" }, [targets]);
  const role: LetterRole | null = first.kind === "all" ? null : first.kind === "role" ? first.role : roleOfKey(first.key);

  /** The words drawn for a target: what its look and height are read from. */
  const drawn = useMemo(() => {
    const texts = o.items.filter((i): i is SceneText => i.kind === "text" && i.text.trim() !== "" && isLetterRole(i.role ?? ""));
    const mine = first.kind === "item" ? texts.filter((t) => styleKeyOf(t) === first.key) : first.kind === "role" ? texts.filter((t) => t.role === first.role) : texts;
    // The sample is the piece's largest words; for every word, the title, which has letters of every kind.
    return first.kind === "all" ? (mine.find((t) => t.role === "title") ?? mine[0] ?? null) : mine.reduce<SceneText | null>((a, t) => (!a || t.size > a.size ? t : a), null);
  }, [o.items, first]);
  const style: ItemStyle = first.kind === "all" ? (o.doc.lettering?.base ?? {}) : styleOf(o.doc.lettering, role ?? "words", first.kind === "item" ? first.key : undefined);
  const size = sizeOfTarget(o.items, first);
  /** Whether the target has a setting of its own, which can be taken off again. */
  const own = targets.some((t) => (t.kind === "all" ? Boolean(o.doc.lettering?.base || o.doc.lettering?.roles || Object.values(o.doc.lettering?.items ?? {}).some((s) => Object.keys(s).some((k) => k !== "hidden"))) : t.kind === "role" ? Boolean(o.doc.lettering?.roles?.[t.role]) : Boolean(o.doc.lettering?.items?.[t.key])));

  /** Puts a change on the plan. Pieces changed one at a time (`held`) stay where they stood before it, or before the drag it's part of. */
  const put = (r: LetterChange, key?: string, still: readonly SceneItem[] = o.items, held: readonly string[] = scope === "picked" ? keys : []): boolean => {
    setNotes(r.left);
    if (!r.changed || o.readOnly) return false;
    if (was === null || o.scale === was) setWas(o.scale);
    const document = held.length > 0 ? keepPlaces(still, r.document, held, o.compose) : r.document;
    o.update((d) => take(d, document), key);
    return true;
  };
  const scopeKey = targets.map((t) => (t.kind === "item" ? t.key : t.kind === "role" ? t.role : "all")).join("|");

  // One frame on the sheet, round the one piece selected: none round several, whose sizes and angles are their own.
  const frame = useMemo(() => {
    if (keys.length !== 1) return null;
    const texts = o.page.items.filter((i): i is SceneText => i.kind === "text" && styleKeyOf(i) === keys[0]);
    const box = pieceFrame(texts);
    return box && texts[0] ? { key: keys[0]!, texts, ...box } : null;
  }, [o.page, keys]);

  // Of the pieces selected, the ones that may be moved: a locked layer's stay where they are.
  const moving = useMemo(() => keys.filter((key) => o.page.items.some((i) => i.kind === "text" && styleKeyOf(i) === key && o.canMove(i))), [keys, o]);

  const gesture = useRef<{ id: string; target: LetterTarget; scale: number; wide: number; items: readonly SceneItem[] } | null>(null);

  return {
    keys,
    moving,
    scope,
    setScope: (s: Scope) => {
      setNotes([]);
      setScope(s);
    },
    targets,
    role,
    style,
    drawn,
    own,
    /** How tall the capitals are printed, mm, or null for every word or words the sheet doesn't have. */
    heightMm: size === null ? null : capHeight(size),
    notes,
    /** The drawing's scale before the words grew, when the sheet chose a smaller one to make room. */
    scaleWas: o.autoScale && was !== null && o.scale !== null && o.scale > was ? was : null,
    taken,
    frame,
    change: (patch: StylePatch, name = Object.keys(patch).join()) => put(setStyle(o.current(), targets, patch), `letter:${scopeKey}:${name}`),
    shift: (by: StyleShift) => put(shiftStyle(o.current(), targets, by, o.compose), `letter:${scopeKey}:shift`),
    setHeight: (mm: number) => put(setHeight(o.current(), targets, mm, o.compose), `letter:${scopeKey}:height`),
    /** Letters the chosen words in a font the surveyor brought. False when the plan can't take it: the notes say why. */
    bringFont: (face: Parameters<typeof giveFace>[2]) => put(giveFace(o.current(), targets, face)),
    clear: () => put(clearStyle(o.current(), targets)),
    copy: () => setTaken(first.kind === "item" ? takeStyle(o.current(), first.key, o.items) : null),
    paste: () => taken !== null && put(giveStyle(o.current(), targets, taken, o.compose)),
    stopCopying: () => setTaken(null),
    /** Leaves pieces off the print, or prints them again. */
    leaveOff: (which: readonly string[], off: boolean) => put(setStyle(o.current(), which.map((key) => ({ kind: "item", key })), { hidden: off ? true : null })),
    apply: (styles: LetteringStyles, from: { id: string; name: string }, options: { keepOwn?: boolean; roles?: readonly LetterRole[] } = {}) => {
      const r = applyStyles(o.current(), styles, from, options);
      return { changed: put(r), left: r.left };
    },
    /** Words put on the sheet in the middle of what's in view, ready to be moved. */
    add: (text: string, at: { x: number; y: number }): boolean => {
      const f = sheetFrame(o.page);
      const r = addWords(o.current(), newId(), text, { x: (at.x - f.x) / f.w, y: (at.y - f.y) / f.h });
      const ok = put(r);
      if (ok && r.key) {
        setScope("picked");
        o.onSelect(r.key);
      }
      return ok;
    },
    duplicate: () => {
      if (keys.length !== 1) return;
      const r = duplicateWords(o.current(), newId(), keys[0]!, o.page.items, sheetFrame(o.page));
      if (put(r) && r.key) {
        setScope("picked");
        o.onSelect(r.key);
      }
    },
    move: (dx: number, dy: number) => {
      if (o.readOnly || moving.length === 0) return;
      const next = moveWords(o.current(), moving.map((key) => ({ key, dx, dy })), o.page.items);
      o.update((d) => void (d.labelOffsets = next.labelOffsets), `nudge:${moving.join("|")}`);
    },
    lineUp: (how: LineUp) => {
      const entities = new Map(o.page.items.flatMap((i) => (i.kind === "text" && i.entity && moving.includes(styleKeyOf(i) ?? "") ? [[styleKeyOf(i)!, i.entity] as const] : [])));
      const pieces = [...entities].flatMap(([key]) => {
        const texts = o.page.items.filter((i): i is SceneText => i.kind === "text" && styleKeyOf(i) === key);
        const b = entityBounds({ ...o.page, items: texts }, texts[0]!.entity!);
        return b ? [{ key, box: [b[0], b[1], b[0] + b[2], b[1] + b[3]] as const }] : [];
      });
      const moves = lineUpMoves(pieces, how);
      if (moves.length === 0 || o.readOnly) return;
      const next = moveWords(o.current(), moves, o.page.items);
      o.update((d) => void (d.labelOffsets = next.labelOffsets));
    },
    /** The frame's handles: where the drag started from, then each move of it, as one undo step. */
    hold: () => {
      if (!frame || o.readOnly) return;
      const target: LetterTarget = { kind: "item", key: frame.key };
      const doc = o.current();
      const now = sizeOfTarget(o.items, target);
      // The height it's printed at, as a share of the sheet's own: what a factor multiplies.
      const fixed = now ? setHeight(doc, [target], capHeight(now), o.compose).document : doc;
      const r = roleOfKey(frame.key) ?? "words";
      const s = styleOf(fixed.lettering, r, frame.key);
      gesture.current = { id: `frame:${frame.key}:${Date.now()}`, target, scale: s.scale ?? 1, wide: s.wide ?? 1, items: o.items };
    },
    pull: (by: { size?: number; wide?: number; turn?: number }) => {
      const g = gesture.current;
      if (!g) return;
      const three = (v: number) => Math.round(v * 1000) / 1000;
      const patch: StylePatch = {
        ...(by.size !== undefined ? { scale: three(Math.min(3, Math.max(0.4, g.scale * by.size))) } : {}),
        ...(by.wide !== undefined ? { wide: three(Math.min(2, Math.max(0.5, g.wide * by.wide))) } : {}),
        ...(by.turn !== undefined ? { turn: Math.round(by.turn * 10) / 10 } : {}),
      };
      // The frame is round one piece whatever the Text tab is set to, and that piece is the one that keeps its place.
      put(setStyle(o.current(), [g.target], patch), g.id, g.items, g.target.kind === "item" ? [g.target.key] : []);
    },
    drop: () => void (gesture.current = null),
  };
}
export type LetteringTools = ReturnType<typeof useLettering>;
