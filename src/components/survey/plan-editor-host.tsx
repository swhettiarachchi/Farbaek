"use client";

/**
 * Keeps the plan editor open across its own saves (stage 365, ADR 0373). The page draws again after a version is saved; when that version is
 * one this editor saved, the editor stays as it is, with its undo, its view and the tool in hand. Any other version (a one-press answer on
 * this page, another person, a link to a point) opens it afresh on that plan.
 */
import { useState } from "react";
import { keptFor, type KeptEditor } from "./kept-editor";
import { PlanEditor, type PlanEditorProps } from "./plan-editor";

export function PlanEditorHost(props: PlanEditorProps) {
  const point = props.focusPoint ?? null;
  const [kept, setKept] = useState<KeptEditor>({ n: 0, versions: [props.baseVersion], point });
  const now = keptFor(kept, props.baseVersion, point);
  if (now !== kept) setKept(now);
  return <PlanEditor key={now.n} {...props} onSaved={(v) => setKept((k) => ({ ...k, versions: [...k.versions, v] }))} />;
}
