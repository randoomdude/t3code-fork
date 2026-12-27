import { mSource } from "gt-react";
import {
  deepSeekThreadUsage,
  deepSeekWarning,
  mentionedDeepSeekUsage,
} from "@t3tools/client-runtime/state/usage-progress";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type {
  ServerProviderUsageLimits,
  UsageLimitSourceSnapshot,
} from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import { UsageLimitSourceId } from "@t3tools/contracts/usageLimitSourceId";
import { describe, expect, it } from "vite-plus/test";

import { poolSources, resolveThreadDetailsLimits } from "./ThreadDetailsUsage.logic";

const now = Date.parse("2026-10-30T12:00:00.000Z");
const checkedAt = "2026-10-30T11:59:00.000Z";
const claude = ProviderDriverKind.make("claudeAgent");
const codex = ProviderDriverKind.make("codex");
const instanceId = ProviderInstanceId.make("claudeAgent");

function limitsAt(usedPercent: number): ServerProviderUsageLimits {
  return {
    checkedAt,
    windows: [
      {
        id: "five_hour",
        kind: "session",
        label: "Session",
        usedPercent,
        windowDurationMins: 300,
        resetsAt: "2026-10-30T13:17:00.000Z",
      },
    ],
  };
}

const unsupported: ServerProviderUsageLimits = {
  checkedAt,
  windows: [],
  unavailable: { reason: "unsupported" },
};

function claudeInstance(usageLimits: ServerProviderUsageLimits): ServerProvider {
  return {
    instanceId,
    driver: claude,
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: {
      status: "authenticated",
      type: "customEndpoint",
      label: "Custom API endpoint",
      endpoint: "http://127.0.0.1:8317",
    },
    checkedAt,
    models: [],
    slashCommands: [],
    skills: [],
    usageLimits,
  };
}

it("shows local DeepSeek counts even without a Go quota and only for the matching model", () => {
  const period = {
    requests: 5,
    input: 100,
    output: 30,
    reasoning: 10,
    cached: 50,
    cost: 0,
    limits: 1,
  };
  const deepSeekFree = { today: period, week: period };
  const provider = {
    ...claudeInstance({ ...unsupported, deepSeekFree }),
    driver: ProviderDriverKind.make("opencode"),
    instanceId: ProviderInstanceId.make("opencode"),
  };
  const model = "opencode/deepseek-v4.1-flash-free";
  expect(deepSeekThreadUsage(provider, model)).toBe(deepSeekFree);
  const mention = "model:opencode/" + model;
  expect(mentionedDeepSeekUsage([provider], "Use " + mention)).toBe(deepSeekFree);
  expect(mentionedDeepSeekUsage([provider], "```txt\n" + mention + "\n```")).toBeUndefined();
  expect(mentionedDeepSeekUsage([provider], "model:other/" + model)).toBeUndefined();
  const warn = (successfulSteps24h: number) =>
    deepSeekWarning(
      {
        ...deepSeekFree,
        activity: { successfulSteps24h, estimatedSteps24h: 300, cutoffCount: 2 },
      },
      mSource,
    );
  expect(warn(239)).toBeNull();
  expect(warn(240)?.warning).toBe("near");
  expect(warn(270)?.warning).toBe("low");
  expect(warn(285)?.warning).toBe("critical");
  expect(warn(301)?.percent).toBeNull();
  expect(deepSeekThreadUsage(provider, "qwenlocal/qwen")).toBeUndefined();
  expect(
    deepSeekThreadUsage(
      { ...provider, usageLimits: { ...unsupported, deepSeekFree, needsUsageAccess: true } },
      model,
    ),
  ).toBeUndefined();
  expect(deepSeekThreadUsage({ ...provider, enabled: false }, model)).toBeUndefined();
});

interface HubAccountInput {
  readonly id: string;
  readonly driver?: ProviderDriverKind;
  readonly models?: readonly string[];
  readonly limits: ServerProviderUsageLimits;
}

function hub(
  label: string,
  accounts: readonly HubAccountInput[],
  origin = "http://127.0.0.1:8317",
): UsageLimitSourceSnapshot {
  return {
    id: UsageLimitSourceId.make(label),
    kind: "cliproxy",
    label,
    origin,
    checkedAt,
    accounts: accounts.map((account) => ({
      id: account.id,
      driver: account.driver ?? claude,
      ...(account.models ? { models: account.models } : {}),
      usageLimits: account.limits,
    })),
  };
}

function shown(
  own: ServerProviderUsageLimits,
  sources: readonly UsageLimitSourceSnapshot[],
  model: string | null,
) {
  const resolved = resolveThreadDetailsLimits(
    instanceId,
    model,
    [claudeInstance(own)],
    sources,
    now,
  );
  if (resolved?.kind !== "pool") return resolved;
  return {
    kind: resolved.kind,
    rows: resolved.windows.map((window) => ({
      label: window.label,
      left: window.remainingPercent,
      accounts: window.members.length,
      from: poolSources(window),
    })),
  };
}

describe("resolveThreadDetailsLimits", () => {
  it("pools only the accounts the hub routes the model to, even of another driver", () => {
    const sources = [
      hub("Hub", [
        { id: "a.json", models: ["claude-opus-5-5"], limits: limitsAt(10) },
        { id: "c.json", driver: codex, models: ["gpt-5.6-sol"], limits: limitsAt(30) },
      ]),
    ];
    expect(shown(unsupported, sources, "gpt-5.6-sol[1m]")).toEqual({
      kind: "pool",
      rows: [{ label: "Session", left: 70, accounts: 1, from: { hubs: ["Hub"], signedIn: false } }],
    });
  });
});
