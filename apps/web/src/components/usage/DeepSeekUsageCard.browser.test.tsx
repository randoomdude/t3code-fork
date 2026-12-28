import { expect, it, vi } from "vite-plus/test";
import "~/index.css";
import { render } from "../../../test/render";
import { DeepSeekUsageCard, DeepSeekThreadUsage } from "./DeepSeekUsageCard";

const today = {
  requests: 14,
  input: 1000,
  output: 200,
  reasoning: 50,
  cached: 3000,
  cost: 0,
  limits: 2,
};
const week = { ...today, requests: 80, input: 2000000 };
const lastLimitAt = "2026-01-01T00:00:00.000Z";

it("shows local totals and expires the retry hint without declaring a reset", async () => {
  const now = Date.parse(lastLimitAt);
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  try {
    const retryAt = new Date(now + 3723000).toISOString();
    await using screen = await render(
      <DeepSeekUsageCard usage={{ today, week, lastLimitAt, retryAt }} />,
    );
    await expect.element(screen.getByText((4250).toLocaleString())).toBeVisible();
    await expect.element(screen.getByText("80")).toBeVisible();
    await expect.element(screen.getByText("Suggested retry in 01:02:03")).toBeVisible();
    clock.mockReturnValue(Date.parse(retryAt));
    await expect
      .element(screen.getByText(/Suggested retry time passed/), { timeout: 3000 })
      .toBeVisible();
  } finally {
    clock.mockRestore();
  }
});

it("shows the daily counts in the thread panel with a live retry hint", async () => {
  using _clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse(lastLimitAt));
  const retryAt = "2026-01-01T00:02:00.000Z";
  await using screen = await render(
    <DeepSeekThreadUsage usage={{ today, week, lastLimitAt, retryAt }} />,
  );
  for (const text of ["DeepSeek", "Today", "14", (4250).toLocaleString(), "2"]) {
    await expect.element(screen.getByText(text, { exact: true })).toBeVisible();
  }
  await expect.element(screen.getByText(/Suggested retry in/)).toBeVisible();
});

it("shows recovery for a later successful step", async () => {
  await using screen = await render(
    <DeepSeekUsageCard
      usage={{ today, week, lastLimitAt, lastSuccessAt: "2026-01-01T00:15:00Z" }}
    />,
  );
  await expect.element(screen.getByText("A later request succeeded.")).toBeVisible();
});

it("distinguishes a local estimate from a confirmed free limit", async () => {
  const activity = { successfulSteps24h: 240, estimatedSteps24h: 300, cutoffCount: 2 };
  await using screen = await render(
    <div>
      <DeepSeekUsageCard usage={{ today, week, activity }} />
      <DeepSeekThreadUsage usage={{ today, week, activity: { ...activity, limitedBy: "free" } }} />
    </div>,
  );
  await expect
    .element(screen.getByRole("meter", { name: /Estimated remaining/ }))
    .toHaveAttribute("aria-valuenow", "20");
  await expect.element(screen.getByText("Estimated remaining · ~20%")).toBeVisible();
  await expect
    .element(screen.getByRole("meter", { name: "Free limit reported · Estimated usage · ~80%" }))
    .toHaveAttribute("aria-valuenow", "80");
});

it("keeps the usage bar full past the baseline without implying availability", async () => {
  const activity = {
    limitedBy: "rate" as const,
    successfulSteps24h: 330,
    estimatedSteps24h: 300,
    cutoffCount: 2,
  };
  await using screen = await render(<DeepSeekUsageCard usage={{ today, week, activity }} />);
  await expect
    .element(screen.getByRole("meter", { name: "Rate limit reported · Estimated usage · ~110%" }))
    .toHaveAttribute("aria-valuenow", "100");
});
