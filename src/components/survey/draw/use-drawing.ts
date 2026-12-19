"use client";

/**
 * Drawing and changing lines on the sheet itself (stage 365, ADR 0373): the tool in use and what's been placed with it, the side or corner
 * picked on the selected line, and what a drag would do until it's let go. Where things land and what an edit does to the plan are worked out
 * in core (snap.ts, hand-tools.ts, manual.ts); the editor keeps its own history and view, and gives each finished edit one undo step.
 *
 * A press with a tool places; dragging still moves the sheet. On a touch screen, holding a finger still for a moment shows where the place
 * would go, a little above the finger, and lifting it puts it there.
 */
import { useMemo, useRef, useState, type RefObject } from "react";
import type { SurveyDocument } from "@/core/survey/document";
import type { Point } from "@/core/survey/geometry";
import { addPlace, canFinish, changedPieces, finishDraft, lineStyles, moveShape, nearestSide, refKey, refsOf, sidesOf, sideWords, snapMove, TOOL_KEYS, DRAW_TOOLS, type Draft, type DrawTool, type LineStyle, type Put } from "@/core/survey/hand-tools";
import { legCount, legEnds, lineOf, moveSide, placesOf, placeVertex, removeEntities, removeSide, removeVertex, type Edited, type Hand, type LineRef } from "@/core/survey/manual";
import type { SurveyPoint } from "@/core/survey/parcel";
import { snapPoints, snapSegments, snapTo, type SnapSegment, type SnapSwitches } from "@/core/survey/snap";
import { entityGroup, selectable } from "@/core/survey/sheet/entities";
import { toModel, toPage, type SceneItem, type Viewport } from "@/core/survey/sheet/scene";
import type { Box } from "@/core/survey/sheet/view-math";
import { cell, setDrawSettings, useDrawSettings } from "./draw-settings";
import { spacingAt, type Aim, type Dragging } from "./draft-overlay";
import type { Part } from "./shape-panel";

/** How near a press counts as on something, screen pixels: a finger covers more than a mouse's point. */
const REACH = { mouse: 14, touch: 22 } as const;
/** How long a finger rests before the place it would put is shown, and how far above the finger it is. */
const HOLD_MS = 350;
const ABOVE_PX = 56;

const FREELY: SnapSwitches = { points: false, lines: false, square: false, grid: null };
const POINTS_ONLY: SnapSwitches = { points: true, lines: false, square: false, grid: null };

type Act =
  | { kind: "aim"; lift: number }
  | { kind: "corner"; ref: LineRef; index: number; result: Edited | null }
  | { kind: "shape" | "side"; ref: LineRef; leg: number; held: Point; along: Point | null; own: Point[]; ids: Set<string>; still: SnapSegment[]; result: Edited | null };

export interface DrawingInput {
  doc: SurveyDocument;
  docRef: RefObject<SurveyDocument>;
  points: SurveyPoint[];
  viewport: Viewport | null;
  /** Screen pixels per metre on the ground at this zoom. */
  pxPerMetre: number;
  readOnly: boolean;
  /** How many times the plan was taken back or put forward: what was picked before one is picked again after it. */
  turns: number;
  selected: string | null;
  picked: readonly string[];
  toSheet: (x: number, y: number) => [number, number];
  boxOf: () => Box;
  /** Puts an edit on the plan as one undo step and says what it did, or says why not. Returns whether it did. */
  commit: (r: Edited) => boolean;
  say: (problem: string) => void;
  /** A tool was picked, or put down: the editor's other modes step aside, and the sheet takes the keyboard. */
  onTool: (tool: DrawTool | null) => void;
  /** A finger has rested long enough: the drag that began as moving the sheet is this one now. */
  onHold: () => void;
  onRemoved: () => void;
}

export function useDrawing(o: DrawingInput) {
  const settings = useDrawSettings();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [styles, setStyles] = useState<{ line: LineStyle; outline: LineStyle }>({ line: { layer: "WALLS", code: "MW" }, outline: { layer: "BUILDINGS", code: "P" } });
  const [words, setWords] = useState("");
  // The corner or the side picked, and how many undos had been made then: after another, its number may be a different corner's.
  const [held, setHeld] = useState<{ part: Part | null; turns: number }>({ part: null, turns: 0 });
  const part = held.turns === o.turns ? held.part : null;
  const setPart = (p: Part | null) => setHeld({ part: p, turns: o.turns });
  const [aim] = useState(() => cell<Aim | null>(null));
  const [dragging] = useState(() => cell<Dragging | null>(null));
  const act = useRef<Act | null>(null);
  const resting = useRef<number | null>(null);
  const wordsRef = useRef<HTMLInputElement>(null);

  const pts = useMemo(() => snapPoints(o.doc, o.points), [o.doc, o.points]);
  const segs = useMemo(() => snapSegments(o.doc, o.points), [o.doc, o.points]);
  const spacing = spacingAt(settings, o.pxPerMetre);

  // What the next line is: the one chosen before for that kind of shape, while this plan's code list still has it.
  const shape = draft?.tool === "outline" || draft?.tool === "rectangle" ? "outline" : "line";
  const choices = useMemo(() => lineStyles(o.doc.codes, shape), [o.doc.codes, shape]);
  const wanted = styles[shape];
  const style = (choices.find((c) => c.style.layer === wanted.layer && c.style.code === wanted.code) ?? choices[0]!).style;

  const hand = (): Hand => ({ points: o.points, mint: () => crypto.randomUUID(), follow: settings.follow });
  const reachOf = (type: string) => (type === "mouse" ? REACH.mouse : REACH.touch) / o.pxPerMetre;
  const switches = (freely: boolean): SnapSwitches => (freely ? FREELY : { points: settings.points, lines: settings.lines, square: settings.square, grid: settings.gridSnap ? spacing : null });

  /** A place on the screen as a place on the ground, or null outside the drawing's own area. */
  const groundOf = (x: number, y: number): Point | null => {
    const v = o.viewport;
    if (!v) return null;
    const [mx, my] = o.toSheet(x, y);
    return mx < v.x || mx > v.x + v.w || my < v.y || my > v.y + v.h ? null : toModel(v, mx, my);
  };
  const inBox = (x: number, y: number) => {
    const b = o.boxOf();
    return { x: x - b.left, y: y - b.top, w: b.width, h: b.height };
  };

  // ---- Drawing -------------------------------------------------------------------------------------------------------------------------------

  const aimAt = (x: number, y: number, type: string, freely: boolean): Aim | null => {
    const at = draft ? groundOf(x, y) : null;
    if (!draft || !at) return null;
    const p = draft.places;
    const n = p.length;
    // A dimension runs between points the plan has, and its line then stands anywhere beside them.
    const s = draft.tool === "dimension" ? (n < 2 ? POINTS_ONLY : FREELY) : switches(freely);
    return { snap: snapTo(at, reachOf(type), { points: pts, segments: segs, switches: s, from: p[n - 1] ?? null, before: p[n - 2] ?? null, first: n > 1 ? p[0]! : null }), ...inBox(x, y) };
  };

  const finish = (d: Draft, closed: boolean): boolean => {
    if (o.readOnly || !o.viewport) return false;
    const ok = o.commit(finishDraft(o.docRef.current, hand(), d, { style, closed, label: words, words, scale: o.viewport.scale }));
    if (ok) setWords("");
    return ok;
  };

  /** Places given, tapped or typed, one after another. */
  const give = (puts: readonly Put[]) => {
    if (!draft) return;
    let d = draft;
    for (const p of puts) {
      if (d.tool === "dimension" && d.places.length < 2 && !p.id) {
        o.say("A dimension line runs between two points of the plan: tap a point.");
        break;
      }
      // Words not written yet start where the last tap was.
      const r = addPlace(d.tool === "text" ? { ...d, places: [] } : d, p);
      if (!r.finished) {
        d = r.draft;
        continue;
      }
      if (d.tool === "text" && !words.trim()) {
        d = r.draft;
        wordsRef.current?.focus();
        continue;
      }
      if (!finish(r.draft, r.closed)) break;
      d = { tool: d.tool, places: [] };
    }
    setDraft(d);
    aim.set(null);
  };
  const putAt = (a: Aim): Put => ({ ...(a.snap.id ? { id: a.snap.id } : {}), name: a.snap.id ? a.snap.words.replace(/^Point /, "") : "", e: a.snap.e, n: a.snap.n, how: "placed" });

  const pick = (tool: DrawTool | null, places: Put[] = []) => {
    if (tool && tool !== "measure" && o.readOnly) return;
    if (tool && !o.viewport) return o.say("Nothing is drawn on this sheet yet: import points first, then draw.");
    setDraft(tool ? { tool, places } : null);
    setWords("");
    setPart(null);
    aim.set(null);
    o.onTool(tool);
    if (tool === "text") window.requestAnimationFrame(() => wordsRef.current?.focus());
  };
  const undoPlace = () => setDraft((d) => (d ? { ...d, places: d.places.slice(0, -1) } : d));
  const cancel = () => {
    aim.set(null);
    if (draft && draft.places.length > 0) setDraft({ ...draft, places: [] });
    else pick(null);
  };
  const finishNow = (closed: boolean) => {
    if (draft && canFinish(draft) && finish(draft, closed)) setDraft({ tool: draft.tool, places: [] });
  };

  // ---- The selected line ---------------------------------------------------------------------------------------------------------------------

  const refs = useMemo(() => refsOf(o.doc, o.selected), [o.doc, o.selected]);
  const changeable = !o.readOnly && !draft && refs.length > 0 && !refs.some((r) => lineOf(o.doc, r)?.locked);
  const partNow = useMemo((): Part | null => {
    if (part && part.entity === o.selected) {
      const line = lineOf(o.doc, part.ref);
      if (line && ("leg" in part ? part.leg < legCount(line) : part.index < line.list.length)) return part;
    }
    // A side's own figure tapped is that side.
    const m = /^leg:([^:]+):(\d+)$/.exec(o.selected ?? "");
    return m && o.doc.lots.some((l) => l.id === m[1] && Number(m[2]) < l.points.length) ? { entity: o.selected!, ref: { owner: "lot", id: m[1]! }, leg: Number(m[2]) } : null;
  }, [part, o.selected, o.doc]);
  const byId = useMemo(() => placesOf(o.doc, o.points), [o.doc, o.points]);
  /** Where the picked side's ends or the picked corner are. */
  const partPoints = useMemo((): Point[] => {
    const line = partNow && !draft ? lineOf(o.doc, partNow.ref) : null;
    if (!partNow || !line) return [];
    const at = "leg" in partNow ? (legEnds(line, partNow.leg) ?? []) : [partNow.index];
    return at.flatMap((k) => byId.get(line.list[k]!) ?? []);
  }, [partNow, draft, o.doc, byId]);
  const handles = useMemo(() => {
    const v = o.viewport;
    if (!changeable || !v) return [];
    return refs.flatMap((ref) =>
      (lineOf(o.doc, ref)?.list ?? []).slice(0, 500).flatMap((id, index) => {
        const p = byId.get(id);
        if (!p) return [];
        const [x, y] = toPage(v, p.e, p.n);
        return [{ key: `${refKey(ref)}:${index}`, x, y, active: partNow !== null && "index" in partNow && partNow.index === index && refKey(partNow.ref) === refKey(ref) }];
      }),
    );
  }, [changeable, refs, o.doc, o.viewport, byId, partNow]);

  /** The selected line tapped again: the side under the tap, or the whole of it when that side was picked already. */
  const tapAgain = (x: number, y: number, type: string) => {
    const at = groundOf(x, y);
    const near = at ? nearestSide(o.docRef.current, o.points, refs, at, reachOf(type) * 1.5) : null;
    const was = partNow && "leg" in partNow ? partNow : null;
    setPart(near && !(was && was.leg === near.leg && refKey(was.ref) === refKey(near.ref)) ? { entity: o.selected!, ref: near.ref, leg: near.leg } : null);
  };

  /**
   * Takes hold of the selected line, or its picked side, when the press is on it: only what's selected ever moves, so a drag that starts on
   * anything else moves the sheet. A lot is moved by a side or a corner, or by typed metres: never whole by a slip of the hand.
   */
  const grab = (item: SceneItem | null, x: number, y: number, type: string): boolean => {
    if (!changeable || !o.selected || item?.kind === "text") return false;
    // What's selected may run under another line, as a wall does along a lot: a press close to it is still on it.
    const onIt = item?.entity ? entityGroup(selectable(item.entity)) === entityGroup(o.selected) : false;
    const at = groundOf(x, y);
    const near = at ? nearestSide(o.doc, o.points, refs, at, reachOf(type) * (onIt ? 1.5 : 0.5)) : null;
    if (!near) return false;
    const side = partNow && "leg" in partNow ? partNow : null;
    if (side ? side.leg !== near.leg || refKey(side.ref) !== refKey(near.ref) : near.ref.owner === "lot") return false;
    const moving = side ? [side.ref] : refs;
    const lists = moving.map((r) => ({ r, line: lineOf(o.doc, r)! }));
    const ids = new Set(side ? legEnds(lists[0]!.line, side.leg)!.map((k) => lists[0]!.line.list[k]!) : lists.flatMap((l) => l.line.list));
    const own = [...ids].flatMap((id) => byId.get(id) ?? []);
    const mine = new Set(moving.map((r) => r.id));
    // It never lands on itself: what it can land on is the plan without it.
    const rest: SurveyDocument = { ...o.doc, lots: o.doc.lots.filter((l) => !mine.has(l.id)), features: o.doc.features.filter((f) => !mine.has(f.id)), roads: o.doc.roads.filter((r) => !mine.has(r.id)) };
    act.current = { kind: side ? "side" : "shape", ref: near.ref, leg: near.leg, held: near.foot, along: side ? (own.find((p) => Math.hypot(p.e - near.foot.e, p.n - near.foot.n) > 0.01) ?? null) : null, own, ids, still: snapSegments(rest, o.points), result: null };
    return true;
  };
  /** Takes hold of a corner by its handle. */
  const grabCorner = (key: string): boolean => {
    const at = key.lastIndexOf(":");
    const ref = refs.find((r) => refKey(r) === key.slice(0, at));
    const index = Number(key.slice(at + 1));
    if (!changeable || !ref || !Number.isInteger(index)) return false;
    act.current = { kind: "corner", ref, index, result: null };
    return true;
  };

  /** What's held moved to a place on the screen: worked out on a copy of the plan and shown, and not put on it until it's let go. */
  const dragTo = (x: number, y: number, type: string, freely: boolean) => {
    const a = act.current;
    if (!a) return;
    if (a.kind === "aim") return aim.set(aimAt(x, y - a.lift, type, freely));
    const at = groundOf(x, y);
    if (!at) return;
    const doc = o.docRef.current;
    const reach = reachOf(type);
    let snap;
    const said: string[] = [];
    if (a.kind === "corner") {
      const line = lineOf(doc, a.ref);
      const id = line?.list[a.index];
      if (!line || !id) return;
      const n = line.list.length;
      const beside = (k: number) => (line.closed ? byId.get(line.list[(k + 2 * n) % n]!) : byId.get(line.list[k] ?? "")) ?? null;
      // It lines up with the sides on either hand, as a corner being drawn does with the side before it.
      const before = beside(a.index - 1);
      const [from, first] = before ? [before, beside(a.index + 1)] : [beside(a.index + 1), null];
      snap = snapTo(at, reach, { points: pts, segments: segs, switches: switches(freely), from, before: before ? beside(a.index - 2) : beside(a.index + 2), first, except: new Set([id]) });
      a.result = placeVertex(doc, hand(), a.ref, a.index, snap.id ? { id: snap.id } : { e: snap.e, n: snap.n, how: "placed" });
      if (a.result.ok) {
        const sides = sidesOf(a.result.doc, o.points, a.ref);
        for (const leg of [a.index - 1 < 0 && line.closed ? n - 1 : a.index - 1, a.index]) {
          const s = sides.find((v) => v.leg === leg);
          if (s) said.push(`${leg === a.index ? "To" : "From"} ${leg === a.index ? s.to.name : s.from.name}: ${s.distance.toFixed(3)} m`);
        }
      }
    } else {
      const m = snapMove(a.own, a.held, at, reach, { points: pts, segments: a.still, switches: switches(freely), from: a.held, before: a.along, except: a.ids });
      snap = m.snap;
      a.result = a.kind === "side" ? moveSide(doc, hand(), a.ref, a.leg, m.dE, m.dN) : moveShape(doc, hand(), refs, m.dE, m.dN);
      said.push(`Moved ${sideWords({ e: 0, n: 0 }, { e: m.dE, n: m.dN })}`);
    }
    // The guides are worded for a line being drawn: here the side before it is the one it hangs on.
    const wordsOf = snap.words.replace("the last side, from the first point", "the side before it").replace("the last side", a.kind === "corner" ? "the side before it" : "this side").replace("the first point", "the next corner");
    dragging.set({ snap: { ...snap, words: wordsOf }, ...inBox(x, y), pieces: a.result.ok ? changedPieces(segs, snapSegments(a.result.doc, o.points)) : [], words: said, problem: a.result.ok || Math.hypot(snap.e - at.e, snap.n - at.n) < reach / 4 ? null : a.result.problem });
  };

  const stopResting = () => {
    if (resting.current !== null) window.clearTimeout(resting.current);
    resting.current = null;
  };
  /** Lets go: with `keep`, what was shown is put on the plan. Returns the corner a press on a handle picked, when it never moved. */
  const drop = (keep: boolean) => {
    stopResting();
    const a = act.current;
    act.current = null;
    dragging.set(null);
    if (!a) return;
    if (a.kind === "aim") {
      const at = aim.get();
      aim.set(null);
      if (keep && at) give([putAt(at)]);
    } else if (keep && a.result) o.commit(a.result);
  };
  /** A finger resting on the sheet with a tool in use: after a moment it shows where the place would go. */
  const rest = (x: number, y: number, type: string) => {
    stopResting();
    if (!draft || type === "mouse") return;
    resting.current = window.setTimeout(() => {
      resting.current = null;
      const lift = type === "touch" ? ABOVE_PX : 0;
      act.current = { kind: "aim", lift };
      aim.set(aimAt(x, y - lift, type, false));
      o.onHold();
    }, HOLD_MS);
  };

  /** Deletes what's picked: a corner, a side of a drawn line, or the whole of what's selected. */
  const remove = () => {
    if (o.readOnly) return;
    const doc = o.docRef.current;
    if (partNow && part === partNow) {
      const r = "index" in partNow ? removeVertex(doc, hand(), partNow.ref, partNow.index) : removeSide(doc, hand(), partNow.ref, partNow.leg);
      if (o.commit(r)) setPart(null);
      return;
    }
    const all = o.picked.length > 1 ? o.picked : o.selected ? [o.selected] : [];
    if (all.length === 0) return;
    // A corner or a side was picked, then the plan was taken back: Delete must not take the whole line for it.
    if (held.part && held.turns !== o.turns && held.part.entity === o.selected) {
      setPart(null);
      return o.say("The plan changed under what you had picked, so nothing was deleted. Pick the corner or the side again, or press Delete again for the whole of it.");
    }
    if (all.some((e) => /^(leg|lot-extent|road-width):/.test(e))) return o.say("That figure is worked out from the plan's points, so it isn't deleted. To delete the lot or the road, tap its line first. To leave the figure off the print, use the Text tab.");
    if (o.commit(removeEntities(doc, hand(), all))) o.onRemoved();
  };

  /** The keys the tools take while the sheet has the keyboard. Returns whether it was one of them. */
  const key = (e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }): boolean => {
    if (e.altKey) return false;
    const k = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      // While a line is being drawn, undo takes back its last place before it touches the plan.
      if (k !== "z" || e.shiftKey || !draft || draft.places.length === 0) return false;
      undoPlace();
      return true;
    }
    if (draft) {
      if (e.key === "Enter") {
        finishNow(draft.tool === "outline" || draft.tool === "lot");
        return true;
      }
      if (e.key === "Backspace" || e.key === "Delete") {
        undoPlace();
        return true;
      }
      if (e.key === "Escape") {
        cancel();
        return true;
      }
    } else if (e.key === "Delete" || e.key === "Backspace") {
      if (o.readOnly || (!o.selected && o.picked.length === 0)) return false;
      remove();
      return true;
    } else if (e.key === "Escape" && part && partNow === part) {
      setPart(null);
      return true;
    }
    if (k === "v") {
      pick(null);
      return true;
    }
    if (k === "g") {
      setDrawSettings({ grid: !settings.grid, ...(settings.grid ? { gridSnap: false } : {}) });
      return true;
    }
    const tool = DRAW_TOOLS.find((t) => TOOL_KEYS[t].toLowerCase() === k);
    if (!tool || (o.readOnly && tool !== "measure")) return false;
    pick(tool);
    return true;
  };

  return {
    settings,
    spacing,
    draft,
    pick,
    give,
    finishNow,
    undoPlace,
    cancel,
    style,
    setStyle: (s: LineStyle) => setStyles((all) => ({ ...all, [shape]: s })),
    words,
    setWords,
    wordsRef,
    snapPoints: pts,
    aim,
    dragging,
    /** The pointer over the sheet with a tool in use and nothing held. */
    hover: (x: number, y: number, freely: boolean) => aim.set(aimAt(x, y, "mouse", freely)),
    leave: () => aim.set(null),
    tap: (x: number, y: number, type: string, freely: boolean) => {
      const a = aimAt(x, y, type, freely);
      if (a) give([putAt(a)]);
      else o.say("Tap inside the drawing's own area.");
    },
    rest,
    stopResting,
    refs,
    changeable,
    part: partNow,
    setPart,
    partPoints,
    handles,
    tapAgain,
    grab,
    grabCorner,
    /** Whether a drag on the selected line moves it: for the cursor over it. */
    movable: changeable && (refs.some((r) => r.owner !== "lot") || (partNow !== null && "leg" in partNow)),
    /** The corner whose handle is held, for a press that never moved. */
    heldCorner: (): Part | null => (act.current?.kind === "corner" && o.selected ? { entity: o.selected, ref: act.current.ref, index: act.current.index } : null),
    dragTo,
    drop,
    remove,
    key,
    hand,
  };
}

export type Drawing = ReturnType<typeof useDrawing>;
