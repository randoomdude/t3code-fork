import * as Clock from "effect/Clock";
import * as Config from "effect/Config";
import * as Equal from "effect/Equal";
import * as HttpClient from "effect/http/HttpClient";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import type { ServerProvider } from "@t3tools/contracts/server";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

const feed = Schema.Struct({
  products: Schema.Record(
    Schema.String,
    Schema.Struct({
      events: Schema.Array(
        Schema.Struct({
          kind: Schema.String,
          date: Schema.String,
          note: Schema.String,
          post: Schema.String,
          plans: Schema.optionalKey(Schema.String),
          models: Schema.optionalKey(Schema.String),
        }),
      ),
    }),
  ),
});
const products = new Map([
  ["codex", "openai-codex"],
  ["claudeAgent", "claude-code"],
  ["antigravity", "google-antigravity"],
]);
type Reports = Map<string, NonNullable<ServerProvider["resetReport"]>>;
const fresh = (date: string, now: number) => {
  const age = now - Date.parse(date);
  return age >= 0 && age < 86_400_000;
};

export function parseResetReports(data: typeof feed.Type, now: number): Reports {
  const reports: Reports = new Map();
  for (const [driver, product] of products) {
    for (const event of data.products[product]?.events ?? []) {
      if (
        (event.kind !== "reset" && event.kind !== "banked") ||
        !fresh(event.date, now) ||
        !/^https:\/\/x\.com\/\w+\/status\/\d+$/.test(event.post) ||
        !event.note.trim() ||
        event.note.length > 500 ||
        event.post.length > 150
      )
        continue;
      const previous = reports.get(driver);
      if (previous && Date.parse(previous.date) >= Date.parse(event.date)) continue;
      reports.set(driver, {
        date: event.date,
        post: event.post,
        detail: [event.models, event.plans, event.note].filter(Boolean).join(" · ").slice(0, 700),
      });
    }
  }
  return reports;
}

export const pollResetReports = Effect.fn("pollResetReports")(function* (
  publish: Effect.Effect<void>,
) {
  let reports: Reports = new Map();
  const enabled = yield* Config.String("T3CODE_RESET_REPORTS").pipe(
    Config.withDefault("1"),
    Effect.orElseSucceed(() => "0"),
  );
  const testing = yield* Config.String("VITEST").pipe(
    Config.withDefault(""),
    Effect.orElseSucceed(() => ""),
  );
  if (!testing && enabled !== "0") {
    yield* Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      const next = yield* HttpClient.get("https://agentgid.com/api/resets.json").pipe(
        Effect.filterOrFail(
          (response) =>
            response.status === 200 && Number(response.headers["content-length"] ?? 0) <= 512000,
          () => "invalid response",
        ),
        Effect.flatMap((response) => response.json),
        Effect.flatMap(Schema.decodeUnknownEffect(feed)),
        Effect.map((data) => parseResetReports(data, now)),
        Effect.provideService(FetchHttpClient.RequestInit, {
          redirect: "error",
          credentials: "omit",
        }),
        Effect.provide(FetchHttpClient.layer),
        Effect.timeout("10 seconds"),
        Effect.orElseSucceed(
          () => new Map([...reports].filter(([, report]) => fresh(report.date, now))),
        ),
      );
      if (!Equal.equals([...next], [...reports])) {
        reports = next;
        yield* publish;
      }
      yield* Effect.sleep("5 minutes");
    }).pipe(Effect.forever, Effect.forkScoped);
  }
  return (providers: readonly ServerProvider[]) =>
    reports.size === 0
      ? providers
      : providers.map((provider) => {
          const resetReport = reports.get(provider.driver);
          return resetReport && provider.enabled && provider.auth.status !== "unauthenticated"
            ? { ...provider, resetReport }
            : provider;
        });
});
