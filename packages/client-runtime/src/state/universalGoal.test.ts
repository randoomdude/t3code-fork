import { describe, expect, it } from "vite-plus/test";
import {
  DEFAULT_UNIVERSAL_GOAL_MORNING_RESERVE,
  UNIVERSAL_GOAL_AUTO_MODELS,
  applyUniversalGoalComposerDraft,
  buildUniversalGoalStartFlags,
  createDefaultUniversalGoalComposerDraft,
  formatUniversalGoalComposerBadge,
  formatUniversalGoalMorningControl,
  formatUniversalGoalMorningSummary,
  isAutoUniversalGoalModels,
  normalizeUniversalGoalClockTime,
  normalizeUniversalGoalDeadlineFlag,
  parseUniversalGoalMorningReserve,
  parseUniversalGoalReserveInput,
} from "./universalGoal.ts";

describe("universalGoal client helpers", () => {
  it("normalizes clock times and morning reserve controls", () => {
    expect(normalizeUniversalGoalClockTime("8:05")).toBe("08:05");
    expect(normalizeUniversalGoalClockTime("23:59")).toBe("23:59");
    expect(normalizeUniversalGoalClockTime("24:00")).toBeNull();
    expect(normalizeUniversalGoalClockTime("08:60")).toBeNull();
    expect(parseUniversalGoalMorningReserve("0")).toBe(0);
    expect(parseUniversalGoalMorningReserve("55.5")).toBe(55.5);
    expect(parseUniversalGoalMorningReserve("101")).toBeNull();
    expect(parseUniversalGoalMorningReserve("")).toBeNull();
    expect(formatUniversalGoalMorningControl(null, 50)).toBe("morning off");
    expect(formatUniversalGoalMorningControl("7:30", null)).toBe(
      `morning 07:30 ${DEFAULT_UNIVERSAL_GOAL_MORNING_RESERVE}`,
    );
    expect(formatUniversalGoalMorningControl("08:00", 35)).toBe("morning 08:00 35");
    expect(formatUniversalGoalMorningControl("bad", 35)).toBeNull();
    expect(formatUniversalGoalMorningSummary({ wakeUpTime: "08:00", morningReserve: null })).toBe(
      "08:00 · 50%",
    );
    expect(formatUniversalGoalMorningSummary({ wakeUpTime: null, morningReserve: 40 })).toBeNull();
  });

  it("parses reserve and deadline inputs", () => {
    expect(parseUniversalGoalReserveInput("default")).toEqual({ weekly: null, session: null });
    expect(parseUniversalGoalReserveInput("")).toEqual({ weekly: null, session: null });
    expect(parseUniversalGoalReserveInput("30 50")).toEqual({ weekly: 30, session: 50 });
    expect(parseUniversalGoalReserveInput("15,25")).toEqual({ weekly: 15, session: 25 });
    expect(parseUniversalGoalReserveInput("30 105")).toBeNull();
    expect(normalizeUniversalGoalDeadlineFlag("+4h")).toBe("+4h");
    expect(normalizeUniversalGoalDeadlineFlag("09:15")).toBe("09:15");
    expect(normalizeUniversalGoalDeadlineFlag("2027-01-02T12:00:00Z")).toBe("2027-01-02T12:00:00Z");
    expect(normalizeUniversalGoalDeadlineFlag("not-a-date")).toBeNull();
  });

  it("builds start flags and wraps plain or manual /t3goal prompts safely", () => {
    const base = createDefaultUniversalGoalComposerDraft();
    expect(buildUniversalGoalStartFlags(base)).toEqual([]);
    expect(applyUniversalGoalComposerDraft("Run tests", base)).toBe("Run tests");
    expect(formatUniversalGoalComposerBadge(base)).toBeNull();

    const armed = {
      ...base,
      enabled: true,
      startPaused: true,
      strategy: "conservative" as const,
      models: UNIVERSAL_GOAL_AUTO_MODELS,
      wakeUpTime: "7:30",
      morningReserve: 60,
      weeklyReserve: 20,
      sessionReserve: 40,
      deadline: "+8h",
      maxTurns: 25,
      allowCredits: true,
      criteria: 'All "unit" tests pass',
    };
    expect(isAutoUniversalGoalModels(armed.models)).toBe(true);
    expect(buildUniversalGoalStartFlags(armed)).toEqual([
      "--paused",
      "--strategy",
      "conservative",
      "--auto",
      "--wake",
      "07:30",
      "--morning-reserve",
      "60",
      "--reserve",
      "20,40",
      "--until",
      "+8h",
      "--max-turns",
      "25",
      "--credits",
      "--criteria",
      '"All \\"unit\\" tests pass"',
    ]);
    expect(formatUniversalGoalComposerBadge(armed)).toBe("Paused · 07:30");

    const wrapped = applyUniversalGoalComposerDraft("Verify build", armed);
    expect(wrapped).toBe(
      '/t3goal --paused --strategy conservative --auto --wake 07:30 --morning-reserve 60 --reserve 20,40 --until +8h --max-turns 25 --credits --criteria "All \\"unit\\" tests pass" Verify build',
    );
    expect(applyUniversalGoalComposerDraft("/t3goal --strategy maximum Ship it", armed)).toBe(
      '/t3goal --paused --strategy conservative --auto --wake 07:30 --morning-reserve 60 --reserve 20,40 --until +8h --max-turns 25 --credits --criteria "All \\"unit\\" tests pass" --strategy maximum Ship it',
    );
    expect(applyUniversalGoalComposerDraft("/t3goal pause", armed)).toBe("/t3goal pause");
    expect(applyUniversalGoalComposerDraft("/t3goal reserve 30 50", armed)).toBe(
      "/t3goal reserve 30 50",
    );
    expect(applyUniversalGoalComposerDraft("/t3goal", armed)).toBe("/t3goal");

    const customModels = {
      ...base,
      enabled: true,
      models: ["astra", "deepseek"],
    };
    expect(buildUniversalGoalStartFlags(customModels)).toEqual(["--models", "astra,deepseek"]);
    expect(
      formatUniversalGoalComposerBadge({
        ...base,
        enabled: true,
        models: UNIVERSAL_GOAL_AUTO_MODELS,
      }),
    ).toBe("Auto");
  });
});
