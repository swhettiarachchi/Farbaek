import { CheckCircleIcon, CpuIcon, ListChecksIcon, PulseIcon, TagIcon, WarningCircleIcon } from "@/components/icons";
import type { Metadata } from "next";
import { CardTitle, Notice, PageHeader } from "@/components/app/primitives";
import { LiveRefresh } from "@/components/app/live-refresh";
import { AdminTable, Cell, Chip } from "@/components/admin/table";
import { OfficeActionForm } from "@/components/office/action-form";
import { ReasonField, StepUpField } from "@/components/office/fields";
import { inputClasses, LABEL_CLASSES } from "@/components/ui/field";
import { LocalTime, RelativeTime } from "@/components/ui/local-time";
import { StatusGlyph } from "@/components/ui/status-badge";
import { CANARY_SUITE } from "@/content/canary-suite";
import { TIER_MODELS, TIERS, tierModels, type Tier } from "@/core/agent/routing";
import { pricedModel, type CanarySide } from "@/core/ai/model-canary";
import { PRICE_CHECK_DAYS, PROVIDER_NAMES, ROLE_NAMES, priceCheckList } from "@/core/ai/model-registry";
import { findingWords, listedAs } from "@/core/ai/model-watch";
import { RATE_CARD, USD_PER_UNIT, modelName } from "@/core/billing/rate-card";
import { estimateSuite } from "@/server/ai/model-canary-runner";
import { requireStaff } from "@/server/office/access";
import { readModelsPage, type CanaryRun } from "@/server/office/models-data";
import { overridesFrom } from "@/server/platform/state";
import { restoreDefaultModelAction, startCanaryAction, switchModelAction } from "./actions";
import { BEZEL, PAGE_STACK } from "@/components/ui/surfaces";

export const metadata: Metadata = { title: "Models" };

const TIER_WORDS: Record<Tier, { label: string; use: string }> = {
  fast: { label: "Fast", use: "Reading, searching and planning, quick chat answers, and everything on Free." },
  standard: { label: "Standard", use: "Writing code, drafting, harder chat questions, and everything in Survey Studio." },
  strong: { label: "Strong", use: "Never chosen by Farbaek. People on Pro and up can pick it in Chat." },
  frontier: { label: "Frontier", use: "Never chosen by Farbaek. People on Max 2x and up can pick it in Chat." },
};

const POLICY_WORDS: Record<string, string> = {
  ALLOW: "Allowed",
  ALLOW_WITHIN_LIMITS: "Within autonomy limits",
  SIMULATE_FIRST: "Rehearse first",
  REQUIRE_APPROVAL: "A person approves",
  ESCALATE: "An owner or admin approves",
  BLOCK: "Blocked",
};

const usd = (units: number) => `$${(units * USD_PER_UNIT).toFixed(2)}`;
const seconds = (ms: number) => `${Math.round(ms / 1000)} s`;
const WEEK = 7 * 86_400_000;

function SideRow({ label, s }: { label: string; s: CanarySide }) {
  return (
    <tr>
      <Cell>
        <span className="block text-xs text-ink-3">{label}</span>
        <span>{modelName(s.model)}</span>
      </Cell>
      <Cell>
        {s.ok ? (
          <span className="inline-flex items-center gap-1.5">
            <StatusGlyph status="verified" /> Usable
          </span>
        ) : (
          <span className="inline-flex items-start gap-1.5">
            <StatusGlyph status="failed" className="mt-0.5" /> {s.failure}
          </span>
        )}
      </Cell>
      <Cell mono muted={!s.files.length}>
        {s.files.length ? s.files.join(", ") : "None"}
      </Cell>
      <Cell>{s.ok ? s.violations : "-"}</Cell>
      <Cell>{s.outcome ? (POLICY_WORDS[s.outcome] ?? s.outcome) : "-"}</Cell>
      <Cell mono>{usd(s.units)}</Cell>
      <Cell mono>{seconds(s.ms)}</Cell>
    </tr>
  );
}

function RunStatus({ run }: { run: CanaryRun }) {
  if (run.status === "running")
    return (
      <Chip kind="working">Running</Chip>
    );
  if (run.status === "failed")
    return (
      <Chip kind="failed">Stopped</Chip>
    );
  return (
    <Chip kind="verified">Report ready</Chip>
  );
}

/**
 * Which model serves each tier, what Anthropic lists, and canaries that
 * compare a candidate before anyone switches (ADR 0090). Canaries run
 * Farbaek's own sample tasks, never customer work. Only an owner switches,
 * with a fresh authenticator code, and only to a model a recent canary
 * compared.
 */
export default async function OfficeModels() {
  const staff = await requireStaff();
  const { switches, runs, check } = await readModelsPage(staff.admin);
  const canCanary = staff.can("models.canary");
  const canSwitch = staff.can("models.switch");
  const effective = tierModels("anthropic", overridesFrom(switches));
  const running = runs.some((r) => r.status === "running");
  const listedIds = check?.listed.map((m) => m.id) ?? [];
  const candidates = [...new Set([...(Object.keys(RATE_CARD) as string[]).filter((m) => m.startsWith("claude-")), ...listedIds])].sort();
  const now = new Date().getTime();
  const prices = priceCheckList(new Date(now));
  const toRead = prices.filter((p) => p.state !== "current").length;

  return (
    <div className={PAGE_STACK}>
      <LiveRefresh active={running} />
      <PageHeader
        title="Models"
        description="Which model serves each tier, what Anthropic lists, and canaries that compare a candidate before anyone switches. Canaries run Farbaek's own sample tasks, never customer work. Nothing switches on its own."
      />
      {!canCanary ? <Notice>Owners and admins run canaries, and only owners switch a tier. You can see where things stand.</Notice> : null}

      <section aria-labelledby="tiers-heading" className="grid gap-4">
        <CardTitle id="tiers-heading" icon={CpuIcon}>
          In use
        </CardTitle>
        <ul className="grid gap-4 lg:grid-cols-2">
          {TIERS.map((tier) => {
            const sw = switches.find((s) => s.tier === tier);
            const model = effective[tier];
            const found = check ? listedAs(model, check.listed) : null;
            return (
              <li key={tier} className={`grid content-start ${BEZEL}`}>
                <div className="grid gap-4 rounded-md bg-surface p-4 sm:p-5 shadow-e1">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-title-4 font-medium tracking-[-0.01em]">{TIER_WORDS[tier].label}</h3>
                      <p className="mt-1 text-sm text-ink-2">{TIER_WORDS[tier].use}</p>
                      <p className="mt-2 text-body font-medium text-ink">{modelName(model)}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {sw ? <Chip kind="info">Switched</Chip> : <Chip>Default</Chip>}
                      {!check ? (
                        <Chip kind="unverified">Not checked yet</Chip>
                      ) : found ? (
                        <Chip kind="verified">Listed</Chip>
                      ) : (
                        <Chip kind="failed">Not listed</Chip>
                      )}
                    </div>
                  </div>
                  {sw ? (
                    <p className="rounded-sm bg-surface-raised px-3 py-2 text-sm text-ink-2">
                      Switched from <span className="font-mono text-label">{TIER_MODELS.anthropic[tier]}</span> <RelativeTime iso={sw.setAt} />: {sw.reason}
                    </p>
                  ) : null}

                  {canCanary ? (
                    <details className="text-sm">
                      <summary className="flex min-h-11 cursor-pointer items-center font-medium text-ink-2 hover:text-ink">Run a canary for this tier</summary>
                      <OfficeActionForm action={startCanaryAction} submit="Run the canary" tone="secondary" className="mt-2 grid gap-3">
                        <input type="hidden" name="tier" value={tier} />
                        <label htmlFor={`candidate-${tier}`} className="grid gap-1.5">
                          <span className={LABEL_CLASSES}>Candidate</span>
                          <select id={`candidate-${tier}`} name="candidate" required className={inputClasses()} disabled={running}>
                            {candidates
                              .filter((c) => c !== model)
                              .map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                  {pricedModel(c) ? "" : " (no price yet)"}, at most {usd(estimateSuite(model, c).units)}
                                </option>
                              ))}
                          </select>
                          <span className="text-xs text-ink-3">
                            {CANARY_SUITE.length} sample tasks on both models. The figure is the most it could cost at list price; a model without a price is counted at the most expensive rate.
                          </span>
                        </label>
                        <ReasonField id={`canary-reason-${tier}`} />
                      </OfficeActionForm>
                    </details>
                  ) : null}

                  {canSwitch && sw ? (
                    <details className="text-sm">
                      <summary className="flex min-h-11 cursor-pointer items-center font-medium text-ink-2 hover:text-ink">Return to {TIER_MODELS.anthropic[tier]}</summary>
                      <OfficeActionForm action={restoreDefaultModelAction} submit={`Return ${TIER_WORDS[tier].label.toLowerCase()} to its default`} tone="secondary" className="mt-2 grid gap-3">
                        <input type="hidden" name="tier" value={tier} />
                        <ReasonField id={`restore-reason-${tier}`} />
                        <StepUpField id={`restore-totp-${tier}`} />
                      </OfficeActionForm>
                    </details>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
        <p className="text-sm text-ink-3">Gemini isn&apos;t watched: only Anthropic&apos;s models are checked and switched here.</p>
      </section>

      <section aria-labelledby="check-heading" className="grid gap-3">
        <CardTitle id="check-heading" icon={ListChecksIcon}>
          The daily check
        </CardTitle>
        {check ? (
          <div className="grid gap-3 rounded-md border border-line bg-surface p-4 sm:p-5 shadow-e1">
            <p className="text-sm text-ink-2">
              Checked <RelativeTime iso={check.checkedAt} /> (<LocalTime iso={check.checkedAt} />) against {check.listed.length} models Anthropic lists.
            </p>
            {check.findings.length ? (
              <ul className="grid gap-2">
                {check.findings.map((f) => (
                  <li key={`${f.kind}-${f.tier}`} className="flex items-start gap-2 text-sm text-ink">
                    <WarningCircleIcon size={16} weight="fill" className={`mt-0.5 shrink-0 ${f.kind === "missing" ? "text-failed" : "text-caution"}`} aria-hidden />
                    <span>{findingWords(f)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="flex items-center gap-2 text-sm text-ink">
                <CheckCircleIcon size={16} weight="fill" className="shrink-0 text-verified" aria-hidden /> Every model in use is listed, and none has a newer one.
              </p>
            )}
          </div>
        ) : (
          <Notice>No check has run yet. It runs with the hourly jobs, once a day, when this server has an Anthropic key.</Notice>
        )}
      </section>

      {/* Usage is metered at list price, so a price that has moved makes every allowance wrong. The day each was read is in the
          registry (ADR 0229); this is that list for the person who reads the providers' pages. Read only: a price changes in code. */}
      <section aria-labelledby="prices-heading" className="grid gap-3">
        <CardTitle id="prices-heading" icon={TagIcon}>
          Prices to read again
        </CardTitle>
        <p className="max-w-[72ch] text-sm text-ink-2">
          People&apos;s usage is counted at each model&apos;s list price, and providers change prices without notice. Each price is read again from the provider&apos;s own pricing page every {PRICE_CHECK_DAYS} days.{" "}
          {toRead === 0 ? "None needs reading today." : `${toRead} of ${prices.length} ${toRead === 1 ? "needs" : "need"} reading today.`} A new price goes into the rate card with the day it was read, as a code change.
        </p>
        <AdminTable caption="Every model Farbaek uses, who makes it, what it is used for and the day its price was last read" columns={["Model", "Made by", "Used for", "Price read on", "State"]}>
          {prices.map(({ model, state }) => (
            <tr key={model.id}>
              <Cell>{model.name}</Cell>
              <Cell>{PROVIDER_NAMES[model.provider]}</Cell>
              <Cell>{model.roles.map((role) => ROLE_NAMES[role]).join(", ") || (model.note ?? "Not used now")}</Cell>
              <Cell mono={Boolean(model.priceReadOn)} muted={!model.priceReadOn}>
                {model.priceReadOn ?? "No day recorded"}
              </Cell>
              <Cell>{state === "due" ? <Chip kind="attention">Read it again</Chip> : state === "undated" ? <Chip kind="unverified">Never dated</Chip> : <Chip kind="done">In date</Chip>}</Cell>
            </tr>
          ))}
        </AdminTable>
      </section>

      <section aria-labelledby="runs-heading" className="grid gap-4">
        <CardTitle id="runs-heading" icon={PulseIcon}>
          Canaries
        </CardTitle>
        {runs.length === 0 ? <p className="text-sm text-ink-3">No canary has run yet.</p> : null}
        <ul className="grid gap-4">
          {runs.map((run) => {
            const tier = run.tier as Tier;
            const fresh = run.finishedAt !== null && now - Date.parse(run.finishedAt) < WEEK;
            const priced = pricedModel(run.candidate);
            const inUse = effective[tier] === run.candidate;
            const switchReason = !canSwitch
              ? "Only an owner can switch a tier."
              : run.status !== "finished"
                ? null
                : inUse
                  ? "This tier already uses the candidate."
                  : !priced
                    ? "Farbaek has no price for this model yet. Add it to the rate card first (a code change)."
                    : !fresh
                      ? "This report is more than 7 days old. Run a new canary to switch."
                      : null;
            return (
              <li key={run.id} className="grid gap-4 rounded-md border border-line bg-surface p-4 sm:p-5 shadow-e1">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-body font-medium">
                      {TIER_WORDS[tier]?.label ?? run.tier}: <span className="font-mono text-label">{run.current}</span> against <span className="font-mono text-label">{run.candidate}</span>
                    </p>
                    <p className="mt-1 text-xs text-ink-3">
                      Started <RelativeTime iso={run.startedAt} />. At most {usd(run.estimateUnits)} at list price. {run.reason}
                    </p>
                  </div>
                  <RunStatus run={run} />
                </div>
                {run.failure ? (
                  <p className="flex items-start gap-2 text-sm text-failed">
                    <WarningCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0 text-failed" aria-hidden />
                    <span>{run.failure}</span>
                  </p>
                ) : null}
                {run.report ? (
                  <>
                    <ul className="grid gap-1.5">
                      {run.report.differences.map((d) => (
                        <li key={d} className="text-sm text-ink">
                          {d}
                        </li>
                      ))}
                    </ul>
                    <details className="text-sm">
                      <summary className="flex min-h-11 cursor-pointer items-center font-medium text-ink-2 hover:text-ink">Each sample task, side by side</summary>
                      <div className="mt-2 grid gap-4">
                        {run.report.tasks.map((t) => (
                          <div key={t.taskId} className="grid gap-2">
                            <p className="font-medium text-ink">{t.title} (sample)</p>
                            <AdminTable caption={`${t.title}: both models`} columns={["Model", "Result", "Files", "Contract breaks", "Policy", "Cost", "Time"]}>
                              <SideRow label="Current" s={t.current} />
                              <SideRow label="Candidate" s={t.candidate} />
                            </AdminTable>
                          </div>
                        ))}
                        {run.reportSha256 ? <p className="font-mono text-xs text-ink-3">Report sha256 {run.reportSha256}</p> : null}
                      </div>
                    </details>
                    {switchReason ? (
                      <p className="text-xs text-ink-3">{switchReason}</p>
                    ) : (
                      <details className="text-sm">
                        <summary className="flex min-h-11 cursor-pointer items-center font-medium text-ink-2 hover:text-ink">
                          Switch {TIER_WORDS[tier].label.toLowerCase()} to {run.candidate}
                        </summary>
                        <OfficeActionForm action={switchModelAction} submit={`Switch ${TIER_WORDS[tier].label.toLowerCase()} to ${run.candidate}`} tone="danger" className="mt-2 grid gap-3">
                          <p className="text-sm text-ink-2">
                            Every workspace that uses this tier moves to {run.candidate} within 15 seconds. Usage is metered at its real price, so a dearer model uses allowances faster. You can return to {TIER_MODELS.anthropic[tier]} at any time.
                          </p>
                          <input type="hidden" name="tier" value={tier} />
                          <input type="hidden" name="model" value={run.candidate} />
                          <input type="hidden" name="canaryId" value={run.id} />
                          <ReasonField id={`switch-reason-${run.id}`} />
                          <StepUpField id={`switch-totp-${run.id}`} />
                        </OfficeActionForm>
                      </details>
                    )}
                  </>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
