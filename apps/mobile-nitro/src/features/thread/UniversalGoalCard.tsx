import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import {
  activeUniversalGoalCooldowns,
  effectiveUniversalGoalMaxTurns,
  formatUniversalGoalModelsSummary,
  nextUniversalGoalStrategy,
} from "@t3tools/client-runtime/state/universal-goal";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { UniversalGoal } from "@t3tools/contracts/orchestrationV2";
import { msg } from "gt-i18n";
import { useState } from "react";
import { Text, View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { threadEnvironment } from "../../state/threads.ts";
import { Pressable } from "../../ui/Pressable.tsx";
import { colorWithAlpha, useTheme } from "../../ui/theme.ts";

export function UniversalGoalCard(props: {
  readonly goal: UniversalGoal;
  readonly threadId: ThreadId;
  readonly environmentId: EnvironmentId;
  readonly canOperate: boolean;
}) {
  const { goal, threadId, environmentId, canOperate } = props;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [renderedAt] = useState(() => Date.now());
  const theme = useTheme();
  const m = useMessages();
  const active = goal.status === "active";
  const maxTurns = effectiveUniversalGoalMaxTurns(goal);
  const nextStrategy = nextUniversalGoalStrategy(goal.strategy);
  const modelSummary = formatUniversalGoalModelsSummary(goal);
  const cooldowns = activeUniversalGoalCooldowns(goal.cooldowns, renderedAt);

  async function change(universalGoalControl: string) {
    setPending(true);
    setError("");
    const result = await runAtomCommand(appAtomRegistry, threadEnvironment.updateMetadata, {
      environmentId,
      input: { threadId, universalGoalControl },
    });
    setPending(false);
    if (result._tag === "Failure") setError(m(msg("Could not update goal")));
  }

  return (
    <View
      layout={{
        marginLeft: 12,
        marginRight: 12,
        marginTop: 6,
        marginBottom: 6,
        padding: 10,
        gap: 6,
        borderWidth: 1,
      }}
      style={{
        background: theme.screen,
        borderColor: colorWithAlpha(theme.foreground, 0.14),
        cornerRadius: 12,
      }}
    >
      <View layout={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
        <Text fontSize={12} fontWeight="medium" color={theme.foreground}>
          {`${m(msg("Universal goal"))} · ${goal.status} · ${goal.strategy} · ${goal.turns}/${maxTurns}`}
        </Text>
        <Text fontSize={12} color={theme.muted}>
          {modelSummary}
        </Text>
      </View>
      <Text fontSize={13} color={error ? theme.danger : theme.foreground}>
        {error || `${goal.reason} · ${goal.objective.slice(0, 140)}`}
      </Text>
      {goal.progress ? (
        <Text fontSize={12} color={theme.muted}>
          {`${m(msg("Progress"))} · ${goal.progress.slice(0, 120)}`}
        </Text>
      ) : null}
      {goal.next ? (
        <Text fontSize={12} color={theme.muted}>
          {`${m(msg("Next"))} · ${goal.next.slice(0, 120)}`}
        </Text>
      ) : null}
      <View layout={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
        {cooldowns.length > 0 ? (
          <GoalAction
            disabled={!canOperate || pending}
            label={m(msg("Retry now"))}
            onPress={() => void change("retry")}
          />
        ) : null}
        <GoalAction
          disabled={!canOperate || pending}
          label={active ? m(msg("Pause")) : m(msg("Resume"))}
          onPress={() => void change(active ? "pause" : "resume")}
        />
        <GoalAction
          disabled={!canOperate || pending}
          label={`${goal.strategy} >`}
          onPress={() => void change(`strategy ${nextStrategy}`)}
        />
        <GoalAction
          disabled={!canOperate || pending}
          label={goal.allowCredits ? m(msg("Credits: on")) : m(msg("Credits: off"))}
          onPress={() => void change(goal.allowCredits ? "credits off" : "credits on")}
        />
        {goal.deadline !== null ? (
          <GoalAction
            disabled={!canOperate || pending}
            label={m(msg("Clear deadline"))}
            onPress={() => void change("until none")}
          />
        ) : null}
        <GoalAction
          disabled={!canOperate || pending}
          label={m(msg("Cancel goal"))}
          onPress={() => void change("cancel")}
        />
      </View>
    </View>
  );
}

function GoalAction(props: {
  readonly label: string;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={props.onPress}
      disabled={props.disabled}
      layout={{ minHeight: 36, justifyContent: "center" }}
    >
      <Text fontSize={13} fontWeight="medium" color={props.disabled ? theme.muted : theme.primary}>
        {props.label}
      </Text>
    </Pressable>
  );
}
