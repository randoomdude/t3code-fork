import { assert, it } from "@effect/vitest";
import {
  CommandId,
  EnvironmentId,
  MessageId,
  ProjectId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2DomainEvent, UniversalGoal } from "@t3tools/contracts/orchestrationV2";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { checkpointWorkspace } from "@t3tools/provider-testing/replayWorkspace";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import * as McpToolkitSupport from "../../testkit/McpToolkitSupport.ts";
import { descriptorOf } from "../peer/PeerLinks.testkit.ts";
import { ClaudeProviderCapabilities } from "./Adapters/ClaudeAdapter.ts";
import * as EffectWorker from "./EffectWorker.ts";
import * as EventSink from "./EventSink.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";
import { advanceGoal } from "./UniversalGoalWorker.ts";
import { goalControl, goalPool, checkpoint, chooseGoalModel } from "./universalGoal.ts";
import type { ServerProvider } from "@t3tools/contracts/server";
const nowMs = Date.parse("2026-12-29T12:00:00Z");
const hour = 3600000;
const ready = { qwen: false, creditRetry: false };
function localClock(ms: number) {
  const parts = DateTime.toParts(
    DateTime.setZone(DateTime.makeUnsafe(ms), DateTime.zoneMakeLocal()),
  );
  return `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
}

const provider = (
  id: string,
  model: string,
  weekly = 15,
  hours = 20,
  session = { used: 20, hours: 1 },
): ServerProvider => ({
  instanceId: ProviderInstanceId.make(id),
  driver: ProviderDriverKind.make(id),
  enabled: true,
  installed: true,
  status: "ready",
  auth: { status: "authenticated" },
  version: null,
  checkedAt: DateTime.formatIso(DateTime.makeUnsafe(nowMs)),
  models: [{ name: model, slug: model, isCustom: false, capabilities: null }],
  skills: [],
  slashCommands: [],
  usageLimits: {
    checkedAt: DateTime.formatIso(DateTime.makeUnsafe(nowMs)),
    windows: [
      {
        id: "gemini-5h",
        kind: "session",
        label: "5h",
        usedPercent: session.used,
        resetsAt: DateTime.formatIso(DateTime.makeUnsafe(nowMs + session.hours * hour)),
      },
      {
        id: "gemini-weekly",
        kind: "weekly",
        label: "week",
        usedPercent: weekly,
        resetsAt: DateTime.formatIso(DateTime.makeUnsafe(nowMs + hours * hour)),
      },
    ],
  },
});
function control(input: string, previous: UniversalGoal | null = null) {
  const result = goalControl(previous, input, CommandId.make("control"), nowMs);
  if (!result || typeof result === "string") throw new Error(result ?? "expected a goal");
  return result;
}

const initial = control("--auto Verify tests");
const astra = provider("codex", "gpt-6.3-astra", 80, 100);
const neon = provider("antigravity", "gemini-pro-orchestrator-neon");
const current = { instanceId: astra.instanceId, model: astra.models[0]!.slug };
it("prioritizes expiring weekly surplus, honors reserves, shared cooldowns, paid opt-in and freshness", () => {
  const pick = (goal = initial, time = nowMs, available = ready) =>
    chooseGoalModel(goal, current, [astra, neon], time, available)?.instanceId;
  assert.equal(pick(), "antigravity");
  assert.equal(pick({ ...initial, cooldowns: { gemini: nowMs + hour } }), "codex");
  assert.equal(pick({ ...initial, weeklyReserve: 90 }), undefined);
  assert.equal(pick({ ...initial, sessionReserve: 81 }), undefined);
  assert.equal(pick(initial, nowMs + hour), undefined);
  assert.equal(pick(initial, nowMs, { ...ready, creditRetry: true }), "codex");
  assert.equal(
    pick({ ...initial, allowCredits: true }, nowMs, { ...ready, creditRetry: true }),
    "antigravity",
  );
});
it("uses only the configured free and healthy local models while subscriptions are exhausted", () => {
  const flash = provider("opencode", "opencode/deepseek-v4.1-flash-free");
  const local = provider("opencode_qwen55", "qwenlocal/Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002");
  const models = [
    { ...flash, usageLimits: undefined },
    { ...local, usageLimits: undefined },
  ];
  assert.equal(chooseGoalModel(initial, current, models, nowMs, ready)?.instanceId, "opencode");
  const limited = { ...initial, cooldowns: { "opencode:free": nowMs + hour } };
  assert.isUndefined(chooseGoalModel(limited, current, models, nowMs, ready));
  assert.equal(
    chooseGoalModel(limited, current, models, nowMs, { ...ready, qwen: true })?.instanceId,
    "opencode_qwen55",
  );
});
it("prefers an expiring session overnight and protects the strategy reserve during the day", () => {
  const before = provider("antigravity", neon.models[0]!.slug, 15, 20, { used: 80, hours: 1 });
  const after = provider("codex", current.model, 15, 20, { used: 45, hours: 3 });
  const goal = { ...initial, wakeUpTime: localClock(nowMs + 2 * hour), morningReserve: 50 };
  const pick = (settings: UniversalGoal) =>
    chooseGoalModel(settings, current, [after, before], nowMs, ready)?.instanceId;
  assert.equal(pick(goal), "antigravity");
  assert.equal(pick({ ...goal, sessionReserve: 20 }), "codex");
  const expiringOnly = { ...goal, models: ["neon"] };
  assert.equal(pick({ ...expiringOnly, wakeUpTime: localClock(nowMs + 14 * hour) }), "antigravity");
  assert.isUndefined(pick({ ...expiringOnly, wakeUpTime: localClock(nowMs + 15 * hour) }));
});

it("uses weekly quota expiring before wake-up unless an explicit reserve protects it", () => {
  const before = provider("antigravity", neon.models[0]!.slug, 96, 3);
  const after = provider("codex", current.model, 40, 5 * 24);
  const goal = { ...initial, wakeUpTime: localClock(nowMs + 4 * hour) };
  const pick = (settings: UniversalGoal) =>
    chooseGoalModel(settings, current, [after, before], nowMs, ready)?.instanceId;
  assert.equal(pick(initial), "codex");
  assert.equal(pick(goal), "antigravity");
  assert.equal(pick({ ...goal, weeklyReserve: 5 }), "codex");
});

it("protects sessions spanning wake-up even with a deadline and falls back to free work", () => {
  const goal = {
    ...initial,
    wakeUpTime: localClock(nowMs + 2 * hour),
    morningReserve: 60,
    deadline: nowMs + 5 * hour,
  };
  const codex = provider("codex", current.model, 15, 20, { used: 41, hours: 4 });
  const gemini = (used: number) =>
    provider("antigravity", neon.models[0]!.slug, 15, 20, { used, hours: 3 });
  const free = provider("opencode", "opencode/deepseek-v4.1-flash-free");
  const pick = (used: number, creditRetry = false, allowCredits = false) =>
    chooseGoalModel({ ...goal, allowCredits }, current, [codex, gemini(used), free], nowMs, {
      ...ready,
      creditRetry,
    })?.instanceId;
  assert.equal(pick(39), "antigravity");
  assert.equal(pick(40), "opencode");
  assert.equal(pick(39, true), "opencode");
  assert.equal(pick(39, true, true), "antigravity");
  assert.equal(pick(40, true, true), "opencode");
});

it("halts on blockers, missing progress and completion", () => {
  const step = checkpoint(initial, "T3_MORE: tests added | run tests");
  assert.equal(step.next, "run tests");
  assert.equal(checkpoint(step, "T3_BLOCKED: sign in").status, "paused");
  assert.equal(checkpoint(checkpoint(step, "no result"), "no result").status, "paused");
  assert.equal(checkpoint(step, "T3_DONE: ran tests").status, "complete");
  assert.equal(
    checkpoint(initial, "All done.\n**T3_MORE: refactored parser**\n```").progress,
    "refactored parser",
  );
  assert.equal(checkpoint(step, "> `T3_DONE: all tests green`").status, "complete");
});

it("parses quoted criteria and applies start flags from left to right", () => {
  const clock = localClock(nowMs + 3 * hour);
  const goal = control(
    `--auto --paused --models astra,deepseek,astra --wake ${clock} --reserve 10,20 ` +
      String.raw`--criteria "All \"unit\" tests pass" --morning-reserve 35 Ship it`,
  );
  assert.deepEqual(goal.models, ["astra", "deepseek"]);
  assert.include(goal, {
    status: "paused",
    reason: "Paused before start",
    objective: "Ship it",
    criteria: 'All "unit" tests pass',
    weeklyReserve: 10,
    sessionReserve: 20,
    wakeUpTime: clock,
    morningReserve: 35,
  });
  const overridden = control(
    `--models codex/example --auto --reserve 10,20 --reserve default --morning-reserve 0 --wake-up ${clock} --criteria Done Finish`,
  );
  assert.deepEqual(overridden.models, initial.models);
  assert.include(overridden, {
    weeklyReserve: null,
    sessionReserve: null,
    wakeUpTime: clock,
    morningReserve: 0,
    criteria: "Done",
  });
  assert.include(control(`--wake ${clock} --until ${clock} Finish`), {
    deadline: nowMs + 3 * hour,
    morningReserve: 50,
  });
  assert.include(control("--morning-reserve 65 Finish"), {
    wakeUpTime: "08:00",
    morningReserve: 65,
  });
  for (const flag of ["--wake off", "--morning-reserve clear"]) {
    assert.include(control(`--wake ${clock} --morning-reserve 30 ${flag} Finish`), {
      wakeUpTime: null,
      morningReserve: null,
    });
  }
});

it("updates and clears the local wake time and morning reserve together", () => {
  const clock = localClock(nowMs + 2 * hour);
  const wake = control("wake 7:05", initial);
  assert.include(wake, { wakeUpTime: "07:05", morningReserve: 50 });
  assert.include(control("morning 0", initial), { wakeUpTime: "08:00", morningReserve: 0 });
  const changed = control("morning 75", wake);
  assert.include(changed, { wakeUpTime: "07:05", morningReserve: 75 });
  for (const verb of ["morning", "wake"]) {
    assert.include(control(`${verb} ${clock}`, changed), { wakeUpTime: clock, morningReserve: 75 });
    assert.include(control(`${verb} ${clock} 100`, changed), {
      wakeUpTime: clock,
      morningReserve: 100,
    });
    for (const clear of ["off", "none", "clear"]) {
      assert.include(control(`${verb} ${clear}`, changed), {
        wakeUpTime: null,
        morningReserve: null,
      });
    }
  }
});

it("rejects malformed goal flags and morning controls", () => {
  for (const [input, error] of [
    [
      "--models astra,unknown Finish",
      "Choose current, astra, neon, carbon, deepseek, qwen or provider/model.",
    ],
    ["--reserve 10, Finish", "Enter weekly and session reserves in percent."],
    ["--wake 24:00 Finish", "Use off or a 24-hour HH:MM wake-up time."],
    ["--morning-reserve -1 Finish", "Enter a morning reserve percent from 0 to 100."],
    ['--criteria "unfinished', "Supply completion criteria after --criteria."],
    ["wake 8:30 101", "Use wake off or wake HH:MM [morning-reserve-%]."],
    ["morning 7:60 20", "Use morning off, morning <0-100>, or morning <HH:MM> <0-100>."],
  ] as const) {
    assert.equal(goalControl(initial, input, CommandId.make("invalid"), nowMs), error);
  }
});

it("defaults to no deadline, parses startup flags and relative deadlines, and fixes pace math", () => {
  assert.isNull(initial.deadline);
  assert.equal(initial.maxTurns, 40);
  const flagged = goalControl(
    null,
    "--auto --strategy conservative --until +4h --credits --max-turns 60 Ship it",
    CommandId.make("flagged"),
    nowMs,
  );
  if (!flagged || typeof flagged === "string") throw new Error("expected goal");
  assert.equal(flagged.strategy, "conservative");
  assert.equal(flagged.deadline, nowMs + 4 * hour);
  assert.equal(flagged.allowCredits, true);
  assert.equal(flagged.maxTurns, 60);
  assert.equal(flagged.objective, "Ship it");
  const cleared = goalControl(flagged, "until none", CommandId.make("clear"), nowMs);
  if (!cleared || typeof cleared === "string") throw new Error("expected cleared goal");
  assert.isNull(cleared.deadline);

  // Day-1 fresh account (0% used, missing resetsAt) must stay eligible in economy and conservative.
  const freshCodex: ServerProvider = {
    ...astra,
    usageLimits: {
      checkedAt: DateTime.formatIso(DateTime.makeUnsafe(nowMs)),
      windows: [
        {
          id: "primary",
          kind: "session",
          label: "5h",
          usedPercent: 0,
          windowDurationMins: 300,
        },
        {
          id: "secondary",
          kind: "weekly",
          label: "week",
          usedPercent: 0,
          windowDurationMins: 10080,
        },
      ],
    },
  };
  for (const strategy of ["economy", "conservative"] as const) {
    const goal = { ...initial, strategy, models: ["codex/gpt-6.3-astra"] };
    assert.equal(chooseGoalModel(goal, current, [freshCodex], nowMs, ready)?.instanceId, "codex");
  }

  // overageAllowed alone at 15% used must NOT block when credits are off; 100% used still blocks.
  const overageProvider: ServerProvider = {
    ...astra,
    usageLimits: {
      checkedAt: DateTime.formatIso(DateTime.makeUnsafe(nowMs)),
      windows: [
        {
          id: "primary",
          kind: "session",
          label: "5h",
          usedPercent: 15,
          overageAllowed: true,
          resetsAt: DateTime.formatIso(DateTime.makeUnsafe(nowMs + hour)),
        },
        {
          id: "secondary",
          kind: "weekly",
          label: "week",
          usedPercent: 15,
          overageAllowed: true,
          resetsAt: DateTime.formatIso(DateTime.makeUnsafe(nowMs + 48 * hour)),
        },
      ],
    },
  };
  assert.equal(
    chooseGoalModel(
      { ...initial, models: ["codex/gpt-6.3-astra"], allowCredits: false },
      current,
      [overageProvider],
      nowMs,
      ready,
    )?.instanceId,
    "codex",
  );
  const exhaustedOverage: ServerProvider = {
    ...overageProvider,
    usageLimits: {
      ...overageProvider.usageLimits!,
      windows: overageProvider.usageLimits!.windows.map((w) =>
        w.kind === "session" ? { ...w, usedPercent: 100 } : w,
      ),
    },
  };
  assert.isUndefined(
    chooseGoalModel(
      { ...initial, models: ["codex/gpt-6.3-astra"], allowCredits: false },
      current,
      [exhaustedOverage],
      nowMs,
      ready,
    ),
  );

  // Cooldown pools stay isolated across gemini, antigravity:3p, opencode:free, and local:*.
  assert.equal(
    goalPool({ instanceId: ProviderInstanceId.make("antigravity"), model: "gemini-4-neon" }),
    "gemini",
  );
  assert.equal(
    goalPool({ instanceId: ProviderInstanceId.make("antigravity"), model: "claude-sonnet-5-5" }),
    "antigravity:3p",
  );
  assert.equal(
    goalPool({
      instanceId: ProviderInstanceId.make("opencode"),
      model: "opencode/deepseek-v4.1-flash-free",
    }),
    "opencode:free",
  );
  assert.equal(
    goalPool({
      instanceId: ProviderInstanceId.make("opencode_qwen55"),
      model: "qwenlocal/Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002",
    }),
    "local:opencode_qwen55",
  );

  // retry clears active cooldowns and reactivates a paused goal.
  const cooled = {
    ...flagged,
    status: "paused" as const,
    stalls: 2,
    cooldowns: { codex: nowMs + hour },
  };
  const retried = goalControl(cooled, "retry", CommandId.make("retry"), nowMs);
  if (!retried || typeof retried === "string") throw new Error("expected retried goal");
  assert.equal(retried.status, "active");
  assert.equal(retried.stalls, 0);
  assert.deepEqual(retried.cooldowns, {});
});

it.effect("waits for resume, persists checkpoints and stops after completion", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(nowMs);
    const driver = ProviderDriverKind.make("codex");
    const instanceId = ProviderInstanceId.make("codex");
    const modelSelection = { instanceId, model: "gpt-6.3-astra" };
    const cwd = yield* checkpointWorkspace("universal-goal");
    const turns: Array<McpToolkitSupport.ScriptedStartedTurn> = [];
    const adapter = McpToolkitSupport.makeScriptedProviderAdapter({
      instanceId,
      driver,
      model: modelSelection.model,
      cwd,
      capabilities: ClaudeProviderCapabilities,
      turns,
    });
    const base = McpToolkitSupport.makeMcpTestBaseLayer({
      prefix: "t3-universal-goal-",
      name: "universal-goal",
      adapterRegistry: ProviderAdapterRegistry.layerSingle(adapter),
      settings: { autoResumeLimitedThreads: true },
      environmentDescriptor: descriptorOf(
        EnvironmentId.make("environment:universal-goal"),
        "Universal Goal",
      ),
    });

    yield* Effect.gen(function* () {
      const orchestrator = yield* Orchestrator.OrchestratorV2;
      const worker = yield* EffectWorker.OrchestrationEffectWorkerV2;
      const eventSink = yield* EventSink.EventSinkV2;
      const parentThreadId = ThreadId.make("thread:universal-goal-parent");
      // Read the cursor before forking: `streamDomainEvents` reads it only once the fiber
      // runs, so an event committed in between would be missed and the join would hang.
      const watch = (predicate: (event: OrchestrationV2DomainEvent) => boolean) =>
        eventSink
          .latestSequence()
          .pipe(
            Effect.flatMap((afterSequence) =>
              orchestrator
                .streamDomainEventsFrom(afterSequence)
                .pipe(Stream.filter(predicate), Stream.take(1), Stream.runDrain, Effect.forkScoped),
            ),
          );
      const turnRunning = () =>
        watch(
          (event) => event.type === "provider-turn.updated" && event.payload.status === "running",
        );
      yield* orchestrator.dispatch({
        type: "thread.create",
        commandId: CommandId.make("create-parent"),
        threadId: parentThreadId,
        projectId: ProjectId.make("project:universal-goal"),
        title: "Parent",
        modelSelection,
        runtimeMode: "full-access",
        interactionMode: "default",
        branch: null,
        worktreePath: cwd,
        createdBy: "user",
        creationSource: "web",
      });
      yield* orchestrator.dispatch({
        type: "message.dispatch",
        commandId: CommandId.make("start-parent"),
        threadId: parentThreadId,
        messageId: MessageId.make("message:start-parent"),
        text: `/t3goal --paused --wake ${localClock(nowMs + 4 * hour)} --morning-reserve 65 Verify tests`,
        attachments: [],
        dispatchMode: { type: "start_immediately" },
        createdBy: "user",
        creationSource: "web",
      });

      const store = yield* ProjectionStore.ProjectionStoreV2;
      const read = Effect.gen(function* () {
        return (yield* store.getThreadShell(parentThreadId))!;
      });
      let time = nowMs;
      const tick = Effect.gen(function* () {
        yield* advanceGoal(yield* read, [astra], ready, time);
        yield* worker.drain();
      });
      const change = (control: string, id = control) =>
        orchestrator.dispatch({
          type: "thread.metadata.update",
          commandId: CommandId.make("meta:" + id),
          threadId: parentThreadId,
          universalGoalControl: control,
        });
      yield* tick;
      assert.include((yield* read).universalGoal!, {
        status: "paused",
        reason: "Paused before start",
        wakeUpTime: localClock(nowMs + 4 * hour),
        morningReserve: 65,
        turns: 0,
      });
      assert.deepEqual(yield* store.activeUniversalGoalIds(), []);
      assert.lengthOf(turns, 0);
      yield* change("resume", "initial-resume");
      assert.deepEqual(yield* store.activeUniversalGoalIds(), [parentThreadId]);
      const stale = yield* read;
      yield* change("pause");
      yield* advanceGoal(stale, [astra], ready, nowMs);
      yield* tick;
      assert.lengthOf(turns, 0);
      assert.equal((yield* read).universalGoal?.status, "paused");
      yield* change("strategy aggressive");
      yield* change("resume");
      assert.equal((yield* read).universalGoal?.strategy, "aggressive");
      for (const [index, text] of [
        "",
        "T3_MORE: wrote tests | run tests",
        "T3_DONE: tests passed",
      ].entries()) {
        const running = yield* turnRunning();
        yield* tick;
        assert.equal((yield* read).universalGoal?.reason, "Working");
        yield* Fiber.join(running);
        yield* tick;
        assert.lengthOf(turns, index + 1);
        const entry = turns[index]!;
        const pt = (yield* orchestrator.getThreadProjection(parentThreadId)).providerTurns.at(-1)!;
        const now = yield* DateTime.now;
        const status = index === 0 ? "failed" : "completed";
        const ended = yield* watch((e) => e.type === "run.updated" && e.payload.status === status);
        if (text)
          yield* Queue.offer(entry.events, {
            type: "turn_item.updated",
            driver,
            turnItem: {
              id: TurnItemId.make("reply:" + index),
              threadId: parentThreadId,
              runId: entry.turn.runId,
              nodeId: entry.turn.rootNodeId,
              providerThreadId: pt.providerThreadId,
              providerTurnId: pt.id,
              nativeItemRef: null,
              parentItemId: null,
              ordinal: 2,
              status: "completed",
              title: null,
              startedAt: now,
              completedAt: now,
              updatedAt: now,
              type: "assistant_message",
              messageId: MessageId.make("assistant:" + index),
              text,
              streaming: false,
            },
          });
        yield* Queue.offer(entry.events, {
          type: "provider_turn.updated",
          driver,
          providerTurn: { ...pt, status, completedAt: now },
        });
        yield* Queue.offer(entry.events, {
          type: "turn.terminal",
          ...(status === "failed"
            ? {
                status,
                failureItemOrdinal: 2,
                failure: {
                  class: "usage_limit",
                  message: "session exhausted",
                  resetAt: DateTime.formatIso(DateTime.add(now, { minutes: 1 })),
                  retryable: null,
                  code: null,
                },
              }
            : { status, failure: null }),
          driver,
          providerThreadId: pt.providerThreadId,
          providerTurnId: pt.id,
          runOrdinal: entry.turn.runOrdinal,
          threadDisposition: "reusable",
        });
        yield* Fiber.join(ended);
        yield* worker.drain();
        yield* tick;
        if (index === 0) {
          assert.deepEqual(
            yield* store.getLimitRecoveryCandidates({ now, autoResume: true, snooze: false }),
            [],
          );
          yield* tick;
          assert.lengthOf(turns, 1);
          time += 61000;
          yield* TestClock.adjust("61 seconds");
          continue;
        }
        assert.equal(
          (yield* read).universalGoal?.progress,
          index === 1 ? "wrote tests" : "tests passed",
        );
      }
      yield* tick;
      assert.equal((yield* read).universalGoal?.status, "complete");
      assert.lengthOf(turns, 3);
      yield* change("cancel");
      assert.isNull((yield* read).universalGoal);
      assert.deepEqual(yield* store.activeUniversalGoalIds(), []);
    }).pipe(Effect.provide(base));
  }),
);
