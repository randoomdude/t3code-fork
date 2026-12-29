import "~/index.css";
import { CommandId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { UniversalGoalCard } from "./UniversalGoalCard";

it("edits the objective, usage strategy and lifecycle without sending a model prompt", async () => {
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
        cooldowns: {},
      }}
      change={async (action) => {
        actions.push(action);
      }}
    />,
    { router: false },
  );
  const el = screen.container;
  await userEvent.click(el.querySelector("summary")!);
  expect(el.querySelector("details")?.open).toBe(true);
  const buttons = el.querySelectorAll("button");
  await userEvent.click(buttons[0]!);
  await userEvent.selectOptions(el.querySelector("select")!, "aggressive");
  await userEvent.fill(el.querySelector("textarea")!, "Verify build");
  await userEvent.click(buttons[2]!);
  await userEvent.click(buttons[1]!);
  expect(actions).toEqual(["pause", "strategy aggressive", "edit Verify build", "cancel"]);
});
