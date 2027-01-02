import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import type { ServerProvider } from "@t3tools/contracts/server";
import { exhaustedUsageWindow } from "@t3tools/shared/usageLimits";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { UniversalGoal, UniversalGoalStrategy } from "@t3tools/contracts/orchestrationV2";

export const UNIVERSAL_GOAL_STRATEGIES: ReadonlyArray<UniversalGoalStrategy> = [
  "economy",
  "conservative",
  "balanced",
  "aggressive",
  "maximum",
];

export const UNIVERSAL_GOAL_MODEL_ALIASES = [
  "current",
  "astra",
  "neon",
  "carbon",
  "deepseek",
  "qwen",
] as const;

export type UniversalGoalModelAlias = (typeof UNIVERSAL_GOAL_MODEL_ALIASES)[number];

export const DEFAULT_UNIVERSAL_GOAL_WAKE_UP_TIME = "08:00";
export const DEFAULT_UNIVERSAL_GOAL_MORNING_RESERVE = 50;
export const UNIVERSAL_GOAL_AUTO_MODELS: ReadonlyArray<string> = [
  "astra",
  "neon",
  "carbon",
  "deepseek",
  "qwen",
];
export const UNIVERSAL_GOAL_CONTROL_VERBS: ReadonlySet<string> = new Set([
  "pause",
  "resume",
  "retry",
  "edit",
  "criteria",
  "strategy",
  "models",
  "until",
  "reserve",
  "max-turns",
  "credits",
  "wake",
  "morning",
  "cancel",
  "clear",
]);

export interface UniversalGoalComposerDraft {
  readonly enabled: boolean;
  readonly startPaused: boolean;
  readonly strategy: UniversalGoalStrategy;
  readonly models: ReadonlyArray<string>;
  readonly wakeUpTime: string | null;
  readonly morningReserve: number | null;
  readonly weeklyReserve: number | null;
  readonly sessionReserve: number | null;
  readonly deadline: string;
  readonly maxTurns: number;
  readonly allowCredits: boolean;
  readonly criteria: string;
}

const DEFAULT_UNIVERSAL_GOAL_MAX_TURNS = 40;

export function createDefaultUniversalGoalComposerDraft(): UniversalGoalComposerDraft {
  return {
    enabled: false,
    startPaused: false,
    strategy: "balanced",
    models: ["current"],
    wakeUpTime: null,
    morningReserve: null,
    weeklyReserve: null,
    sessionReserve: null,
    deadline: "",
    maxTurns: DEFAULT_UNIVERSAL_GOAL_MAX_TURNS,
    allowCredits: false,
    criteria: "",
  };
}

export function normalizeUniversalGoalClockTime(value: string): string | null {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  if (!match) return null;
  return `${match[1]!.padStart(2, "0")}:${match[2]!}`;
}

export function parseUniversalGoalMorningReserve(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) return null;
  return parsed;
}

export function parseUniversalGoalReserveInput(
  value: string,
): { readonly weekly: number | null; readonly session: number | null } | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.toLowerCase() === "default") {
    return { weekly: null, session: null };
  }
  const parts = trimmed.split(/[\s,]+/).filter(Boolean);
  if (parts.length !== 2) return null;
  const weekly = Number(parts[0]);
  const session = Number(parts[1]);
  if (
    !Number.isFinite(weekly) ||
    !Number.isFinite(session) ||
    weekly < 0 ||
    weekly > 100 ||
    session < 0 ||
    session > 100
  ) {
    return null;
  }
  return { weekly, session };
}

export function formatUniversalGoalMorningSummary(
  goal: Pick<UniversalGoal, "wakeUpTime" | "morningReserve">,
): string | null {
  const wake = goal.wakeUpTime?.trim();
  if (!wake) return null;
  return `${wake} · ${goal.morningReserve ?? DEFAULT_UNIVERSAL_GOAL_MORNING_RESERVE}%`;
}

export function formatUniversalGoalMorningControl(
  wakeUpTime: string | null,
  morningReserve: number | null,
): string | null {
  if (wakeUpTime === null) return "morning off";
  const normalized = normalizeUniversalGoalClockTime(wakeUpTime);
  if (!normalized) return null;
  const reserve = morningReserve ?? DEFAULT_UNIVERSAL_GOAL_MORNING_RESERVE;
  if (!Number.isFinite(reserve) || reserve < 0 || reserve > 100) return null;
  return `morning ${normalized} ${reserve}`;
}

export function isAutoUniversalGoalModels(models: ReadonlyArray<string>): boolean {
  if (models.length !== UNIVERSAL_GOAL_AUTO_MODELS.length) return false;
  const set = new Set(models);
  return (
    set.size === UNIVERSAL_GOAL_AUTO_MODELS.length &&
    UNIVERSAL_GOAL_AUTO_MODELS.every((entry) => set.has(entry))
  );
}

export function normalizeUniversalGoalDeadlineFlag(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const rel = /^\+(?:(\d+)h)?(?:(\d+)m)?$/i.exec(trimmed);
  if (rel && (rel[1] || rel[2])) return trimmed;
  if (/^([01]?\d|2[0-3]):([0-5]\d)$/.test(trimmed)) return trimmed;
  if (/(?:Z|[+-]\d\d:\d\d)$/i.test(trimmed)) return trimmed;
  const parsed = DateTime.makeZoned(trimmed, {
    timeZone: DateTime.zoneMakeLocal(),
    adjustForTimeZone: true,
  });
  return Option.isSome(parsed) ? DateTime.formatIso(parsed.value) : null;
}

export function buildUniversalGoalStartFlags(
  draft: UniversalGoalComposerDraft,
): ReadonlyArray<string> {
  const flags: string[] = [];
  if (draft.startPaused) flags.push("--paused");
  if (draft.strategy !== "balanced") flags.push("--strategy", draft.strategy);
  if (isAutoUniversalGoalModels(draft.models)) {
    flags.push("--auto");
  } else if (
    draft.models.length > 0 &&
    !(draft.models.length === 1 && draft.models[0] === "current")
  ) {
    flags.push("--models", draft.models.join(","));
  }
  if (draft.wakeUpTime) {
    const clock = normalizeUniversalGoalClockTime(draft.wakeUpTime);
    if (clock) {
      flags.push(
        "--wake",
        clock,
        "--morning-reserve",
        String(draft.morningReserve ?? DEFAULT_UNIVERSAL_GOAL_MORNING_RESERVE),
      );
    }
  }
  if (draft.weeklyReserve !== null && draft.sessionReserve !== null) {
    flags.push("--reserve", `${draft.weeklyReserve},${draft.sessionReserve}`);
  }
  const deadline = normalizeUniversalGoalDeadlineFlag(draft.deadline);
  if (deadline !== null) flags.push("--until", deadline);
  if (
    draft.maxTurns !== DEFAULT_UNIVERSAL_GOAL_MAX_TURNS &&
    Number.isInteger(draft.maxTurns) &&
    draft.maxTurns >= 1 &&
    draft.maxTurns <= 200
  ) {
    flags.push("--max-turns", String(draft.maxTurns));
  }
  if (draft.allowCredits) flags.push("--credits");
  const criteria = draft.criteria.trim();
  if (criteria) flags.push("--criteria", JSON.stringify(criteria));
  return flags;
}

export function applyUniversalGoalComposerDraft(
  text: string,
  draft: UniversalGoalComposerDraft | null | undefined,
): string {
  if (!draft?.enabled) return text;
  const trimmed = text.trim();
  if (!trimmed) return text;
  if (/^\/t3goal(?:\s|$)/.test(trimmed)) {
    const rest = trimmed.slice(7).trim();
    const firstToken = rest.split(/\s+/)[0] ?? "";
    if (!rest || UNIVERSAL_GOAL_CONTROL_VERBS.has(firstToken)) return text;
    const flags = buildUniversalGoalStartFlags(draft);
    return flags.length > 0 ? `/t3goal ${flags.join(" ")} ${rest}` : trimmed;
  }
  const flags = buildUniversalGoalStartFlags(draft);
  return flags.length > 0 ? `/t3goal ${flags.join(" ")} ${trimmed}` : `/t3goal ${trimmed}`;
}

export function formatUniversalGoalComposerBadge(draft: UniversalGoalComposerDraft): string | null {
  if (!draft.enabled) return null;
  const parts: string[] = [];
  if (draft.startPaused) parts.push("Paused");
  else if (isAutoUniversalGoalModels(draft.models)) parts.push("Auto");
  if (draft.wakeUpTime) {
    const clock = normalizeUniversalGoalClockTime(draft.wakeUpTime);
    if (clock) parts.push(clock);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

export function hasActiveThreadGoal(thread: {
  readonly goal?: { readonly status?: string } | null | undefined;
  readonly universalGoal?: { readonly status?: string } | null | undefined;
}): boolean {
  return thread.goal?.status === "active" || thread.universalGoal?.status === "active";
}

export function goalReplacedExhaustedAccount(
  pick: ModelSelection,
  thread: {
    readonly modelSelection: ModelSelection;
    readonly universalGoal?: UniversalGoal | null | undefined;
  },
  readProviders: () => ReadonlyArray<ServerProvider> | null,
  now: number,
): boolean {
  const { modelSelection: current, universalGoal: goal } = thread;
  if (
    !goal?.lastModel ||
    current.instanceId === pick.instanceId ||
    current.model !== pick.model ||
    goal.lastModel.instanceId !== current.instanceId ||
    goal.lastModel.model !== current.model
  )
    return false;
  const providers = readProviders();
  const previous = providers?.find((provider) => provider.instanceId === pick.instanceId);
  const replacement = providers?.find((provider) => provider.instanceId === current.instanceId);
  return Boolean(
    previous &&
    replacement &&
    previous.driver === replacement.driver &&
    replacement.enabled &&
    replacement.status === "ready" &&
    exhaustedUsageWindow(previous, now, pick.model) &&
    !exhaustedUsageWindow(replacement, now, current.model),
  );
}

export function effectiveUniversalGoalMaxTurns(goal: Pick<UniversalGoal, "maxTurns">): number {
  return goal.maxTurns ?? DEFAULT_UNIVERSAL_GOAL_MAX_TURNS;
}

export function nextUniversalGoalStrategy(current: UniversalGoalStrategy): UniversalGoalStrategy {
  const index = UNIVERSAL_GOAL_STRATEGIES.indexOf(current);
  return UNIVERSAL_GOAL_STRATEGIES[(index + 1) % UNIVERSAL_GOAL_STRATEGIES.length]!;
}

export function toggleUniversalGoalModel(
  models: ReadonlyArray<string>,
  target: string,
): ReadonlyArray<string> {
  if (models.includes(target)) {
    const remaining = models.filter((entry) => entry !== target);
    return remaining.length > 0 ? remaining : ["current"];
  }
  if (target === "current") return ["current"];
  return [...models.filter((entry) => entry !== "current"), target];
}

function formatUniversalGoalModelSelection(
  selection: ModelSelection | null | undefined,
): string | null {
  if (!selection) return null;
  const tail = selection.model.split("/").at(-1) ?? selection.model;
  return `${selection.instanceId}/${tail}`;
}

export function formatUniversalGoalModelsSummary(
  goal: Pick<UniversalGoal, "models" | "lastModel">,
): string {
  if (goal.lastModel) {
    return formatUniversalGoalModelSelection(goal.lastModel) ?? goal.models.join(", ");
  }
  if (goal.models.length <= 2) return goal.models.join(", ");
  return `${goal.models.slice(0, 2).join(", ")} +${goal.models.length - 2}`;
}

export function formatUniversalGoalDeadlineInput(deadline: number | null): string {
  if (deadline === null) return "";
  const dt = DateTime.make(deadline);
  if (Option.isNone(dt)) return "";
  const parts = DateTime.toParts(DateTime.setZone(dt.value, DateTime.zoneMakeLocal()));
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}`;
}

export function activeUniversalGoalCooldowns(
  cooldowns: Readonly<Record<string, number>>,
  now: number,
): ReadonlyArray<{ readonly pool: string; readonly until: number }> {
  return Object.entries(cooldowns)
    .filter(([, until]) => until > now)
    .map(([pool, until]) => ({ pool, until }))
    .sort((a, b) => a.until - b.until);
}
