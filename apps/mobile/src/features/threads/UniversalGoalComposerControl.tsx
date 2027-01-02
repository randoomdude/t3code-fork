import {
  DEFAULT_UNIVERSAL_GOAL_MORNING_RESERVE,
  DEFAULT_UNIVERSAL_GOAL_WAKE_UP_TIME,
  UNIVERSAL_GOAL_AUTO_MODELS,
  UNIVERSAL_GOAL_MODEL_ALIASES,
  UNIVERSAL_GOAL_STRATEGIES,
  effectiveUniversalGoalMaxTurns,
  formatUniversalGoalComposerBadge,
  formatUniversalGoalModelsSummary,
  formatUniversalGoalMorningControl,
  formatUniversalGoalMorningSummary,
  isAutoUniversalGoalModels,
  normalizeUniversalGoalClockTime,
  parseUniversalGoalMorningReserve,
  parseUniversalGoalReserveInput,
  toggleUniversalGoalModel,
  type UniversalGoalComposerDraft,
} from "@t3tools/client-runtime/state/universal-goal";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { UniversalGoal } from "@t3tools/contracts/orchestrationV2";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { TextInput, View } from "react-native";

import { ComposerInlineControl } from "../../components/ComposerToolbar";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { ListSection } from "../../components/ui/ListSection";
import { Sheet } from "../../components/ui/Sheet";
import { SheetScrollView } from "../../components/ui/SheetScrollView";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  clearUniversalGoalComposerDraft,
  updateUniversalGoalComposerDraft,
  useUniversalGoalComposerDraft,
} from "../../state/use-composer-drafts";

const WAKE_TIME_PRESETS = ["07:00", "08:00", "09:00"] as const;
const MORNING_RESERVE_PRESETS = [30, 50, 70] as const;

export interface UniversalGoalComposerControlProps {
  readonly draftKey: string;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly goal: UniversalGoal | null;
  readonly size: "large" | "regular";
  readonly compact: boolean;
  readonly disabled: boolean;
  readonly hasAttachments: boolean;
}

function formatReserveDraft(draft: UniversalGoalComposerDraft): string {
  if (draft.weeklyReserve === null || draft.sessionReserve === null) return "default";
  return `${draft.weeklyReserve} ${draft.sessionReserve}`;
}

export function UniversalGoalComposerControl(props: UniversalGoalComposerControlProps) {
  const { draftKey, environmentId, threadId, goal, size, compact, disabled, hasAttachments } =
    props;
  const gt = useGT();
  const draft = useUniversalGoalComposerDraft(draftKey);
  const [sheetOpen, setSheetOpen] = useState(false);

  const badge = formatUniversalGoalComposerBadge(draft);
  const morningSummary = goal ? formatUniversalGoalMorningSummary(goal) : null;
  const isSelected = goal !== null || draft.enabled;

  const activeStatusLabel =
    goal === null
      ? null
      : goal.status === "active"
        ? gt`Goal`
        : goal.status === "paused"
          ? gt`Paused`
          : gt`Complete`;

  const triggerLabel =
    goal !== null
      ? morningSummary
        ? `${activeStatusLabel} · ${morningSummary}`
        : (activeStatusLabel ?? gt`Goal`)
      : (badge ?? gt`Goal`);

  const accessibilityLabel =
    goal !== null
      ? gt`Universal goal, ${{ status: goal.status }}`
      : draft.enabled
        ? badge
          ? gt`Universal goal armed, ${{ badge }}`
          : gt`Universal goal armed`
        : gt`Universal goal`;

  return (
    <View className="shrink-0">
      <ComposerInlineControl
        size={size}
        icon="target"
        label={triggerLabel}
        accessibilityLabel={accessibilityLabel}
        iconOnly={compact}
        showChevron={false}
        selected={isSelected}
        emphasized={isSelected}
        disabled={disabled}
        onPress={() => setSheetOpen(true)}
      />
      {sheetOpen ? (
        <Sheet title={gt`Universal goal`} onClose={() => setSheetOpen(false)}>
          {goal !== null ? (
            <ActiveGoalSheetBody
              goal={goal}
              environmentId={environmentId}
              threadId={threadId}
              disabled={disabled}
              onClose={() => setSheetOpen(false)}
            />
          ) : (
            <PreRunGoalSheetBody
              draftKey={draftKey}
              draft={draft}
              hasAttachments={hasAttachments}
            />
          )}
        </Sheet>
      ) : null}
    </View>
  );
}

function PreRunGoalSheetBody(props: {
  readonly draftKey: string;
  readonly draft: UniversalGoalComposerDraft;
  readonly hasAttachments: boolean;
}) {
  const { draftKey, draft, hasAttachments } = props;
  const gt = useGT();
  const [wakeInput, setWakeInput] = useState(draft.wakeUpTime ?? "");
  const [morningReserveInput, setMorningReserveInput] = useState(
    draft.morningReserve === null ? "" : String(draft.morningReserve),
  );
  const [reserveInput, setReserveInput] = useState(() => formatReserveDraft(draft));
  const [maxTurnsInput, setMaxTurnsInput] = useState(() => String(draft.maxTurns));
  const [morningError, setMorningError] = useState("");
  const [reserveError, setReserveError] = useState("");
  const [maxTurnsError, setMaxTurnsError] = useState("");

  const patchDraft = (patch: Partial<UniversalGoalComposerDraft>) => {
    updateUniversalGoalComposerDraft(draftKey, (current) => ({
      ...current,
      enabled: true,
      ...patch,
    }));
  };

  const handleWakeChange = (value: string) => {
    setWakeInput(value);
    const trimmed = value.trim();
    if (!trimmed) {
      setMorningError("");
      patchDraft({ wakeUpTime: null, morningReserve: null });
      return;
    }
    const normalized = normalizeUniversalGoalClockTime(trimmed);
    if (!normalized) {
      setMorningError(gt`Enter wake-up time as HH:MM.`);
      return;
    }
    setMorningError("");
    patchDraft({
      wakeUpTime: normalized,
      morningReserve: draft.morningReserve ?? DEFAULT_UNIVERSAL_GOAL_MORNING_RESERVE,
    });
  };

  const handleMorningReserveChange = (value: string) => {
    setMorningReserveInput(value);
    const trimmed = value.trim();
    if (!trimmed) {
      setMorningError("");
      patchDraft({ morningReserve: null });
      return;
    }
    const parsed = parseUniversalGoalMorningReserve(trimmed);
    if (parsed === null) {
      setMorningError(gt`Enter a reserve percentage from 0 to 100.`);
      return;
    }
    setMorningError("");
    const wake = draft.wakeUpTime ?? DEFAULT_UNIVERSAL_GOAL_WAKE_UP_TIME;
    if (!wakeInput.trim()) setWakeInput(wake);
    patchDraft({ wakeUpTime: wake, morningReserve: parsed });
  };

  const handleReserveChange = (value: string) => {
    setReserveInput(value);
    const parsed = parseUniversalGoalReserveInput(value);
    if (!parsed) {
      setReserveError(gt`Enter default or two percentages like 30 50.`);
      return;
    }
    setReserveError("");
    patchDraft({ weeklyReserve: parsed.weekly, sessionReserve: parsed.session });
  };

  const handleMaxTurnsChange = (value: string) => {
    setMaxTurnsInput(value);
    const trimmed = value.trim();
    const parsed = Number(trimmed);
    if (!trimmed || !Number.isInteger(parsed) || parsed < 1 || parsed > 200) {
      setMaxTurnsError(gt`Enter a number from 1 to 200.`);
      return;
    }
    setMaxTurnsError("");
    patchDraft({ maxTurns: parsed });
  };

  const handleReset = () => {
    clearUniversalGoalComposerDraft(draftKey);
    setWakeInput("");
    setMorningReserveInput("");
    setReserveInput("default");
    setMaxTurnsInput("40");
    setMorningError("");
    setReserveError("");
    setMaxTurnsError("");
  };

  const autoSelected = isAutoUniversalGoalModels(draft.models);

  return (
    <SheetScrollView
      contentContainerStyle={{
        paddingHorizontal: 20,
        paddingTop: 12,
        gap: 20,
      }}
    >
      <ListSection
        problem={
          hasAttachments ? gt`Remove attachments before starting a Universal goal.` : undefined
        }
        separated
      >
        <ListActionRow
          icon={draft.enabled ? "checkmark.circle.fill" : "circle"}
          label={gt`Run next message as goal`}
          onPress={() =>
            updateUniversalGoalComposerDraft(draftKey, (current) => ({
              ...current,
              enabled: !current.enabled,
            }))
          }
        />
        <ListActionRow
          icon={draft.startPaused ? "pause.fill" : "play"}
          label={gt`Start paused`}
          onPress={() => patchDraft({ startPaused: !draft.startPaused })}
        />
      </ListSection>

      <ListSection title={gt`Strategy`}>
        <View className="flex-row flex-wrap gap-2 px-4 py-3">
          {UNIVERSAL_GOAL_STRATEGIES.map((strategy) => (
            <Button
              key={strategy}
              size="compact"
              tone={draft.strategy === strategy ? "primary" : "secondary"}
              label={strategy}
              onPress={() => patchDraft({ strategy })}
            />
          ))}
        </View>
      </ListSection>

      <ListSection title={gt`Models`}>
        <View className="flex-row flex-wrap gap-2 px-4 py-3">
          <Button
            size="compact"
            tone={autoSelected ? "primary" : "secondary"}
            label={gt`Auto`}
            onPress={() =>
              patchDraft({
                models: autoSelected ? ["current"] : [...UNIVERSAL_GOAL_AUTO_MODELS],
              })
            }
          />
          {UNIVERSAL_GOAL_MODEL_ALIASES.map((alias) => {
            const selected = draft.models.includes(alias);
            return (
              <Button
                key={alias}
                size="compact"
                tone={selected ? "primary" : "secondary"}
                label={alias}
                onPress={() =>
                  patchDraft({
                    models: toggleUniversalGoalModel(draft.models, alias),
                  })
                }
              />
            );
          })}
        </View>
      </ListSection>

      <ListSection title={gt`Morning reserve`} problem={morningError || undefined}>
        <View className="gap-3 px-4 py-3">
          <View className="gap-2">
            <Text className="text-xs font-t3-medium text-foreground-muted">{gt`Wake-up time`}</Text>
            <TextInput
              value={wakeInput}
              onChangeText={handleWakeChange}
              placeholder="08:00"
              keyboardType="numbers-and-punctuation"
              accessibilityLabel={gt`Wake-up time`}
              className="rounded-lg border border-border px-3 py-2 text-foreground"
            />
            <View className="flex-row flex-wrap gap-2">
              {WAKE_TIME_PRESETS.map((preset) => (
                <Button
                  key={preset}
                  size="compact"
                  tone={draft.wakeUpTime === preset ? "primary" : "secondary"}
                  label={preset}
                  onPress={() => {
                    setWakeInput(preset);
                    setMorningError("");
                    patchDraft({
                      wakeUpTime: preset,
                      morningReserve:
                        draft.morningReserve ?? DEFAULT_UNIVERSAL_GOAL_MORNING_RESERVE,
                    });
                  }}
                />
              ))}
              <Button
                size="compact"
                tone={draft.wakeUpTime === null ? "primary" : "secondary"}
                label={gt`Off`}
                onPress={() => {
                  setWakeInput("");
                  setMorningReserveInput("");
                  setMorningError("");
                  patchDraft({ wakeUpTime: null, morningReserve: null });
                }}
              />
            </View>
          </View>
          <View className="gap-2">
            <Text className="text-xs font-t3-medium text-foreground-muted">{gt`Morning reserve %`}</Text>
            <TextInput
              value={morningReserveInput}
              onChangeText={handleMorningReserveChange}
              placeholder={String(DEFAULT_UNIVERSAL_GOAL_MORNING_RESERVE)}
              keyboardType="decimal-pad"
              accessibilityLabel={gt`Morning reserve %`}
              className="rounded-lg border border-border px-3 py-2 text-foreground"
            />
            <View className="flex-row flex-wrap gap-2">
              {MORNING_RESERVE_PRESETS.map((preset) => (
                <Button
                  key={preset}
                  size="compact"
                  tone={draft.morningReserve === preset ? "primary" : "secondary"}
                  label={`${preset}%`}
                  onPress={() => {
                    const wake = draft.wakeUpTime ?? DEFAULT_UNIVERSAL_GOAL_WAKE_UP_TIME;
                    setMorningReserveInput(String(preset));
                    if (!wakeInput.trim()) setWakeInput(wake);
                    setMorningError("");
                    patchDraft({ wakeUpTime: wake, morningReserve: preset });
                  }}
                />
              ))}
            </View>
          </View>
        </View>
      </ListSection>

      <ListSection title={gt`Weekly / session reserve`} problem={reserveError || undefined}>
        <View className="gap-2 px-4 py-3">
          <TextInput
            value={reserveInput}
            onChangeText={handleReserveChange}
            placeholder="default"
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel={gt`Weekly / session reserve`}
            className="rounded-lg border border-border px-3 py-2 text-foreground"
          />
          <Text className="text-xs text-foreground-muted">
            {gt`Enter default or two percentages like 30 50.`}
          </Text>
        </View>
      </ListSection>

      <ListSection title={gt`Deadline`} separated>
        <Text className="px-4 py-3 text-sm text-foreground-muted">
          {draft.deadline || gt`No deadline`}
        </Text>
        <ListActionRow icon="clock" label="+4h" onPress={() => patchDraft({ deadline: "+4h" })} />
        <ListActionRow icon="clock" label="+8h" onPress={() => patchDraft({ deadline: "+8h" })} />
        {draft.deadline ? (
          <ListActionRow
            icon="xmark.circle"
            label={gt`Clear`}
            onPress={() => patchDraft({ deadline: "" })}
          />
        ) : null}
      </ListSection>

      <ListSection title={gt`Max turns`} problem={maxTurnsError || undefined}>
        <View className="px-4 py-3">
          <TextInput
            value={maxTurnsInput}
            onChangeText={handleMaxTurnsChange}
            placeholder="40"
            keyboardType="number-pad"
            accessibilityLabel={gt`Max turns`}
            className="rounded-lg border border-border px-3 py-2 text-foreground"
          />
        </View>
      </ListSection>

      <ListSection title={gt`Done when`}>
        <View className="px-4 py-3">
          <TextInput
            value={draft.criteria}
            onChangeText={(criteria) => patchDraft({ criteria })}
            placeholder={gt`Optional completion criteria`}
            accessibilityLabel={gt`Done when`}
            className="rounded-lg border border-border px-3 py-2 text-foreground"
          />
        </View>
      </ListSection>

      <ListSection separated>
        <ListActionRow
          icon={draft.allowCredits ? "checkmark.circle.fill" : "circle"}
          label={`${gt`Credit retry`} · ${draft.allowCredits ? gt`allowed` : gt`off`}`}
          onPress={() => patchDraft({ allowCredits: !draft.allowCredits })}
        />
        <ListActionRow
          icon="arrow.uturn.backward"
          label={gt`Reset`}
          tone="danger"
          onPress={handleReset}
        />
      </ListSection>
    </SheetScrollView>
  );
}

function ActiveGoalSheetBody(props: {
  readonly goal: UniversalGoal;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly disabled: boolean;
  readonly onClose: () => void;
}) {
  const { goal, environmentId, threadId, disabled, onClose } = props;
  const gt = useGT();
  const update = useAtomCommand(threadEnvironment.updateMetadata);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [wakeInput, setWakeInput] = useState(goal.wakeUpTime ?? "");
  const [morningReserveInput, setMorningReserveInput] = useState(
    goal.morningReserve == null ? "" : String(goal.morningReserve),
  );
  const [morningError, setMorningError] = useState("");

  const active = goal.status === "active";
  const maxTurns = effectiveUniversalGoalMaxTurns(goal);
  const modelSummary = formatUniversalGoalModelsSummary(goal);
  const morningSummary = formatUniversalGoalMorningSummary(goal);
  const autoSelected = isAutoUniversalGoalModels(goal.models);
  const controlsDisabled = disabled || pending;

  async function change(universalGoalControl: string) {
    setPending(true);
    setError("");
    const result = await update({
      environmentId,
      input: { threadId, universalGoalControl },
    });
    setPending(false);
    if (result._tag === "Failure") setError(gt`Could not update goal`);
  }

  function saveMorningReserve() {
    const wakeTrimmed = wakeInput.trim();
    const normalizedWake = wakeTrimmed ? normalizeUniversalGoalClockTime(wakeTrimmed) : null;
    if (wakeTrimmed && !normalizedWake) {
      setMorningError(gt`Enter wake-up time as HH:MM.`);
      return;
    }
    const reserveTrimmed = morningReserveInput.trim();
    const parsedReserve = reserveTrimmed ? parseUniversalGoalMorningReserve(reserveTrimmed) : null;
    if (reserveTrimmed && parsedReserve === null) {
      setMorningError(gt`Enter a reserve percentage from 0 to 100.`);
      return;
    }
    const effectiveWake =
      normalizedWake ?? (parsedReserve !== null ? DEFAULT_UNIVERSAL_GOAL_WAKE_UP_TIME : null);
    const control = formatUniversalGoalMorningControl(effectiveWake, parsedReserve);
    if (!control) {
      setMorningError(gt`Enter wake-up time as HH:MM and reserve from 0 to 100.`);
      return;
    }
    setMorningError("");
    void change(control);
  }

  return (
    <SheetScrollView
      contentContainerStyle={{
        paddingHorizontal: 20,
        paddingTop: 12,
        gap: 20,
      }}
    >
      <ListSection problem={error || undefined}>
        <View className="gap-1 px-4 py-3">
          <Text className="text-xs font-t3-medium text-foreground">
            {goal.status} · {goal.strategy} · {goal.turns}/{maxTurns}
            {morningSummary ? ` · ${morningSummary}` : ""}
          </Text>
          <Text className="text-xs text-foreground-muted">{modelSummary}</Text>
          <Text className="text-sm text-foreground">{goal.objective}</Text>
        </View>
      </ListSection>

      <ListSection title={gt`Strategy`}>
        <View className="flex-row flex-wrap gap-2 px-4 py-3">
          {UNIVERSAL_GOAL_STRATEGIES.map((strategy) => (
            <Button
              key={strategy}
              size="compact"
              tone={goal.strategy === strategy ? "primary" : "secondary"}
              label={strategy}
              disabled={controlsDisabled}
              onPress={() => void change(`strategy ${strategy}`)}
            />
          ))}
        </View>
      </ListSection>

      <ListSection title={gt`Models`}>
        <View className="flex-row flex-wrap gap-2 px-4 py-3">
          <Button
            size="compact"
            tone={autoSelected ? "primary" : "secondary"}
            label={gt`Auto`}
            disabled={controlsDisabled}
            onPress={() =>
              void change(
                `models ${(autoSelected ? ["current"] : UNIVERSAL_GOAL_AUTO_MODELS).join(" ")}`,
              )
            }
          />
          {UNIVERSAL_GOAL_MODEL_ALIASES.map((alias) => {
            const selected = goal.models.includes(alias);
            return (
              <Button
                key={alias}
                size="compact"
                tone={selected ? "primary" : "secondary"}
                label={alias}
                disabled={controlsDisabled}
                onPress={() => {
                  const nextModels = toggleUniversalGoalModel(goal.models, alias);
                  void change(`models ${nextModels.join(" ")}`);
                }}
              />
            );
          })}
        </View>
      </ListSection>

      <ListSection title={gt`Morning reserve`} problem={morningError || undefined}>
        <View className="gap-3 px-4 py-3">
          <View className="gap-2">
            <Text className="text-xs font-t3-medium text-foreground-muted">{gt`Wake-up time`}</Text>
            <TextInput
              value={wakeInput}
              onChangeText={setWakeInput}
              placeholder="08:00"
              keyboardType="numbers-and-punctuation"
              accessibilityLabel={gt`Wake-up time`}
              className="rounded-lg border border-border px-3 py-2 text-foreground"
            />
            <View className="flex-row flex-wrap gap-2">
              {WAKE_TIME_PRESETS.map((preset) => (
                <Button
                  key={preset}
                  size="compact"
                  tone={wakeInput.trim() === preset ? "primary" : "secondary"}
                  label={preset}
                  disabled={controlsDisabled}
                  onPress={() => {
                    setWakeInput(preset);
                    setMorningError("");
                  }}
                />
              ))}
            </View>
          </View>
          <View className="gap-2">
            <Text className="text-xs font-t3-medium text-foreground-muted">{gt`Morning reserve %`}</Text>
            <TextInput
              value={morningReserveInput}
              onChangeText={setMorningReserveInput}
              placeholder={String(DEFAULT_UNIVERSAL_GOAL_MORNING_RESERVE)}
              keyboardType="decimal-pad"
              accessibilityLabel={gt`Morning reserve %`}
              className="rounded-lg border border-border px-3 py-2 text-foreground"
            />
            <View className="flex-row flex-wrap gap-2">
              {MORNING_RESERVE_PRESETS.map((preset) => (
                <Button
                  key={preset}
                  size="compact"
                  tone={morningReserveInput.trim() === String(preset) ? "primary" : "secondary"}
                  label={`${preset}%`}
                  disabled={controlsDisabled}
                  onPress={() => {
                    setMorningReserveInput(String(preset));
                    if (!wakeInput.trim()) setWakeInput(DEFAULT_UNIVERSAL_GOAL_WAKE_UP_TIME);
                    setMorningError("");
                  }}
                />
              ))}
            </View>
          </View>
          <View className="flex-row flex-wrap gap-2">
            <Button
              size="compact"
              tone="primary"
              label={gt`Save`}
              disabled={controlsDisabled}
              onPress={saveMorningReserve}
            />
            <Button
              size="compact"
              tone="secondary"
              label={gt`Clear`}
              disabled={controlsDisabled}
              onPress={() => {
                setWakeInput("");
                setMorningReserveInput("");
                setMorningError("");
                void change("morning off");
              }}
            />
          </View>
        </View>
      </ListSection>

      <ListSection title={gt`Deadline`} separated>
        <Text className="px-4 py-3 text-sm text-foreground-muted">
          {goal.deadline === null ? gt`No deadline` : new Date(goal.deadline).toLocaleString()}
        </Text>
        <ListActionRow
          icon="clock"
          label="+4h"
          disabled={controlsDisabled}
          onPress={() => void change("until +4h")}
        />
        <ListActionRow
          icon="clock"
          label="+8h"
          disabled={controlsDisabled}
          onPress={() => void change("until +8h")}
        />
        {goal.deadline !== null ? (
          <ListActionRow
            icon="xmark.circle"
            label={gt`Clear`}
            disabled={controlsDisabled}
            onPress={() => void change("until none")}
          />
        ) : null}
      </ListSection>

      <ListSection separated>
        <ListActionRow
          icon={active ? "pause" : "play"}
          label={active ? gt`Pause` : gt`Resume`}
          disabled={controlsDisabled}
          onPress={() => void change(active ? "pause" : "resume")}
        />
        <ListActionRow
          icon={goal.allowCredits ? "checkmark.circle.fill" : "circle"}
          label={`${gt`Credit retry`} · ${goal.allowCredits ? gt`allowed` : gt`off`}`}
          disabled={controlsDisabled}
          onPress={() => void change(goal.allowCredits ? "credits off" : "credits on")}
        />
        <ListActionRow
          icon="trash"
          label={gt`Cancel goal`}
          tone="danger"
          disabled={controlsDisabled}
          onPress={() => {
            onClose();
            void change("cancel");
          }}
        />
      </ListSection>
    </SheetScrollView>
  );
}
