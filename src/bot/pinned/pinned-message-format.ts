import { t } from "../../i18n/index.js";

export function formatTokenCount(count: number): string {
  if (count >= 1000000) {
    return `${(count / 1000000).toFixed(1)}M`;
  }

  if (count >= 1000) {
    return `${Math.round(count / 1000)}K`;
  }

  return count.toString();
}

export function formatModelDisplayName(
  providerID?: string | null,
  modelID?: string | null,
  variant?: string | null,
): string {
  if (providerID && modelID) {
    const name = `${providerID}/${modelID}`;
    if (variant) {
      return `${name} (${variant})`;
    }

    return name;
  }

  return t("pinned.unknown");
}

export function formatContextLine(tokensUsed: number, tokensLimit?: number | null): string {
  const safeLimit = typeof tokensLimit === "number" && tokensLimit > 0 ? tokensLimit : null;
  const percentage = safeLimit ? Math.round((tokensUsed / safeLimit) * 100) : 0;

  return t("pinned.line.context", {
    used: formatTokenCount(tokensUsed),
    limit: safeLimit ? formatTokenCount(safeLimit) : t("pinned.unknown"),
    percent: percentage,
  });
}

export function formatCostLine(cost: number): string {
  return t("pinned.line.cost", { cost: `$${cost.toFixed(2)}` });
}

/** "2ч 43м" / "5д 7ч" left until a limit window resets. */
export function formatResetLeft(resetsAt: number, now: number = Date.now()): string {
  const minutes = Math.max(0, Math.round((resetsAt - now) / 60_000));
  if (minutes < 60) {
    return `${minutes}м`;
  }

  const hours = Math.floor(minutes / 60);
  if (hours < 48) {
    const restMinutes = minutes % 60;
    return restMinutes > 0 ? `${hours}ч ${restMinutes}м` : `${hours}ч`;
  }

  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return restHours > 0 ? `${days}д ${restHours}ч` : `${days}д`;
}

const LIMIT_BAR_BLOCKS = 5;
const LIMIT_BAR_FULL = "🟩";
const LIMIT_BAR_EMPTY = "⬜";

function formatLimitBar(percent: number): string {
  const clamped = Math.max(0, Math.min(100, percent));
  // Round up so any usage lights the first block: 1% already shows one of five.
  const filled = clamped > 0 ? Math.ceil((clamped / 100) * LIMIT_BAR_BLOCKS) : 0;
  return LIMIT_BAR_FULL.repeat(filled) + LIMIT_BAR_EMPTY.repeat(LIMIT_BAR_BLOCKS - filled);
}

/**
 * One line at the very top of the pinned dashboard: the 5-hour allowance as a bar
 * with its percentage and the time left, then the weekly percentage.
 */
export function formatUsageLimitsLine(
  state: {
    usageRolling?: { percent: number; resetsAt: number } | undefined;
    usageWeekly?: { percent: number; resetsAt: number } | undefined;
  },
  now: number = Date.now(),
): string | null {
  if (!state.usageRolling) {
    return null;
  }

  return t("pinned.line.limits", {
    bar: formatLimitBar(state.usageRolling.percent),
    percent: state.usageRolling.percent,
    left: formatResetLeft(state.usageRolling.resetsAt, now),
    week: state.usageWeekly?.percent ?? 0,
  });
}
