import { CommandId, MessageId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2ThreadShell as Shell,
  UniversalGoal,
} from "@t3tools/contracts/orchestrationV2";
import type { ServerProvider } from "@t3tools/contracts/server";
import {
  SUBAGENT_RESULT_TURN_ITEM_TYPES,
  subagentResultForRun,
} from "@t3tools/provider-core/server/subagentProjection";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import { ServerConfig } from "../config.ts";
import { ProviderRegistry } from "../provider/ProviderRegistry.ts";
import { resolveAntigravityInstanceDirectories } from "../provider/antigravityAuthSupport.ts";
import { Scheduler } from "../scheduling/Scheduler.ts";
import { forkParked } from "../serverActivation.ts";
import { OrchestratorV2 } from "./Orchestrator.ts";
import { ProjectionStoreV2 } from "./ProjectionStore.ts";
import { checkpoint, chooseGoalModel, goalIdle, goalPool, goalPrompt } from "./universalGoal.ts";

type Availability = { qwen: boolean; creditRetry: boolean };

export const advanceGoal = Effect.fn("UniversalGoal.advance")(function* (
  shell: Shell,
  providers: readonly ServerProvider[],
  availability: Availability,
  now: number,
) {
  const goal = shell.universalGoal;
  if (!goal || goal.status !== "active") return;
  const threads = yield* OrchestratorV2;
  const store = yield* ProjectionStoreV2;
  const threadId = shell.id;
  const expected = { expected: goal.revision, latest: shell.latestRunId };
  // IDs refer to a single snapshot. The command handler checks the same snapshot under the thread lock.
  const key = threadId + ":" + goal.turns + ":" + goal.revision;
  const update = (change: Partial<UniversalGoal>) =>
    threads
      .dispatch({
        type: "thread.metadata.update",
        threadId,
        commandId: CommandId.make("goal-update:" + SecureRandom.uuidV4Unsafe()),
        universalGoalResult: { ...expected, goal: { ...goal, ...change } },
      })
      .pipe(Effect.asVoid);
  const pause = (reason: string) => update({ status: "paused", reason, pendingRun: null });
  if (now >= goal.deadline) return yield* pause("Deadline reached");
  if (shell.goal?.status === "active") return yield* pause("Pause the native goal first");
  if (shell.latestRunPermissionDenied && goal.pendingRun) return yield* pause("Permission denied");
  if (!goalIdle(shell, now)) return;
  if (goal.pendingRun) {
    if (shell.latestRunId !== goal.pendingRun)
      return yield* pause("A different turn started. Review before resuming.");
    if (
      shell.status === "failed" &&
      (shell.lastErrorClass === "usage_limit" ||
        shell.lastErrorClass === "provider_error" ||
        shell.lastErrorClass === "transport_error")
    ) {
      const reset = Date.parse(shell.usageLimitResetAt ?? "");
      const pool = goalPool(shell.modelSelection);
      const until = reset > now ? reset : now + 15 * 60_000;
      return yield* update({
        pendingRun: null,
        reason: "Waiting for an eligible model",
        cooldowns: { ...goal.cooldowns, [pool]: until },
      });
    }
    if (shell.status !== "completed") return yield* pause("Turn stopped. Review before resuming.");
    const { runs } = yield* store.getThreadRecords(threadId, ["runs"], {
      runIds: [goal.pendingRun],
    });
    const run = runs[0];
    if (!run) return yield* pause("Missing turn");
    const records = yield* store.getThreadRecords(
      threadId,
      ["messages", "turnItems", "providerTurns"],
      {
        messageRoles: ["assistant"],
        messageRunIds: [run.id],
        turnItemRunId: run.id,
        turnItemTypes: SUBAGENT_RESULT_TURN_ITEM_TYPES,
        providerTurnAttemptIds: run.activeAttemptId === null ? [] : [run.activeAttemptId],
      },
    );
    return yield* update(checkpoint(goal, subagentResultForRun(records, run).text));
  }
  if (goal.turns >= 40) return yield* pause("40-turn safety limit reached");
  const modelSelection = chooseGoalModel(goal, shell.modelSelection, providers, now, availability);
  if (!modelSelection) {
    const reason = "Waiting for quota or an eligible model";
    if (goal.reason !== reason) yield* update({ reason });
    return;
  }
  yield* threads
    .dispatch({
      type: "message.dispatch",
      threadId,
      commandId: CommandId.make("goal-start:" + key),
      messageId: MessageId.make("t3goal:" + key),
      createdBy: "agent",
      creationSource: "server",
      attachments: [],
      text: goalPrompt(goal),
      universalGoalStep: expected,
      modelSelection,
      dispatchMode: { type: "start_immediately" },
    })
    .pipe(
      Effect.catchCause(() =>
        pause("Could not start the selected model. Check the provider and resume."),
      ),
    );
});

const localReady = HttpClient.get("http://127.0.0.1:8888/health").pipe(
  Effect.map((response) => response.status === 200),
  Effect.timeout("1200 millis"),
  Effect.provide(FetchHttpClient.layer),
  Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }),
  Effect.orElseSucceed(() => false),
);

export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const store = yield* ProjectionStoreV2;
    const threads = yield* OrchestratorV2;
    const registry = yield* ProviderRegistry;
    const scheduler = yield* Scheduler;
    const config = yield* ServerConfig;
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const ids = new Set<ThreadId>();
    // Load durable goals after startup recovery. Afterwards only metadata events add work.
    yield* forkParked(
      Stream.runForEach(threads.streamReactorEvents("withTurnItems"), (event) =>
        Effect.sync(() => {
          if (
            event.type === "thread.metadata-updated" &&
            event.payload.universalGoal?.status === "active"
          )
            ids.add(event.threadId);
        }),
      ),
    );
    let initialized = false;
    let refreshAt = 0;
    yield* scheduler.register(
      "universal-goals",
      Effect.gen(function* () {
        if (!initialized) {
          for (const id of yield* store.activeUniversalGoalIds()) ids.add(id);
          initialized = true;
        }
        if (!ids.size) return;
        const now = yield* Clock.currentTimeMillis;
        if (now >= refreshAt) {
          refreshAt = now + 5 * 60_000;
          yield* registry.refreshUsageLimits().pipe(Effect.timeout("8 seconds"), Effect.ignore);
        }
        const providers = yield* registry.getProviders;
        const ag = providers.find((p) => p.instanceId === "antigravity");
        let creditRetry = false;
        if (ag) {
          const { profile } = yield* resolveAntigravityInstanceDirectories(
            config.stateDir,
            ag.instanceId,
          );
          for (const marker of ["allow-antigravity-credit-retry", "allow-gemini-credit-retry"]) {
            creditRetry ||= yield* fs
              .exists(path.join(profile, marker))
              .pipe(Effect.orElseSucceed(() => true));
          }
        }
        let qwen: boolean | undefined;
        for (const id of ids) {
          const shell = yield* store.getThreadShell(id);
          const goal = shell?.universalGoal;
          if (!shell || goal?.status !== "active" || shell.archivedAt || shell.deletedAt) {
            ids.delete(id);
            continue;
          }
          if (
            !goal.pendingRun &&
            (goal.models.includes("qwen") || shell.modelSelection.instanceId === "opencode_qwen55")
          )
            qwen ??= yield* localReady;
          yield* advanceGoal(shell, providers, { creditRetry, qwen: qwen ?? false }, now).pipe(
            Effect.catchCause((cause) =>
              Effect.logWarning("universal-goal.advance-failed", { id, cause }),
            ),
          );
        }
      }),
    );
  }),
);
