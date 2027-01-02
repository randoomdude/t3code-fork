import {
  DEFAULT_UNIVERSAL_GOAL_MORNING_RESERVE,
  DEFAULT_UNIVERSAL_GOAL_WAKE_UP_TIME,
  UNIVERSAL_GOAL_AUTO_MODELS,
  UNIVERSAL_GOAL_MODEL_ALIASES,
  UNIVERSAL_GOAL_STRATEGIES,
  createDefaultUniversalGoalComposerDraft,
  effectiveUniversalGoalMaxTurns,
  formatUniversalGoalComposerBadge,
  formatUniversalGoalDeadlineInput,
  formatUniversalGoalMorningControl,
  isAutoUniversalGoalModels,
  normalizeUniversalGoalClockTime,
  parseUniversalGoalMorningReserve,
  parseUniversalGoalReserveInput,
  toggleUniversalGoalModel,
  type UniversalGoalComposerDraft,
} from "@t3tools/client-runtime/state/universal-goal";
import type { UniversalGoal, UniversalGoalStrategy } from "@t3tools/contracts/orchestrationV2";
import { T, Var, useGT } from "gt-react";
import { PauseIcon, PlayIcon, RotateCcwIcon, TargetIcon, XIcon } from "lucide-react";
import { useId, useState } from "react";

import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { ComposerControl, ComposerControlIcon, type ComposerControlSize } from "./ComposerControl";
import { composerFloatingLayerProps, useComposerMenuProps } from "./composerEventScope";
import { useComposerMenuState } from "./useComposerMenuState";
import {
  clearUniversalGoalComposerDraft,
  updateUniversalGoalComposerDraft,
  useUniversalGoalComposerDraft,
} from "./universalGoalDraftStore";

const WAKE_UP_PRESETS = ["07:00", "08:00", "09:00"] as const;
const MORNING_RESERVE_PRESETS = [30, 50, 70] as const;

function isDraftModified(draft: UniversalGoalComposerDraft): boolean {
  const defaults = createDefaultUniversalGoalComposerDraft();
  return (
    draft.enabled ||
    draft.startPaused ||
    draft.strategy !== defaults.strategy ||
    draft.models.length !== defaults.models.length ||
    draft.models.some((entry, index) => entry !== defaults.models[index]) ||
    draft.wakeUpTime !== null ||
    draft.morningReserve !== null ||
    draft.weeklyReserve !== null ||
    draft.sessionReserve !== null ||
    draft.deadline.trim().length > 0 ||
    draft.maxTurns !== defaults.maxTurns ||
    draft.allowCredits ||
    draft.criteria.trim().length > 0
  );
}

function formatReserveDraftValue(weekly: number | null, session: number | null): string {
  return weekly === null ? "default" : `${weekly} ${session ?? 0}`;
}

function PreRunGoalPanel({
  draftKey,
  draft,
  hasAttachments,
  multipleModelsActive,
}: {
  readonly draftKey: string;
  readonly draft: UniversalGoalComposerDraft;
  readonly hasAttachments: boolean;
  readonly multipleModelsActive: boolean;
}) {
  const gt = useGT();
  const enableSwitchId = useId();
  const startPausedSwitchId = useId();
  const creditsSwitchId = useId();

  const [customModelsText, setCustomModelsText] = useState(() => draft.models.join(" "));
  const [morningReserveText, setMorningReserveText] = useState(() =>
    draft.morningReserve === null ? "" : String(draft.morningReserve),
  );
  const [morningError, setMorningError] = useState("");
  const [reserveText, setReserveText] = useState(() =>
    formatReserveDraftValue(draft.weeklyReserve, draft.sessionReserve),
  );
  const [reserveError, setReserveError] = useState("");
  const [maxTurnsText, setMaxTurnsText] = useState(() => String(draft.maxTurns));
  const [maxTurnsError, setMaxTurnsError] = useState("");

  const modified = isDraftModified(draft);
  const autoSelected = isAutoUniversalGoalModels(draft.models);
  const effectiveMorningReserve = draft.morningReserve ?? DEFAULT_UNIVERSAL_GOAL_MORNING_RESERVE;
  const relativeDeadline = draft.deadline.startsWith("+") ? draft.deadline : null;

  function patchDraft(patch: Partial<UniversalGoalComposerDraft>) {
    updateUniversalGoalComposerDraft(draftKey, (current) => ({
      ...current,
      ...patch,
      enabled: true,
    }));
  }

  function handleReset() {
    clearUniversalGoalComposerDraft(draftKey);
    const defaults = createDefaultUniversalGoalComposerDraft();
    setCustomModelsText(defaults.models.join(" "));
    setMorningReserveText("");
    setMorningError("");
    setReserveText("default");
    setReserveError("");
    setMaxTurnsText(String(defaults.maxTurns));
    setMaxTurnsError("");
  }

  return (
    <div className="max-h-[calc(var(--available-height)-1.25rem)] space-y-3 overflow-y-auto overscroll-contain px-1 py-1 text-xs">
      <div className="flex items-center justify-between gap-2">
        <PopoverTitle>
          <T>Universal goal</T>
        </PopoverTitle>
        {modified ? (
          <Button size="xs" variant="ghost-muted" onClick={handleReset}>
            <RotateCcwIcon className="size-3" />
            <T>Reset</T>
          </Button>
        ) : null}
      </div>

      <div className="flex items-center justify-between gap-2">
        <label htmlFor={enableSwitchId} className="font-medium text-foreground select-none">
          <T>Run next message as goal</T>
        </label>
        <Switch
          id={enableSwitchId}
          size="sm"
          aria-label={gt`Run next message as goal`}
          checked={draft.enabled}
          onCheckedChange={(checked) =>
            updateUniversalGoalComposerDraft(draftKey, (current) => ({
              ...current,
              enabled: checked,
            }))
          }
        />
      </div>

      {multipleModelsActive ? (
        <p className="rounded-md bg-warning/10 px-2 py-1.5 text-warning-foreground">
          <T>Universal Goals apply to single-model runs.</T>
        </p>
      ) : null}

      {hasAttachments && draft.enabled ? (
        <p className="rounded-md bg-warning/10 px-2 py-1.5 text-warning-foreground">
          <T>Remove attachments before starting a Universal Goal.</T>
        </p>
      ) : null}

      <div className="flex items-center justify-between gap-2">
        <label htmlFor={startPausedSwitchId} className="text-muted-foreground select-none">
          <T>Start paused</T>
        </label>
        <Switch
          id={startPausedSwitchId}
          size="sm"
          aria-label={gt`Start paused`}
          checked={draft.startPaused}
          onCheckedChange={(checked) => patchDraft({ startPaused: checked })}
        />
      </div>

      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground">
          <T>Strategy</T>
        </span>
        <div className="w-40">
          <Select
            value={draft.strategy}
            onValueChange={(next) => {
              if (typeof next === "string") {
                patchDraft({ strategy: next as UniversalGoalStrategy });
              }
            }}
          >
            <SelectTrigger size="compact" aria-label={gt`Usage strategy`}>
              <SelectValue />
            </SelectTrigger>
            <SelectPopup {...composerFloatingLayerProps}>
              {UNIVERSAL_GOAL_STRATEGIES.map((mode) => (
                <SelectItem key={mode} value={mode}>
                  {mode}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
      </div>

      <div className="space-y-1.5">
        <span className="block text-muted-foreground">
          <T>Models</T>
        </span>
        <div className="flex flex-wrap items-center gap-1">
          <Button
            size="xs-pill"
            variant={autoSelected ? "secondary" : "outline"}
            aria-pressed={autoSelected}
            onClick={() => {
              const nextModels = autoSelected ? ["current"] : [...UNIVERSAL_GOAL_AUTO_MODELS];
              setCustomModelsText(nextModels.join(" "));
              patchDraft({ models: nextModels });
            }}
          >
            <T>Auto</T>
          </Button>
          {UNIVERSAL_GOAL_MODEL_ALIASES.map((alias) => {
            const selected = draft.models.includes(alias);
            return (
              <Button
                key={alias}
                size="xs-pill"
                variant={selected ? "secondary" : "outline"}
                aria-pressed={selected}
                onClick={() => {
                  const nextModels = toggleUniversalGoalModel(draft.models, alias);
                  setCustomModelsText(nextModels.join(" "));
                  patchDraft({ models: nextModels });
                }}
              >
                {alias}
              </Button>
            );
          })}
        </div>
        <Input
          size="compact"
          font="mono"
          aria-label={gt`Custom models`}
          placeholder="provider/model"
          value={customModelsText}
          onChange={(event) => {
            const raw = event.currentTarget.value;
            setCustomModelsText(raw);
            const parsed = raw
              .split(/[\s,]+/)
              .map((entry) => entry.trim())
              .filter(Boolean);
            patchDraft({ models: parsed.length > 0 ? parsed : ["current"] });
          }}
        />
      </div>

      <div className="space-y-1.5">
        <span className="block text-muted-foreground">
          <T>Morning reserve & wake-up time</T>
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="w-28 shrink-0">
            <Input
              size="compact"
              font="mono"
              type="time"
              aria-label={gt`Wake-up time`}
              value={draft.wakeUpTime ?? ""}
              onChange={(event) => {
                const raw = event.currentTarget.value;
                if (!raw.trim()) {
                  setMorningError("");
                  setMorningReserveText("");
                  patchDraft({ wakeUpTime: null, morningReserve: null });
                  return;
                }
                const normalized = normalizeUniversalGoalClockTime(raw);
                if (!normalized) {
                  setMorningError(gt`Enter a valid wake-up time.`);
                  return;
                }
                const nextReserve = draft.morningReserve ?? DEFAULT_UNIVERSAL_GOAL_MORNING_RESERVE;
                setMorningError("");
                if (!morningReserveText.trim()) setMorningReserveText(String(nextReserve));
                patchDraft({ wakeUpTime: normalized, morningReserve: nextReserve });
              }}
            />
          </div>
          {WAKE_UP_PRESETS.map((preset) => {
            const activePreset = draft.wakeUpTime === preset;
            return (
              <Button
                key={preset}
                size="xs"
                variant={activePreset ? "secondary" : "outline"}
                aria-pressed={activePreset}
                onClick={() => {
                  const nextReserve =
                    draft.morningReserve ?? DEFAULT_UNIVERSAL_GOAL_MORNING_RESERVE;
                  setMorningError("");
                  setMorningReserveText(String(nextReserve));
                  patchDraft({ wakeUpTime: preset, morningReserve: nextReserve });
                }}
              >
                {preset}
              </Button>
            );
          })}
          <Button
            size="xs"
            variant={draft.wakeUpTime === null ? "secondary" : "ghost-muted"}
            aria-pressed={draft.wakeUpTime === null}
            onClick={() => {
              setMorningError("");
              setMorningReserveText("");
              patchDraft({ wakeUpTime: null, morningReserve: null });
            }}
          >
            <T>Off</T>
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="w-20 shrink-0">
            <Input
              size="compact"
              font="mono"
              type="number"
              min={0}
              max={100}
              aria-label={gt`Morning reserve %`}
              placeholder={String(DEFAULT_UNIVERSAL_GOAL_MORNING_RESERVE)}
              value={morningReserveText}
              onChange={(event) => {
                const raw = event.currentTarget.value;
                setMorningReserveText(raw);
                if (!raw.trim()) {
                  setMorningError("");
                  patchDraft({ morningReserve: null });
                  return;
                }
                const parsed = parseUniversalGoalMorningReserve(raw);
                if (parsed === null) {
                  setMorningError(gt`Enter a morning reserve between 0 and 100.`);
                  return;
                }
                setMorningError("");
                patchDraft({
                  wakeUpTime: draft.wakeUpTime ?? DEFAULT_UNIVERSAL_GOAL_WAKE_UP_TIME,
                  morningReserve: parsed,
                });
              }}
            />
          </div>
          {MORNING_RESERVE_PRESETS.map((pct) => {
            const activePct = draft.wakeUpTime !== null && effectiveMorningReserve === pct;
            return (
              <Button
                key={pct}
                size="xs"
                variant={activePct ? "secondary" : "outline"}
                aria-pressed={activePct}
                onClick={() => {
                  setMorningError("");
                  setMorningReserveText(String(pct));
                  patchDraft({
                    wakeUpTime: draft.wakeUpTime ?? DEFAULT_UNIVERSAL_GOAL_WAKE_UP_TIME,
                    morningReserve: pct,
                  });
                }}
              >
                {pct}%
              </Button>
            );
          })}
        </div>
        {morningError ? (
          <p role="alert" className="text-destructive">
            {morningError}
          </p>
        ) : null}
        {draft.wakeUpTime ? (
          <p className="text-muted-foreground">
            <T>
              If the session resets after <Var>{draft.wakeUpTime}</Var> server time, aim to keep{" "}
              <Var>{effectiveMorningReserve}</Var>% available. A manual session reserve takes
              priority.
            </T>
          </p>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="flex min-w-0 flex-col gap-1">
          <span className="text-muted-foreground">
            <T>Weekly / session %</T>
          </span>
          <Input
            size="compact"
            font="mono"
            aria-label={gt`Weekly / session %`}
            placeholder="30 50"
            value={reserveText}
            onChange={(event) => {
              const raw = event.currentTarget.value;
              setReserveText(raw);
              const parsed = parseUniversalGoalReserveInput(raw);
              if (parsed === null) {
                setReserveError(gt`Use "default" or two numbers from 0 to 100.`);
                return;
              }
              setReserveError("");
              patchDraft({ weeklyReserve: parsed.weekly, sessionReserve: parsed.session });
            }}
          />
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="text-muted-foreground">
            <T>Max turns</T>
          </span>
          <Input
            size="compact"
            font="mono"
            type="number"
            min={1}
            max={200}
            aria-label={gt`Max turns`}
            value={maxTurnsText}
            onChange={(event) => {
              const raw = event.currentTarget.value;
              setMaxTurnsText(raw);
              const trimmed = raw.trim();
              if (!trimmed) {
                setMaxTurnsError("");
                return;
              }
              const parsed = Number(trimmed);
              if (!Number.isInteger(parsed) || parsed < 1 || parsed > 200) {
                setMaxTurnsError(gt`Enter a whole number from 1 to 200.`);
                return;
              }
              setMaxTurnsError("");
              patchDraft({ maxTurns: parsed });
            }}
          />
        </label>
      </div>
      {reserveError ? (
        <p role="alert" className="text-destructive">
          {reserveError}
        </p>
      ) : null}
      {maxTurnsError ? (
        <p role="alert" className="text-destructive">
          {maxTurnsError}
        </p>
      ) : null}

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">
            <T>Deadline</T>
            {relativeDeadline ? ` · ${relativeDeadline}` : ""}
          </span>
          <div className="flex items-center gap-1">
            <Button
              size="xs"
              variant={draft.deadline === "+4h" ? "secondary" : "outline"}
              aria-pressed={draft.deadline === "+4h"}
              onClick={() => patchDraft({ deadline: "+4h" })}
            >
              +4h
            </Button>
            <Button
              size="xs"
              variant={draft.deadline === "+8h" ? "secondary" : "outline"}
              aria-pressed={draft.deadline === "+8h"}
              onClick={() => patchDraft({ deadline: "+8h" })}
            >
              +8h
            </Button>
            <Button
              size="xs"
              variant="ghost-muted"
              disabled={!draft.deadline}
              onClick={() => patchDraft({ deadline: "" })}
            >
              <T>Clear</T>
            </Button>
          </div>
        </div>
        <Input
          size="compact"
          font="mono"
          type="datetime-local"
          aria-label={gt`Deadline`}
          value={relativeDeadline ? "" : draft.deadline}
          onChange={(event) => patchDraft({ deadline: event.currentTarget.value })}
        />
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-muted-foreground">
          <T>Done when</T>
        </span>
        <Input
          size="compact"
          aria-label={gt`Done when`}
          placeholder={gt`Optional completion criteria`}
          value={draft.criteria}
          onChange={(event) => patchDraft({ criteria: event.currentTarget.value })}
        />
      </label>

      <div className="flex items-center justify-between gap-2">
        <label htmlFor={creditsSwitchId} className="text-muted-foreground select-none">
          <T>Credit retry</T>
        </label>
        <Switch
          id={creditsSwitchId}
          size="sm"
          aria-label={gt`Credit retry`}
          checked={draft.allowCredits}
          onCheckedChange={(checked) => patchDraft({ allowCredits: checked })}
        />
      </div>
    </div>
  );
}

function ExistingGoalPanel({
  goal,
  onChangeGoal,
}: {
  readonly goal: UniversalGoal;
  readonly onChangeGoal: (control: string) => Promise<string | null>;
}) {
  const gt = useGT();
  const creditsSwitchId = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [customModelsDraft, setCustomModelsDraft] = useState(() => goal.models.join(" "));
  const [wakeUpDraft, setWakeUpDraft] = useState(() => goal.wakeUpTime ?? "");
  const [morningReserveDraft, setMorningReserveDraft] = useState(() =>
    goal.morningReserve === null || goal.morningReserve === undefined
      ? String(DEFAULT_UNIVERSAL_GOAL_MORNING_RESERVE)
      : String(goal.morningReserve),
  );
  const [reserveDraft, setReserveDraft] = useState(() =>
    formatReserveDraftValue(goal.weeklyReserve, goal.sessionReserve),
  );
  const [maxTurnsDraft, setMaxTurnsDraft] = useState(() =>
    String(effectiveUniversalGoalMaxTurns(goal)),
  );
  const [deadlineDraft, setDeadlineDraft] = useState(() =>
    formatUniversalGoalDeadlineInput(goal.deadline),
  );

  const active = goal.status === "active";
  const autoSelected = isAutoUniversalGoalModels(goal.models);
  const statusVariant =
    goal.status === "active" ? "success" : goal.status === "paused" ? "warning" : "secondary";
  const statusLabel =
    goal.status === "active" ? gt`Active` : goal.status === "paused" ? gt`Paused` : gt`Complete`;

  async function send(control: string) {
    setPending(true);
    setError("");
    const failure = await onChangeGoal(control);
    setPending(false);
    if (failure !== null) {
      setError(failure);
    }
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

  return (
    <div className="max-h-[calc(var(--available-height)-1.25rem)] space-y-3 overflow-y-auto overscroll-contain px-1 py-1 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <PopoverTitle>
            <T>Universal goal</T>
          </PopoverTitle>
          <Badge size="sm" variant={statusVariant}>
            {statusLabel}
          </Badge>
        </div>
        <div className="flex items-center gap-1">
          <Button
            size="xs"
            variant="outline"
            disabled={pending}
            onClick={() => void send(active ? "pause" : "resume")}
          >
            {active ? <PauseIcon className="size-3" /> : <PlayIcon className="size-3" />}
            {active ? gt`Pause` : gt`Resume`}
          </Button>
          <Button
            size="xs"
            variant="ghost-destructive"
            disabled={pending}
            onClick={() => void send("cancel")}
          >
            <XIcon className="size-3" />
            <T>Cancel goal</T>
          </Button>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground">
          <T>Strategy</T>
        </span>
        <div className="w-40">
          <Select
            disabled={pending}
            value={goal.strategy}
            onValueChange={(next) => {
              if (typeof next === "string" && next !== goal.strategy) {
                void send(`strategy ${next}`);
              }
            }}
          >
            <SelectTrigger size="compact" aria-label={gt`Usage strategy`}>
              <SelectValue />
            </SelectTrigger>
            <SelectPopup {...composerFloatingLayerProps}>
              {UNIVERSAL_GOAL_STRATEGIES.map((mode) => (
                <SelectItem key={mode} value={mode}>
                  {mode}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
      </div>

      <div className="space-y-1.5">
        <span className="block text-muted-foreground">
          <T>Models</T>
        </span>
        <div className="flex flex-wrap items-center gap-1">
          <Button
            size="xs-pill"
            variant={autoSelected ? "secondary" : "outline"}
            disabled={pending}
            aria-pressed={autoSelected}
            onClick={() => {
              const nextModels = autoSelected ? ["current"] : [...UNIVERSAL_GOAL_AUTO_MODELS];
              setCustomModelsDraft(nextModels.join(" "));
              void send(`models ${nextModels.join(" ")}`);
            }}
          >
            <T>Auto</T>
          </Button>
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
          className="flex items-center gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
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

      <form
        className="space-y-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          submitMorning();
        }}
      >
        <span className="block text-muted-foreground">
          <T>Morning reserve & wake-up time</T>
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="w-28 shrink-0">
            <Input
              size="compact"
              font="mono"
              type="time"
              aria-label={gt`Wake-up time`}
              value={wakeUpDraft}
              onChange={(event) => setWakeUpDraft(event.currentTarget.value)}
            />
          </div>
          <div className="w-18 shrink-0">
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
          </div>
          <Button type="submit" size="xs" variant="secondary" disabled={pending}>
            <T>Save</T>
          </Button>
          <Button
            size="xs"
            variant="ghost-muted"
            disabled={pending}
            onClick={() => {
              setWakeUpDraft("");
              void send("morning off");
            }}
          >
            <T>Off</T>
          </Button>
        </div>
      </form>

      <div className="grid grid-cols-2 gap-2">
        <form
          className="flex items-end gap-1"
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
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
        </form>

        <form
          className="flex items-end gap-1"
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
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
              type="number"
              min={1}
              max={200}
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

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">
            <T>Deadline</T>
          </span>
          <div className="flex items-center gap-1">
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
        </div>
        <div className="flex items-center gap-1.5">
          <div className="min-w-0 flex-1">
            <Input
              size="compact"
              font="mono"
              type="datetime-local"
              aria-label={gt`Deadline`}
              value={deadlineDraft}
              onChange={(event) => setDeadlineDraft(event.currentTarget.value)}
            />
          </div>
          <Button size="xs" variant="secondary" disabled={pending} onClick={submitDeadline}>
            <T>Save</T>
          </Button>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2">
        <label htmlFor={creditsSwitchId} className="text-muted-foreground select-none">
          <T>Credit retry</T>
        </label>
        <Switch
          id={creditsSwitchId}
          size="sm"
          aria-label={gt`Credit retry`}
          disabled={pending}
          checked={goal.allowCredits}
          onCheckedChange={(checked) => void send(checked ? "credits on" : "credits off")}
        />
      </div>

      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function UniversalGoalComposerControl(props: {
  readonly draftKey: string;
  readonly goal: UniversalGoal | null;
  readonly onChangeGoal?: ((control: string) => Promise<string | null>) | undefined;
  readonly size: ComposerControlSize;
  readonly collapsed: boolean;
  readonly disabled?: boolean;
  readonly hasAttachments?: boolean;
  readonly multipleModelsActive?: boolean;
  readonly hidden?: boolean;
}) {
  const gt = useGT();
  const menuProps = useComposerMenuProps();
  const [open, setOpen] = useComposerMenuState(props.hidden);
  const draft = useUniversalGoalComposerDraft(props.draftKey);

  const isArmedOrActive = props.goal !== null || draft.enabled;
  const preRunBadge = props.goal === null ? formatUniversalGoalComposerBadge(draft) : null;
  const triggerLabel =
    props.goal !== null
      ? props.goal.status === "active"
        ? gt`Goal · Active`
        : props.goal.status === "paused"
          ? gt`Goal · Paused`
          : gt`Goal · Done`
      : draft.enabled
        ? preRunBadge
          ? gt`Goal · ${{ summary: preRunBadge }}`
          : gt`Goal`
        : null;
  const tooltipText = gt`Configure Universal Goal`;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={
                <ComposerControl
                  data-composer-goal-trigger="true"
                  size={props.size}
                  disabled={props.disabled}
                  aria-pressed={isArmedOrActive}
                  aria-label={tooltipText}
                />
              }
            />
          }
        >
          <ComposerControlIcon
            icon={TargetIcon}
            size={props.size}
            className={isArmedOrActive ? "text-primary" : undefined}
          />
          {!props.collapsed && triggerLabel ? (
            <span data-composer-control-label>{triggerLabel}</span>
          ) : null}
        </TooltipTrigger>
        <TooltipPopup side="top" describesTrigger={false}>
          {tooltipText}
        </TooltipPopup>
      </Tooltip>
      <PopoverPopup side="top" align="end" width="lg" padding="compact" {...menuProps}>
        {props.goal === null ? (
          <PreRunGoalPanel
            key={props.draftKey}
            draftKey={props.draftKey}
            draft={draft}
            hasAttachments={props.hasAttachments === true}
            multipleModelsActive={props.multipleModelsActive === true}
          />
        ) : props.onChangeGoal ? (
          <ExistingGoalPanel
            key={`${props.draftKey}:${props.goal.revision}`}
            goal={props.goal}
            onChangeGoal={props.onChangeGoal}
          />
        ) : null}
      </PopoverPopup>
    </Popover>
  );
}
