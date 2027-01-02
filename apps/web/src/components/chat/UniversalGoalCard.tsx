import {
  DEFAULT_UNIVERSAL_GOAL_MORNING_RESERVE,
  UNIVERSAL_GOAL_MODEL_ALIASES,
  UNIVERSAL_GOAL_STRATEGIES,
  activeUniversalGoalCooldowns,
  effectiveUniversalGoalMaxTurns,
  formatUniversalGoalDeadlineInput,
  formatUniversalGoalModelsSummary,
  formatUniversalGoalMorningControl,
  formatUniversalGoalMorningSummary,
  parseUniversalGoalMorningReserve,
  toggleUniversalGoalModel,
} from "@t3tools/client-runtime/state/universal-goal";
import type { UniversalGoal } from "@t3tools/contracts/orchestrationV2";
import { T, Var, useGT } from "gt-react";
import { ChevronDownIcon, PauseIcon, PlayIcon, TargetIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { Textarea } from "../ui/textarea";
import { ComposerBanner } from "./ComposerBanner";

export function UniversalGoalCard({
  goal,
  change,
}: {
  readonly goal: UniversalGoal;
  readonly change: (control: string) => Promise<string | null>;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [deadlineDraft, setDeadlineDraft] = useState(() =>
    formatUniversalGoalDeadlineInput(goal.deadline),
  );
  const [customModelsDraft, setCustomModelsDraft] = useState(() => goal.models.join(" "));
  const [objectiveDraft, setObjectiveDraft] = useState(goal.objective);
  const [criteriaDraft, setCriteriaDraft] = useState(goal.criteria);
  const [reserveDraft, setReserveDraft] = useState(() =>
    goal.weeklyReserve === null ? "default" : `${goal.weeklyReserve} ${goal.sessionReserve ?? 0}`,
  );
  const [maxTurnsDraft, setMaxTurnsDraft] = useState(() =>
    String(effectiveUniversalGoalMaxTurns(goal)),
  );
  const [wakeUpDraft, setWakeUpDraft] = useState(() => goal.wakeUpTime ?? "");
  const [morningReserveDraft, setMorningReserveDraft] = useState(() =>
    goal.morningReserve === null || goal.morningReserve === undefined
      ? String(DEFAULT_UNIVERSAL_GOAL_MORNING_RESERVE)
      : String(goal.morningReserve),
  );
  const [renderedAt] = useState(() => Date.now());

  const active = goal.status === "active";
  const maxTurns = effectiveUniversalGoalMaxTurns(goal);
  const modelSummary = formatUniversalGoalModelsSummary(goal);
  const morningSummary = formatUniversalGoalMorningSummary(goal);
  const cooldowns = activeUniversalGoalCooldowns(goal.cooldowns, renderedAt);
  const statusVariant =
    goal.status === "active" ? "success" : goal.status === "paused" ? "warning" : "secondary";
  const statusLabel =
    goal.status === "active" ? gt`Active` : goal.status === "paused" ? gt`Paused` : gt`Complete`;

  async function send(control: string) {
    setPending(true);
    setError("");
    const failure = await change(control);
    setPending(false);
    if (failure !== null) {
      setError(failure);
    }
  }

  function submitDeadline() {
    const value = deadlineDraft.trim();
    if (!value) {
      void send("until none");
      return;
    }
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      setError(gt`Enter a valid deadline.`);
      return;
    }
    void send(`until ${parsed.toISOString()}`);
  }

  function submitMorning() {
    const reserve = morningReserveDraft.trim()
      ? parseUniversalGoalMorningReserve(morningReserveDraft)
      : DEFAULT_UNIVERSAL_GOAL_MORNING_RESERVE;
    if (reserve === null) {
      setError(gt`Enter a morning reserve between 0 and 100.`);
      return;
    }
    const control = formatUniversalGoalMorningControl(wakeUpDraft, reserve);
    if (control === null) {
      setError(gt`Enter a valid wake-up time.`);
      return;
    }
    void send(control);
  }

  return (
    <div className="chat-content-lane">
      <Collapsible open={open} onOpenChange={setOpen}>
        <ComposerBanner.Root
          detached
          density="comfortable"
          variant={goal.status === "paused" ? "warning" : "default"}
        >
          <ComposerBanner.Row layout="wrap-actions">
            <ComposerBanner.Icon>
              <TargetIcon />
            </ComposerBanner.Icon>
            <ComposerBanner.Content className="flex-wrap gap-1.5">
              <Badge size="sm" variant={statusVariant}>
                {statusLabel}
              </Badge>
              <Select
                disabled={pending}
                value={goal.strategy}
                onValueChange={(next) => {
                  if (typeof next === "string" && next !== goal.strategy) {
                    void send(`strategy ${next}`);
                  }
                }}
              >
                <SelectTrigger size="compact" variant="ghost" aria-label={gt`Usage strategy`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectPopup>
                  {UNIVERSAL_GOAL_STRATEGIES.map((mode) => (
                    <SelectItem key={mode} value={mode}>
                      {mode}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
              <span className="text-muted-foreground tabular-nums">
                {goal.turns}/{maxTurns}
              </span>
              <Badge size="sm" variant="outline">
                {modelSummary}
              </Badge>
              {morningSummary ? (
                <Badge size="sm" variant="outline">
                  <T>
                    Wake <Var>{morningSummary}</Var>
                  </T>
                </Badge>
              ) : null}
              <span dir="auto" className="min-w-0 truncate text-muted-foreground">
                {goal.reason}
              </span>
              <span dir="auto" className="min-w-0 truncate font-medium">
                {goal.objective}
              </span>
            </ComposerBanner.Content>
            <ComposerBanner.Actions>
              {cooldowns.length > 0 ? (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={pending}
                  onClick={() => void send("retry")}
                >
                  <T>Retry now</T>
                </Button>
              ) : null}
              <Button
                size="xs"
                variant="outline"
                disabled={pending}
                onClick={() => void send(active ? "pause" : "resume")}
              >
                {active ? <PauseIcon className="size-3" /> : <PlayIcon className="size-3" />}
                {active ? gt`Pause` : gt`Resume`}
              </Button>
              <CollapsibleTrigger
                render={
                  <Button
                    size="xs"
                    variant="ghost"
                    aria-expanded={open}
                    aria-label={gt`Configure goal`}
                  />
                }
              >
                <T>Configure</T>
                <ChevronDownIcon className={open ? "size-3 rotate-180" : "size-3"} />
              </CollapsibleTrigger>
              <Button
                size="xs"
                variant="ghost-destructive"
                disabled={pending}
                onClick={() => void send("cancel")}
              >
                <XIcon className="size-3" />
                <T>Cancel goal</T>
              </Button>
            </ComposerBanner.Actions>
          </ComposerBanner.Row>
          <CollapsiblePanel>
            <ComposerBanner.Body className="space-y-2.5 pt-2 pb-1 pe-2">
              {(goal.progress || goal.next || cooldowns.length > 0) && (
                <div className="space-y-1">
                  {goal.progress ? (
                    <p dir="auto" className="text-foreground">
                      <span className="font-medium">
                        <T>Progress</T>
                      </span>{" "}
                      · {goal.progress}
                    </p>
                  ) : null}
                  {goal.next ? (
                    <p dir="auto" className="text-muted-foreground">
                      <span className="font-medium">
                        <T>Next</T>
                      </span>{" "}
                      · {goal.next}
                    </p>
                  ) : null}
                  {cooldowns.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-muted-foreground">
                        <T>Cooldowns</T>
                      </span>
                      {cooldowns.map((entry) => (
                        <Badge key={entry.pool} size="sm" variant="warning">
                          {entry.pool} ·{" "}
                          {new Date(entry.until).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                </div>
              )}

              <form
                className="flex items-start gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void send(`edit ${objectiveDraft}`);
                }}
              >
                <label className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="text-muted-foreground">
                    <T>Objective</T>
                  </span>
                  <Textarea
                    size="sm"
                    rows={2}
                    aria-label={gt`Objective`}
                    value={objectiveDraft}
                    onChange={(event) => setObjectiveDraft(event.currentTarget.value)}
                  />
                </label>
                <Button type="submit" size="xs" variant="secondary" disabled={pending}>
                  <T>Save</T>
                </Button>
              </form>

              <form
                className="flex items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void send(`criteria ${criteriaDraft}`);
                }}
              >
                <label className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="text-muted-foreground">
                    <T>Done when</T>
                  </span>
                  <Input
                    size="compact"
                    aria-label={gt`Done when`}
                    value={criteriaDraft}
                    onChange={(event) => setCriteriaDraft(event.currentTarget.value)}
                  />
                </label>
                <Button type="submit" size="xs" variant="secondary" disabled={pending}>
                  <T>Save</T>
                </Button>
              </form>

              <div className="space-y-1.5">
                <span className="block text-muted-foreground">
                  <T>Models</T>
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {UNIVERSAL_GOAL_MODEL_ALIASES.map((alias) => {
                    const selected = goal.models.includes(alias);
                    return (
                      <Button
                        key={alias}
                        size="xs-pill"
                        variant={selected ? "secondary" : "outline"}
                        disabled={pending}
                        aria-pressed={selected}
                        onClick={() => {
                          const nextModels = toggleUniversalGoalModel(goal.models, alias);
                          setCustomModelsDraft(nextModels.join(" "));
                          void send(`models ${nextModels.join(" ")}`);
                        }}
                      >
                        {alias}
                      </Button>
                    );
                  })}
                </div>
                <form
                  className="flex items-center gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void send(`models ${customModelsDraft}`);
                  }}
                >
                  <Input
                    size="compact"
                    font="mono"
                    aria-label={gt`Custom models`}
                    placeholder="provider/model"
                    value={customModelsDraft}
                    onChange={(event) => setCustomModelsDraft(event.currentTarget.value)}
                  />
                  <Button type="submit" size="xs" variant="secondary" disabled={pending}>
                    <T>Save</T>
                  </Button>
                </form>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <form
                  className="flex items-end gap-1.5"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void send(`reserve ${reserveDraft}`);
                  }}
                >
                  <label className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="text-muted-foreground">
                      <T>Weekly / session %</T>
                    </span>
                    <Input
                      size="compact"
                      font="mono"
                      aria-label={gt`Weekly / session %`}
                      value={reserveDraft}
                      onChange={(event) => setReserveDraft(event.currentTarget.value)}
                    />
                  </label>
                  <Button type="submit" size="xs" variant="secondary" disabled={pending}>
                    <T>Save</T>
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost-muted"
                    disabled={pending}
                    onClick={() => {
                      setReserveDraft("default");
                      void send("reserve default");
                    }}
                  >
                    <T>Reset</T>
                  </Button>
                </form>

                <form
                  className="flex items-end gap-1.5"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void send(`max-turns ${maxTurnsDraft}`);
                  }}
                >
                  <label className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="text-muted-foreground">
                      <T>Max turns</T>
                    </span>
                    <Input
                      size="compact"
                      font="mono"
                      aria-label={gt`Max turns`}
                      value={maxTurnsDraft}
                      onChange={(event) => setMaxTurnsDraft(event.currentTarget.value)}
                    />
                  </label>
                  <Button type="submit" size="xs" variant="secondary" disabled={pending}>
                    <T>Save</T>
                  </Button>
                </form>
              </div>

              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  submitMorning();
                }}
              >
                <label className="flex w-32 flex-col gap-1">
                  <span className="text-muted-foreground">
                    <T>Wake-up time</T>
                  </span>
                  <Input
                    size="compact"
                    font="mono"
                    type="time"
                    aria-label={gt`Wake-up time`}
                    value={wakeUpDraft}
                    onChange={(event) => setWakeUpDraft(event.currentTarget.value)}
                  />
                </label>
                <label className="flex w-28 flex-col gap-1">
                  <span className="text-muted-foreground">
                    <T>Morning reserve %</T>
                  </span>
                  <Input
                    size="compact"
                    font="mono"
                    type="number"
                    min={0}
                    max={100}
                    aria-label={gt`Morning reserve %`}
                    value={morningReserveDraft}
                    onChange={(event) => setMorningReserveDraft(event.currentTarget.value)}
                  />
                </label>
                <Button
                  type="submit"
                  size="xs"
                  variant="secondary"
                  disabled={pending}
                  aria-label={gt`Save morning reserve`}
                >
                  <T>Save</T>
                </Button>
                <Button
                  size="xs"
                  variant="ghost-muted"
                  disabled={pending}
                  aria-label={gt`Turn off morning reserve`}
                  onClick={() => {
                    setWakeUpDraft("");
                    void send("morning off");
                  }}
                >
                  <T>Off</T>
                </Button>
              </form>

              <div className="flex flex-wrap items-end gap-2">
                <label className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="text-muted-foreground">
                    <T>Deadline</T> ·{" "}
                    {goal.deadline === null
                      ? gt`No deadline`
                      : new Date(goal.deadline).toLocaleString()}
                  </span>
                  <Input
                    size="compact"
                    font="mono"
                    type="datetime-local"
                    aria-label={gt`Deadline`}
                    value={deadlineDraft}
                    onChange={(event) => setDeadlineDraft(event.currentTarget.value)}
                  />
                </label>
                <Button size="xs" variant="secondary" disabled={pending} onClick={submitDeadline}>
                  <T>Save</T>
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  disabled={pending}
                  onClick={() => void send("until +4h")}
                >
                  +4h
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  disabled={pending}
                  onClick={() => void send("until +8h")}
                >
                  +8h
                </Button>
                <Button
                  size="xs"
                  variant="ghost-muted"
                  disabled={pending}
                  onClick={() => {
                    setDeadlineDraft("");
                    void send("until none");
                  }}
                >
                  <T>Clear</T>
                </Button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="universal-goal-credit-retry"
                  className="text-muted-foreground select-none"
                >
                  <T>Credit retry</T> · {goal.allowCredits ? gt`allowed` : gt`off`}
                </label>
                <Switch
                  id="universal-goal-credit-retry"
                  size="sm"
                  disabled={pending}
                  checked={goal.allowCredits}
                  onCheckedChange={(checked) => void send(checked ? "credits on" : "credits off")}
                />
              </div>

              <p className="text-muted-foreground">
                <T>
                  Pause and cancel prevent new turns. Use Stop to interrupt work in progress. No
                  deadline keeps pacing continuous.
                </T>
              </p>
              {error ? (
                <p role="alert" className="text-destructive">
                  {error}
                </p>
              ) : null}
            </ComposerBanner.Body>
          </CollapsiblePanel>
        </ComposerBanner.Root>
      </Collapsible>
    </div>
  );
}
