import type { DeepSeekFreeUsage } from "@t3tools/contracts/providerUsageLimits";
import { deepSeekFreeName, deepSeekMeter } from "@t3tools/client-runtime/state/usage-progress";
import { useGT, useMessages } from "gt-react";
import { useSyncExternalStore } from "react";

const modelName = ["OpenCode", deepSeekFreeName].join(" · ");

type Period = DeepSeekFreeUsage["today"];

function total(period: Period) {
  return period.input + period.output + period.reasoning + period.cached;
}

function RetryHint({ retryAt }: { readonly retryAt: string }) {
  const gt = useGT();

  const deadline = Date.parse(retryAt);
  const remaining = () => Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  const seconds = useSyncExternalStore((notify) => {
    if (!remaining()) return () => {};
    const timer = window.setInterval(() => {
      if (!remaining()) window.clearInterval(timer);
      notify();
    }, 1000);
    return () => window.clearInterval(timer);
  }, remaining);
  if (!seconds) return gt`Suggested retry time passed. Availability is unknown.`;
  const duration = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
  return (
    <time className="font-medium text-warning-foreground" dateTime={retryAt}>
      {gt`Suggested retry in ${{ duration }}`}
    </time>
  );
}

function DeepSeekMeter({
  usage,
  compact = false,
}: {
  readonly usage: DeepSeekFreeUsage;
  readonly compact?: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const meter = deepSeekMeter(usage, m);
  if (!meter) return null;
  const limited = Boolean(usage.activity?.limitedBy);
  const color =
    limited || meter.warning === "critical"
      ? "bg-destructive"
      : meter.warning
        ? "bg-warning"
        : "bg-primary";
  return (
    <span className="col-span-2 grid gap-1.5 text-xs">
      <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span
          className={
            limited
              ? "font-medium text-destructive"
              : meter.warning
                ? "font-medium text-warning-foreground"
                : "font-medium"
          }
        >
          {meter.label}
        </span>
        {!compact && <span className="text-muted-foreground">{meter.detail}</span>}
      </span>
      {meter.percent !== null && (
        <span
          role="meter"
          aria-label={meter.label}
          aria-valuenow={meter.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          className={
            limited
              ? "block h-1.5 overflow-hidden rounded-full bg-destructive/15"
              : "block h-1.5 overflow-hidden rounded-full bg-muted"
          }
        >
          <span
            className={`block h-full rounded-full ${color}`}
            style={{ width: `${meter.percent}%` }}
          />
        </span>
      )}
      {limited && meter.percent === null && (
        <span
          aria-hidden="true"
          className="block h-1.5 rounded-full border border-dashed border-destructive/70 bg-destructive/10"
        />
      )}
      {!compact && meter.percent !== null && (
        <span className="text-muted-foreground">{gt`Based on local history. OpenCode may change the free limit.`}</span>
      )}
    </span>
  );
}

export function DeepSeekThreadUsage({ usage }: { readonly usage: DeepSeekFreeUsage }) {
  const gt = useGT();
  const { today, retryAt } = usage;
  const label = "DeepSeek";
  return (
    <span className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-xs tabular-nums">
      <span className="font-medium">{label}</span>
      <span className="text-end text-muted-foreground">{gt`Today`}</span>
      <DeepSeekMeter usage={usage} compact />
      <span className="text-muted-foreground">{gt`Requests`}</span>
      <span className="text-end">{today.requests.toLocaleString()}</span>
      <span className="text-muted-foreground">{gt`Total tokens`}</span>
      <span className="text-end">{total(today).toLocaleString()}</span>
      <span className="text-muted-foreground">{gt`Rate limits`}</span>
      <span className="text-end">{today.limits.toLocaleString()}</span>
      {retryAt && (
        <span className="col-span-2">
          <RetryHint key={retryAt} retryAt={retryAt} />
        </span>
      )}
    </span>
  );
}

export function DeepSeekUsageCard({
  usage,
  environment,
}: {
  readonly usage: DeepSeekFreeUsage;
  readonly environment?: string | undefined;
}) {
  const gt = useGT();
  const { today, week, lastLimitAt, lastSuccessAt, retryAt } = usage;
  const recovered =
    lastLimitAt && lastSuccessAt && Date.parse(lastSuccessAt) > Date.parse(lastLimitAt);
  const money = new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" });
  const rows = [
    [gt`Requests`, today.requests, week.requests],
    [gt`Total tokens`, total(today), total(week)],
    [gt`Input`, today.input, week.input],
    [gt`Output`, today.output, week.output],
    [gt`Reasoning`, today.reasoning, week.reasoning],
    [gt`Cached`, today.cached, week.cached],
    [gt`Cost`, money.format(today.cost), money.format(week.cost)],
    [gt`Rate limits`, today.limits, week.limits],
  ] as const;
  return (
    <section className="space-y-3 rounded-xl border p-4 text-sm tabular-nums">
      <header>
        <h2 className="font-medium">
          {modelName}
          {environment && ` · ${environment}`}
        </h2>
        <p className="text-xs text-muted-foreground">{gt`Request totals include failed attempts.`}</p>
      </header>
      <DeepSeekMeter usage={usage} />
      <div className="overflow-x-auto">
        <table className="w-full text-right text-xs">
          <thead className="text-muted-foreground">
            <tr>
              <th scope="col" className="text-left font-normal">{gt`Usage`}</th>
              <th scope="col" className="pl-3 font-medium">{gt`Today`}</th>
              <th scope="col" className="pl-3 font-medium">{gt`Last 7 days`}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, day, seven], index) => (
              <tr key={label} className={index === 1 ? "bg-muted/50 font-medium" : ""}>
                <th
                  scope="row"
                  className={
                    index >= 2 && index <= 5
                      ? "py-1 pl-3 text-left font-normal text-muted-foreground"
                      : "py-1.5 text-left font-medium"
                  }
                >
                  {label}
                </th>
                <td className="pl-3">{day.toLocaleString()}</td>
                <td className="pl-3">{seven.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {lastLimitAt && (
        <footer className="flex flex-wrap justify-between gap-2 border-t pt-3 text-xs text-muted-foreground">
          <span>{gt`Last rate limit at ${{ time: new Date(lastLimitAt).toLocaleString() }}`}</span>
          {recovered ? (
            <span>{gt`A later request succeeded.`}</span>
          ) : retryAt ? (
            <RetryHint key={retryAt} retryAt={retryAt} />
          ) : (
            <span>{gt`No retry estimate available.`}</span>
          )}
        </footer>
      )}
    </section>
  );
}
