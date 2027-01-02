import {
  DEFAULT_UNIVERSAL_GOAL_MORNING_RESERVE,
  DEFAULT_UNIVERSAL_GOAL_WAKE_UP_TIME,
  UNIVERSAL_GOAL_MODEL_ALIASES,
  activeUniversalGoalCooldowns,
  effectiveUniversalGoalMaxTurns,
  formatUniversalGoalModelsSummary,
  formatUniversalGoalMorningControl,
  formatUniversalGoalMorningSummary,
  nextUniversalGoalStrategy,
  normalizeUniversalGoalClockTime,
  parseUniversalGoalMorningReserve,
  toggleUniversalGoalModel,
} from "@t3tools/client-runtime/state/universal-goal";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { UniversalGoal } from "@t3tools/contracts/orchestrationV2";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, TextInput, View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { ListSection } from "../../components/ui/ListSection";
import { Sheet } from "../../components/ui/Sheet";
import { SheetScrollView } from "../../components/ui/SheetScrollView";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";

const WAKE_TIME_PRESETS = ["07:00", "08:00", "09:00"] as const;
const MORNING_RESERVE_PRESETS = [30, 50, 70] as const;

export function UniversalGoalCard(props: {
  readonly goal: UniversalGoal;
  readonly threadId: ThreadId;
  readonly environmentId: EnvironmentId;
  readonly canOperate: boolean;
}) {
  const { goal, threadId, environmentId, canOperate } = props;
  const gt = useGT();
  const update = useAtomCommand(threadEnvironment.updateMetadata);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [objectiveDraft, setObjectiveDraft] = useState(goal.objective);
  const [criteriaDraft, setCriteriaDraft] = useState(goal.criteria);
  const [wakeUpDraft, setWakeUpDraft] = useState(goal.wakeUpTime ?? "");
  const [morningReserveDraft, setMorningReserveDraft] = useState(
    goal.morningReserve == null ? "" : String(goal.morningReserve),
  );
  const [morningError, setMorningError] = useState("");
  const [renderedAt] = useState(() => Date.now());
  const active = goal.status === "active";
  const maxTurns = effectiveUniversalGoalMaxTurns(goal);
  const nextStrategy = nextUniversalGoalStrategy(goal.strategy);
  const modelSummary = formatUniversalGoalModelsSummary(goal);
  const morningSummary = formatUniversalGoalMorningSummary(goal);
  const cooldowns = activeUniversalGoalCooldowns(goal.cooldowns, renderedAt);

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
    const wakeTrimmed = wakeUpDraft.trim();
    const normalizedWake = wakeTrimmed ? normalizeUniversalGoalClockTime(wakeTrimmed) : null;
    if (wakeTrimmed && !normalizedWake) {
      setMorningError(gt`Enter wake-up time as HH:MM.`);
      return;
    }
    const reserveTrimmed = morningReserveDraft.trim();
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
    <View className="mx-3 my-1.5 rounded-xl border border-border bg-surface px-3 py-2.5 gap-1.5">
      <View className="flex-row items-center justify-between gap-2">
        <Text numberOfLines={1} className="min-w-0 flex-1 text-xs font-t3-medium text-foreground">
          {gt`Universal goal`} · {goal.status} · {goal.strategy} · {goal.turns}/{maxTurns}
          {morningSummary ? ` · ${morningSummary}` : ""}
        </Text>
        <Text numberOfLines={1} className="text-xs text-foreground-muted">
          {modelSummary}
        </Text>
      </View>
      <Text numberOfLines={2} className="text-sm text-foreground">
        {error || `${goal.reason} · ${goal.objective}`}
      </Text>
      {goal.progress ? (
        <Text numberOfLines={1} className="text-xs text-foreground-muted">
          {gt`Progress`} · {goal.progress}
        </Text>
      ) : null}
      <View className="flex-row flex-wrap items-center gap-4">
        {cooldowns.length > 0 ? (
          <CardAction
            disabled={!canOperate || pending}
            label={gt`Retry now`}
            onPress={() => void change("retry")}
          />
        ) : null}
        <CardAction
          disabled={!canOperate || pending}
          label={active ? gt`Pause` : gt`Resume`}
          onPress={() => void change(active ? "pause" : "resume")}
        />
        <CardAction
          disabled={!canOperate || pending}
          label={`${goal.strategy} >`}
          onPress={() => void change(`strategy ${nextStrategy}`)}
        />
        <CardAction
          disabled={!canOperate}
          label={gt`Configure`}
          onPress={() => {
            setObjectiveDraft(goal.objective);
            setCriteriaDraft(goal.criteria);
            setWakeUpDraft(goal.wakeUpTime ?? "");
            setMorningReserveDraft(goal.morningReserve == null ? "" : String(goal.morningReserve));
            setMorningError("");
            setSheetOpen(true);
          }}
        />
        <CardAction
          disabled={!canOperate || pending}
          label={gt`Cancel goal`}
          onPress={() => void change("cancel")}
        />
      </View>
      {sheetOpen ? (
        <Sheet title={gt`Universal goal`} onClose={() => setSheetOpen(false)}>
          <SheetScrollView
            contentContainerStyle={{
              paddingHorizontal: 20,
              paddingTop: 12,
              gap: 20,
            }}
          >
            <ListSection title={gt`Objective`}>
              <View className="gap-2 px-4 py-3">
                <TextInput
                  multiline
                  value={objectiveDraft}
                  onChangeText={setObjectiveDraft}
                  className="min-h-20 rounded-lg border border-border px-3 py-2 text-foreground"
                />
                <Button
                  size="compact"
                  label={gt`Save`}
                  disabled={!canOperate || pending}
                  onPress={() => void change(`edit ${objectiveDraft}`)}
                />
              </View>
            </ListSection>
            <ListSection title={gt`Done when`}>
              <View className="gap-2 px-4 py-3">
                <TextInput
                  value={criteriaDraft}
                  onChangeText={setCriteriaDraft}
                  className="rounded-lg border border-border px-3 py-2 text-foreground"
                />
                <Button
                  size="compact"
                  label={gt`Save`}
                  disabled={!canOperate || pending}
                  onPress={() => void change(`criteria ${criteriaDraft}`)}
                />
              </View>
            </ListSection>
            <ListSection title={gt`Models`}>
              <View className="flex-row flex-wrap gap-2 px-4 py-3">
                {UNIVERSAL_GOAL_MODEL_ALIASES.map((alias) => {
                  const selected = goal.models.includes(alias);
                  return (
                    <Button
                      key={alias}
                      size="compact"
                      tone={selected ? "primary" : "secondary"}
                      label={alias}
                      disabled={!canOperate || pending}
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
                  <Text className="text-xs font-t3-medium text-foreground-muted">
                    {gt`Wake-up time`}
                  </Text>
                  <TextInput
                    value={wakeUpDraft}
                    onChangeText={setWakeUpDraft}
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
                        tone={wakeUpDraft.trim() === preset ? "primary" : "secondary"}
                        label={preset}
                        disabled={!canOperate || pending}
                        onPress={() => {
                          setWakeUpDraft(preset);
                          setMorningError("");
                        }}
                      />
                    ))}
                  </View>
                </View>
                <View className="gap-2">
                  <Text className="text-xs font-t3-medium text-foreground-muted">
                    {gt`Morning reserve %`}
                  </Text>
                  <TextInput
                    value={morningReserveDraft}
                    onChangeText={setMorningReserveDraft}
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
                        tone={
                          morningReserveDraft.trim() === String(preset) ? "primary" : "secondary"
                        }
                        label={`${preset}%`}
                        disabled={!canOperate || pending}
                        onPress={() => {
                          setMorningReserveDraft(String(preset));
                          if (!wakeUpDraft.trim()) {
                            setWakeUpDraft(DEFAULT_UNIVERSAL_GOAL_WAKE_UP_TIME);
                          }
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
                    disabled={!canOperate || pending}
                    onPress={saveMorningReserve}
                  />
                  <Button
                    size="compact"
                    tone="secondary"
                    label={gt`Clear`}
                    disabled={!canOperate || pending}
                    onPress={() => {
                      setWakeUpDraft("");
                      setMorningReserveDraft("");
                      setMorningError("");
                      void change("morning off");
                    }}
                  />
                </View>
              </View>
            </ListSection>
            <ListSection title={gt`Deadline`}>
              <Text className="px-4 pt-3 text-sm text-foreground-muted">
                {goal.deadline === null
                  ? gt`No deadline`
                  : new Date(goal.deadline).toLocaleString()}
              </Text>
              <ListActionRow
                icon="clock"
                label="+4h"
                disabled={!canOperate || pending}
                onPress={() => void change("until +4h")}
              />
              <ListActionRow
                icon="clock"
                label="+8h"
                disabled={!canOperate || pending}
                onPress={() => void change("until +8h")}
              />
              {goal.deadline !== null ? (
                <ListActionRow
                  icon="xmark.circle"
                  label={gt`Clear`}
                  disabled={!canOperate || pending}
                  onPress={() => void change("until none")}
                />
              ) : null}
            </ListSection>
            <ListSection>
              <ListActionRow
                icon="play"
                label={`${gt`Credit retry`} · ${goal.allowCredits ? gt`allowed` : gt`off`}`}
                disabled={!canOperate || pending}
                onPress={() => void change(goal.allowCredits ? "credits off" : "credits on")}
              />
              <ListActionRow
                icon="trash"
                label={gt`Cancel goal`}
                tone="danger"
                disabled={!canOperate || pending}
                onPress={() => {
                  setSheetOpen(false);
                  void change("cancel");
                }}
              />
            </ListSection>
          </SheetScrollView>
        </Sheet>
      ) : null}
    </View>
  );
}

function CardAction(props: {
  readonly label: string;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: props.disabled }}
      disabled={props.disabled}
      hitSlop={{ left: 6, right: 6 }}
      onPress={props.onPress}
      className="min-h-10 justify-center active:opacity-70"
    >
      <Text
        className={
          props.disabled
            ? "text-sm font-t3-medium text-foreground-muted"
            : "text-sm font-t3-medium text-primary"
        }
      >
        {props.label}
      </Text>
    </Pressable>
  );
}
