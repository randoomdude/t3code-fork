import { collectModelMentionsOutsideCodeBlocks } from "../composerModelMentions.ts";
import type { DeepSeekFreeUsage } from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { LimitPresentations } from "@t3tools/shared/usageLimits";
import type { UsageProviderKind, UsageSummary } from "@t3tools/contracts/usage";
import { mSource, msg } from "gt-i18n";
import type { M } from "gt-i18n";

interface UsageProgressEnvironment {
  readonly label: string;
  readonly isConnected: boolean;
  readonly isPending: boolean;
  readonly error: string | null;
  readonly summary: UsageSummary | null;
}

export function usageEnvironmentProgress(
  environment: UsageProgressEnvironment,
  refreshing = false,
) {
  const { summary } = environment;
  if (!environment.isConnected || environment.error !== null) return { phase: "inactive" } as const;
  if (summary === null) return { phase: "loading" } as const;
  if (refreshing) return { phase: "stale" } as const;
  if (!environment.isPending) return { phase: "ready" } as const;
  const providers = [
    ...new Set(
      summary.sources.flatMap((source) => (source.refreshing ? [source.fingerprint.provider] : [])),
    ),
  ];
  return providers.length > 0
    ? ({ phase: "partway", providers } as const)
    : ({ phase: "stale" } as const);
}

export function updatingProvidersLabel(
  providers: readonly UsageProviderKind[],
  providerLabel: (provider: UsageProviderKind) => string,
  resolve: M = mSource,
) {
  return providers.length === 1
    ? resolve(msg`Updating ${{ provider: providerLabel(providers[0]!) }}…`)
    : resolve(msg`Updating ${{ count: providers.length }} providers…`);
}

export function usageProgress(
  environments: readonly UsageProgressEnvironment[],
  {
    refreshing = false,
    providerLabel,
  }: {
    readonly refreshing?: boolean;
    readonly providerLabel: (provider: UsageProviderKind) => string;
  },
  resolve: M = mSource,
) {
  const progress = environments.map((environment) => ({
    label: environment.label,
    ...usageEnvironmentProgress(environment, refreshing),
  }));
  const waiting = progress.filter(({ phase }) => phase === "loading" || phase === "stale");
  const providers = [
    ...new Set(progress.flatMap((entry) => (entry.phase === "partway" ? entry.providers : []))),
  ];
  const answered = progress.some(({ phase }) => phase === "partway" || phase === "ready");
  return {
    dimmed: !answered && progress.some(({ phase }) => phase === "stale"),
    label:
      waiting.length === 0
        ? providers.length === 0
          ? null
          : updatingProvidersLabel(providers, providerLabel, resolve)
        : environments.length === 1
          ? resolve(msg("Updating…"))
          : waiting.length === 1
            ? resolve(msg`Updating ${{ environment: waiting[0]!.label }}…`)
            : resolve(msg`Updating ${{ count: waiting.length }} environments…`),
  };
}

export function usageLoadingState(
  environments: readonly UsageProgressEnvironment[],
  refreshing = false,
) {
  const providers = new Set<UsageProviderKind>();
  let everyProvider = false;
  for (const environment of environments) {
    const progress = usageEnvironmentProgress(environment, refreshing);
    if (progress.phase === "loading" || progress.phase === "stale") everyProvider = true;
    if (progress.phase === "partway")
      for (const provider of progress.providers) providers.add(provider);
  }
  return { partial: everyProvider || providers.size > 0, everyProvider, providers };
}

export function deepSeekThreadUsage(
  provider: ServerProvider | null | undefined,
  model: string | null,
) {
  if (
    !provider?.enabled ||
    provider.driver !== "opencode" ||
    provider.usageLimits?.needsUsageAccess
  )
    return undefined;
  if (model !== "opencode/deepseek-v4.1-flash-free" && model !== "deepseek-v4.1-flash-free")
    return undefined;
  return provider.usageLimits?.deepSeekFree;
}

export const deepSeekFreeName = "DeepSeek V4.1 Flash Free";

export function collectDeepSeekUsage(presentations: LimitPresentations) {
  return [...presentations].flatMap(([id, presentation]) => {
    const provider = presentation.serverConfig?.providers.find(
      (p) =>
        p.enabled &&
        p.driver === "opencode" &&
        p.usageLimits?.deepSeekFree &&
        !p.usageLimits.needsUsageAccess,
    );
    const usage = provider?.usageLimits?.deepSeekFree;
    return usage
      ? [
          {
            id,
            usage,
            environment: presentations.size > 1 ? presentation.entry.target.label : undefined,
          },
        ]
      : [];
  });
}

export function deepSeekMeter(usage: DeepSeekFreeUsage, m: M) {
  const { activity } = usage;
  if (!activity) return null;
  const { successfulSteps24h: count, estimatedSteps24h: reference, limitedBy } = activity;
  const steps = m(msg`Successful steps in 24h · ${{ count }}`);
  const detail = reference
    ? m(msg`Successful steps in 24h · ${{ count }} of ~${{ reference }}`)
    : steps;
  if (limitedBy) {
    const notice =
      limitedBy === "free" ? m(msg("Free limit reported")) : m(msg("Rate limit reported"));
    // A denial takes precedence over inferred headroom. Show historical use, never available quota.
    const used = reference ? Math.round((100 * count) / reference) : null;
    return {
      label: used === null ? notice : [notice, m(msg`Estimated usage · ~${{ used }}%`)].join(" · "),
      detail:
        used === null
          ? [steps, m(msg("Insufficient history for an estimate"))].join(" · ")
          : detail,
      percent: used === null ? null : Math.min(100, used),
      warning: limitedBy,
    };
  }
  if (!reference || count === 0) {
    return {
      label: m(msg("Insufficient history for an estimate")),
      detail: steps,
      percent: null,
      warning: null,
    };
  }
  const remaining = (100 * (reference - count)) / reference;
  const percent = Math.max(0, Math.round(remaining));
  const warning =
    remaining <= 5 ? "critical" : remaining <= 10 ? "low" : remaining <= 20 ? "near" : null;
  return {
    label:
      remaining <= 0
        ? m(msg("Past the estimate · availability unknown"))
        : m(msg`Estimated remaining · ~${{ percent: Math.max(1, percent) }}%`),
    detail,
    percent: remaining <= 0 ? null : Math.max(1, percent),
    warning,
  };
}

export function mentionedDeepSeekUsage(
  providers: readonly ServerProvider[] | undefined,
  prompt: string,
) {
  if (!providers || !prompt.includes("deepseek-v4.1-flash-free")) return undefined;
  for (const { instanceId, model } of collectModelMentionsOutsideCodeBlocks(prompt)) {
    const usage = deepSeekThreadUsage(
      providers.find((p) => p.instanceId === instanceId),
      model,
    );
    if (usage) return usage;
  }
  return undefined;
}

export function deepSeekWarning(usage: DeepSeekFreeUsage | undefined, m: M) {
  const meter = usage && deepSeekMeter(usage, m);
  if (!meter?.warning) return null;
  return {
    ...meter,
    title: ["DeepSeek", meter.label].join(" · "),
    key: `${meter.warning}/${usage?.lastLimitAt ?? ""}`,
  };
}

export function deepSeekRetryLabel(usage: DeepSeekFreeUsage, now: number, m: M) {
  if (!usage.retryAt) return null;
  const retry = Date.parse(usage.retryAt);
  return retry > now
    ? m(
        msg`Suggested retry · ${{ time: new Intl.DateTimeFormat(undefined, { dateStyle: "short", timeStyle: "short" }).format(retry) }}`,
      )
    : m(msg("Suggested retry time passed. Availability is unknown."));
}
