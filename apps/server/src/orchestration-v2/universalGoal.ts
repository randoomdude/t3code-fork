import * as DateTime from "effect/DateTime";
import { PositiveInt, type CommandId } from "@t3tools/contracts/baseSchemas";
import type {
  UniversalGoal,
  UniversalGoalStrategy,
  OrchestrationV2ThreadShell as Shell,
} from "@t3tools/contracts/orchestrationV2";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";

const hour = 3_600_000;
const OVERNIGHT_WINDOW_MS = 14 * hour;
const DEFAULT_WAKE_UP_TIME = "08:00";
const DEFAULT_MORNING_RESERVE = 50;
const maxRelativeDeadlineMs = 30 * 24 * hour;
const defaultMaxTurns = 40;
type PositiveIntValue = typeof PositiveInt.Type;
const explicitModelPattern = /^[A-Za-z0-9._-]+\/\S+$/;
// Remaining weekly and session points to protect, then a bias for free work.
const presets = {
  economy: [25, 65, 110],
  conservative: [15, 45, 60],
  balanced: [5, 25, 20],
  aggressive: [2, 10, 0],
  maximum: [0, 0, -20],
} as const;

const aliases = ["current", "astra", "neon", "carbon", "deepseek", "qwen"] as const;
const invalidModels = "Choose current, astra, neon, carbon, deepseek, qwen or provider/model.";
const invalidReserves = "Enter weekly and session reserves in percent.";
const clearValue = /^(?:none|off|clear)$/i;

function isValidGoalModelEntry(name: string): boolean {
  return (aliases as ReadonlyArray<string>).includes(name) || explicitModelPattern.test(name);
}

function normalizeClockTime(value: string): string | undefined {
  return /^([01]?\d|2[0-3]):([0-5]\d)$/.test(value) ? value.padStart(5, "0") : undefined;
}

function nextLocalClockTimeMs(clock: string, now: number): number | undefined {
  const normalized = normalizeClockTime(clock);
  if (!normalized) return undefined;
  const [h, m] = normalized.split(":");
  const localNow = DateTime.setZone(DateTime.makeUnsafe(now), DateTime.zoneMakeLocal());
  let target = DateTime.setParts(localNow, {
    hour: Number(h),
    minute: Number(m),
    second: 0,
    millisecond: 0,
  });
  if (DateTime.toEpochMillis(target) <= now) {
    target = DateTime.add(target, { days: 1 });
  }
  return DateTime.toEpochMillis(target);
}

function parsePercent(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : undefined;
}

function parseFlagStringValue(input: string): readonly [string, string] | undefined {
  if (!input.startsWith('"')) {
    const token = /^\S+/.exec(input)?.[0];
    return token ? [token, input.slice(token.length).trim()] : undefined;
  }
  for (let i = 1; i < input.length; i++) {
    if (input[i] === "\\") {
      i++;
    } else if (input[i] === '"') {
      try {
        const decoded: string = JSON.parse(input.slice(0, i + 1));
        return [decoded, input.slice(i + 1).trim()];
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

function parseDeadline(value: string, now: number): number | null | undefined {
  const trimmed = value.trim();
  if (clearValue.test(trimmed)) return null;
  const rel = /^\+(?:(\d+)h)?(?:(\d+)m)?$/i.exec(trimmed);
  if (rel && (rel[1] || rel[2])) {
    const ms = Number(rel[1] ?? 0) * hour + Number(rel[2] ?? 0) * 60_000;
    return ms > 0 && ms <= maxRelativeDeadlineMs ? now + ms : undefined;
  }
  if (/(?:Z|[+-]\d\d:\d\d)$/i.test(trimmed)) {
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) && parsed > now ? parsed : undefined;
  }
  return nextLocalClockTimeMs(trimmed, now);
}

function parseMaxTurns(value: string): PositiveIntValue | undefined {
  if (!/^\d+$/.test(value)) return undefined;
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 200 ? PositiveInt.make(n) : undefined;
}

function parseStartFlags(input: string, now: number) {
  let rest = input.trim();
  let startPaused = false;
  let criteria = "";
  let selectedModels = ["current"];
  let weeklyReserve: number | null = null;
  let sessionReserve: number | null = null;
  let wakeUpTime: string | null = null;
  let morningReserve: number | null = null;
  let strategy: UniversalGoalStrategy = "balanced";
  let deadline: number | null = null;
  let allowCredits = false;
  let maxTurns = PositiveInt.make(defaultMaxTurns);

  while (rest.startsWith("--")) {
    const flag = /^\S+/.exec(rest)![0];
    const afterFlag = rest.slice(flag.length).trim();
    if (flag === "--auto") {
      selectedModels = aliases.slice(1);
      rest = afterFlag;
      continue;
    }
    if (flag === "--paused") {
      startPaused = true;
      rest = afterFlag;
      continue;
    }
    if (flag === "--credits") {
      allowCredits = true;
      rest = afterFlag;
      continue;
    }
    if (flag === "--criteria") {
      const parsed = parseFlagStringValue(afterFlag);
      if (!parsed) return "Supply completion criteria after --criteria.";
      [criteria, rest] = parsed;
      continue;
    }

    const value = /^\S+/.exec(afterFlag)?.[0] ?? "";
    if (flag === "--strategy") {
      if (!Object.hasOwn(presets, value))
        return "Choose economy, conservative, balanced, aggressive or maximum.";
      strategy = value as UniversalGoalStrategy;
    } else if (flag === "--models") {
      selectedModels = [...new Set(value.split(","))];
      if (!value || !selectedModels.every(isValidGoalModelEntry)) return invalidModels;
    } else if (flag === "--reserve") {
      if (value === "default") {
        weeklyReserve = null;
        sessionReserve = null;
      } else {
        const parts = value.split(",");
        const [weekly, session] = parts.map(parsePercent);
        if (parts.length !== 2 || weekly === undefined || session === undefined)
          return invalidReserves;
        weeklyReserve = weekly;
        sessionReserve = session;
      }
    } else if (flag === "--wake" || flag === "--wake-up" || flag === "--morning-reserve") {
      if (clearValue.test(value)) {
        wakeUpTime = null;
        morningReserve = null;
      } else if (flag === "--morning-reserve") {
        const pct = parsePercent(value);
        if (pct === undefined) return "Enter a morning reserve percent from 0 to 100.";
        morningReserve = pct;
        wakeUpTime ??= DEFAULT_WAKE_UP_TIME;
      } else {
        const clock = normalizeClockTime(value);
        if (!clock) return "Use off or a 24-hour HH:MM wake-up time.";
        wakeUpTime = clock;
      }
    } else if (flag === "--until") {
      const parsed = parseDeadline(value, now);
      if (parsed === undefined)
        return "Use none, +4h, +90m, HH:MM, or a future ISO timestamp with time zone.";
      deadline = parsed;
    } else if (flag === "--max-turns") {
      const parsed = parseMaxTurns(value);
      if (parsed === undefined) return "Enter a max-turns integer from 1 to 200.";
      maxTurns = parsed;
    } else {
      break;
    }
    rest = afterFlag.slice(value.length).trim();
  }
  if (wakeUpTime !== null && morningReserve === null) morningReserve = DEFAULT_MORNING_RESERVE;

  return {
    startPaused,
    criteria,
    models: selectedModels,
    weeklyReserve,
    sessionReserve,
    wakeUpTime,
    morningReserve,
    strategy,
    deadline,
    allowCredits,
    maxTurns,
    objective: rest,
  };
}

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
      "wake",
      "morning",
      "criteria",
      "credits",
      "max-turns",
      "retry",
    ].includes(verb)
  ) {
    const parsed = parseStartFlags(text, now);
    if (typeof parsed === "string") return parsed;
    if (!parsed.objective) return "Supply a goal objective.";
    return {
      revision,
      objective: parsed.objective,
      criteria: parsed.criteria,
      strategy: parsed.strategy,
      status: parsed.startPaused ? "paused" : "active",
      reason: parsed.startPaused ? "Paused before start" : "Ready",
      progress: "",
      next: "",
      deadline: parsed.deadline,
      turns: 0,
      maxTurns: parsed.maxTurns,
      stalls: 0,
      pendingRun: null,
      models: parsed.models,
      lastModel: null,
      allowCredits: parsed.allowCredits,
      weeklyReserve: parsed.weeklyReserve,
      sessionReserve: parsed.sessionReserve,
      wakeUpTime: parsed.wakeUpTime,
      morningReserve: parsed.morningReserve,
      cooldowns: {},
    };
  }
  if (!previous) return "Start a Universal Goal first.";
  const goal = { ...previous, revision };
  switch (verb) {
    case "pause":
      return { ...goal, status: "paused", reason: "Paused by you" };
    case "retry": {
      const maxTurns = goal.maxTurns ?? defaultMaxTurns;
      if (goal.turns >= maxTurns) return "Increase max-turns or start a new goal to continue.";
      return goal.deadline !== null && goal.deadline <= now
        ? "Clear or set a future deadline first."
        : { ...goal, status: "active", stalls: 0, cooldowns: {}, reason: "Ready" };
    }
    case "resume": {
      const maxTurns = goal.maxTurns ?? defaultMaxTurns;
      if (goal.turns >= maxTurns) return "Increase max-turns or start a new goal to continue.";
      return goal.deadline !== null && goal.deadline <= now
        ? "Clear or set a future deadline first."
        : { ...goal, status: "active", stalls: 0, reason: "Resumed" };
    }
    case "edit":
      return value
        ? { ...goal, objective: value, progress: "", next: "", pendingRun: null, stalls: 0 }
        : "Supply the revised objective.";
    case "criteria":
      return { ...goal, criteria: value };
    case "strategy":
      return Object.hasOwn(presets, value)
        ? { ...goal, strategy: value as UniversalGoalStrategy }
        : "Choose economy, conservative, balanced, aggressive or maximum.";
    case "credits":
      return ["on", "off"].includes(value)
        ? { ...goal, allowCredits: value === "on" }
        : "Choose credits on or off.";
    case "until": {
      const deadline = parseDeadline(value, now);
      return deadline !== undefined
        ? { ...goal, deadline }
        : "Use none, +4h, +90m, HH:MM, or a future ISO timestamp with time zone.";
    }
    case "max-turns": {
      const maxTurns = parseMaxTurns(value);
      return maxTurns !== undefined
        ? { ...goal, maxTurns }
        : "Enter a max-turns integer from 1 to 200.";
    }
    case "reserve": {
      if (value === "default") return { ...goal, weeklyReserve: null, sessionReserve: null };
      const parts = value.split(/\s+/);
      const [weeklyReserve, sessionReserve] = parts.map(parsePercent);
      if (parts.length !== 2 || weeklyReserve === undefined || sessionReserve === undefined)
        return invalidReserves;
      return { ...goal, weeklyReserve, sessionReserve };
    }
    case "wake":
    case "morning": {
      if (clearValue.test(value)) return { ...goal, wakeUpTime: null, morningReserve: null };
      const tokens = value.split(/\s+/);
      if (verb === "morning" && tokens.length === 1) {
        const pct = parsePercent(tokens[0]!);
        if (pct !== undefined)
          return {
            ...goal,
            wakeUpTime: goal.wakeUpTime ?? DEFAULT_WAKE_UP_TIME,
            morningReserve: pct,
          };
      }
      const clock = normalizeClockTime(tokens[0]!);
      const pct = tokens[1] !== undefined ? parsePercent(tokens[1]) : undefined;
      if (clock && (tokens.length === 1 || (tokens.length === 2 && pct !== undefined))) {
        return {
          ...goal,
          wakeUpTime: clock,
          morningReserve: pct ?? goal.morningReserve ?? DEFAULT_MORNING_RESERVE,
        };
      }
      return verb === "wake"
        ? "Use wake off or wake HH:MM [morning-reserve-%]."
        : "Use morning off, morning <0-100>, or morning <HH:MM> <0-100>.";
    }
    default: {
      const selected = [...new Set(value.split(/[,\s]+/).filter(Boolean))];
      return selected.length > 0 && selected.every(isValidGoalModelEntry)
        ? { ...goal, models: selected }
        : invalidModels;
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
    "End with exactly one plain-text line (no markdown formatting): T3_MORE: verified progress | next step, T3_DONE: evidence all criteria are met, or T3_BLOCKED: what you need from the user. Never claim completion without checking.",
  ]
    .filter(Boolean)
    .join("\n");
}

function normalizeCheckpointLine(line: string): string {
  return line
    .trim()
    .replace(/^(?:>\s*)+/, "")
    .replace(/^(?:[-*+]\s+)/, "")
    .replace(/^(?:\*\*|__|\*|_|`)+/, "")
    .replace(/(?:\*\*|__|\*|_|`)+$/, "")
    .trim();
}

export function checkpoint(goal: UniversalGoal, reply: string): UniversalGoal {
  const lines = reply.trim().split(/\r?\n/);
  let match: RegExpExecArray | null = null;
  let inspected = 0;
  for (let i = lines.length - 1; i >= 0 && inspected < 6; i -= 1) {
    const raw = lines[i]!.trim();
    if (!raw || raw.startsWith("```")) continue;
    inspected += 1;
    const candidate = normalizeCheckpointLine(raw);
    const found = /^T3_(DONE|BLOCKED|MORE):\s*(.+)$/i.exec(candidate);
    if (found) {
      match = found;
      break;
    }
  }
  const state = match?.[1]?.toUpperCase();
  const [progress = "", next = ""] = (match?.[2] ?? "")
    .split("|")
    .map((s) => s.trim().slice(0, 1400));
  const base = { ...goal, pendingRun: null };
  if (state === "DONE" && progress)
    return { ...base, status: "complete", progress, reason: "Reported complete", next: "" };
  if (state === "BLOCKED" || (!state && reply.trim().endsWith("?")))
    return { ...base, status: "paused", reason: progress || "Needs your input" };
  const moved = state === "MORE" && Boolean(progress) && progress !== goal.progress;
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

export function isLocalGoalModel(selection: Pick<ModelSelection, "instanceId" | "model">): boolean {
  return (
    (selection.instanceId === models.qwen[0] && selection.model === models.qwen[1]) ||
    selection.model.startsWith("qwenlocal/") ||
    selection.model.startsWith("unsloth/")
  );
}

export function goalPool(selection: ModelSelection): string {
  if (selection.instanceId === "antigravity") {
    return selection.model.startsWith("gemini-") ? "gemini" : "antigravity:3p";
  }
  if (selection.model.startsWith("qwenlocal/") || selection.model.startsWith("unsloth/")) {
    return `local:${selection.instanceId}`;
  }
  if (selection.model.startsWith("opencode/")) {
    return "opencode:free";
  }
  return selection.instanceId;
}

function resolveGoalModelEntry(
  name: string,
  current: ModelSelection,
): readonly [string, string] | undefined {
  if (name === "current") return [current.instanceId, current.model];
  if (Object.hasOwn(models, name)) return models[name as keyof typeof models];
  const slash = name.indexOf("/");
  if (slash > 0 && slash < name.length - 1) {
    return [name.slice(0, slash), name.slice(slash + 1)];
  }
  return undefined;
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
    const resolved = resolveGoalModelEntry(name, current);
    if (!resolved) continue;
    const [id, model] = resolved;
    const p = providers.find((provider) => provider.instanceId === id);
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
    if (isLocalGoalModel(selection)) {
      if (!availability.qwen) continue;
      score += freeBias;
    } else if (
      (id === models.deepseek[0] && model === models.deepseek[1]) ||
      (p.driver === "opencode" && model.endsWith("-free"))
    ) {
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
      if (!week || !short || matching.some((w) => w.usedPercent >= 100)) continue;
      const weekDuration = (week.windowDurationMins || 10080) * 60_000;
      const sessionDuration = (short.windowDurationMins || 300) * 60_000;
      const weekLeft = week.resetsAt
        ? Date.parse(week.resetsAt) - now
        : week.usedPercent === 0
          ? weekDuration
          : Number.NaN;
      const sessionLeft = short.resetsAt
        ? Date.parse(short.resetsAt) - now
        : short.usedPercent === 0
          ? sessionDuration
          : Number.NaN;
      if (!(weekLeft > 0 && sessionLeft > 0)) continue;
      const nextWakeMs = goal.wakeUpTime ? nextLocalClockTimeMs(goal.wakeUpTime, now) : undefined;
      const inPreWakeWindow = nextWakeMs !== undefined && nextWakeMs - now <= OVERNIGHT_WINDOW_MS;
      const sessionResetMs = now + sessionLeft;
      const weekResetMs = now + weekLeft;
      const morningReserveTarget = goal.morningReserve ?? DEFAULT_MORNING_RESERVE;
      const effectiveWeeklyReserve =
        goal.weeklyReserve ?? (inPreWakeWindow && weekResetMs <= nextWakeMs ? 0 : weekly);
      const effectiveSessionReserve =
        goal.sessionReserve ??
        (nextWakeMs !== undefined && sessionResetMs > nextWakeMs
          ? morningReserveTarget
          : inPreWakeWindow || (goal.deadline !== null && sessionResetMs <= goal.deadline)
            ? 0
            : session);
      const weekSpendable = Math.max(0, 100 - effectiveWeeklyReserve);
      const sessionSpendable = Math.max(0, 100 - effectiveSessionReserve);
      const weekBudget = 100 - week.usedPercent - effectiveWeeklyReserve;
      const sessionBudget = 100 - short.usedPercent - effectiveSessionReserve;
      if (weekBudget <= 0 || sessionBudget <= 0) continue;
      const weekPace = weekBudget - weekSpendable * Math.min(1, weekLeft / weekDuration);
      const sessionPace =
        sessionBudget - sessionSpendable * Math.min(1, sessionLeft / sessionDuration);
      if (goal.strategy === "conservative" && weekPace < -15) continue;
      if (goal.strategy === "economy" && weekPace < 0) continue;
      const expiringSessionBonus =
        inPreWakeWindow && sessionResetMs <= nextWakeMs
          ? Math.min(20, (sessionBudget * hour) / Math.max(hour, sessionLeft))
          : 0;
      score +=
        30 +
        weekPace +
        sessionPace * 0.24 +
        Math.min(35, (weekBudget * hour) / Math.max(hour, weekLeft)) +
        expiringSessionBonus;
    }
    if (!best || score > best.score) best = { selection, score };
  }
  return best?.selection;
}
