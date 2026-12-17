import { PASTED_NAME, SURVEY_HANDOFF_KEY, SURVEY_HANDOFF_LIMITS, packSurveyHandOff, surveyDataSource, type CarriedFile } from "@/core/survey/from-chat";

/** How long one attached file may take to come back before it is left for the person to add on the start screen. */
const FILE_WAIT_MS = 10_000;

/**
 * Leaves a conversation's survey data for Survey Studio's start screen (stage 359, ADR 0364): the rows the person typed, and the text
 * files they attached to that message, read back from Farbaek as that person. It waits in this tab's own storage (never in an
 * address, and gone when the tab closes), marked with who it is for. Nothing is sent anywhere and nothing is made: the start screen
 * shows what was carried, and the person presses Generate there.
 *
 * Whatever can't be carried (a file that won't come back in time, one too large, another table in the message) is named or counted
 * in what is left, so the start screen says it. What was left from an earlier press is removed first, so the start screen never
 * opens on another conversation's data, also when storage refuses the new one.
 */
export async function leaveSurveyData(messages: Parameters<typeof surveyDataSource>[0], viewer: string | null): Promise<void> {
  try {
    window.sessionStorage.removeItem(SURVEY_HANDOFF_KEY);
  } catch {
    // Storage can't be reached: nothing is carried, and the start screen opens for the files to be added there.
    return;
  }
  const source = surveyDataSource(messages);
  const files: CarriedFile[] = source.rows ? [{ name: PASTED_NAME, content: source.rows }] : [];
  const skipped = [...source.skipped];
  // All at once, each with its own limit of time: one slow file never holds the page back for long.
  const fetched = await Promise.all(
    source.attachments.map(async (a): Promise<CarriedFile | null> => {
      try {
        const response = await fetch(`/app/chat/api/file/${encodeURIComponent(a.id)}`, { cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(FILE_WAIT_MS) });
        if (!response.ok) return null;
        const blob = await response.blob();
        // Chat keeps a text file as UTF-8, so it is read as that and nothing is guessed about it.
        return blob.size > 0 && blob.size <= SURVEY_HANDOFF_LIMITS.fileChars ? { name: a.name, content: await blob.text() } : null;
      } catch {
        return null;
      }
    }),
  );
  fetched.forEach((f, i) => (f ? files.push(f) : skipped.push(source.attachments[i]!.name)));
  try {
    window.sessionStorage.setItem(SURVEY_HANDOFF_KEY, packSurveyHandOff({ files, leftOut: source.leftOut, skipped, viewer }, Date.now()));
  } catch {
    // Too much for this browser to hold: say that much, so the start screen doesn't open with no word.
    try {
      window.sessionStorage.setItem(SURVEY_HANDOFF_KEY, packSurveyHandOff({ files: [], leftOut: 0, skipped: [...files.map((f) => f.name), ...skipped], viewer }, Date.now()));
    } catch {
      // Nothing can be kept at all.
    }
  }
}
