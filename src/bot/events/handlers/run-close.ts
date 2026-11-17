import type { AssistantRunInfo } from "../../../app/managers/assistant-run-state-manager.js";
import { getDeleteCompactProgressOnFinish } from "../../../app/stores/settings-store.js";
import type { TelegramDestination } from "../telegram-event-delivery.js";
import type { EventHandlerDeps } from "./handler-context.js";

type RunCloseDeps = EventHandlerDeps<"keyboardManager" | "pinnedMessageManager">;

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
  void destination;
  void completedRun;

  await Promise.all([
    runtime.toolMessageBatcher.flushSession(sessionId, reason),
    runtime.toolCallStreamer.breakSession(sessionId, reason),
  ]);

  await runtime.compactProgressStreamer.finalize(sessionId, getDeleteCompactProgressOnFinish());
}
