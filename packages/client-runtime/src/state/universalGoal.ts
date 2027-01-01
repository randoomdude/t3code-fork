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

const DEFAULT_UNIVERSAL_GOAL_MAX_TURNS = 40;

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
