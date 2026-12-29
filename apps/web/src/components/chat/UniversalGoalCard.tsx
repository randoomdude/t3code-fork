import { T, useGT } from "gt-react";
import type { UniversalGoal } from "@t3tools/contracts/orchestrationV2";
import { useState } from "react";

export function UniversalGoalCard({
  goal,
  change,
}: {
  goal: UniversalGoal;
  change: (control: string) => Promise<void>;
}) {
  const gt = useGT();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function send(control: string) {
    setPending(true);
    setError("");
    try {
      await change(control);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : gt`Could not update this goal.`);
    } finally {
      setPending(false);
    }
  }
  const button = "rounded-md border border-border px-2 py-1 hover:bg-muted disabled:opacity-50";
  const active = goal.status === "active";
  return (
    <div className="chat-content-lane">
      <details className="rounded-lg border border-border bg-background px-3 py-2 text-xs">
        <summary className="cursor-pointer truncate font-medium">
          <T>Universal goal</T> · {goal.status} · {goal.strategy} · {goal.reason} · {goal.objective}
        </summary>
        <div className="mt-2 max-h-64 space-y-2 overflow-y-auto">
          <p className="whitespace-pre-wrap break-words">{goal.objective}</p>
          {goal.criteria && (
            <p>
              <T>Done when</T> {goal.criteria}
            </p>
          )}
          {goal.progress && (
            <p>
              <T>Progress</T> · {goal.progress}
            </p>
          )}
          {goal.next && (
            <p>
              <T>Next</T> · {goal.next}
            </p>
          )}
          <p className="text-muted-foreground">
            <T>Turn</T> {goal.turns} <T>of 40</T> · <T>Until</T>{" "}
            {new Date(goal.deadline).toLocaleString()} · <T>Credit retry</T>{" "}
            {goal.allowCredits ? gt`allowed` : gt`off`}
          </p>
          <fieldset disabled={pending} className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={button}
              onClick={() => void send(active ? "pause" : "resume")}
            >
              {active ? gt`Pause` : gt`Resume`}
            </button>
            <select
              className={button + " bg-background"}
              aria-label={gt`Usage strategy`}
              value={goal.strategy}
              onChange={(e) => void send("strategy " + e.target.value)}
            >
              {["economy", "conservative", "balanced", "aggressive", "maximum"].map((mode) => (
                <option key={mode} value={mode}>
                  {mode}
                </option>
              ))}
            </select>
            <button type="button" className={button} onClick={() => void send("cancel")}>
              <T>Cancel goal</T>
            </button>
          </fieldset>
          {(
            [
              ["edit", gt`Objective`, goal.objective],
              ["criteria", gt`Done when`, goal.criteria],
              ["models", gt`Models`, goal.models.join(" ")],
              [
                "reserve",
                gt`Weekly / session %`,
                goal.weeklyReserve === null
                  ? "default"
                  : goal.weeklyReserve + " " + goal.sessionReserve,
              ],
              ["until", gt`Deadline`, new Date(goal.deadline).toISOString()],
            ] as const
          ).map(([key, label, value]) => (
            <form
              key={key + value}
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void send(key + " " + String(new FormData(e.currentTarget).get("value")));
              }}
            >
              <label className="flex min-w-0 flex-1 items-center gap-2">
                {label}
                {key === "edit" ? (
                  <textarea
                    name="value"
                    defaultValue={value}
                    className="min-w-0 flex-1 rounded border border-border bg-background p-1"
                  />
                ) : (
                  <input
                    className="min-w-0 flex-1 rounded border border-border bg-background p-1"
                    name="value"
                    defaultValue={value}
                  />
                )}
              </label>
              <button type="submit" disabled={pending} className={button}>
                <T>Save</T>
              </button>
            </form>
          ))}
          <p className="text-muted-foreground">
            <T>
              Models · current, astra, neon, carbon, deepseek, qwen. Pause and cancel prevent new
              turns. Use Stop to interrupt work in progress.
            </T>
          </p>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
        </div>
      </details>
    </div>
  );
}
