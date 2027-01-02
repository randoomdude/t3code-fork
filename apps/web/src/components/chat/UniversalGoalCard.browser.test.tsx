import "~/index.css";
import { RegistryContext } from "@effect/atom-react";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { applyUniversalGoalComposerDraft } from "@t3tools/client-runtime/state/universal-goal";
import { CommandId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { UniversalGoalCard } from "./UniversalGoalCard";
import { UniversalGoalComposerControl } from "./UniversalGoalComposerControl";
import {
  clearUniversalGoalComposerDraft,
  readUniversalGoalComposerDraftEntry,
} from "./universalGoalDraftStore";

it("edits the objective, models, morning reserve, deadline, credits, strategy and lifecycle without sending a model prompt", async () => {
  const actions: string[] = [];
  await using screen = await render(
    <UniversalGoalCard
      goal={{
        revision: CommandId.make("goal"),
        objective: "Test project",
        criteria: "Tests pass",
        strategy: "balanced",
        status: "active",
        reason: "Working",
        progress: "One test",
        next: "Next test",
        deadline: 1800000000000,
        turns: 1,
        stalls: 0,
        pendingRun: null,
        models: ["current"],
        allowCredits: false,
        weeklyReserve: null,
        sessionReserve: null,
        wakeUpTime: "08:00",
        morningReserve: 50,
        cooldowns: { codex: 4102444800000 },
      }}
      change={async (action) => {
        actions.push(action);
        return null;
      }}
    />,
    { router: false },
  );
  const el = screen.container;
  expect(el.textContent).toContain("Wake 08:00 · 50%");
  await userEvent.click(screen.getByRole("button", { name: "Retry now" }));
  await userEvent.click(screen.getByRole("button", { name: "Pause" }));
  await userEvent.click(screen.getByRole("button", { name: "Configure goal" }));
  await userEvent.fill(screen.getByRole("textbox", { name: "Objective" }), "Verify build");
  await userEvent.click(screen.getByRole("button", { name: "Save" }).first());
  await userEvent.click(screen.getByRole("button", { name: "astra" }));
  await userEvent.fill(screen.getByLabelText("Wake-up time"), "07:30");
  await userEvent.fill(screen.getByLabelText("Morning reserve %"), "60");
  await userEvent.click(screen.getByRole("button", { name: "Save morning reserve" }));
  await userEvent.click(screen.getByRole("button", { name: "Turn off morning reserve" }));
  await userEvent.click(screen.getByRole("button", { name: "Clear" }));
  await userEvent.click(screen.getByRole("switch"));
  await userEvent.click(screen.getByRole("button", { name: "Cancel goal" }));
  expect(actions).toEqual([
    "retry",
    "pause",
    "edit Verify build",
    "models astra",
    "morning 07:30 60",
    "morning off",
    "until none",
    "credits on",
    "cancel",
  ]);
  expect(el.textContent).toContain("1/40");
});

it("configures a pre-run Universal Goal draft and formats the /t3goal command", async () => {
  const draftKey = "env:test-universal-goal-control";
  clearUniversalGoalComposerDraft(draftKey);
  await using screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <UniversalGoalComposerControl draftKey={draftKey} goal={null} size="sm" collapsed={false} />
    </RegistryContext.Provider>,
    { router: false },
  );

  await userEvent.click(screen.getByRole("button", { name: "Configure Universal Goal" }));
  await userEvent.click(screen.getByRole("combobox", { name: "Usage strategy" }));
  await userEvent.click(screen.getByRole("option", { name: "aggressive" }));
  await userEvent.click(screen.getByRole("button", { name: "Auto" }));
  await userEvent.fill(screen.getByLabelText("Wake-up time"), "07:30");
  await userEvent.fill(screen.getByLabelText("Morning reserve %"), "60");
  await userEvent.click(screen.getByRole("switch", { name: "Start paused" }));

  const entry = readUniversalGoalComposerDraftEntry(draftKey);
  expect(entry?.draft.enabled).toBe(true);
  expect(applyUniversalGoalComposerDraft("Ship the release", entry?.draft)).toBe(
    "/t3goal --paused --strategy aggressive --auto --wake 07:30 --morning-reserve 60 Ship the release",
  );
  expect(
    screen.getByRole("button", { name: "Configure Universal Goal" }).element().textContent,
  ).toContain("Goal · Paused · 07:30");

  clearUniversalGoalComposerDraft(draftKey);
});
