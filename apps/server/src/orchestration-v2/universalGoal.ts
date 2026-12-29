import * as DateTime from "effect/DateTime";
import type { CommandId } from "@t3tools/contracts/baseSchemas";
import type {
  UniversalGoal,
  OrchestrationV2ThreadShell as Shell,
} from "@t3tools/contracts/orchestrationV2";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";

const hour = 3_600_000;
// Remaining weekly and session points to protect, then a bias for free work.
const presets = {
  economy: [25, 65, 110],
  conservative: [15, 45, 60],
  balanced: [5, 25, 20],
  aggressive: [2, 10, 0],
  maximum: [0, 0, -20],
} as const;

const aliases = ["current", "astra", "neon", "carbon", "deepseek", "qwen"];
export function goalControl(
  previous: UniversalGoal | null | undefined,
  input: string,
  revision: CommandId,
  now: number,
): UniversalGoal | null | string {
  const text = input.trim();
  const [, verb = "", raw = ""] = /^(\S+)(?:\s+([\s\S]+))?$/.exec(text) ?? [];
  const value = raw.trim();
  if (text === "cancel" || text === "clear") return null;
  if (!text) return "Use /t3goal followed by an objective, pause, resume or cancel.";
  if (text.length > 8000) return "Keep each goal instruction within 8,000 characters.";
  if (
    ![
      "pause",
      "resume",
      "edit",
      "strategy",
      "models",
      "until",
      "reserve",
      "criteria",
      "credits",
    ].includes(verb)
  ) {
    const auto = verb === "--auto";
    const objective = auto ? value : text;
    if (!objective) return "Supply a goal after --auto.";
    return {
      revision,
      objective,
      criteria: "",
      strategy: "balanced",
      status: "active",
      reason: "Ready",
      progress: "",
      next: "",
      deadline: now + 8 * hour,
      turns: 0,
      stalls: 0,
      pendingRun: null,
      models: auto ? aliases.slice(1) : ["current"],
      allowCredits: false,
      weeklyReserve: null,
      sessionReserve: null,
      cooldowns: {},
    };
  }
  if (!previous) return "Start a Universal Goal first.";
  const goal = { ...previous, revision };
  switch (verb) {
    case "pause":
      return { ...goal, status: "paused", reason: "Paused by you" };
    case "resume":
      if (goal.turns >= 40) return "Start a new goal to reset the turn limit.";
      return goal.deadline <= now
        ? "Set a future deadline first."
        : { ...goal, status: "active", stalls: 0, reason: "Resumed" };
    case "edit":
      return value
        ? { ...goal, objective: value, progress: "", next: "", pendingRun: null, stalls: 0 }
        : "Supply the revised objective.";
    case "criteria":
      return { ...goal, criteria: value };
    case "strategy":
      return Object.hasOwn(presets, value)
        ? { ...goal, strategy: value as UniversalGoal["strategy"] }
        : "Choose economy, conservative, balanced, aggressive or maximum.";
    case "credits":
      return ["on", "off"].includes(value)
        ? { ...goal, allowCredits: value === "on" }
        : "Choose credits on or off.";
    case "until": {
      const deadline = Date.parse(value);
      return /(?:Z|[+-]\d\d:\d\d)$/i.test(value) && deadline > now
        ? { ...goal, deadline }
        : "Use a future ISO timestamp including the time zone.";
    }
    case "reserve": {
      if (value === "default") return { ...goal, weeklyReserve: null, sessionReserve: null };
      const numbers = value.split(/\s+/).map(Number);
      if (numbers.length !== 2 || !numbers.every((n) => Number.isFinite(n) && n >= 0 && n <= 100))
        return "Enter weekly and session reserves in percent.";
      return { ...goal, weeklyReserve: numbers[0]!, sessionReserve: numbers[1]! };
    }
    default: {
      const models = value.split(/[,\s]+/);
      return models.every((name) => aliases.includes(name))
        ? { ...goal, models }
        : "Choose current, astra, neon, carbon, deepseek or qwen.";
    }
  }
}

export function goalIdle(shell: Shell, now: number) {
  return (
    !shell.activeRunId &&
    !shell.blockedOnThreadWait &&
    !shell.activityRunStatus &&
    !shell.pendingRuntimeRequest &&
    !shell.pendingBackgroundTasks?.length &&
    !shell.runningSubagentCount &&
    !shell.hasActionableProposedPlan &&
    !shell.pendingGuestMessageCount &&
    !shell.archivedAt &&
    !shell.deletedAt &&
    shell.settledOverride !== "settled" &&
    !shell.handoff &&
    shell.goal?.status !== "active" &&
    !["waiting", "running", "queued", "preparing", "starting"].includes(shell.status) &&
    (!shell.snoozedUntil || DateTime.toEpochMillis(shell.snoozedUntil) <= now)
  );
}

export function goalPrompt(goal: UniversalGoal) {
  return [
    "T3 Universal Goal. Work on one concrete, verifiable milestone toward this objective:",
    goal.objective,
    goal.criteria && "Completion criteria: " + goal.criteria,
    goal.progress && "Previous checkpoint: " + goal.progress,
    goal.reason === "Checking interrupted work" &&
      "The server restarted. Verify any previous commands finished safely before repeating them.",
    goal.next && "Suggested next step: " + goal.next,
    "Check the current workspace and any running processes before repeating earlier actions. Respect the user's scope. Do not start a native goal or schedule follow-ups.",
    "End with exactly one line: T3_MORE: verified progress | next step, T3_DONE: evidence all criteria are met, or T3_BLOCKED: what you need from the user. Never claim completion without checking.",
  ]
    .filter(Boolean)
    .join("\n");
}

export function checkpoint(goal: UniversalGoal, reply: string): UniversalGoal {
  const match = /^T3_(DONE|BLOCKED|MORE):\s*(.+)$/i.exec(
    reply.trim().split("\n").at(-1)?.trim() ?? "",
  );
  const state = match?.[1]?.toUpperCase();
  const [progress = "", next = ""] = (match?.[2] ?? "")
    .split("|")
    .map((s) => s.trim().slice(0, 1400));
  const base = { ...goal, pendingRun: null };
  if (state === "DONE" && progress)
    return { ...base, status: "complete", progress, reason: "Reported complete", next: "" };
  if (state === "BLOCKED" || (!state && reply.trim().endsWith("?")))
    return { ...base, status: "paused", reason: progress || "Needs your input" };
  const moved = state === "MORE" && progress && next && progress !== goal.progress;
  const stalls = moved ? 0 : goal.stalls + 1;
  if (stalls >= 2) return { ...base, status: "paused", stalls, reason: "No new checkpoint twice" };
  return {
    ...base,
    stalls,
    reason: moved ? "Checkpoint saved" : "Verify progress",
    ...(moved ? { progress, next } : {}),
  };
}

const models = {
  astra: ["codex", "gpt-6.3-astra"],
  neon: ["antigravity", "gemini-pro-orchestrator-neon"],
  carbon: ["antigravity", "gemini-pro-orchestrator"],
  deepseek: ["opencode", "opencode/deepseek-v4.1-flash-free"],
  qwen: ["opencode_qwen55", "qwenlocal/Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002"],
} as const;

export function goalPool(selection: ModelSelection) {
  return selection.instanceId === "antigravity" && selection.model.startsWith("gemini-")
    ? "gemini"
    : selection.instanceId;
}

export function chooseGoalModel(
  goal: UniversalGoal,
  current: ModelSelection,
  providers: readonly ServerProvider[],
  now: number,
  availability: { qwen: boolean; creditRetry: boolean },
) {
  const [weekly, session, freeBias] = presets[goal.strategy];
  let best: { selection: ModelSelection; score: number } | undefined;
  for (const name of goal.models) {
    const [id, model] =
      name === "current"
        ? [current.instanceId, current.model]
        : (models[name as keyof typeof models] ?? []);
    const p = providers.find((p) => p.instanceId === id);
    if (
      !p?.enabled ||
      !p.installed ||
      p.status !== "ready" ||
      p.availability === "unavailable" ||
      p.auth.status === "unauthenticated" ||
      !p.models.some((m) => m.slug === model)
    )
      continue;
    const same = p.instanceId === current.instanceId && model === current.model;
    const selection = same ? current : { instanceId: p.instanceId, model };
    if ((goal.cooldowns[goalPool(selection)] ?? 0) > now) continue;
    let score = same ? 8 : current.instanceId === p.instanceId ? 4 : 0;
    if (id === models.qwen[0] && model === models.qwen[1]) {
      if (!availability.qwen) continue;
      score += freeBias;
    } else if (id === models.deepseek[0] && model === models.deepseek[1]) {
      score += freeBias + 2;
    } else {
      const gemini = p.driver === "antigravity" && model.startsWith("gemini-");
      if (p.driver === "antigravity" && availability.creditRetry && !goal.allowCredits) continue;
      const limits = p.usageLimits;
      if (
        !limits ||
        limits.unavailable ||
        !(Math.abs(now - Date.parse(limits.checkedAt)) <= 15 * 60_000)
      )
        continue;
      const matching = limits.windows.filter((w) =>
        gemini
          ? w.id.startsWith("gemini-")
          : p.driver === "antigravity"
            ? w.id.startsWith("3p-")
            : !w.modelIds?.length || w.modelIds.includes(model),
      );
      const week = matching.find((w) => w.kind === "weekly");
      const short = matching.find((w) => w.kind === "session");
      if (
        !week ||
        !short ||
        matching.some((w) => w.usedPercent >= 100 || (w.overageAllowed && !goal.allowCredits))
      )
        continue;
      const weekLeft = Date.parse(week.resetsAt ?? "") - now;
      const sessionLeft = Date.parse(short.resetsAt ?? "") - now;
      if (!(weekLeft > 0 && sessionLeft > 0)) continue;
      const weekBudget = 100 - week.usedPercent - (goal.weeklyReserve ?? weekly);
      // A session that refreshes before wake-up does not need the morning reserve.
      const sessionBudget =
        100 -
        short.usedPercent -
        (goal.sessionReserve ?? (now + sessionLeft > goal.deadline ? session : 0));
      if (weekBudget <= 0 || sessionBudget <= 0) continue;
      const weekPace = weekBudget - (100 * weekLeft) / ((week.windowDurationMins || 10080) * 60000);
      const sessionPace =
        sessionBudget - (100 * sessionLeft) / ((short.windowDurationMins || 300) * 60000);
      if (goal.strategy === "conservative" && weekPace < -15) continue;
      if (goal.strategy === "economy" && weekPace < 0) continue;
      score +=
        30 +
        weekPace +
        sessionPace * 0.24 +
        Math.min(35, (weekBudget * hour) / Math.max(hour, weekLeft));
    }
    if (!best || score > best.score) best = { selection, score };
  }
  return best?.selection;
}
