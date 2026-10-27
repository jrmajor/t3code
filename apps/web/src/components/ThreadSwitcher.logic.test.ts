import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  initialThreadSwitcherIndex,
  recordThreadSwitcherVisit,
  resolveThreadSwitcherEntries,
  stepThreadSwitcherIndex,
  THREAD_SWITCHER_LIMIT,
} from "./ThreadSwitcher.logic";

const ref = (id: string) => scopeThreadRef("env" as EnvironmentId, id as ThreadId);
const key = (id: string) => scopedThreadKey(ref(id));

function shell(
  id: string,
  overrides: Partial<Pick<EnvironmentThreadShell, "archivedAt" | "settledOverride">> = {},
) {
  return {
    id,
    environmentId: "env",
    archivedAt: null,
    settledOverride: null,
    ...overrides,
  } as unknown as EnvironmentThreadShell;
}

describe("recordThreadSwitcherVisit", () => {
  it("moves a revisited key to the front without duplicating it", () => {
    expect(recordThreadSwitcherVisit(["a", "b", "c"], "c")).toEqual(["c", "a", "b"]);
  });
});

describe("resolveThreadSwitcherEntries", () => {
  it("drops settled, archived, and deleted threads but keeps drafts", () => {
    const entries = resolveThreadSwitcherEntries({
      history: [key("open"), key("settled"), "draft:d1", key("archived"), key("deleted")],
      threadByKey: new Map([
        [key("open"), shell("open")],
        [key("settled"), shell("settled", { settledOverride: "settled" })],
        [key("archived"), shell("archived", { archivedAt: "2026-01-01T00:00:00.000Z" })],
      ]),
      draftSessionById: { d1: {} },
      draftHasContent: () => true,
      currentKey: null,
    });
    expect(entries.map((entry) => entry.key)).toEqual([key("open"), "draft:d1"]);
  });

  it("drops empty drafts unless one is the open route", () => {
    const resolve = (currentKey: string | null) =>
      resolveThreadSwitcherEntries({
        history: ["draft:empty", "draft:full"],
        threadByKey: new Map(),
        draftSessionById: { empty: {}, full: {} },
        draftHasContent: (draftId) => draftId === "full",
        currentKey,
      }).map((entry) => entry.key);
    expect(resolve(null)).toEqual(["draft:full"]);
    expect(resolve("draft:empty")).toEqual(["draft:empty", "draft:full"]);
  });

  it("resolves a promoted draft to its thread, once", () => {
    const entries = resolveThreadSwitcherEntries({
      history: [key("t1"), "draft:d1", key("t2")],
      threadByKey: new Map([
        [key("t1"), shell("t1")],
        [key("t2"), shell("t2")],
      ]),
      draftSessionById: { d1: { promotedTo: ref("t1") } },
      draftHasContent: () => true,
      currentKey: null,
    });
    expect(entries.map((entry) => entry.key)).toEqual([key("t1"), key("t2")]);
  });

  it("falls back to a sent draft's thread once its session is gone", () => {
    const entries = resolveThreadSwitcherEntries({
      history: [`draft:sent|${key("t1")}`, `draft:discarded|${key("never-sent")}`],
      threadByKey: new Map([[key("t1"), shell("t1")]]),
      draftSessionById: {},
      draftHasContent: () => true,
      currentKey: null,
    });
    expect(entries.map((entry) => entry.key)).toEqual([key("t1")]);
  });

  it("caps the list", () => {
    const ids = Array.from({ length: THREAD_SWITCHER_LIMIT + 5 }, (_, index) => `t${index}`);
    const entries = resolveThreadSwitcherEntries({
      history: ids.map(key),
      threadByKey: new Map(ids.map((id) => [key(id), shell(id)])),
      draftSessionById: {},
      draftHasContent: () => true,
      currentKey: null,
    });
    expect(entries).toHaveLength(THREAD_SWITCHER_LIMIT);
  });
});

describe("initialThreadSwitcherIndex", () => {
  const entries = resolveThreadSwitcherEntries({
    history: [key("a"), key("b"), key("c")],
    threadByKey: new Map(["a", "b", "c"].map((id) => [key(id), shell(id)])),
    draftSessionById: {},
    draftHasContent: () => true,
    currentKey: null,
  });

  it("starts past the current thread, or at the oldest when reversed", () => {
    expect(initialThreadSwitcherIndex({ entries, currentKey: key("a"), reverse: false })).toBe(1);
    expect(initialThreadSwitcherIndex({ entries, currentKey: key("a"), reverse: true })).toBe(2);
  });

  it("starts at the top when the current route is not listed", () => {
    expect(initialThreadSwitcherIndex({ entries, currentKey: null, reverse: false })).toBe(0);
  });

  it("has nothing to switch to when only the current thread is listed", () => {
    expect(
      initialThreadSwitcherIndex({
        entries: entries.slice(0, 1),
        currentKey: key("a"),
        reverse: false,
      }),
    ).toBeNull();
  });
});

describe("stepThreadSwitcherIndex", () => {
  it("wraps in both directions", () => {
    expect(stepThreadSwitcherIndex(2, 3, 1)).toBe(0);
    expect(stepThreadSwitcherIndex(0, 3, -1)).toBe(2);
  });
});
