import "~/index.css";
import { CommandId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { UniversalGoalCard } from "./UniversalGoalCard";

it("edits the objective, models, deadline, credits, strategy and lifecycle without sending a model prompt", async () => {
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
  await userEvent.click(screen.getByRole("button", { name: "Retry now" }));
  await userEvent.click(screen.getByRole("button", { name: "Pause" }));
  await userEvent.click(screen.getByRole("button", { name: "Configure goal" }));
  await userEvent.fill(screen.getByRole("textbox", { name: "Objective" }), "Verify build");
  await userEvent.click(screen.getByRole("button", { name: "Save" }).first());
  await userEvent.click(screen.getByRole("button", { name: "astra" }));
  await userEvent.click(screen.getByRole("button", { name: "Clear" }));
  await userEvent.click(screen.getByRole("switch"));
  await userEvent.click(screen.getByRole("button", { name: "Cancel goal" }));
  expect(actions).toEqual([
    "retry",
    "pause",
    "edit Verify build",
    "models astra",
    "until none",
    "credits on",
    "cancel",
  ]);
  expect(el.textContent).toContain("1/40");
});
