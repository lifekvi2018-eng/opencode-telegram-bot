import type { AssistantRunInfo } from "../../../app/managers/assistant-run-state-manager.js";
import { getStoredModel } from "../../../app/services/model-selection-service.js";
import { isForegroundBusy } from "../../../app/services/run-control-service.js";
import { getDeleteCompactProgressOnFinish } from "../../../app/stores/settings-store.js";
import { getCurrentSession } from "../../../app/services/session-service.js";
import { opencodeClient } from "../../../opencode/client.js";
import { t } from "../../../i18n/index.js";
import { logger } from "../../../utils/logger.js";
import type { TelegramDestination } from "../telegram-event-delivery.js";
import type { EventHandlerDeps } from "./handler-context.js";
import { consumePendingCompact } from "../../handlers/compact-with-journal.js";

type RunCloseDeps = EventHandlerDeps<
  | "keyboardManager"
  | "pinnedMessageManager"
  | "foregroundSessionState"
  | "attachManager"
  | "interactionManager"
>;

/** An inline menu open for longer than this when a run ends was left over from that run. */
const STALE_INLINE_MENU_MS = 60 * 1000;

/**
 * Closes a menu left over from the run that just ended, so it does not block the next
 * message (Аня, 18.11.2026). A menu opened a moment ago stays: it is in use.
 */
function clearStaleInlineMenu(deps: RunCloseDeps): void {
  const state = deps.interactionManager.getSnapshot();
  if (state?.kind !== "inline" || Date.now() - state.createdAt < STALE_INLINE_MENU_MS) {
    return;
  }

  deps.interactionManager.clear("run_finished");
}

/**
 * Closes a foreground run in the chat: flushes its tool output and finalizes the
 * compact progress card. The run footer used to be sent from here as a second
 * message; the context percentage is now appended to the answer text itself
 * (see withContextPercent in assistant-response-handler), so nothing is sent here.
 */
export async function closeForegroundRun(
  deps: RunCloseDeps,
  sessionId: string,
  destination: TelegramDestination,
  completedRun: AssistantRunInfo | null,
  reason: string,
): Promise<void> {
  const { runtime } = deps;
  void completedRun;

  clearStaleInlineMenu(deps);

  await Promise.all([
    runtime.toolMessageBatcher.flushSession(sessionId, reason),
    runtime.toolCallStreamer.breakSession(sessionId, reason),
  ]);

  await runtime.compactProgressStreamer.finalize(sessionId, getDeleteCompactProgressOnFinish());

  // `/compact`: the journal step has just finished, so the context can be compacted now.
  if (consumePendingCompact(sessionId)) {
    await compactAfterJournal(deps, sessionId, destination);
  }
}

/** Waits until the session is really free again, so "done" is not said too early. */
async function waitForIdle(deps: RunCloseDeps, attempts = 40, delayMs = 500): Promise<void> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (!isForegroundBusy(deps)) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
}

async function compactAfterJournal(
  deps: RunCloseDeps,
  sessionId: string,
  destination: TelegramDestination,
): Promise<void> {
  const { runtime } = deps;
  const session = getCurrentSession();
  if (!session || session.id !== sessionId) {
    return;
  }

  const model = getStoredModel();
  const { error } = await opencodeClient.session.summarize({
    sessionID: sessionId,
    directory: session.directory,
    providerID: model.providerID,
    modelID: model.modelID,
  });

  if (error) {
    logger.error("[Compact] Summarize failed after the journal step:", error);
    await runtime.delivery.sendText(destination, t("compact.command.compact_failed"));
    return;
  }

  await waitForIdle(deps);
  logger.info(`[Compact] Session compacted after the journal step: ${sessionId}`);
  await runtime.delivery.sendText(destination, t("compact.command.done"));
}
