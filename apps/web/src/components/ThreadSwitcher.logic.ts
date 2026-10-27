import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { ScopedThreadRef } from "@t3tools/contracts";

import type { ThreadRouteTarget } from "../threadRoutes";

export const THREAD_SWITCHER_LIMIT = 12;
// Room for the entries filtered out when the switcher opens (settled,
// archived, deleted, promoted drafts) so the list still fills up.
const THREAD_SWITCHER_HISTORY_LIMIT = 50;

export type ThreadSwitcherEntry =
  | { readonly kind: "thread"; readonly key: string; readonly thread: EnvironmentThreadShell }
  | { readonly kind: "draft"; readonly key: string; readonly draftId: string };

interface DraftSessionLike {
  readonly promotedTo?: ScopedThreadRef | null;
}

/**
 * A draft's key also carries the thread it becomes: a draft sent in the
 * background loses its session without its thread route ever being visited.
 */
export function threadSwitcherKeyForRoute(
  target: ThreadRouteTarget | null,
  draftThreadRef: ScopedThreadRef | null,
): string | null {
  if (target === null) return null;
  if (target.kind === "server") return scopedThreadKey(target.threadRef);
  return draftThreadRef
    ? `draft:${target.draftId}|${scopedThreadKey(draftThreadRef)}`
    : `draft:${target.draftId}`;
}

export function recordThreadSwitcherVisit(
  history: readonly string[],
  key: string,
): readonly string[] {
  if (history[0] === key) return history;
  return [key, ...history.filter((entry) => entry !== key)].slice(0, THREAD_SWITCHER_HISTORY_LIMIT);
}

export function resolveThreadSwitcherEntries(input: {
  readonly history: readonly string[];
  readonly threadByKey: ReadonlyMap<string, EnvironmentThreadShell>;
  readonly draftSessionById: Readonly<Record<string, DraftSessionLike | undefined>>;
  readonly draftHasContent: (draftId: string) => boolean;
  readonly currentKey: string | null;
}): ThreadSwitcherEntry[] {
  const entries: ThreadSwitcherEntry[] = [];
  const seen = new Set<string>();
  const pushThread = (key: string) => {
    const thread = input.threadByKey.get(key);
    if (
      seen.has(key) ||
      thread === undefined ||
      thread.archivedAt !== null ||
      thread.settledOverride === "settled"
    ) {
      return;
    }
    seen.add(key);
    entries.push({ kind: "thread", key, thread });
  };
  for (const key of input.history) {
    if (entries.length >= THREAD_SWITCHER_LIMIT) break;
    if (!key.startsWith("draft:")) {
      pushThread(key);
      continue;
    }
    const [draftId = "", sentThreadKey] = key.slice("draft:".length).split("|");
    const session = input.draftSessionById[draftId];
    if (session === undefined) {
      if (sentThreadKey) pushThread(sentThreadKey);
      continue;
    }
    if (session.promotedTo) {
      pushThread(scopedThreadKey(session.promotedTo));
      continue;
    }
    // Matches the sidebar, which hides empty drafts; the open one stays so
    // switching away and back returns to it.
    if (seen.has(`draft:${draftId}`)) continue;
    if (key !== input.currentKey && !input.draftHasContent(draftId)) continue;
    seen.add(`draft:${draftId}`);
    entries.push({ kind: "draft", key, draftId });
  }
  return entries;
}

/** Index the first Tab (or Shift+Tab) lands on: past the current thread, wrapping. */
export function initialThreadSwitcherIndex(input: {
  readonly entries: readonly ThreadSwitcherEntry[];
  readonly currentKey: string | null;
  readonly reverse: boolean;
}): number | null {
  const { entries, currentKey, reverse } = input;
  const currentIndex = entries.findIndex((entry) => entry.key === currentKey);
  const switchable = entries.length - (currentIndex === -1 ? 0 : 1);
  if (switchable === 0) return null;
  if (reverse) return currentIndex === entries.length - 1 ? entries.length - 2 : entries.length - 1;
  return currentIndex === 0 ? 1 : 0;
}

export function stepThreadSwitcherIndex(index: number, count: number, delta: 1 | -1): number {
  return (index + delta + count) % count;
}
