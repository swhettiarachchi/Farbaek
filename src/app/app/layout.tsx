import { ArrowRightIcon, CaretDownIcon, EyeIcon, PauseCircleIcon, PlusIcon, ShieldStarIcon, SignOutIcon, WarningCircleIcon } from "@/components/icons";
import { loadSharedWithMe } from "@/server/workspace/guest-context";
import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { AndroidEarlyMark } from "@/components/billing/android-early-mark";
import { nonceFromCsp } from "@/server/http/app-headers";
import { waitingChanges } from "@/server/workspace/waiting-changes";
import { MobileTabBar, SidebarNav } from "@/components/app/app-nav";
import { NavCountsProvider } from "@/components/app/nav-counts";
import { AskButton, CommandPalette, PaletteIconButton, PaletteTrigger } from "@/components/app/command-palette";
import { CspSafe } from "@/components/app/csp-safe";
import { ServiceWorker } from "@/components/app/service-worker";
import { UpdateNotice } from "@/components/app/update-notice";
import { deploymentInfo, publicBuildId } from "@/server/deployment";
import { CONTRIBUTOR_ROLES } from "@/server/workspace/types";
import { PAGE_NAV } from "@/components/app/page-transition";
import { AppFrame } from "@/components/app/app-frame";
import { UsagePanel } from "@/components/app/usage-meters";
import { CreateOrganizationForm } from "@/components/app/forms";
import { FirstRunTour } from "@/components/app/first-run";
import { WorkspaceSwitcher } from "@/components/app/workspace-switcher";
import { BrandLogo } from "@/components/brand/brand-logo";
import { PresenceOrb } from "@/components/build/presence-orb";
import { PromptComposer } from "@/components/build/prompt-composer";
import { agentPresence } from "@/core/agent/inbox";
import { liveRunStatuses } from "@/server/cloud-agent/store";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { AnnouncementBanner } from "@/components/app/announcement-banner";
import { liveAnnouncements } from "@/server/platform/announcements";
import { unreadSupportCount } from "@/server/workspace/support";
import { TRIAL, getPlan } from "@/core/billing/catalog";
import { isAdminEmail } from "@/server/admin/access";
import { loadAppContext } from "@/server/workspace/context";
import { TestModeBand } from "@/components/billing/test-mode-band";
import { PlayPurchaseRecovery } from "@/components/billing/play-billing";
import { googlePlayReady } from "@/server/billing/google/wiring";
import { checkoutOpenFor, readBillingConfig } from "@/server/billing/config";
import { buttonClasses } from "@/components/ui/button";
import { signOut } from "./actions";
import { DeviceOwner, SignOutForm } from "@/components/device/device-account";
import { DISPLAY_TITLE, FOCUSED_TITLE } from "@/components/ui/titles";
import { MemoryCookieSync } from "@/components/chat/memory-cookie-sync";
import { ThemeMark } from "@/components/theme/theme-mark";
import { browserBarColor } from "@/core/theme/theme";
import { savedTheme } from "@/server/theme";
import { savedLevel } from "@/server/experience";

/** The page-wide bands (demo, saving off, agents paused): one neutral style, the icon's colour says which kind (ADR 0183). */
// The icon sits beside the first line, and the words wrap beside it, never under it.
const BAND = "flex items-start justify-center gap-2 border-b border-line bg-surface-raised px-4 py-2 text-label text-ink sm:py-2.5 [&>svg]:mt-0.5";

export const metadata: Metadata = {
  title: { default: "Workspace", template: "%s | Farbaek" },
  robots: { index: false, follow: false },
};

// Per-user pages: always rendered at request time.
export const dynamic = "force-dynamic";

function Brand() {
  return (
    <Link href="/app" className="flex min-h-11 min-w-[44px] items-center gap-2 rounded-full" aria-label="Farbaek, Home">
      <BrandLogo height={32} />
      <span className="text-base font-medium tracking-[-0.02em] max-[18em]:sr-only">Farbaek</span>
    </Link>
  );
}

function NotConfigured() {
  return (
    <main id="main" className="mx-auto flex min-h-[100dvh] max-w-xl flex-col justify-center px-6 py-16">
      <Brand />
      <h1 className={`mt-10 ${FOCUSED_TITLE}`}>The app isn&apos;t available here</h1>
      {/* How to connect it is in the setup guide (docs/deploy), never on a page anyone can open (stage 171). */}
      <p className="mt-3 text-body leading-relaxed text-ink-2">This server isn&apos;t set up to run the app yet. Try www.farbaek.com, or write to support@farbaek.com.</p>
    </main>
  );
}

async function Frame({ children }: Readonly<{ children: React.ReactNode }>) {
  const ctx = await loadAppContext();
  if (!ctx) return <NotConfigured />;

  if (!ctx.current) {
    // Someone invited to a project (ADR 0188) needs no workspace of their own: point them to it first.
    const shared = ctx.mode === "live" ? ((await loadSharedWithMe().catch(() => null))?.projects.length ?? 0) : 0;
    return (
      // Below desktop widths the build box's glow would reach past the screen's edge: clipped, as on the app's other pages.
      <main id="main" data-signed-in className="mx-auto w-full max-w-3xl px-4 pb-16 pt-10 max-lg:overflow-x-clip sm:px-6 sm:pt-16">
        <Brand />
        {shared > 0 ? (
          <Link
            href="/shared"
            className="mt-8 flex min-h-11 items-center justify-between gap-3 rounded-md border border-line bg-surface p-4 text-sm shadow-e1 hover:border-line-strong"
          >
            <span>
              <span className="font-medium">
                {shared} {shared === 1 ? "project is" : "projects are"} shared with you.
              </span>{" "}
              <span className="text-ink-2">Open {shared === 1 ? "it" : "them"} without a workspace of your own.</span>
            </span>
            <ArrowRightIcon size={16} weight="bold" className="shrink-0 text-ink-3" aria-hidden />
          </Link>
        ) : null}
        <h1 className={`mt-10 ${DISPLAY_TITLE}`}>What do you want to build?</h1>
        <p className="mt-3 max-w-[56ch] text-body leading-relaxed text-ink-2">Describe it, and Farbaek drafts a plan for you to approve, then builds it.</p>
        <p className="mt-2 max-w-[60ch] text-sm leading-relaxed text-ink-3">
          A new workspace gets the {TRIAL.lengthDays}-day {getPlan(TRIAL.basePlan).name} trial, once per email address. No card is needed, and it moves to Free when the
          trial ends.
        </p>
        <div className="aurora mt-8">
          {/* A prompt kept from the public site is sent again automatically after sign-in. */}
          <PromptComposer mode="app" autoResume />
        </div>
        <FirstRunTour />
        <details className="mt-16 rounded-md border border-line bg-surface p-4 sm:p-5 shadow-e1">
          <summary className="min-h-11 cursor-pointer content-center text-sm font-medium text-ink-2">Or create an empty workspace</summary>
          <div className="mt-4">
            <CreateOrganizationForm />
          </div>
        </details>
        <SignOutForm action={signOut} className="mt-6">
          <button type="submit" className="min-h-11 text-sm text-ink-2 underline-offset-4 hover:underline">
            Sign out of {ctx.user.email}
          </button>
        </SignOutForm>
      </main>
    );
  }

  const current = ctx.current;
  const live = ctx.mode === "live";
  const client = live ? await createSupabaseServerClient().catch(() => null) : null;
  const [tasks, projects, liveRuns, announcements, helpUnread, level] = await Promise.all([
    ctx.reader.listTasks(current.id),
    ctx.reader.listProjects(current.id).catch(() => []),
    client ? liveRunStatuses(client, current.id).catch(() => []) : Promise.resolve([]),
    client ? liveAnnouncements(client) : Promise.resolve([]),
    client ? unreadSupportCount(client) : Promise.resolve(0),
    // How much the menus list (stage 285, ADR 0293): the person's own choice, and never a lock.
    savedLevel(),
  ]);
  const presence = agentPresence(liveRuns);
  const admin = live && isAdminEmail(ctx.user.email);
  const canBuild = live && ctx.writes.enabled && ctx.role !== null && CONTRIBUTOR_ROLES.includes(ctx.role);
  // Only what this person can still decide: a change that ran out of time is listed, but it isn't their turn (ADR 0174).
  const approvals = (await waitingChanges(ctx.reader, { orgId: current.id, tasks, archivedProjects: new Set(projects.filter((p) => p.archivedAt).map((p) => p.id)), role: ctx.role, permissions: ctx.permissions, tour: ctx.mode === "demo" }, new Date())).mine.length;
  const trialDays = current.trial?.phase.phase === "active" ? current.trial.phase.daysRemaining : null;
  const nonce = nonceFromCsp((await headers()).get("content-security-policy"));

  return (
    <>
      <AndroidEarlyMark nonce={nonce} />
      <DeviceOwner userId={ctx.user.id} />
      {/* Farbaek Chat (stage 199) brings its own full-screen frame; every other page gets this one. In the sidebar, children never shrink: on a short screen it scrolls instead of squeezing its controls. */}
      {/* What the navigation counts reaches every frame's list of places from here (stage 287, ADR 0295). */}
      <NavCountsProvider approvals={approvals} helpUnread={helpUnread}>
      <AppFrame
        sidebar={
      // "relative" keeps its words for screen readers inside it: outside, they made the frame taller than the screen, and scrolling a
      // part of a page into view then nudged the whole app up.
      <aside className="relative hidden h-full min-h-0 flex-col gap-4 overflow-y-auto border-r border-line bg-canvas-2 px-4 py-5 [scrollbar-width:none] lg:flex [&::-webkit-scrollbar]:hidden [&>*]:shrink-0">
        <div className="px-1.5">
          <Brand />
        </div>
        {/* The same order as Chat's sidebar (ADR 0230): the brand, the main button, search, then the list. */}
        <Link href="/app/build" transitionTypes={PAGE_NAV} className={buttonClasses("primary", "sm", "w-full")}>
          <PlusIcon size={16} weight="bold" aria-hidden /> New build
        </Link>
        {/* Ask or search by typing, or ask by voice: both open the same palette (stage 289, ADR 0297). */}
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <PaletteTrigger />
          </div>
          <AskButton />
        </div>
        <WorkspaceSwitcher workspaces={ctx.workspaces} current={current} canCreate={ctx.mode === "live"} />
        {live ? <PresenceOrb key={`${presence.state}:${presence.count}`} orgId={current.id} initial={presence} /> : null}
        <SidebarNav helpUnread={helpUnread} level={level} />
        <div className="mt-auto grid gap-3 border-t border-line pt-4">
          {/* A shortcut only: /admin checks the person again on the server (ADR 0026). */}
          {admin ? (
            <Link href="/admin" className="flex h-10 items-center gap-3 rounded-full px-3.5 text-sm text-ink-2 hover:bg-surface/70 hover:text-ink">
              <ShieldStarIcon size={20} weight="bold" aria-hidden /> Admin console
            </Link>
          ) : null}
          <UsagePanel planLabel={`${getPlan(current.plan.planId).name}${current.plan.source === "trial" ? " trial" : " plan"}${trialDays !== null ? `, ${trialDays} ${trialDays === 1 ? "day" : "days"} left` : ""}`} />
          <div className="flex items-center gap-2 px-2">
            <span className="min-w-0 flex-1 truncate text-xs text-ink-3">{ctx.user.email}</span>
            {ctx.mode === "live" ? (
              <SignOutForm action={signOut}>
                <button type="submit" className="inline-flex tap size-10 items-center justify-center rounded-full text-ink-2 hover:bg-surface hover:text-ink" aria-label="Sign out">
                  <SignOutIcon size={16} weight="bold" aria-hidden />
                </button>
              </SignOutForm>
            ) : (
              <Link href="/" className="inline-flex items-center text-xs text-ink-2 hover:text-ink pointer-coarse:min-h-11">
                Leave demo
              </Link>
            )}
          </div>
        </div>
      </aside>
        }
        top={
          <>
        <AnnouncementBanner items={announcements} />
        {ctx.mode === "demo" ? (
          <p className={BAND}>
            <EyeIcon size={16} weight="fill" className="shrink-0 text-simulated" aria-hidden />
            <span>
              <span className="font-medium">Demo workspace.</span> Sample data only.<span className="hidden sm:inline"> Nothing you do here is saved or sent anywhere.</span>
            </span>
          </p>
        ) : !ctx.writes.enabled ? (
          <p className={BAND}>
            <WarningCircleIcon size={16} weight="fill" className="shrink-0 text-caution" aria-hidden />
            {/* The link sits inside the words, so on a phone it wraps with them instead of squeezing beside them. */}
            <span>
              {ctx.writes.reason}
              {/* A paused workspace can still write to support (migration v23), so the notice never ends in a dead end. */}
              {current.suspension ? (
                <>
                  {" "}
                  <Link href="/app/help/new?topic=account" className="font-medium text-accent underline-offset-4 hover:underline">
                    Contact Farbaek support
                  </Link>
                </>
              ) : null}
            </span>
          </p>
        ) : null}
        {current.agentsPaused ? (
          // The workspace's emergency pause (ADR 0083): said on every page until someone resumes agents.
          <p className={BAND}>
            <PauseCircleIcon size={16} weight="fill" className="shrink-0 text-caution" aria-hidden />
            <span>
              <span className="font-medium">Agents are paused.</span> No agent runs or automatic changes until an owner or admin resumes them. Changes already applied stay as
              they are.{" "}
              <Link href="/app/incidents" className="font-medium text-accent underline-offset-4 hover:underline">
                Problems and pause
              </Link>
            </span>
          </p>
        ) : null}

        {ctx.mode === "live" && readBillingConfig()?.mode === "test" && checkoutOpenFor(readBillingConfig(), current.id) ? <TestModeBand /> : null}

        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-canvas/85 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] backdrop-blur-xl sm:pl-[max(1.5rem,env(safe-area-inset-left))] lg:hidden">
          <Brand />
          {/* 12px between the 40px buttons, so their 48px touch areas never overlap, even on a 320px phone. */}
          <div className="flex min-w-0 items-center gap-3">
            {/* Chat is a tab in the bar below (ADR 0228), so the header no longer repeats it. */}
            <PaletteIconButton />
            {live ? <PresenceOrb key={`${presence.state}:${presence.count}`} orgId={current.id} initial={presence} compact /> : null}
            {/* The pill stays small; the link around it is a full 44px target. */}
            <Link href="/app/more" aria-label={`${current.name}, switch workspace and more`} className="flex min-h-11 min-w-0 max-w-[42vw] items-center rounded-full">
              <span className="inline-flex min-w-0 items-center gap-1 rounded-full border border-line bg-surface py-1.5 pl-3 pr-2 text-xs font-medium shadow-e1">
                <span className="truncate">{current.name}</span>
                <CaretDownIcon size={14} weight="bold" className="shrink-0 text-ink-3" aria-hidden />
              </span>
            </Link>
          </div>
        </header>
          </>
        }
        tabBar={<MobileTabBar approvals={approvals} helpUnread={helpUnread} />}
      >
        {children}
      </AppFrame>
      </NavCountsProvider>
      <CommandPalette
        projects={projects.filter((p) => !p.archivedAt).slice(0, 50).map((p) => ({ id: p.id, name: p.name }))}
        workspaces={ctx.workspaces.map((w) => ({ id: w.id, name: w.name, current: w.id === current.id }))}
        canBuild={canBuild}
        admin={admin}
      />
      <CspSafe />
      <ServiceWorker />
      {/* A page left open says when Farbaek was updated under it (stage 364, ADR 0372). */}
      <UpdateNotice build={publicBuildId(deploymentInfo().commit)} />
      {/* Farbaek for Android: Google Play purchases are sent again when the app opens (ADR 0154). */}
      <PlayPurchaseRecovery enabled={googlePlayReady()} />
    </>
  );
}

/** The browser's own bars take the page's colour, in the look the person chose (ADR 0227). */
export async function generateViewport(): Promise<Viewport> {
  const theme = await savedTheme();
  return { themeColor: browserBarColor(theme), colorScheme: theme === "dark" ? "dark" : theme === "system" ? "light dark" : "light" };
}

/** Every signed-in page, in the look the person chose: the mark turns the whole page before it paints (ADR 0227). */
export default async function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      <ThemeMark theme={await savedTheme()} />
      {/* The memory switch lives in the browser; this keeps the server's copy of it true on every page (stage 284). */}
      <MemoryCookieSync />
      <Frame>{children}</Frame>
    </>
  );
}
