import type { Context } from "grammy";
import type { AppContainer } from "../../app/bootstrap/app-container.js";
import { getCurrentSession } from "../../app/services/session-service.js";
import { isForegroundBusy } from "../../app/services/run-control-service.js";
import { opencodeClient } from "../../opencode/client.js";
import { t } from "../../i18n/index.js";
import { logger } from "../../utils/logger.js";

/** Sessions waiting for their journal step to finish before being compacted. */
const pendingCompactSessions = new Map<string, number>();

/** A journal step that never finishes must not compact some later, unrelated run. */
const PENDING_COMPACT_TTL_MS = 10 * 60 * 1000;

const JOURNAL_PROMPT = [
  "Допиши итог в ПЕРЕДАЧА.md по правилам устава: что решили, что сделано, что открыто.",
  "Если файла нет — создай. Больше ничего не делай, ответь одной строкой.",
].join(" ");

export type CompactCommandDeps = Pick<
  AppContainer,
  "foregroundSessionState" | "attachManager" | "externalUserInputSuppressionManager"
>;

/**
 * `/compact` (Аня, 17.11.2026): first the agent writes the session summary into
 * `ПЕРЕДАЧА.md`, then the context is compacted. The journal step is what makes the
 * compaction safe: after it the chat loses details but the notes stay on disk.
 */
export async function compactCommand(ctx: Context, deps: CompactCommandDeps): Promise<void> {
  const session = getCurrentSession();
  if (!session) {
    await ctx.reply(t("compact.command.no_session"));
    return;
  }

  if (isForegroundBusy(deps)) {
    await ctx.reply(t("compact.command.busy"));
    return;
  }

  await ctx.reply(t("compact.command.journaling"));

  pendingCompactSessions.set(session.id, Date.now());
  // Our own prompt is not "external input": keep the echo notice out of the chat.
  deps.externalUserInputSuppressionManager.register(session.id, JOURNAL_PROMPT);

  const { error } = await opencodeClient.session.prompt({
    sessionID: session.id,
    directory: session.directory,
    parts: [{ type: "text", text: JOURNAL_PROMPT }],
  });

  if (error) {
    pendingCompactSessions.delete(session.id);
    logger.error("[Compact] Journal prompt failed:", error);
    await ctx.reply(t("compact.command.journal_failed"));
  }
}

/** Whether this session's run should compact itself once the journal step finishes. */
export function consumePendingCompact(sessionId: string): boolean {
  const requestedAt = pendingCompactSessions.get(sessionId);
  if (requestedAt === undefined) {
    return false;
  }

  pendingCompactSessions.delete(sessionId);
  return Date.now() - requestedAt <= PENDING_COMPACT_TTL_MS;
}

export function forgetPendingCompact(sessionId: string): void {
  pendingCompactSessions.delete(sessionId);
}
