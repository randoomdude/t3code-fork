import * as NodeSqlite from "node:sqlite";

import type { DeepSeekFreeUsage } from "@t3tools/contracts/providerUsageLimits";
import * as DateTime from "effect/DateTime";

const dayMs = 86_400_000;

interface Step {
  readonly started: number;
  readonly at: number;
  readonly kind: "success" | "free" | "rate";
  readonly retryAt?: number;
}

// A 24-hour lookback is a local heuristic. OpenCode varies the free allowance with capacity.
function recentActivity(steps: Step[], now: number) {
  const successes: number[] = [];
  const cutoffs: number[] = [];
  let start = 0;
  let lastSample = 0;
  let lastLimit: Step | undefined;
  let lastSuccess = 0;
  let limitedBy: "free" | "rate" | undefined;
  const countAt = (at: number) => {
    while (start < successes.length && successes[start]! <= at - dayMs) start++;
    return successes.length - start;
  };
  for (const step of steps.sort((a, b) => a.at - b.at || a.started - b.started)) {
    if (step.kind === "success") {
      successes.push(step.at);
      // A concurrent call started before the rejection doesn't prove recovery.
      if (!lastLimit || step.started > lastLimit.at) {
        limitedBy = undefined;
        lastSuccess = step.at;
      }
      continue;
    }
    const count = countAt(step.at);
    if (
      step.kind === "free" &&
      limitedBy !== "free" &&
      count > 0 &&
      step.at >= now - 30 * dayMs &&
      step.at - successes[0]! >= dayMs &&
      step.at - lastSample >= dayMs
    ) {
      cutoffs.push(count);
      lastSample = step.at;
    }
    if (step.kind === "free" || limitedBy !== "free") limitedBy = step.kind;
    lastLimit = step;
  }
  cutoffs.sort((a, b) => a - b);
  const n = cutoffs.length;
  const consistent = n >= 2 && cutoffs[n - 1]! <= cutoffs[0]! * 1.5;
  const median = consistent
    ? (cutoffs[Math.floor(n / 2)]! + cutoffs[Math.floor((n - 1) / 2)]!) / 2
    : 0;
  const activity = {
    successfulSteps24h: countAt(now),
    cutoffCount: n,
    ...(consistent ? { estimatedSteps24h: Math.max(1, Math.round(median / 10) * 10) } : {}),
    ...(limitedBy ? { limitedBy } : {}),
  };
  return {
    activity,
    lastLimit: lastLimit?.at ?? 0,
    lastSuccess,
    retryAt: limitedBy ? (lastLimit?.retryAt ?? 0) : 0,
  };
}

function emptyPeriod() {
  return { requests: 0, input: 0, output: 0, reasoning: 0, cached: 0, cost: 0, limits: 0 };
}

function positive(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

// OpenCode 2 copies the parent's messages into a fork with identical sequence and
// creation time. Only suppress a copy when the matching original still exists.
const excludeForkCopies = `
  AND NOT EXISTS (
    SELECT 1 FROM session_v2 AS fork
    JOIN session_message AS original
      ON original.session_id = fork.fork_session_id AND original.seq = m.seq
      AND original.time_created = m.time_created
    WHERE fork.id = m.session_id AND fork.fork_session_id IS NOT NULL
      AND m.time_created < fork.time_created
  )`;

/** Host-local calendar windows. Project only counters and error metadata, never message bodies. */
export function readDeepSeekUsage(
  databasePath: string,
  nowMs: number,
): DeepSeekFreeUsage | undefined {
  const midnight = DateTime.startOf(
    DateTime.makeZonedUnsafe(nowMs, { timeZone: DateTime.zoneMakeLocal() }),
    "day",
  );
  const todayStart = DateTime.toEpochMillis(midnight);
  const weekStart = DateTime.toEpochMillis(DateTime.subtract(midnight, { days: 6 }));
  const today = emptyPeriod();
  const week = emptyPeriod();
  const history: Step[] = [];

  try {
    const db = new NodeSqlite.DatabaseSync(databasePath, { readOnly: true });
    try {
      db.exec("PRAGMA busy_timeout = 50");
      const hasForks = db
        .prepare("SELECT 1 FROM pragma_table_info('session_v2') WHERE name = 'fork_session_id'")
        .get();
      // Use session_message_time_created_idx and stream rows. OpenCode stats counts
      // failed assistant steps too, but not idle events, compactions or parts.
      const steps = db.prepare(`
        SELECT m.time_created, m.time_updated,
          data ->> '$.time.completed' AS completed,
          data ->> '$.tokens.input' AS input, data ->> '$.tokens.output' AS output,
          data ->> '$.tokens.reasoning' AS reasoning,
          data ->> '$.tokens.cache.read' AS cache_read,
          data ->> '$.tokens.cache.write' AS cache_write,
          data ->> '$.cost' AS cost,
          NULLIF(json_type(data, '$.error'), 'null') AS error,
          data ->> '$.error.status' AS status, data ->> '$.error.type' AS error_type,
          data ->> '$.error.retryAfterMs' AS delay,
          data ->> '$.retry.error.status' AS retry_status,
          data ->> '$.retry.error.type' AS retry_type,
          data ->> '$.retry.at' AS retry_at
        FROM session_message AS m
        WHERE m.time_created BETWEEN ? AND ? AND m.type = 'assistant'
          AND CASE WHEN json_valid(data) THEN
            data ->> '$.model.providerID' = 'opencode'
            AND data ->> '$.model.id' = 'deepseek-v4.1-flash-free'
          END
          ${hasForks ? excludeForkCopies : ""}
      `);
      for (const row of steps.iterate(nowMs - 31 * dayMs, nowMs)) {
        const limit = row.status === 429 || row.error_type === "provider.free-limit";
        const retryLimit = row.retry_status === 429 || row.retry_type === "provider.free-limit";
        const completed = positive(row.completed);
        const observed = completed || positive(row.time_updated) || positive(row.time_created);
        const input = positive(row.input);
        const output = positive(row.output);
        const reasoning = positive(row.reasoning);
        const cached = positive(row.cache_read) + positive(row.cache_write);
        const started = positive(row.time_created);
        if (
          completed &&
          completed <= nowMs &&
          !row.error &&
          input + output + reasoning + cached > 0
        ) {
          history.push({ started, at: completed, kind: "success" });
        } else if ((limit || retryLimit) && observed <= nowMs) {
          const free =
            row.error_type === "provider.free-limit" || row.retry_type === "provider.free-limit";
          history.push({
            started,
            at: observed,
            kind: free ? "free" : "rate",
            retryAt:
              limit && positive(row.delay)
                ? observed + positive(row.delay)
                : retryLimit
                  ? positive(row.retry_at)
                  : 0,
          });
        }
        if (started < weekStart) continue;
        for (const period of started >= todayStart ? [today, week] : [week]) {
          period.requests++;
          period.input += input;
          period.output += output;
          period.reasoning += reasoning;
          period.cached += cached;
          period.cost += positive(row.cost);
          if (limit || retryLimit) period.limits++;
        }
      }
    } finally {
      db.close();
    }
  } catch {
    // The optional local database may be missing, locked or from an unsupported version.
    return undefined;
  }
  if (!week.requests) return undefined;
  const { activity, lastLimit, lastSuccess, retryAt } = recentActivity(history, nowMs);
  return {
    activity,
    today,
    week,
    ...(lastLimit && lastLimit <= nowMs
      ? { lastLimitAt: DateTime.formatIso(DateTime.makeUnsafe(lastLimit)) }
      : {}),
    ...(lastSuccess && lastSuccess <= nowMs
      ? { lastSuccessAt: DateTime.formatIso(DateTime.makeUnsafe(lastSuccess)) }
      : {}),
    ...(retryAt > lastLimit && retryAt <= 8.64e15 && lastSuccess < lastLimit
      ? { retryAt: DateTime.formatIso(DateTime.makeUnsafe(retryAt)) }
      : {}),
  };
}
