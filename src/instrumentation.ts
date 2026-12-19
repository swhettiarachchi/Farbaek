/**
 * Runs once when the server starts (Next.js instrumentation).
 *
 * In production it lets live agent builds keep their work when the server is told to stop (stage 291, ADR 0299): the
 * server is restarted on every deploy, and a build's work so far used to be thrown away with it. Only the Node.js
 * server has builds to drain; development is left alone, so Ctrl+C stops it at once.
 *
 * A few seconds after it starts, it takes up the builds the server before it left for it (stage 357, ADR 0359). The
 * minute's tick does the same, so one that is missed here is found within the minute.
 *
 * Nothing here may stop the server from starting. If it can't be set up, the server runs as it did before this
 * existed, and says so in its log.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NODE_ENV === "production") {
    try {
      const [{ installDrain }, { drainCloudRuns, markServerStopping, runsToDrainHere }] = await Promise.all([import("@/server/lifecycle/shutdown"), import("@/server/cloud-agent/executor")]);
      // Every stop signal marks the server as stopping, live builds or none, so a round of taking builds up that is
      // under way at that moment takes none (ADR 0359).
      installDrain({ drain: drainCloudRuns, hasWork: () => runsToDrainHere() > 0, onStop: markServerStopping });
    } catch (error) {
      // Its name only: an error's message can carry anything.
      console.error(JSON.stringify({ level: "error", event: "shutdown.drain_not_installed", error: error instanceof Error ? error.name : "unknown" }));
    }
    try {
      const first = setTimeout(() => {
        void import("@/server/cloud-agent/resume")
          .then(({ resumeCheckpointedRuns }) => resumeCheckpointedRuns())
          .catch((error: unknown) => {
            console.error(JSON.stringify({ level: "error", event: "cloud_run.resume_not_started", error: error instanceof Error ? error.name : "unknown" }));
          });
      }, 5_000);
      // Never the reason a process stays up.
      first.unref();
    } catch (error) {
      console.error(JSON.stringify({ level: "error", event: "cloud_run.resume_not_scheduled", error: error instanceof Error ? error.name : "unknown" }));
    }
  }
}
