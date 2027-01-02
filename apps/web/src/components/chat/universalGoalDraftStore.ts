import { useAtomValue } from "@effect/atom-react";
import {
  createDefaultUniversalGoalComposerDraft,
  type UniversalGoalComposerDraft,
} from "@t3tools/client-runtime/state/universal-goal";
import * as Atom from "effect/reactivity/Atom";

import { appAtomRegistry } from "../../rpc/atomRegistry";

export interface UniversalGoalComposerDraftEntry {
  readonly revision: number;
  readonly draft: UniversalGoalComposerDraft;
}

const DEFAULT_UNIVERSAL_GOAL_COMPOSER_DRAFT = createDefaultUniversalGoalComposerDraft();

const universalGoalDraftsAtom = Atom.make<
  Readonly<Record<string, UniversalGoalComposerDraftEntry>>
>({}).pipe(Atom.keepAlive);

let nextRevision = 0;

export function useUniversalGoalComposerDraft(key: string): UniversalGoalComposerDraft {
  return useAtomValue(universalGoalDraftsAtom)[key]?.draft ?? DEFAULT_UNIVERSAL_GOAL_COMPOSER_DRAFT;
}

export function readUniversalGoalComposerDraftEntry(
  key: string,
): UniversalGoalComposerDraftEntry | undefined {
  return appAtomRegistry.get(universalGoalDraftsAtom)[key];
}

export function updateUniversalGoalComposerDraft(
  key: string,
  updater: (current: UniversalGoalComposerDraft) => UniversalGoalComposerDraft,
): void {
  const current = appAtomRegistry.get(universalGoalDraftsAtom);
  const existing = current[key]?.draft ?? createDefaultUniversalGoalComposerDraft();
  const next = updater(existing);
  appAtomRegistry.set(universalGoalDraftsAtom, {
    ...current,
    [key]: { revision: ++nextRevision, draft: next },
  });
}

export function clearUniversalGoalComposerDraft(key: string, expectedRevision?: number): void {
  const current = appAtomRegistry.get(universalGoalDraftsAtom);
  const entry = current[key];
  if (
    entry === undefined ||
    (expectedRevision !== undefined && entry.revision !== expectedRevision)
  ) {
    return;
  }
  const { [key]: _removed, ...rest } = current;
  appAtomRegistry.set(universalGoalDraftsAtom, rest);
}
